import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../shared/config.ts';
import type { HeroClassId, PlayerState, SummonEntity, Vec2, WorldState } from '../shared/types.ts';
import { Environment3D } from './environment3d.ts';
import { preloadCoreGltfAssets, trackAssetPromise } from './gltfAssets.ts';
import {
  createEnemyRig,
  createHeroRig,
  createInteractableRig,
  createNpcRig,
  createSummonRig,
} from './models3d.ts';
import { Overlay2D } from './overlay2d.ts';
import { createZonePbrTextures } from './textures3d.ts';
import {
  CAMERA_FOV,
  CAMERA_OFFSET,
  WORLD_SCALE,
  type EnemyRigController,
  type HeroRigController,
  type InteractableRigController,
  type NpcRigController,
} from './types3d.ts';
import { Vfx3DSystem } from './vfx3d.ts';

interface SummonRigEntry {
  kind: SummonEntity['kind'];
  root: THREE.Group;
  update(summon: SummonEntity, time: number): void;
}

const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Generates a procedural dark-fantasy HDR studio IBL environment map via PMREM.
 * Gives metallic armor, runeblades, gilded trim, obsidian, and gems genuine
 * specular reflections instead of flat black surfaces.
 */
function buildDarkFantasyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x161422);

  // Overhead warm gilded cathedral skylight
  const skyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe0b2).multiplyScalar(2.4), side: THREE.DoubleSide }),
  );
  skyPanel.position.set(0, 14, 0);
  skyPanel.rotation.x = Math.PI * 0.5;
  envScene.add(skyPanel);

  // Front-left warm forge/torch key strip (for strong metallic edge highlights)
  const warmKey = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffaa55).multiplyScalar(2.6), side: THREE.DoubleSide }),
  );
  warmKey.position.set(-14, 6, 12);
  warmKey.lookAt(0, 0, 0);
  envScene.add(warmKey);

  // Back-right cool moonlight/steel rim strip (separates dark armor silhouettes)
  const coolRim = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 11),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7cb8ff).multiplyScalar(2.3), side: THREE.DoubleSide }),
  );
  coolRim.position.set(14, 7, -12);
  coolRim.lookAt(0, 0, 0);
  envScene.add(coolRim);

  // Subtle crimson-amber ground bounce panel (under-lighting on armor undersides)
  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 28),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4a2620).multiplyScalar(1.1), side: THREE.DoubleSide }),
  );
  floorBounce.position.set(0, -10, 0);
  floorBounce.rotation.x = -Math.PI * 0.5;
  envScene.add(floorBounce);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly environment: Environment3D;
  private readonly vfx: Vfx3DSystem;
  private readonly overlay: Overlay2D | null;

  private readonly entityGroup = new THREE.Group();
  private readonly overworldEntityGroup = new THREE.Group();

  private heroController: HeroRigController | null = null;
  private readonly remoteHeroRigs = new Map<
    string,
    { ctrl: HeroRigController; x: number; y: number; facing: number }
  >();
  private readonly enemyRigs = new Map<string, EnemyRigController>();
  private readonly npcRigs = new Map<string, NpcRigController>();
  private readonly summonRigs = new Map<string, SummonRigEntry>();
  private readonly interactableRigs = new Map<string, InteractableRigController>();

  private obstaclesSynced = false;
  private waypointsSynced = false;
  private lastRenderTime = 0;

  private viewportW = 1280;
  private viewportH = 720;

  // Camera focal point in world logic coordinates (pixels)
  private camFocusX = 760;
  private camFocusY = 740;
  private camInitialized = false;
  private cameraZoomFactor = 1.0;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hitPoint = new THREE.Vector3();

  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#09080c');
    // Immediate procedural IBL fallback, upgraded asynchronously to real Poly Haven CC0 1K HDRI
    this.scene.environment = buildDarkFantasyEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.92;
    this.loadRealHdriEnvironment();
    preloadCoreGltfAssets();

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.5, 220);

    const textures = createZonePbrTextures();
    this.environment = new Environment3D(this.scene, textures);
    this.vfx = new Vfx3DSystem(this.scene);

    this.scene.add(this.entityGroup);
    this.scene.add(this.overworldEntityGroup);

    const overlayCanvas = document.getElementById('overlay-canvas') as HTMLCanvasElement | null;
    this.overlay = overlayCanvas ? new Overlay2D(overlayCanvas) : null;

    this.resize();
  }

  private loadRealHdriEnvironment(): void {
    if (typeof window === 'undefined') return;
    const rgbeLoader = new RGBELoader();
    const p = new Promise<void>((resolve) => {
      rgbeLoader.load(
        './assets/env/dark_cathedral_1k.hdr',
        (hdrTex) => {
          try {
            const pmrem = new THREE.PMREMGenerator(this.renderer);
            pmrem.compileEquirectangularShader();
            const envRT = pmrem.fromEquirectangular(hdrTex);
            const oldEnv = this.scene.environment;
            this.scene.environment = envRT.texture;
            this.scene.environmentIntensity = 0.96;
            hdrTex.dispose();
            pmrem.dispose();
            if (oldEnv) oldEnv.dispose();
          } catch (err) {
            console.warn('[V7 HDRI] PMREM generation failed, keeping fallback IBL:', err);
          }
          resolve();
        },
        undefined,
        () => resolve(),
      );
    });
    trackAssetPromise(p);
  }

  public setCameraZoom(zoomFactor: number): void {
    this.cameraZoomFactor = Math.max(0.28, Math.min(1.6, zoomFactor));
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent ? parent.clientWidth : window.innerWidth);
    const height = Math.max(1, parent ? parent.clientHeight : window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    this.viewportW = width;
    this.viewportH = height;

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(width, height);
    }

    if (this.overlay) {
      this.overlay.resize(width, height, dpr);
    }
  }

  private ensureBloomComposer(): EffectComposer {
    if (this.composer) return this.composer;
    const composer = new EffectComposer(this.renderer);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    composer.setPixelRatio(dpr);
    composer.setSize(this.viewportW, this.viewportH);
    const renderPass = new RenderPass(this.scene, this.camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.viewportW, this.viewportH),
      0.46,
      0.38,
      0.82,
    );
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    this.composer = composer;
    this.bloomPass = bloomPass;
    return composer;
  }

  public getCamera(): { x: number; y: number } {
    return { x: this.camFocusX, y: this.camFocusY };
  }

  public screenToWorld(screenX: number, screenY: number): Vec2 {
    this.ndc.set(
      (screenX / Math.max(1, this.viewportW)) * 2 - 1,
      -(screenY / Math.max(1, this.viewportH)) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const intersected = this.raycaster.ray.intersectPlane(GROUND_PLANE, this.hitPoint);
    if (intersected) {
      return {
        x: Math.max(0, Math.min(WORLD_WIDTH, this.hitPoint.x / WORLD_SCALE)),
        y: Math.max(0, Math.min(WORLD_HEIGHT, this.hitPoint.z / WORLD_SCALE)),
      };
    }
    return { x: this.camFocusX, y: this.camFocusY };
  }

  public render(state: WorldState): void {
    const time = state.time;
    const dt = Math.min(0.05, Math.max(0.001, time - this.lastRenderTime || 0.016));
    this.lastRenderTime = time;

    // 1. Sync static environment once
    if (!this.obstaclesSynced && state.obstacles.length > 0) {
      this.environment.syncObstacles(state.obstacles);
      this.obstaclesSynced = true;
    }
    if (!this.waypointsSynced && state.waypoints.length > 0) {
      this.environment.syncWaypoints(state.waypoints);
      this.waypointsSynced = true;
    }

    // 2. Sync & animate Hero, Remote Online Heroes, Enemies, NPCs, Summons, Interactables
    this.syncHero(state, time, dt);
    this.syncRemoteHeroes(state, time, dt);
    this.syncEnemies(state, time, dt);
    this.syncSummons(state, time);
    this.syncOverworldEntities(state, time);

    // 3. Update PBR environment, dynamic lights, shadows & 3D VFX
    this.environment.update(state, time);
    this.vfx.update(state, time);

    // 4. Update isometric Diablo camera
    this.updateCamera(state, time);

    // 5. Render Three.js WebGL 3D world (optional cinematic UnrealBloomPass)
    if (state.player.settings?.enableBloom) {
      this.ensureBloomComposer().render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 6. Render crisp 3D-projected 2D labels, HP bars, titles, crit text & compass
    if (this.overlay) {
      this.overlay.render(state, this.camera, this.viewportW, this.viewportH);
    }
  }

  private updateCamera(state: WorldState, time: number): void {
    if (!state.started) {
      // Dramatic slow orbital showcase over Sanctuary plaza on Title screen
      const centerX = 760 * WORLD_SCALE;
      const centerZ = 710 * WORLD_SCALE;
      const orbitAngle = time * 0.14 + 0.55;
      const orbitDist = 24;
      this.camera.position.set(
        centerX + Math.sin(orbitAngle) * orbitDist * 0.48,
        18.5 + Math.sin(time * 0.25) * 0.8,
        centerZ + Math.cos(orbitAngle) * orbitDist * 0.85,
      );
      this.camera.lookAt(centerX, 0.9, centerZ);
      this.camFocusX = 760;
      this.camFocusY = 710;
      this.camInitialized = false;
      return;
    }

    const targetX = state.player.x;
    const targetY = state.player.y;

    if (!this.camInitialized) {
      this.camFocusX = targetX;
      this.camFocusY = targetY;
      this.camInitialized = true;
    } else {
      const dist = Math.hypot(targetX - this.camFocusX, targetY - this.camFocusY);
      if (dist > 340) {
        // Snap immediately on teleport or Rift transition
        this.camFocusX = targetX;
        this.camFocusY = targetY;
      } else {
        this.camFocusX += (targetX - this.camFocusX) * 0.16;
        this.camFocusY += (targetY - this.camFocusY) * 0.16;
      }
    }

    const shake = state.screenShake > 0.05 ? state.screenShake * WORLD_SCALE * 0.55 : 0;
    const sx = shake > 0 ? Math.sin(time * 62) * shake : 0;
    const sz = shake > 0 ? Math.cos(time * 53) * shake : 0;

    const fx = this.camFocusX * WORLD_SCALE + sx;
    const fz = this.camFocusY * WORLD_SCALE + sz;

    this.camera.position.set(
      fx + CAMERA_OFFSET.x * this.cameraZoomFactor,
      CAMERA_OFFSET.y * this.cameraZoomFactor,
      fz + CAMERA_OFFSET.z * this.cameraZoomFactor,
    );
    this.camera.lookAt(fx, 0.95, fz);
  }

  private syncHero(state: WorldState, time: number, dt: number): void {
    const classId: HeroClassId = state.player.classId;
    if (!this.heroController || this.heroController.classId !== classId) {
      if (this.heroController) {
        this.entityGroup.remove(this.heroController.rig.root);
      }
      this.heroController = createHeroRig(classId);
      this.entityGroup.add(this.heroController.rig.root);
    }

    this.heroController.rig.root.visible = state.started;
    if (state.started) {
      this.heroController.update(state.player, time, dt);
    }
  }

  private syncRemoteHeroes(state: WorldState, time: number, dt: number): void {
    const showRemotes = state.started && !state.rift.active;
    const activeIds = new Set<string>();

    if (showRemotes && Array.isArray(state.onlineHeroes)) {
      for (const remote of state.onlineHeroes) {
        if (remote.zone !== state.currentZone) continue;
        activeIds.add(remote.sessionId);

        let entry = this.remoteHeroRigs.get(remote.sessionId);
        if (!entry || entry.ctrl.classId !== remote.classId) {
          if (entry) {
            this.entityGroup.remove(entry.ctrl.rig.root);
          }
          const ctrl = createHeroRig(remote.classId);
          entry = { ctrl, x: remote.x, y: remote.y, facing: remote.facing };
          this.remoteHeroRigs.set(remote.sessionId, entry);
          this.entityGroup.add(ctrl.rig.root);
        }

        const prevX = entry.x;
        const prevY = entry.y;
        const smooth = Math.min(1, dt * 8);
        entry.x += (remote.x - entry.x) * smooth;
        entry.y += (remote.y - entry.y) * smooth;
        entry.facing = remote.facing;
        const vx = (entry.x - prevX) / Math.max(0.016, dt);
        const vy = (entry.y - prevY) / Math.max(0.016, dt);

        const syntheticPlayer = {
          ...state.player,
          name: remote.heroName,
          classId: remote.classId,
          level: remote.level,
          wingTier: remote.wingTier,
          activeTitle: remote.activeTitle,
          x: entry.x,
          y: entry.y,
          vx,
          vy,
          facing: entry.facing,
          hitFlash: 0,
          attackAnim: 0,
          whirlwindTimer: 0,
          equipment: {},
        } as PlayerState;

        entry.ctrl.rig.root.visible = true;
        entry.ctrl.update(syntheticPlayer, time, dt);
      }
    }

    for (const [sid, entry] of this.remoteHeroRigs) {
      if (!activeIds.has(sid)) {
        this.entityGroup.remove(entry.ctrl.rig.root);
        this.remoteHeroRigs.delete(sid);
      }
    }
  }

  private syncEnemies(state: WorldState, time: number, dt: number): void {
    const activeIds = new Set<string>();
    const camX = this.camFocusX;
    const camY = this.camFocusY;

    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      // Cull far-offworld enemies beyond camera neighborhood for high FPS
      if (Math.abs(enemy.x - camX) > 1350 || Math.abs(enemy.y - camY) > 1150) {
        const existing = this.enemyRigs.get(enemy.id);
        if (existing) existing.rig.root.visible = false;
        activeIds.add(enemy.id);
        continue;
      }

      activeIds.add(enemy.id);
      let ctrl = this.enemyRigs.get(enemy.id);
      if (!ctrl || ctrl.templateId !== enemy.templateId) {
        if (ctrl) this.entityGroup.remove(ctrl.rig.root);
        ctrl = createEnemyRig(enemy);
        this.enemyRigs.set(enemy.id, ctrl);
        this.entityGroup.add(ctrl.rig.root);
      }
      ctrl.rig.root.visible = true;
      ctrl.update(enemy, time, dt);
    }

    for (const [id, ctrl] of this.enemyRigs) {
      if (!activeIds.has(id)) {
        this.entityGroup.remove(ctrl.rig.root);
        this.enemyRigs.delete(id);
      }
    }
  }

  private syncSummons(state: WorldState, time: number): void {
    const activeIds = new Set<string>();
    for (const summon of state.summons) {
      activeIds.add(summon.id);
      let entry = this.summonRigs.get(summon.id);
      if (!entry || entry.kind !== summon.kind) {
        if (entry) this.entityGroup.remove(entry.root);
        const created = createSummonRig(summon.kind);
        entry = { kind: summon.kind, ...created };
        this.summonRigs.set(summon.id, entry);
        this.entityGroup.add(entry.root);
      }
      entry.root.visible = true;
      entry.update(summon, time);
    }

    for (const [id, entry] of this.summonRigs) {
      if (!activeIds.has(id)) {
        this.entityGroup.remove(entry.root);
        this.summonRigs.delete(id);
      }
    }
  }

  private syncOverworldEntities(state: WorldState, time: number): void {
    const showOverworld = !state.rift.active;
    this.overworldEntityGroup.visible = showOverworld;
    if (!showOverworld) return;

    const hasClaimableQuest = state.quests.some((q) => q.completed && !q.claimed);

    for (const npc of state.npcs) {
      let ctrl = this.npcRigs.get(npc.id);
      if (!ctrl) {
        ctrl = createNpcRig(npc);
        this.npcRigs.set(npc.id, ctrl);
        this.overworldEntityGroup.add(ctrl.rig.root);
      }
      ctrl.update(npc, time, hasClaimableQuest);
    }

    for (const item of state.interactables) {
      let ctrl = this.interactableRigs.get(item.id);
      if (!ctrl) {
        ctrl = createInteractableRig(item);
        this.interactableRigs.set(item.id, ctrl);
        this.overworldEntityGroup.add(ctrl.root);
      }
      const inRange =
        Math.abs(item.x - this.camFocusX) <= 1400 &&
        Math.abs(item.y - this.camFocusY) <= 1200;
      ctrl.root.visible = inRange;
      if (inRange) {
        ctrl.update(item, time);
      }
    }
  }
}
