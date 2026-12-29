import {
  ELITE_MODIFIER_META,
  HERO_CLASSES,
  INITIAL_CAMPS,
  ITEM_SETS,
  QUEST_DEFINITIONS,
  RARITY_META,
  RIFT_ARENA,
  SHRINE_META,
  TITLE_DEFINITIONS,
  ZONE_ORDER,
  ZONES,
} from '../shared/config.ts';
import type {
  CombatDecal,
  EnemyEntity,
  FloatingText,
  GroundEffect,
  GroundLoot,
  NpcEntity,
  PlayerState,
  ProjectileEntity,
  SummonEntity,
  Vec2,
  WaypointEntity,
  WorldInteractable,
  WorldObstacle,
  WorldState,
  ZoneId,
} from '../shared/types.ts';
import { createZonePatterns } from './textures.ts';

type DrawableEntry =
  | { sortY: number; kind: 'obstacle'; data: WorldObstacle }
  | { sortY: number; kind: 'interactable'; data: WorldInteractable }
  | { sortY: number; kind: 'npc'; data: NpcEntity }
  | { sortY: number; kind: 'enemy'; data: EnemyEntity }
  | { sortY: number; kind: 'summon'; data: SummonEntity }
  | { sortY: number; kind: 'player'; data: PlayerState };

interface LootLabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: string;
  bg: string;
  border: string;
  isLegendary: boolean;
  isEpic: boolean;
  isSet: boolean;
  priority: number;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly patterns: Record<ZoneId, CanvasPattern | null>;

  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;

  private camX = 760;
  private camY = 660;
  private camInitialized = false;

  // Reusable per-frame buffers to keep GC pressure low
  private readonly drawQueue: DrawableEntry[] = [];
  private readonly labelQueue: LootLabelBox[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.ctx = context;
    this.patterns = createZonePatterns(this.ctx);
    this.resize();
  }

  public resize(): void {
    const rawW =
      this.canvas.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 1280) ||
      1280;
    const rawH =
      this.canvas.clientHeight ||
      (typeof window !== 'undefined' ? window.innerHeight : 720) ||
      720;
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    this.dpr = clamp(rawDpr, 1, 2);
    this.viewW = Math.max(320, Math.floor(rawW));
    this.viewH = Math.max(240, Math.floor(rawH));

    const targetW = Math.floor(this.viewW * this.dpr);
    const targetH = Math.floor(this.viewH * this.dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  public getCamera(): { x: number; y: number } {
    return { x: this.camX, y: this.camY };
  }

  public screenToWorld(screenX: number, screenY: number): Vec2 {
    return {
      x: this.camX - this.viewW * 0.5 + screenX,
      y: this.camY - this.viewH * 0.5 + screenY,
    };
  }

  public render(state: WorldState): void {
    const ctx = this.ctx;

    this.updateCamera(state);

    // Micro screen-shake offset
    let shakeX = 0;
    let shakeY = 0;
    if (state.screenShake > 0.01) {
      const mag = Math.min(18, state.screenShake * 1.15);
      shakeX = Math.sin(state.time * 67.3) * mag;
      shakeY = Math.cos(state.time * 83.7) * mag * 0.85;
    }

    const renderCamX = this.camX + shakeX;
    const renderCamY = this.camY + shakeY;
    const left = renderCamX - this.viewW * 0.5;
    const top = renderCamY - this.viewH * 0.5;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Base abyssal backdrop
    ctx.fillStyle = '#09090d';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // World space transform
    ctx.save();
    ctx.translate(-left, -top);

    // 1. World Arena: Abyssal Rift Sanctum vs Overworld Terrain
    if (state.rift.active) {
      this.drawRiftArena(ctx, state, left, top);
      this.drawCombatDecals(ctx, state, left, top);
      this.drawMoveTarget(ctx, state);
    } else {
      this.drawTerrain(ctx, state, left, top);
      this.drawRoadsAndPlazas(ctx, state, left, top);
      this.drawSafeZoneAura(ctx, state, left, top);
      this.drawCombatDecals(ctx, state, left, top);
      this.drawMoveTarget(ctx, state);

      // 2. Waypoints (flat stone dais + rotating arcane circle)
      for (const wp of state.waypoints) {
        if (this.inView(wp.x, wp.y, 160, left, top)) {
          const unlocked = state.player.unlockedWaypoints.includes(wp.id);
          this.drawWaypoint(ctx, wp, unlocked, state.time);
        }
      }

      // 3. Ground-level atmospheric warm light pools (torches, lava vents, shrines, rift obelisk)
      this.drawGroundLightPools(ctx, state, left, top);
    }

    // 4. Boss telegraph danger circles & persistent ground zones (poison_cloud, meteor crater)
    this.drawTelegraphs(ctx, state, left, top);
    this.drawGroundEffects(ctx, state, left, top, 'under');

    // 5. Ground loot icons & beams (labels rendered later on top)
    this.drawGroundLoots(ctx, state, left, top);

    // 6. Y-sorted 2.5D entities (obstacles, NPCs, enemies, summons, player)
    this.drawYSortedEntities(ctx, state, left, top);

    // 7. Overhead combat VFX (slash arcs, lightning bolts, level up pillars, boss slams, meteor streaks)
    this.drawGroundEffects(ctx, state, left, top, 'over');

    // 8. Projectiles & Particles
    this.drawProjectiles(ctx, state, left, top);
    this.drawParticles(ctx, state, left, top);

    // 8B. Diegetic Golden Quest / Boss Compass Arrow around Player (under loot labels & damage text)
    if (state.started && state.activeModal === 'none') {
      this.drawQuestCompass(ctx, state);
    }

    // 9. Readable ground loot tags with overlap prevention
    this.drawLootLabels(ctx, state, left, top);

    // 10. Crisp floating combat text
    this.drawFloatingTexts(ctx, state, left, top);

    ctx.restore(); // exit world space

    // 11. Dark fantasy atmospheric lantern light + vignette post-pass
    this.drawAtmospherePostPass(ctx, state, left, top);

    ctx.restore();
  }

  private updateCamera(state: WorldState): void {
    const targetX = state.started
      ? state.player.x
      : 760 + Math.cos(state.time * 0.24) * 52;
    const targetY = state.started
      ? state.player.y
      : 660 + Math.sin(state.time * 0.19) * 34;

    if (!this.camInitialized) {
      this.camX = targetX;
      this.camY = targetY;
      this.camInitialized = true;
    } else {
      const dx = targetX - this.camX;
      const dy = targetY - this.camY;
      if (dx * dx + dy * dy > 580 * 580) {
        // Snap immediately on teleport or scene switch
        this.camX = targetX;
        this.camY = targetY;
      } else {
        this.camX += dx * 0.14;
        this.camY += dy * 0.14;
      }
    }

    const halfW = this.viewW * 0.5;
    const halfH = this.viewH * 0.5;
    if (state.worldWidth > this.viewW) {
      this.camX = clamp(this.camX, halfW, state.worldWidth - halfW);
    } else {
      this.camX = state.worldWidth * 0.5;
    }
    if (state.worldHeight > this.viewH) {
      this.camY = clamp(this.camY, halfH, state.worldHeight - halfH);
    } else {
      this.camY = state.worldHeight * 0.5;
    }
  }

  private inView(x: number, y: number, pad: number, left: number, top: number): boolean {
    return (
      x + pad >= left &&
      x - pad <= left + this.viewW &&
      y + pad >= top &&
      y - pad <= top + this.viewH
    );
  }

  private rectInView(
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    left: number,
    top: number,
  ): boolean {
    return (
      rx + rw >= left &&
      rx <= left + this.viewW &&
      ry + rh >= top &&
      ry <= top + this.viewH
    );
  }

  // =========================================================================
  // 1. TERRAIN, ZONE BORDERS, ROADS & SAFE-ZONE WARD
  // =========================================================================

  private drawTerrain(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    for (const zoneId of ZONE_ORDER) {
      const zone = ZONES[zoneId];
      const { x, y, w, h } = zone.bounds;
      if (!this.rectInView(x, y, w, h, left, top)) continue;

      const drawX = Math.max(x, left);
      const drawY = Math.max(y, top);
      const drawR = Math.min(x + w, left + this.viewW);
      const drawB = Math.min(y + h, top + this.viewH);
      const drawW = drawR - drawX;
      const drawH = drawB - drawY;
      if (drawW <= 0 || drawH <= 0) continue;

      const pattern = this.patterns[zoneId];
      ctx.fillStyle = pattern ?? zone.groundTint;
      ctx.fillRect(drawX, drawY, drawW, drawH);

      // Subtle atmospheric zone wash
      ctx.save();
      ctx.globalAlpha = zone.ambientAlpha * 0.65;
      ctx.fillStyle = zone.ambientColor;
      ctx.fillRect(drawX, drawY, drawW, drawH);

      // Pulsing molten shimmer in Lava Cavern
      if (zoneId === 'lavacavern') {
        const pulse = 0.035 + 0.025 * Math.sin(state.time * 2.4);
        ctx.globalAlpha = pulse;
        ctx.fillStyle = '#ff4b18';
        ctx.fillRect(drawX, drawY, drawW, drawH);
      }
      ctx.restore();
    }

    // Soft feathered zone borders to blend transitions naturally
    const feather = 68;
    const drawVerticalSeam = (sx: number, sy0: number, sy1: number): void => {
      if (!this.rectInView(sx - feather, sy0, feather * 2, sy1 - sy0, left, top)) return;
      const grad = ctx.createLinearGradient(sx - feather, 0, sx + feather, 0);
      grad.addColorStop(0, 'rgba(10, 10, 14, 0)');
      grad.addColorStop(0.5, 'rgba(10, 10, 14, 0.52)');
      grad.addColorStop(1, 'rgba(10, 10, 14, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(sx - feather, sy0, feather * 2, sy1 - sy0);
    };

    const drawHorizontalSeam = (sy: number, sx0: number, sx1: number): void => {
      if (!this.rectInView(sx0, sy - feather, sx1 - sx0, feather * 2, left, top)) return;
      const grad = ctx.createLinearGradient(0, sy - feather, 0, sy + feather);
      grad.addColorStop(0, 'rgba(10, 10, 14, 0)');
      grad.addColorStop(0.5, 'rgba(10, 10, 14, 0.52)');
      grad.addColorStop(1, 'rgba(10, 10, 14, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(sx0, sy - feather, sx1 - sx0, feather * 2);
    };

    drawVerticalSeam(1500, 0, 1500);
    drawHorizontalSeam(1500, 0, 1500);
    drawVerticalSeam(2100, 1500, state.worldHeight);
    drawHorizontalSeam(2000, 1500, state.worldWidth);

    // World outer abyssal edge wall shadow
    ctx.strokeStyle = 'rgba(200, 165, 110, 0.2)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, state.worldWidth - 6, state.worldHeight - 6);
  }

  private drawRoadsAndPlazas(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    // Inter-zone dirt & weathered cobblestone roads
    const roads: Array<{
      pts: Array<[number, number]>;
      outerColor: string;
      innerColor: string;
      width: number;
    }> = [
      // Sanctuary East -> Darkwood Waypoint -> Darkwood Boss Grove
      {
        pts: [
          [760, 740],
          [1180, 748],
          [1560, 760],
          [1960, 760],
          [2580, 780],
          [3220, 720],
          [3720, 620],
        ],
        outerColor: 'rgba(18, 15, 12, 0.58)',
        innerColor: 'rgba(66, 56, 44, 0.52)',
        width: 78,
      },
      // Darkwood south connector -> Lava Cavern northern rim
      {
        pts: [
          [1960, 760],
          [2220, 1340],
          [2580, 1860],
          [2640, 2560],
        ],
        outerColor: 'rgba(18, 14, 12, 0.52)',
        innerColor: 'rgba(58, 48, 38, 0.44)',
        width: 64,
      },
      // Sanctuary South -> Bonegrave Waypoint -> Bone Lord Throne
      {
        pts: [
          [760, 740],
          [780, 1260],
          [810, 1680],
          [820, 2150],
          [940, 2860],
          [780, 3420],
          [640, 3860],
        ],
        outerColor: 'rgba(14, 14, 22, 0.6)',
        innerColor: 'rgba(56, 58, 72, 0.48)',
        width: 74,
      },
      // Bonegrave East -> Lava Cavern Waypoint -> Abyss Lord Caldera
      {
        pts: [
          [820, 2150],
          [1480, 2440],
          [2120, 2550],
          [2640, 2560],
          [3220, 2940],
          [3580, 3440],
          [3840, 3860],
        ],
        outerColor: 'rgba(18, 11, 12, 0.62)',
        innerColor: 'rgba(64, 42, 38, 0.46)',
        width: 70,
      },
    ];

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of roads) {
      ctx.beginPath();
      road.pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.strokeStyle = road.outerColor;
      ctx.lineWidth = road.width + 14;
      ctx.stroke();

      ctx.strokeStyle = road.innerColor;
      ctx.lineWidth = road.width;
      ctx.stroke();

      ctx.setLineDash([14, 18]);
      ctx.strokeStyle = 'rgba(165, 148, 120, 0.14)';
      ctx.lineWidth = road.width * 0.56;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Sanctuary Grand Town Square Plaza
    if (this.inView(760, 660, 390, left, top)) {
      ctx.save();
      const cx = 760;
      const cy = 660;
      const r = 320;

      const plazaGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, r);
      plazaGrad.addColorStop(0, 'rgba(72, 62, 50, 0.62)');
      plazaGrad.addColorStop(0.75, 'rgba(52, 46, 38, 0.5)');
      plazaGrad.addColorStop(1, 'rgba(30, 26, 22, 0)');
      ctx.fillStyle = plazaGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Concentric carved stone rings
      ctx.strokeStyle = 'rgba(195, 168, 118, 0.24)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 255, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(218, 184, 118, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 170, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle compass spokes
      ctx.strokeStyle = 'rgba(180, 152, 108, 0.14)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 86, cy + Math.sin(a) * 86);
        ctx.lineTo(cx + Math.cos(a) * 252, cy + Math.sin(a) * 252);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Atmospheric Boss Ritual Arenas
    const arenas: Array<{ x: number; y: number; r: number; color: string }> = [
      { x: 3720, y: 620, r: 175, color: 'rgba(84, 212, 108, 0.22)' },
      { x: 640, y: 3860, r: 185, color: 'rgba(130, 112, 255, 0.24)' },
      { x: 3840, y: 3860, r: 215, color: 'rgba(255, 86, 36, 0.28)' },
    ];
    for (const arena of arenas) {
      if (!this.inView(arena.x, arena.y, arena.r + 30, left, top)) continue;
      ctx.save();
      const pulse = 0.75 + 0.25 * Math.sin(state.time * 2.1 + arena.x * 0.01);
      ctx.strokeStyle = arena.color;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(arena.x, arena.y, arena.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([12, 10]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(arena.x, arena.y, arena.r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  private drawSafeZoneAura(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    const bound = 1492;
    if (!this.rectInView(0, 0, bound + 40, bound + 40, left, top)) return;

    const pulse = 0.55 + 0.25 * Math.sin(state.time * 2.2);
    ctx.save();

    // Soft golden barrier shimmer along Sanctuary East & South perimeter
    ctx.strokeStyle = `rgba(245, 200, 96, ${0.14 * pulse})`;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(bound, 0);
    ctx.lineTo(bound, bound);
    ctx.lineTo(0, bound);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 224, 138, ${0.42 * pulse})`;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([18, 12]);
    ctx.lineDashOffset = -state.time * 18;
    ctx.beginPath();
    ctx.moveTo(bound, 0);
    ctx.lineTo(bound, bound);
    ctx.lineTo(0, bound);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  private drawCombatDecals(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    if (state.decals.length === 0) return;

    for (const decal of state.decals) {
      if (!this.inView(decal.x, decal.y, decal.radius + 32, left, top)) continue;
      this.drawSingleDecal(ctx, decal, state.time);
    }
  }

  private drawSingleDecal(
    ctx: CanvasRenderingContext2D,
    decal: CombatDecal,
    time: number,
  ): void {
    const fade = clamp(decal.life / 2.2, 0, 1);
    if (fade <= 0.01) return;

    const r = decal.radius;
    const seed = hashString(decal.id);

    ctx.save();
    ctx.translate(decal.x, decal.y);
    ctx.rotate(decal.angle);
    ctx.globalAlpha = fade;

    if (decal.kind === 'scorch') {
      // Charred radial blast crater
      const soot = ctx.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
      soot.addColorStop(0, 'rgba(8, 5, 4, 0.78)');
      soot.addColorStop(0.55, 'rgba(18, 11, 9, 0.56)');
      soot.addColorStop(0.85, 'rgba(28, 16, 12, 0.24)');
      soot.addColorStop(1, 'rgba(12, 8, 6, 0)');
      ctx.fillStyle = soot;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Radial jagged blast char rays
      ctx.strokeStyle = 'rgba(12, 8, 6, 0.52)';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + (seed % 17) * 0.09;
        const len = r * (0.65 + ((seed + i * 19) % 35) * 0.01);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.16, Math.sin(a) * r * 0.16);
        ctx.lineTo(Math.cos(a + 0.09) * len * 0.55, Math.sin(a + 0.09) * len * 0.55);
        ctx.lineTo(Math.cos(a - 0.05) * len, Math.sin(a - 0.05) * len);
        ctx.stroke();
      }

      // Faint dying ember cracks inside fresh craters
      const lifeRatio = clamp(decal.life / Math.max(0.001, decal.maxLife), 0, 1);
      const emberAlpha = lifeRatio * (0.38 + 0.14 * Math.sin(time * 5 + seed));
      if (emberAlpha > 0.04) {
        ctx.strokeStyle = `rgba(255, 114, 34, ${emberAlpha})`;
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + 0.3;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * r * 0.34, Math.sin(a) * r * 0.34);
          ctx.lineTo(Math.cos(a + 0.16) * r * 0.54, Math.sin(a + 0.16) * r * 0.54);
          ctx.stroke();
        }
      }
    } else if (decal.kind === 'blood') {
      // Dark gothic crimson splatter blotches
      const pool = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.9);
      pool.addColorStop(0, 'rgba(72, 6, 12, 0.72)');
      pool.addColorStop(0.55, 'rgba(116, 14, 22, 0.52)');
      pool.addColorStop(1, 'rgba(92, 10, 16, 0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.85, r * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();

      // Irregular crimson droplets flung around center
      ctx.fillStyle = 'rgba(104, 12, 18, 0.64)';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + (seed % 31) * 0.11;
        const dist = r * (0.36 + ((seed + i * 23) % 52) * 0.01);
        const dr = Math.max(2.2, r * (0.1 + ((seed + i * 11) % 14) * 0.01));
        ctx.beginPath();
        ctx.ellipse(
          Math.cos(a) * dist,
          Math.sin(a) * dist * 0.78,
          dr * 1.25,
          dr * 0.82,
          a,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    } else {
      // Crystalline icy radial frost star patch
      const frostBase = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
      frostBase.addColorStop(0, 'rgba(182, 240, 255, 0.34)');
      frostBase.addColorStop(0.55, 'rgba(92, 198, 255, 0.22)');
      frostBase.addColorStop(1, 'rgba(72, 174, 245, 0)');
      ctx.fillStyle = frostBase;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // 6 branched crystalline frost spears
      ctx.strokeStyle = 'rgba(196, 246, 255, 0.62)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const len = r * (0.76 + (i % 2) * 0.16);
        const ex = Math.cos(a) * len;
        const ey = Math.sin(a) * len;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(ex, ey);
        // Side crystal barbs
        const mx = Math.cos(a) * len * 0.56;
        const my = Math.sin(a) * len * 0.56;
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(a + 0.6) * r * 0.24, my + Math.sin(a + 0.6) * r * 0.24);
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(a - 0.6) * r * 0.24, my + Math.sin(a - 0.6) * r * 0.24);
        ctx.stroke();
      }

      // Frosted central crystal core
      ctx.fillStyle = 'rgba(232, 252, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(3, r * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawMoveTarget(ctx: CanvasRenderingContext2D, state: WorldState): void {
    const mt = state.moveTarget;
    if (!mt) return;

    const pulse = (state.time * 2.8) % 1;
    const r = 18 * (1 - pulse * 0.65);
    ctx.save();
    ctx.strokeStyle = `rgba(248, 214, 120, ${0.85 * (1 - pulse * 0.5)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mt.x, mt.y, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 232, 156, 0.85)';
    ctx.beginPath();
    ctx.arc(mt.x, mt.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // =========================================================================
  // 2. WAYPOINTS
  // =========================================================================

  private drawWaypoint(
    ctx: CanvasRenderingContext2D,
    wp: WaypointEntity,
    unlocked: boolean,
    time: number,
  ): void {
    ctx.save();
    ctx.translate(wp.x, wp.y);

    // Ground stone dais shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 6, wp.radius + 14, (wp.radius + 14) * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();

    // Octagonal ancient basalt pedestal
    const sides = 8;
    const outerR = wp.radius + 8;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(a) * outerR;
      const py = Math.sin(a) * outerR * 0.82;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = unlocked ? '#2c313f' : '#23242b';
    ctx.fill();
    ctx.strokeStyle = unlocked ? 'rgba(130, 216, 255, 0.65)' : 'rgba(120, 124, 138, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner circular stone recess
    ctx.fillStyle = unlocked ? '#18212e' : '#181920';
    ctx.beginPath();
    ctx.ellipse(0, 0, wp.radius * 0.86, wp.radius * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();

    if (unlocked) {
      // Luminous radial aura
      const pulse = 0.75 + 0.25 * Math.sin(time * 3.1);
      const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, wp.radius * 1.45);
      glow.addColorStop(0, 'rgba(120, 232, 255, 0.52)');
      glow.addColorStop(0.55, 'rgba(246, 200, 96, 0.22)');
      glow.addColorStop(1, 'rgba(72, 175, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, wp.radius * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Rotating outer arcane rune ring
      ctx.save();
      ctx.scale(1, 0.8);
      ctx.rotate(time * 0.75);
      ctx.strokeStyle = `rgba(116, 228, 255, ${0.82 * pulse})`;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, wp.radius * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Inner counter-rotating hexagram runes
      ctx.rotate(-time * 1.85);
      ctx.strokeStyle = `rgba(255, 214, 112, ${0.78 * pulse})`;
      ctx.lineWidth = 1.4;
      for (let t = 0; t < 2; t++) {
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3 + t * Math.PI;
          const px = Math.cos(a) * wp.radius * 0.56;
          const py = Math.sin(a) * wp.radius * 0.56;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();

      // Orbiting floating crystal shards
      for (let i = 0; i < 4; i++) {
        const a = time * 1.4 + (i * Math.PI) / 2;
        const cx = Math.cos(a) * (wp.radius * 0.88);
        const cy = Math.sin(a) * (wp.radius * 0.66) - 10 - Math.sin(time * 3 + i) * 3;
        ctx.fillStyle = i % 2 === 0 ? '#8ef0ff' : '#ffd878';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 5);
        ctx.lineTo(cx + 3.2, cy);
        ctx.lineTo(cx, cy + 5);
        ctx.lineTo(cx - 3.2, cy);
        ctx.closePath();
        ctx.fill();
      }

      // Soft vertical light shimmer
      const beam = ctx.createLinearGradient(0, 0, 0, -56);
      beam.addColorStop(0, 'rgba(116, 232, 255, 0.28)');
      beam.addColorStop(1, 'rgba(116, 232, 255, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(-wp.radius * 0.48, -56, wp.radius * 0.96, 56);
    } else {
      // Dormant etched lines
      ctx.strokeStyle = 'rgba(112, 118, 134, 0.3)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, wp.radius * 0.58, wp.radius * 0.46, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crisp waypoint name plate below pedestal
    const tagText = unlocked ? `✦ ${wp.name}` : `◇ ${wp.name} (未激活)`;
    ctx.font = 'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    const tw = ctx.measureText(tagText).width;
    const pillW = tw + 16;
    const pillH = 21;
    drawRoundedRectPath(ctx, -pillW * 0.5, wp.radius + 10, pillW, pillH, 5);
    ctx.fillStyle = 'rgba(10, 12, 18, 0.82)';
    ctx.fill();
    ctx.strokeStyle = unlocked ? 'rgba(114, 218, 255, 0.65)' : 'rgba(128, 134, 152, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = unlocked ? '#a6f0ff' : '#9aa1b2';
    ctx.fillText(tagText, 0, wp.radius + 20.5);

    ctx.restore();
  }

  // =========================================================================
  // 3. ATMOSPHERIC GROUND LIGHT POOLS
  // =========================================================================

  private drawGroundLightPools(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const obs of state.obstacles) {
      if (obs.kind !== 'torch' && obs.kind !== 'lava_vent') continue;
      const maxR = obs.kind === 'torch' ? 145 : 135;
      if (!this.inView(obs.x, obs.y, maxR, left, top)) continue;

      const phase = hashString(obs.id) * 0.13;
      const flicker =
        0.88 +
        0.08 * Math.sin(state.time * 8.4 + phase) +
        0.04 * Math.sin(state.time * 17.2 + phase * 1.7);
      const r = maxR * flicker;

      const grad = ctx.createRadialGradient(obs.x, obs.y, 4, obs.x, obs.y, r);
      if (obs.kind === 'torch') {
        grad.addColorStop(0, 'rgba(255, 178, 72, 0.34)');
        grad.addColorStop(0.45, 'rgba(240, 108, 28, 0.15)');
        grad.addColorStop(1, 'rgba(220, 72, 12, 0)');
      } else {
        grad.addColorStop(0, 'rgba(255, 124, 34, 0.38)');
        grad.addColorStop(0.5, 'rgba(225, 44, 14, 0.17)');
        grad.addColorStop(1, 'rgba(180, 20, 8, 0)');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft glowing floor illumination around unopened Treasure Chests & Ancient Shrines
    for (const inter of state.interactables) {
      if (inter.opened) continue;
      const maxR = inter.kind === 'shrine' ? 118 : 88;
      if (!this.inView(inter.x, inter.y, maxR, left, top)) continue;

      const phase = hashString(inter.id) * 0.11;
      const pulse = 0.88 + 0.12 * Math.sin(state.time * 3.6 + phase);
      const r = maxR * pulse;
      const baseColor =
        inter.kind === 'shrine' && inter.shrineKind
          ? SHRINE_META[inter.shrineKind].color
          : '#ffd24d';

      const grad = ctx.createRadialGradient(inter.x, inter.y, 4, inter.x, inter.y, r);
      grad.addColorStop(0, `${baseColor}44`);
      grad.addColorStop(0.5, `${baseColor}1a`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(inter.x, inter.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Swirling violet-gold floor portal illumination under Sanctuary Rift Obelisk
    for (const npc of state.npcs) {
      if (npc.role !== 'rift') continue;
      if (!this.inView(npc.x, npc.y, 145, left, top)) continue;
      const pulse = 0.88 + 0.12 * Math.sin(state.time * 3.4);
      const r = 130 * pulse;
      const grad = ctx.createRadialGradient(npc.x, npc.y, 6, npc.x, npc.y, r);
      grad.addColorStop(0, 'rgba(186, 108, 255, 0.42)');
      grad.addColorStop(0.45, 'rgba(242, 184, 72, 0.18)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(npc.x, npc.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // =========================================================================
  // 1B. DEDICATED ABYSSAL RIFT ARENA (M5 ENDLESS RIFT SANCTUM)
  // =========================================================================

  private drawRiftArena(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    const cx = RIFT_ARENA.centerX;
    const cy = RIFT_ARENA.centerY;
    const r = RIFT_ARENA.radius;
    const t = state.time;

    const guardianActive = state.rift.guardianSpawned && !state.rift.cleared;
    const cleared = state.rift.cleared;
    const pulse = 0.82 + 0.18 * Math.sin(t * (guardianActive ? 5.2 : 2.8));

    const primaryHex = guardianActive ? '#ff3b2f' : cleared ? '#ffd65a' : '#a855ff';
    const secondaryHex = guardianActive ? '#ffbe3b' : cleared ? '#6ef5b8' : '#ff6b8a';
    const primaryRgb = guardianActive ? '255, 59, 47' : cleared ? '255, 214, 90' : '168, 85, 255';
    const secondaryRgb = guardianActive ? '255, 190, 59' : cleared ? '110, 245, 184' : '255, 110, 148';

    // 1. Deep cosmic obsidian-violet void outside the arena circle
    ctx.fillStyle = guardianActive ? '#0c0508' : '#07050e';
    ctx.fillRect(left, top, this.viewW, this.viewH);

    // Outer cosmic nebula halo around the sanctum
    const voidNebula = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r * 1.55);
    voidNebula.addColorStop(0, `rgba(${primaryRgb}, 0.22)`);
    voidNebula.addColorStop(0.58, guardianActive ? 'rgba(92, 16, 22, 0.24)' : 'rgba(54, 22, 98, 0.26)');
    voidNebula.addColorStop(1, 'rgba(5, 3, 10, 0)');
    ctx.fillStyle = voidNebula;
    ctx.fillRect(left, top, this.viewW, this.viewH);

    // Twinkling void stars & distant rift dust outside arena
    ctx.save();
    for (let i = 0; i < 36; i++) {
      const a = i * 2.39996 + Math.sin(i * 1.7) * 0.25;
      const dist = r + 58 + ((i * 97) % 420);
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist;
      if (!this.inView(sx, sy, 16, left, top)) continue;
      const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(t * 1.4 + i * 1.3));
      ctx.fillStyle = i % 3 === 0 ? `rgba(${secondaryRgb}, ${twinkle * 0.85})` : `rgba(218, 200, 255, ${twinkle * 0.7})`;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 4 === 0 ? 2.4 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. Clipped Cracked Arcane Stone Floor inside the circular Sanctum
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    const floorX = Math.max(cx - r, left);
    const floorY = Math.max(cy - r, top);
    const floorW = Math.min(cx + r, left + this.viewW) - floorX;
    const floorH = Math.min(cy + r, top + this.viewH) - floorY;

    if (floorW > 0 && floorH > 0) {
      const basePattern = guardianActive
        ? (this.patterns.lavacavern ?? this.patterns.bonegrave)
        : (this.patterns.bonegrave ?? this.patterns.lavacavern);
      ctx.fillStyle = basePattern ?? '#1b1826';
      ctx.fillRect(floorX, floorY, floorW, floorH);

      // Atmospheric cosmic violet / crimson-gold floor tint
      const floorTint = ctx.createRadialGradient(cx, cy, 40, cx, cy, r);
      floorTint.addColorStop(0, `rgba(${primaryRgb}, ${guardianActive ? 0.24 : 0.18})`);
      floorTint.addColorStop(0.6, guardianActive ? 'rgba(56, 12, 16, 0.34)' : 'rgba(24, 14, 46, 0.38)');
      floorTint.addColorStop(1, 'rgba(8, 5, 16, 0.65)');
      ctx.fillStyle = floorTint;
      ctx.fillRect(floorX, floorY, floorW, floorH);
    }

    // Concentric carved stone sanctum bands & 8 cardinal radial runic spokes
    ctx.strokeStyle = `rgba(${primaryRgb}, 0.24)`;
    ctx.lineWidth = 2;
    for (const frac of [0.28, 0.56, 0.86]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = `rgba(${secondaryRgb}, 0.16)`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r * 0.22), cy + Math.sin(a) * (r * 0.22));
      ctx.lineTo(cx + Math.cos(a) * (r * 0.96), cy + Math.sin(a) * (r * 0.96));
      ctx.stroke();
    }

    // Diegetic Rift Progress Ring glowing on the arena floor (fills to 100%)
    const progRatio = clamp(state.rift.progress / 100, 0, 1);
    if (progRatio > 0.005) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(${secondaryRgb}, ${0.52 * pulse})`;
      ctx.lineWidth = guardianActive ? 7 : 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        r * 0.56,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * progRatio,
      );
      ctx.stroke();
      ctx.restore();
    }

    // Rotating concentric glowing summoning runes
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';

    // Outer arcane glyph circle (12 rune diamonds)
    ctx.save();
    ctx.rotate(t * (guardianActive ? 0.28 : 0.14));
    ctx.strokeStyle = `rgba(${primaryRgb}, ${0.55 * pulse})`;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([28, 16]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = secondaryHex;
    ctx.globalAlpha = 0.72 * pulse;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rx = Math.cos(a) * (r * 0.86);
      const ry = Math.sin(a) * (r * 0.86);
      ctx.beginPath();
      ctx.moveTo(rx, ry - 7);
      ctx.lineTo(rx + 5, ry);
      ctx.lineTo(rx, ry + 7);
      ctx.lineTo(rx - 5, ry);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Counter-rotating inner hexagram summoning sigil
    ctx.save();
    ctx.rotate(-t * (guardianActive ? 0.5 : 0.25));
    const sigilR = r * 0.28;
    ctx.strokeStyle = `rgba(${primaryRgb}, ${0.65 * pulse})`;
    ctx.lineWidth = 2.4;
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + k * Math.PI;
        const px = Math.cos(a) * sigilR;
        const py = Math.sin(a) * sigilR;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // Central pulsing rift summoning core
    const coreGrad = ctx.createRadialGradient(0, 0, 6, 0, 0, sigilR * 0.62);
    coreGrad.addColorStop(0, `rgba(${secondaryRgb}, ${0.42 * pulse})`);
    coreGrad.addColorStop(0.5, `rgba(${primaryRgb}, ${0.22 * pulse})`);
    coreGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, sigilR * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore(); // exit lighter / translate
    ctx.restore(); // exit circular clip

    // 3. Pulsing Arcane Energy Boundary Ring at RIFT_ARENA.radius
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Wide outer energy aura ring
    ctx.strokeStyle = `rgba(${primaryRgb}, ${0.34 * pulse})`;
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp core barrier ring
    ctx.strokeStyle = primaryHex;
    ctx.globalAlpha = 0.88 * pulse;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Drifting high-energy barrier arcs along circumference
    ctx.strokeStyle = secondaryHex;
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([42, 26]);
    ctx.lineDashOffset = -t * (guardianActive ? 90 : 48);
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // 8 Carved Obsidian Sanctum Pylons flanking the arena boundary
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = cx + Math.cos(a) * (r + 18);
      const py = cy + Math.sin(a) * (r + 18);
      if (!this.inView(px, py, 90, left, top)) continue;

      ctx.save();
      ctx.translate(px, py);

      // Pylon glow pool
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pg = ctx.createRadialGradient(0, -18, 2, 0, -18, 56 * pulse);
      pg.addColorStop(0, `rgba(${primaryRgb}, 0.5)`);
      pg.addColorStop(0.55, `rgba(${secondaryRgb}, 0.18)`);
      pg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(0, -18, 56 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Obsidian pillar body
      ctx.fillStyle = '#1b1826';
      ctx.beginPath();
      ctx.moveTo(-11, 6);
      ctx.lineTo(-7, -34);
      ctx.lineTo(0, -44);
      ctx.lineTo(7, -34);
      ctx.lineTo(11, 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = primaryHex;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Floating glowing crystal beacon tip
      const cyTip = -54 + Math.sin(t * 3.4 + i) * 3;
      ctx.fillStyle = secondaryHex;
      ctx.beginPath();
      ctx.moveTo(0, cyTip - 7);
      ctx.lineTo(5, cyTip);
      ctx.lineTo(0, cyTip + 7);
      ctx.lineTo(-5, cyTip);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    // 4. Ambient floating purple/amber (or crimson/gold) rift embers drifting across the arena
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 28; i++) {
      const cycle = (t * 0.24 + i * 0.073) % 1;
      const baseAngle = i * 2.399 + t * 0.08 * (i % 2 === 0 ? 1 : -1);
      const dist = r * (0.14 + ((i * 53) % 82) * 0.01);
      const ex = cx + Math.cos(baseAngle) * dist + Math.sin(t * 2.2 + i) * 18;
      const ey = cy + Math.sin(baseAngle) * dist - cycle * 64;
      if (!this.inView(ex, ey, 20, left, top)) continue;

      const alpha = Math.sin(cycle * Math.PI) * 0.85;
      ctx.fillStyle = i % 2 === 0 ? primaryHex : secondaryHex;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(ex, ey, i % 3 === 0 ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // =========================================================================
  // 4. TELEGRAPHS & GROUND EFFECTS
  // =========================================================================

  private drawTelegraphs(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    for (const enemy of state.enemies) {
      const tg = enemy.telegraph;
      if (!tg) continue;
      if (!this.inView(tg.x, tg.y, tg.radius + 20, left, top)) continue;

      const progress = clamp(1 - tg.timer / Math.max(0.001, tg.maxTimer), 0, 1);
      ctx.save();

      // Outer crimson warning floor wash
      ctx.fillStyle = 'rgba(220, 24, 24, 0.18)';
      ctx.beginPath();
      ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
      ctx.fill();

      // Inner filling danger disc showing exact impact timing
      ctx.fillStyle = `rgba(255, 58, 28, ${0.22 + progress * 0.34})`;
      ctx.beginPath();
      ctx.arc(tg.x, tg.y, tg.radius * progress, 0, Math.PI * 2);
      ctx.fill();

      // Crisp pulsing dashed outer perimeter
      ctx.strokeStyle = `rgba(255, 86, 56, ${0.75 + 0.25 * Math.sin(state.time * 18)})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -state.time * 42;
      ctx.beginPath();
      ctx.arc(tg.x, tg.y, tg.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Inner expanding impact ring edge
      ctx.strokeStyle = 'rgba(255, 224, 152, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(tg.x, tg.y, tg.radius * progress, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawGroundEffects(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
    layer: 'under' | 'over',
  ): void {
    for (const ef of state.effects) {
      const isUnder = ef.kind === 'poison_cloud' || ef.kind === 'meteor' || ef.kind === 'teleport';
      if (layer === 'under' && !isUnder) continue;
      if (layer === 'over' && isUnder && ef.kind !== 'meteor') continue;

      const pad = Math.max(ef.radius + 90, 220);
      if (
        !this.inView(ef.x, ef.y, pad, left, top) &&
        !(ef.targetX !== undefined && ef.targetY !== undefined && this.inView(ef.targetX, ef.targetY, pad, left, top))
      ) {
        continue;
      }

      const ratio = clamp(ef.timer / Math.max(0.001, ef.maxTimer), 0, 1);
      const progress = 1 - ratio;

      switch (ef.kind) {
        case 'slash_arc':
          this.drawSlashArcEffect(ctx, ef, ratio, progress);
          break;
        case 'nova':
          this.drawNovaEffect(ctx, ef, ratio, progress);
          break;
        case 'lightning_bolt':
          this.drawLightningEffect(ctx, ef, ratio, state.time);
          break;
        case 'meteor':
          if (layer === 'under') {
            this.drawMeteorCraterUnder(ctx, ef, ratio, state.time);
          } else {
            this.drawMeteorStreaksOver(ctx, ef, ratio, state.time);
          }
          break;
        case 'poison_cloud':
          this.drawPoisonCloudEffect(ctx, ef, ratio, state.time);
          break;
        case 'level_up':
          this.drawLevelUpEffect(ctx, ef, ratio, progress, state.time);
          break;
        case 'teleport':
          this.drawTeleportEffect(ctx, ef, ratio, progress, state.time);
          break;
        case 'boss_slam':
          this.drawBossSlamEffect(ctx, ef, ratio, progress);
          break;
      }
    }
  }

  private drawSlashArcEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    progress: number,
  ): void {
    const angle = ef.angle ?? 0;
    const spread = 1.25;
    const sweepStart = angle - spread * 0.55 + progress * 0.22;
    const sweepEnd = angle + spread * 0.55 + progress * 0.28;
    const r = ef.radius * (0.82 + progress * 0.22);

    ctx.save();
    ctx.translate(ef.x, ef.y);
    ctx.globalCompositeOperation = 'lighter';

    // Outer fiery crescent aura
    ctx.strokeStyle = ef.color || '#ff8833';
    ctx.globalAlpha = ratio * 0.55;
    ctx.lineWidth = 28 * ratio + 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, sweepStart, sweepEnd);
    ctx.stroke();

    // Inner scorching golden blade edge
    ctx.strokeStyle = '#fff0b8';
    ctx.globalAlpha = ratio * 0.92;
    ctx.lineWidth = 9 * ratio + 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.93, sweepStart + 0.08, sweepEnd);
    ctx.stroke();

    // Secondary inner trail arc
    ctx.strokeStyle = '#ff541f';
    ctx.globalAlpha = ratio * 0.42;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.64, sweepStart + 0.15, sweepEnd - 0.12);
    ctx.stroke();

    ctx.restore();
  }

  private drawNovaEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    progress: number,
  ): void {
    const curR = Math.max(12, ef.radius * (0.18 + progress * 0.88));
    const isIce =
      ef.color.toLowerCase().includes('5e') ||
      ef.color.toLowerCase().includes('7a') ||
      ef.color.toLowerCase().includes('4d') ||
      ef.color.toLowerCase().includes('cyan');

    ctx.save();
    ctx.translate(ef.x, ef.y);
    ctx.globalCompositeOperation = 'lighter';

    // Translucent blast wash
    const grad = ctx.createRadialGradient(0, 0, curR * 0.35, 0, 0, curR);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.75, isIce ? 'rgba(94, 211, 255, 0.34)' : 'rgba(255, 92, 32, 0.38)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = ratio;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, curR, 0, Math.PI * 2);
    ctx.fill();

    // Shockwave ring
    ctx.strokeStyle = ef.color || '#ff6622';
    ctx.globalAlpha = ratio * 0.9;
    ctx.lineWidth = 8 * ratio + 2;
    ctx.beginPath();
    ctx.arc(0, 0, curR, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp white-hot leading edge
    ctx.strokeStyle = isIce ? '#e4fbff' : '#fff0b3';
    ctx.globalAlpha = ratio * 0.85;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, curR * 0.96, 0, Math.PI * 2);
    ctx.stroke();

    // Radial frost spikes or flame tongues
    const spikes = isIce ? 12 : 10;
    ctx.strokeStyle = isIce ? '#bdf4ff' : '#ffd26a';
    ctx.lineWidth = 2;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2 + progress * 0.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (curR * 0.78), Math.sin(a) * (curR * 0.78));
      ctx.lineTo(Math.cos(a) * (curR * 1.07), Math.sin(a) * (curR * 1.07));
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawLightningEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    time: number,
  ): void {
    const tx = ef.targetX ?? ef.x;
    const ty = ef.targetY ?? ef.y;
    const dist = Math.hypot(tx - ef.x, ty - ef.y);
    // If caster == target or very close, strike dramatically from the sky above!
    const sx = dist < 24 ? tx + 22 : ef.x;
    const sy = dist < 24 ? ty - 310 : ef.y - 24;

    const segments = 9;
    const seed = hashString(ef.id) + Math.floor(time * 28);
    const pts: Array<[number, number]> = [[sx, sy]];
    const dx = tx - sx;
    const dy = ty - sy;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;

    for (let i = 1; i < segments; i++) {
      const f = i / segments;
      const jitter = Math.sin(seed * 1.7 + i * 9.3) * 26 * (1 - Math.abs(f - 0.5) * 1.2);
      pts.push([sx + dx * f + nx * jitter, sy + dy * f + ny * jitter]);
    }
    pts.push([tx, ty]);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Wide electric blue glow
    ctx.strokeStyle = ef.color || '#6eb2ff';
    ctx.globalAlpha = ratio * 0.62;
    ctx.lineWidth = 11;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();

    // Jagged white-hot core
    ctx.strokeStyle = '#f2f9ff';
    ctx.globalAlpha = Math.min(1, ratio * 1.25);
    ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();

    // Impact electric flash ring
    const impGrad = ctx.createRadialGradient(tx, ty, 2, tx, ty, 38);
    impGrad.addColorStop(0, 'rgba(240, 250, 255, 0.9)');
    impGrad.addColorStop(0.5, 'rgba(108, 184, 255, 0.45)');
    impGrad.addColorStop(1, 'rgba(80, 140, 255, 0)');
    ctx.globalAlpha = ratio;
    ctx.fillStyle = impGrad;
    ctx.beginPath();
    ctx.arc(tx, ty, 38, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawMeteorCraterUnder(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    time: number,
  ): void {
    const fade = Math.min(1, ratio * 4);
    const pulse = 0.8 + 0.2 * Math.sin(time * 9.5);

    ctx.save();
    ctx.translate(ef.x, ef.y);

    // Scorched molten crater base
    const crater = ctx.createRadialGradient(0, 0, 8, 0, 0, ef.radius);
    crater.addColorStop(0, `rgba(255, 118, 28, ${0.42 * fade * pulse})`);
    crater.addColorStop(0.55, `rgba(186, 36, 12, ${0.34 * fade})`);
    crater.addColorStop(0.88, `rgba(28, 12, 8, ${0.48 * fade})`);
    crater.addColorStop(1, 'rgba(28, 12, 8, 0)');
    ctx.fillStyle = crater;
    ctx.beginPath();
    ctx.arc(0, 0, ef.radius, 0, Math.PI * 2);
    ctx.fill();

    // Glowing magma fissure cracks
    ctx.strokeStyle = `rgba(255, 186, 72, ${0.65 * fade * pulse})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
      ctx.lineTo(
        Math.cos(a + 0.14) * ef.radius * 0.48,
        Math.sin(a + 0.14) * ef.radius * 0.48,
      );
      ctx.lineTo(Math.cos(a - 0.06) * ef.radius * 0.82, Math.sin(a - 0.06) * ef.radius * 0.82);
      ctx.stroke();
    }

    // Perimeter ring
    ctx.strokeStyle = `rgba(255, 96, 32, ${0.72 * fade})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, ef.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawMeteorStreaksOver(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    time: number,
  ): void {
    const fade = Math.min(1, ratio * 3.5);
    const seed = hashString(ef.id);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 4 staggered diagonal falling meteors raining into the zone
    for (let i = 0; i < 4; i++) {
      const cycle = (time * 2.1 + i * 0.27 + (seed % 100) * 0.01) % 1;
      const angle = (seed + i * 2.399) % (Math.PI * 2);
      const dist = ef.radius * (0.2 + ((i * 37 + seed) % 60) * 0.01);
      const landX = ef.x + Math.cos(angle) * dist;
      const landY = ef.y + Math.sin(angle) * dist;

      if (cycle < 0.65) {
        const fallT = cycle / 0.65;
        const curX = landX + (1 - fallT) * 115;
        const curY = landY - (1 - fallT) * 260;
        const tailX = curX + 46;
        const tailY = curY - 104;

        const grad = ctx.createLinearGradient(curX, curY, tailX, tailY);
        grad.addColorStop(0, `rgba(255, 240, 170, ${0.95 * fade})`);
        grad.addColorStop(0.4, `rgba(255, 110, 28, ${0.75 * fade})`);
        grad.addColorStop(1, 'rgba(255, 60, 10, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(curX, curY);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 244, 198, ${0.95 * fade})`;
        ctx.beginPath();
        ctx.arc(curX, curY, 7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Impact splash flash
        const impT = (cycle - 0.65) / 0.35;
        const r = 14 + impT * 42;
        ctx.strokeStyle = `rgba(255, 174, 68, ${(1 - impT) * 0.85 * fade})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(landX, landY, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawPoisonCloudEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    time: number,
  ): void {
    const fade = Math.min(1, ratio * 3.5);
    const seed = hashString(ef.id);

    ctx.save();
    ctx.translate(ef.x, ef.y);

    // Base toxic pool
    const pool = ctx.createRadialGradient(0, 0, 10, 0, 0, ef.radius);
    pool.addColorStop(0, `rgba(68, 208, 72, ${0.38 * fade})`);
    pool.addColorStop(0.7, `rgba(42, 146, 54, ${0.26 * fade})`);
    pool.addColorStop(1, 'rgba(30, 100, 38, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, 0, ef.radius, 0, Math.PI * 2);
    ctx.fill();

    // Swirling miasma lobes
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + time * 0.45 * (i % 2 === 0 ? 1 : -1);
      const dist = ef.radius * 0.42;
      const cx = Math.cos(a) * dist;
      const cy = Math.sin(a) * dist;
      const cr = ef.radius * 0.45;
      const lobe = ctx.createRadialGradient(cx, cy, 4, cx, cy, cr);
      lobe.addColorStop(0, `rgba(120, 245, 96, ${0.2 * fade})`);
      lobe.addColorStop(1, 'rgba(60, 180, 64, 0)');
      ctx.fillStyle = lobe;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Popping acid bubbles
    for (let i = 0; i < 9; i++) {
      const cycle = (time * 1.3 + i * 0.19 + (seed % 50) * 0.02) % 1;
      const a = seed + i * 1.9;
      const d = ef.radius * (0.18 + ((i * 29) % 68) * 0.01);
      const bx = Math.cos(a) * d;
      const by = Math.sin(a) * d - cycle * 12;
      const br = 2.5 + Math.sin(cycle * Math.PI) * 5;
      ctx.strokeStyle = `rgba(195, 255, 148, ${(1 - cycle) * 0.85 * fade})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawLevelUpEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    progress: number,
    time: number,
  ): void {
    ctx.save();
    ctx.translate(ef.x, ef.y);
    ctx.globalCompositeOperation = 'lighter';

    // Towering golden heaven pillar
    const pillarW = 54 * (0.65 + ratio * 0.55);
    const pillarH = 380;
    const beam = ctx.createLinearGradient(0, 10, 0, -pillarH);
    beam.addColorStop(0, `rgba(255, 224, 118, ${0.72 * ratio})`);
    beam.addColorStop(0.5, `rgba(255, 190, 68, ${0.38 * ratio})`);
    beam.addColorStop(1, 'rgba(255, 215, 120, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(-pillarW * 0.5, -pillarH, pillarW, pillarH + 10);

    // Inner bright core
    const core = ctx.createLinearGradient(0, 6, 0, -pillarH * 0.85);
    core.addColorStop(0, `rgba(255, 252, 224, ${0.95 * ratio})`);
    core.addColorStop(1, 'rgba(255, 240, 180, 0)');
    ctx.fillStyle = core;
    ctx.fillRect(-pillarW * 0.18, -pillarH * 0.85, pillarW * 0.36, pillarH * 0.85 + 6);

    // Expanding golden halo rings
    const ringR = 26 + progress * ef.radius;
    ctx.strokeStyle = `rgba(255, 222, 112, ${ratio * 0.9})`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, ringR, ringR * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Ascending golden sparkles
    for (let i = 0; i < 10; i++) {
      const a = time * 3.5 + i * 0.63;
      const rx = Math.cos(a) * (24 + (i % 3) * 12);
      const ry = -((time * 160 + i * 38) % 240);
      ctx.fillStyle = `rgba(255, 244, 178, ${ratio * 0.9})`;
      ctx.beginPath();
      ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawTeleportEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    progress: number,
    time: number,
  ): void {
    ctx.save();
    ctx.translate(ef.x, ef.y);
    ctx.globalCompositeOperation = 'lighter';

    const r = ef.radius * (0.65 + progress * 0.45);
    const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, r);
    grad.addColorStop(0, `rgba(195, 248, 255, ${0.65 * ratio})`);
    grad.addColorStop(0.55, `rgba(88, 196, 255, ${0.35 * ratio})`);
    grad.addColorStop(1, 'rgba(72, 140, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Spinning vortex spirals
    ctx.rotate(time * 5.2);
    ctx.strokeStyle = `rgba(150, 236, 255, ${0.88 * ratio})`;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(-time * 9.5);
    ctx.strokeStyle = `rgba(255, 218, 128, ${0.75 * ratio})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  private drawBossSlamEffect(
    ctx: CanvasRenderingContext2D,
    ef: GroundEffect,
    ratio: number,
    progress: number,
  ): void {
    ctx.save();
    ctx.translate(ef.x, ef.y);
    ctx.globalCompositeOperation = 'lighter';

    const r = Math.max(18, ef.radius * (0.28 + progress * 0.8));

    // Fiery seismic shockwave ring
    ctx.strokeStyle = `rgba(255, 86, 28, ${ratio * 0.92})`;
    ctx.lineWidth = 12 * ratio + 3;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 224, 134, ${ratio * 0.85})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

    // Radial jagged seismic ground cracks
    const cracks = 10;
    ctx.strokeStyle = `rgba(255, 140, 48, ${ratio * 0.9})`;
    ctx.lineWidth = 2.6;
    for (let i = 0; i < cracks; i++) {
      const a = (i / cracks) * Math.PI * 2 + 0.17;
      const len = ef.radius * (0.65 + (i % 3) * 0.14);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 12, Math.sin(a) * 12);
      ctx.lineTo(Math.cos(a + 0.1) * len * 0.52, Math.sin(a + 0.1) * len * 0.52);
      ctx.lineTo(Math.cos(a - 0.06) * len, Math.sin(a - 0.06) * len);
      ctx.stroke();
    }

    ctx.restore();
  }

  // =========================================================================
  // 5. GROUND LOOT & ICONIC DIABLO / MIR LOOT BEAMS
  // =========================================================================

  private drawGroundLoots(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    for (const loot of state.loots) {
      if (!this.inView(loot.x, loot.y, 260, left, top)) continue;
      this.drawSingleLoot(ctx, loot, state.time);
    }
  }

  private drawSingleLoot(
    ctx: CanvasRenderingContext2D,
    loot: GroundLoot,
    time: number,
  ): void {
    const hop = loot.age < 0.28 ? -Math.sin((loot.age / 0.28) * Math.PI) * 18 : 0;
    const x = loot.x;
    const y = loot.y + hop;

    ctx.save();

    if (loot.kind === 'gold') {
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(loot.x, loot.y + 5, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glinting stacked coins
      const coins: Array<[number, number]> = [
        [-4, 1],
        [4, 2],
        [0, -2],
        [-2, -5],
        [3, -4],
      ];
      for (const [cx, cy] of coins) {
        ctx.fillStyle = '#c88c1e';
        ctx.beginPath();
        ctx.ellipse(x + cx, y + cy + 1.5, 4.5, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffdf66';
        ctx.beginPath();
        ctx.ellipse(x + cx, y + cy, 4.5, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Metallic glint sparkle
      const glint = 0.4 + 0.6 * Math.abs(Math.sin(time * 4.5 + loot.x));
      ctx.fillStyle = `rgba(255, 252, 210, ${glint})`;
      ctx.beginPath();
      ctx.arc(x + 2, y - 5, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (loot.kind === 'hp_potion' || loot.kind === 'mp_potion') {
      const isHp = loot.kind === 'hp_potion';
      const liquid = isHp ? '#e83344' : '#3296ff';
      const glow = isHp ? 'rgba(255, 62, 78, 0.35)' : 'rgba(66, 166, 255, 0.35)';

      // Subtle glowing aura
      const aura = ctx.createRadialGradient(x, y, 2, x, y, 18);
      aura.addColorStop(0, glow);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(x, y, 18, 0, Math.PI * 2);
      ctx.fill();

      // Flask bulb
      ctx.fillStyle = liquid;
      ctx.beginPath();
      ctx.arc(x, y + 1, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e8eff8';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Flask neck & cork
      ctx.fillStyle = '#d2dce8';
      ctx.fillRect(x - 2.5, y - 9, 5, 4);
      ctx.fillStyle = '#a67442';
      ctx.fillRect(x - 2.2, y - 11.5, 4.4, 3);

      // Specular highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(x - 2.5, y - 1.5, 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
      return;
    }

    // Equipment drop!
    const item = loot.item;
    if (!item) {
      ctx.restore();
      return;
    }
    const meta = RARITY_META[item.rarity];
    const isSetItem = Boolean(item.setId);
    const seed = hashString(loot.id);
    const pulse = 0.82 + 0.18 * Math.sin(time * 4.2 + seed * 0.05);

    // 1. Tall vertical animated light beam
    const effectiveBeamH = isSetItem ? Math.max(meta.beamHeight, 195) : meta.beamHeight;
    if (effectiveBeamH > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      const isLeg = item.rarity === 'legendary';
      const isEpic = item.rarity === 'epic';
      const beamH =
        effectiveBeamH * (isLeg || isSetItem ? 0.96 + 0.08 * Math.sin(time * 5 + seed) : 1);
      const outerW = isSetItem
        ? 42
        : isLeg
          ? 34
          : isEpic
            ? 24
            : item.rarity === 'rare'
              ? 18
              : 13;
      const coreW = isSetItem ? 11 : isLeg ? 10 : isEpic ? 6 : 4;

      // Ground starburst glow pool
      const baseR = isSetItem ? 52 : isLeg ? 44 : isEpic ? 30 : 22;
      const groundGlow = ctx.createRadialGradient(loot.x, loot.y, 2, loot.x, loot.y, baseR);
      if (isSetItem) {
        groundGlow.addColorStop(0, '#c8ffe0');
        groundGlow.addColorStop(0.32, '#2be88a');
        groundGlow.addColorStop(0.68, 'rgba(255, 206, 72, 0.55)');
        groundGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        groundGlow.addColorStop(0, meta.color);
        groundGlow.addColorStop(0.45, meta.glow);
        groundGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.globalAlpha = (isSetItem || isLeg ? 0.88 : 0.6) * pulse;
      ctx.fillStyle = groundGlow;
      ctx.beginPath();
      ctx.ellipse(loot.x, loot.y, baseR, baseR * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();

      // Set Item Emerald-Gold Double Shimmer Outer Halo
      if (isSetItem) {
        const emGrad = ctx.createLinearGradient(loot.x, loot.y, loot.x, loot.y - beamH * 1.08);
        emGrad.addColorStop(0, 'rgba(43, 232, 138, 0.78)');
        emGrad.addColorStop(0.42, 'rgba(34, 210, 128, 0.42)');
        emGrad.addColorStop(0.75, 'rgba(255, 210, 82, 0.18)');
        emGrad.addColorStop(1, 'rgba(43, 232, 138, 0)');
        ctx.globalAlpha = 0.82 * pulse;
        ctx.fillStyle = emGrad;
        ctx.fillRect(loot.x - outerW * 0.62, loot.y - beamH * 1.08, outerW * 1.24, beamH * 1.08);

        // Shimmering secondary golden aura sheath inside emerald halo
        const goldWaveW = outerW * (0.52 + 0.12 * Math.sin(time * 6.4 + seed));
        const goldGrad = ctx.createLinearGradient(loot.x, loot.y, loot.x, loot.y - beamH * 0.96);
        goldGrad.addColorStop(0, 'rgba(255, 218, 92, 0.82)');
        goldGrad.addColorStop(0.45, 'rgba(255, 168, 48, 0.45)');
        goldGrad.addColorStop(1, 'rgba(255, 210, 82, 0)');
        ctx.globalAlpha = 0.72 * pulse;
        ctx.fillStyle = goldGrad;
        ctx.fillRect(loot.x - goldWaveW * 0.5, loot.y - beamH * 0.96, goldWaveW, beamH * 0.96);
      } else {
        // Soft outer light pillar
        const outerGrad = ctx.createLinearGradient(loot.x, loot.y, loot.x, loot.y - beamH);
        outerGrad.addColorStop(0, meta.color);
        outerGrad.addColorStop(0.35, meta.glow);
        outerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = (isLeg ? 0.68 : isEpic ? 0.54 : 0.42) * pulse;
        ctx.fillStyle = outerGrad;
        ctx.fillRect(loot.x - outerW * 0.5, loot.y - beamH, outerW, beamH);
      }

      // Bright crisp inner beam core
      const coreGrad = ctx.createLinearGradient(loot.x, loot.y, loot.x, loot.y - beamH * 0.92);
      coreGrad.addColorStop(0, isSetItem ? '#eafff2' : '#fff9e6');
      coreGrad.addColorStop(0.4, isSetItem ? '#46f59e' : meta.color);
      coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalAlpha = (isLeg || isSetItem ? 0.94 : 0.78) * pulse;
      ctx.fillStyle = coreGrad;
      ctx.fillRect(loot.x - coreW * 0.5, loot.y - beamH * 0.92, coreW, beamH * 0.92);

      // Legendary, Epic & Set Item dramatic flare + rising embers
      if (isLeg || isEpic || isSetItem) {
        // Horizontal diamond star flare at ground anchor
        const flareW = isSetItem ? 44 * pulse : isLeg ? 36 * pulse : 24 * pulse;
        ctx.strokeStyle = isSetItem ? '#9cffca' : '#fff5d1';
        ctx.globalAlpha = isLeg || isSetItem ? 0.92 : 0.65;
        ctx.lineWidth = isSetItem ? 3 : isLeg ? 2.6 : 1.8;
        ctx.beginPath();
        ctx.moveTo(loot.x - flareW, loot.y);
        ctx.lineTo(loot.x + flareW, loot.y);
        ctx.stroke();

        if (isSetItem) {
          // Second angled golden shimmer cross-flare for unmistakable Diablo Set majesty
          ctx.strokeStyle = '#ffd966';
          ctx.globalAlpha = 0.78;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(loot.x - flareW * 0.58, loot.y - 10);
          ctx.lineTo(loot.x + flareW * 0.58, loot.y + 10);
          ctx.moveTo(loot.x - flareW * 0.58, loot.y + 10);
          ctx.lineTo(loot.x + flareW * 0.58, loot.y - 10);
          ctx.stroke();
        }

        // Rising glowing ember motes along the pillar
        const emberCount = isSetItem ? 10 : isLeg ? 8 : 4;
        for (let i = 0; i < emberCount; i++) {
          const cycle = (time * (isLeg || isSetItem ? 1.15 : 0.85) + i / emberCount + seed * 0.01) % 1;
          const ex = loot.x + Math.sin(cycle * 9 + i * 2.1) * (isSetItem ? 18 : isLeg ? 14 : 9);
          const ey = loot.y - cycle * beamH * 0.9;
          ctx.fillStyle = isSetItem
            ? i % 2 === 0
              ? '#46f59e'
              : '#ffd966'
            : i % 2 === 0
              ? '#fff2be'
              : meta.color;
          ctx.globalAlpha = Math.sin(cycle * Math.PI) * 0.95;
          ctx.beginPath();
          ctx.arc(ex, ey, isLeg || isSetItem ? 2.5 : 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    // 2. Ground rarity ring & gleaming relic chest/box
    if (isSetItem) {
      ctx.strokeStyle = '#38f59b';
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.ellipse(loot.x, loot.y + 3, 18, 10.5, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffd24d';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(loot.x, loot.y + 3, 13, 7.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = item.rarity === 'legendary' ? 2.2 : 1.4;
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.ellipse(loot.x, loot.y + 3, 14, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Ornate mini chest / relic icon
    ctx.fillStyle = isSetItem ? '#14261c' : '#241c18';
    drawRoundedRectPath(ctx, x - 9, y - 7, 18, 13, 3);
    ctx.fill();
    ctx.strokeStyle = isSetItem ? '#38f59b' : meta.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Lid trim & glowing gem clasp
    ctx.fillStyle = isSetItem ? '#ffd24d' : meta.color;
    ctx.fillRect(x - 8, y - 2, 16, 2);
    ctx.fillStyle = isSetItem ? '#8affc4' : '#fff6d6';
    ctx.fillRect(x - 2, y - 3.5, 4, 4.5);

    ctx.restore();
  }

  // =========================================================================
  // 6. Y-SORTED 2.5D ENTITIES (OBSTACLES, NPCS, ENEMIES, SUMMONS, PLAYER)
  // =========================================================================

  private drawYSortedEntities(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    const queue = this.drawQueue;
    queue.length = 0;

    if (!state.rift.active) {
      for (const obs of state.obstacles) {
        if (this.inView(obs.x, obs.y, obs.radius + 95, left, top)) {
          queue.push({ sortY: obs.y, kind: 'obstacle', data: obs });
        }
      }

      for (const inter of state.interactables) {
        if (this.inView(inter.x, inter.y, inter.radius + 115, left, top)) {
          queue.push({ sortY: inter.y, kind: 'interactable', data: inter });
        }
      }

      for (const npc of state.npcs) {
        if (this.inView(npc.x, npc.y, 110, left, top)) {
          queue.push({ sortY: npc.y, kind: 'npc', data: npc });
        }
      }
    }

    for (const enemy of state.enemies) {
      if (this.inView(enemy.x, enemy.y, enemy.radius + 95, left, top)) {
        queue.push({ sortY: enemy.y, kind: 'enemy', data: enemy });
      }
    }

    for (const summon of state.summons) {
      if (this.inView(summon.x, summon.y, 70, left, top)) {
        queue.push({ sortY: summon.y, kind: 'summon', data: summon });
      }
    }

    if (this.inView(state.player.x, state.player.y, 140, left, top)) {
      queue.push({ sortY: state.player.y, kind: 'player', data: state.player });
    }

    queue.sort((a, b) => a.sortY - b.sortY);

    const hasClaimableQuest = state.quests.some((q) => q.completed && !q.claimed);

    for (const entry of queue) {
      switch (entry.kind) {
        case 'obstacle':
          this.drawObstacle(ctx, entry.data, state.time);
          break;
        case 'interactable':
          this.drawInteractable(ctx, entry.data, state.time);
          break;
        case 'npc':
          this.drawNpc(ctx, entry.data, state.time, hasClaimableQuest);
          break;
        case 'enemy':
          this.drawEnemy(ctx, entry.data, state.selectedTargetId === entry.data.id, state.time);
          break;
        case 'summon':
          this.drawSummon(ctx, entry.data, state.time);
          break;
        case 'player':
          this.drawPlayer(ctx, entry.data, state.time);
          break;
      }
    }
  }

  // --- Treasure Chests & Ancient Shrines (M2 Interactables) ---
  private drawInteractable(
    ctx: CanvasRenderingContext2D,
    inter: WorldInteractable,
    time: number,
  ): void {
    ctx.save();
    ctx.translate(inter.x, inter.y);
    const seed = hashString(inter.id);
    const pulse = 0.8 + 0.2 * Math.sin(time * 3.8 + seed * 0.07);

    if (inter.kind === 'chest') {
      // Ground drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.beginPath();
      ctx.ellipse(0, 7, 22, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      if (!inter.opened) {
        // Gleaming warm golden aura pulse underfoot
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const aura = ctx.createRadialGradient(0, 2, 4, 0, 2, 36 * pulse);
        aura.addColorStop(0, 'rgba(255, 222, 108, 0.55)');
        aura.addColorStop(0.55, 'rgba(245, 168, 42, 0.22)');
        aura.addColorStop(1, 'rgba(245, 168, 42, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.ellipse(0, 2, 36 * pulse, 23 * pulse, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Subtle golden selection ring
        ctx.strokeStyle = `rgba(255, 214, 96, ${0.72 * pulse})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(0, 6, 24, 13, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Ornate dark-iron & gold-banded treasure chest (closed)
        // Lower chest body
        ctx.fillStyle = '#3b2416';
        drawRoundedRectPath(ctx, -16, -10, 32, 17, 3);
        ctx.fill();
        ctx.strokeStyle = '#18100c';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Curved domed lid
        ctx.fillStyle = '#52321e';
        ctx.beginPath();
        ctx.moveTo(-17, -9);
        ctx.quadraticCurveTo(-17, -23, 0, -23);
        ctx.quadraticCurveTo(17, -23, 17, -9);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#d9a441';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Gold vertical reinforcement straps
        ctx.fillStyle = '#e8b954';
        ctx.fillRect(-11, -21, 3.5, 27);
        ctx.fillRect(7.5, -21, 3.5, 27);
        // Horizontal seam trim
        ctx.fillStyle = '#f5cb66';
        ctx.fillRect(-16.5, -10.5, 33, 2.5);

        // Glowing golden lock clasp
        ctx.fillStyle = '#fff0a8';
        drawRoundedRectPath(ctx, -3.5, -12, 7, 8, 2);
        ctx.fill();
        ctx.strokeStyle = '#8c5a14';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Floating golden sparkle particles rising from chest
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 5; i++) {
          const cycle = (time * 0.95 + i * 0.21 + seed * 0.01) % 1;
          const sx = Math.sin(cycle * 7 + i * 1.8) * 16;
          const sy = -14 - cycle * 32;
          const sr = (1 - Math.abs(cycle - 0.45)) * 2.4;
          ctx.fillStyle = i % 2 === 0 ? '#fff5c2' : '#ffbf3b';
          ctx.globalAlpha = Math.sin(cycle * Math.PI) * 0.92;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.8, sr), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Crisp ground pill tag
        const label = '✦ 秘境宝箱';
        ctx.font = 'bold 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        const tw = ctx.measureText(label).width;
        const pw = tw + 14;
        const ph = 20;
        drawRoundedRectPath(ctx, -pw * 0.5, -48, pw, ph, 4);
        ctx.fillStyle = 'rgba(22, 16, 8, 0.88)';
        ctx.fill();
        ctx.strokeStyle = '#f2c14e';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffe07d';
        ctx.fillText(label, 0, -37.5);
      } else {
        // Opened chest: tilted open dark lid + empty interior + subtle respawn cooldown arc
        const cdProgress = clamp(
          1 - inter.respawnTimer / Math.max(1, inter.respawnDelay),
          0,
          1,
        );
        ctx.strokeStyle = 'rgba(130, 124, 110, 0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 6, 22, 12, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(232, 184, 82, 0.58)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(0, 6, 22, 12, 0, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * cdProgress);
        ctx.stroke();

        // Open back lid tilted behind
        ctx.fillStyle = '#241914';
        drawRoundedRectPath(ctx, -16, -24, 32, 12, 3);
        ctx.fill();
        ctx.strokeStyle = '#5e4c36';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // Dark empty interior recess
        ctx.fillStyle = '#100c0a';
        ctx.fillRect(-14, -12, 28, 7);

        // Lower chest base (dimmed)
        ctx.fillStyle = '#2b1e16';
        drawRoundedRectPath(ctx, -16, -8, 32, 15, 3);
        ctx.fill();
        ctx.strokeStyle = '#5c4b34';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.fillStyle = '#6e5a3a';
        ctx.fillRect(-11, -8, 3, 15);
        ctx.fillRect(8, -8, 3, 15);
      }

      ctx.restore();
      return;
    }

    // Ancient Shrine Obelisk
    const shrineMeta = inter.shrineKind ? SHRINE_META[inter.shrineKind] : SHRINE_META.fortune;
    const accent = shrineMeta.color;

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(4, 7, 25, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    if (!inter.opened) {
      // Rotating runic circle tinted by shrine color
      ctx.save();
      ctx.scale(1, 0.68);
      ctx.rotate(time * 0.95);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.78 * pulse;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 6, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Vibrant pulsing vertical beacon behind obelisk
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const beaconH = 128;
      const beam = ctx.createLinearGradient(0, 4, 0, -beaconH);
      beam.addColorStop(0, `${accent}78`);
      beam.addColorStop(0.55, `${accent}26`);
      beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(-15, -beaconH, 30, beaconH + 4);
      ctx.restore();
    } else {
      // Dormant monolith cooldown ring
      const cdProgress = clamp(
        1 - inter.respawnTimer / Math.max(1, inter.respawnDelay),
        0,
        1,
      );
      ctx.strokeStyle = 'rgba(110, 118, 134, 0.26)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 5, 25, 14, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `${accent}77`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 5, 25, 14, 0, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * cdProgress);
      ctx.stroke();
    }

    // Stepped stone plinth
    ctx.fillStyle = inter.opened ? '#22242c' : '#2d2f3c';
    ctx.beginPath();
    ctx.ellipse(0, 4, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = inter.opened ? '#14151b' : `${accent}88`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Carved obsidian tapering obelisk spire
    ctx.fillStyle = inter.opened ? '#1e2028' : '#262834';
    ctx.beginPath();
    ctx.moveTo(-12, 3);
    ctx.lineTo(-8, -40);
    ctx.lineTo(0, -49);
    ctx.lineTo(8, -40);
    ctx.lineTo(12, 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = inter.opened ? '#121318' : '#10121a';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Etched glowing rune grooves along obelisk face
    ctx.strokeStyle = inter.opened ? 'rgba(96, 102, 120, 0.3)' : accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -37);
    ctx.lineTo(0, -8);
    ctx.moveTo(-5, -28);
    ctx.lineTo(5, -23);
    ctx.moveTo(5, -28);
    ctx.lineTo(-5, -23);
    ctx.moveTo(-4, -15);
    ctx.lineTo(4, -15);
    ctx.stroke();

    // Floating glowing crystal above obelisk apex
    const crystalY = -61 + (inter.opened ? 5 : Math.sin(time * 3.4 + seed) * 4);
    if (!inter.opened) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(0, crystalY, 2, 0, crystalY, 22 * pulse);
      glow.addColorStop(0, '#ffffff');
      glow.addColorStop(0.35, accent);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, crystalY, 22 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(0, crystalY - 10);
      ctx.lineTo(7, crystalY);
      ctx.lineTo(0, crystalY + 10);
      ctx.lineTo(-7, crystalY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Crisp shrine pill label
      const label = `✦ ${inter.name || shrineMeta.name}`;
      ctx.font = 'bold 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const tw = ctx.measureText(label).width;
      const pw = tw + 16;
      const ph = 20;
      const ly = -94;
      drawRoundedRectPath(ctx, -pw * 0.5, ly, pw, ph, 4);
      ctx.fillStyle = 'rgba(10, 11, 18, 0.88)';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accent;
      ctx.fillText(label, 0, ly + 10.5);
    } else {
      // Dormant unlit stone crystal
      ctx.fillStyle = '#3b3e4a';
      ctx.beginPath();
      ctx.moveTo(0, crystalY - 7);
      ctx.lineTo(5, crystalY);
      ctx.lineTo(0, crystalY + 7);
      ctx.lineTo(-5, crystalY);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  // --- Obstacles (2.5D depth props) ---
  private drawObstacle(
    ctx: CanvasRenderingContext2D,
    obs: WorldObstacle,
    time: number,
  ): void {
    ctx.save();
    ctx.translate(obs.x, obs.y);
    const r = obs.radius;
    const seed = hashString(obs.id);

    switch (obs.kind) {
      case 'pillar': {
        // Cast shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
        ctx.beginPath();
        ctx.ellipse(8, 8, r * 1.15, r * 0.72, 0.25, 0, Math.PI * 2);
        ctx.fill();

        // Stone plinth
        ctx.fillStyle = '#2c2b32';
        ctx.beginPath();
        ctx.ellipse(0, 4, r, r * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#15151a';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Tall 2.5D column shaft
        const colH = r * 1.9 + 16;
        const grad = ctx.createLinearGradient(-r * 0.8, 0, r * 0.8, 0);
        grad.addColorStop(0, '#2a2a33');
        grad.addColorStop(0.35, '#52505d');
        grad.addColorStop(0.75, '#34333d');
        grad.addColorStop(1, '#1f1e26');
        ctx.fillStyle = grad;
        ctx.fillRect(-r * 0.75, -colH, r * 1.5, colH + 2);

        // Vertical fluting lines
        ctx.strokeStyle = 'rgba(12, 12, 18, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-r * 0.28, -colH + 4);
        ctx.lineTo(-r * 0.28, 2);
        ctx.moveTo(r * 0.28, -colH + 4);
        ctx.lineTo(r * 0.28, 2);
        ctx.stroke();

        // Cracked top capital
        ctx.fillStyle = '#474552';
        ctx.beginPath();
        ctx.ellipse(0, -colH, r * 0.88, r * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(205, 198, 224, 0.22)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        break;
      }

      case 'tree': {
        // Wide dark canopy shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.ellipse(10, 10, r * 1.45, r * 0.92, 0.15, 0, Math.PI * 2);
        ctx.fill();

        // Gnarled roots & dark bark trunk
        ctx.fillStyle = '#2d2118';
        ctx.beginPath();
        ctx.moveTo(-r * 0.42, 8);
        ctx.lineTo(-r * 0.28, -r * 1.2);
        ctx.lineTo(r * 0.28, -r * 1.2);
        ctx.lineTo(r * 0.45, 8);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#18110c';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Layered dark-fantasy crooked pine/oak canopy
        const sway = Math.sin(time * 1.3 + seed) * 2.2;
        const layers: Array<[number, number, number, string]> = [
          [sway * 0.3, -r * 1.05, r * 1.28, '#16261a'],
          [-r * 0.36 + sway * 0.5, -r * 1.35, r * 0.92, '#1f3624'],
          [r * 0.34 + sway * 0.5, -r * 1.3, r * 0.88, '#1b3020'],
          [sway * 0.8, -r * 1.72, r * 0.95, '#27422c'],
          [-r * 0.12 + sway, -r * 1.98, r * 0.62, '#345439'],
        ];
        for (const [lx, ly, lr, col] of layers) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(8, 16, 10, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        // Subtle moonlight highlight on upper crown
        ctx.fillStyle = 'rgba(130, 196, 146, 0.14)';
        ctx.beginPath();
        ctx.arc(-r * 0.22 + sway, -r * 2.02, r * 0.34, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'rock': {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
        ctx.beginPath();
        ctx.ellipse(5, 6, r * 1.12, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();

        const isLava = obs.zone === 'lavacavern';
        // Craggy basalt boulder
        ctx.fillStyle = isLava ? '#2d1e1e' : '#33363f';
        ctx.beginPath();
        ctx.moveTo(-r, 2);
        ctx.lineTo(-r * 0.78, -r * 0.72);
        ctx.lineTo(-r * 0.12, -r * 1.02);
        ctx.lineTo(r * 0.66, -r * 0.78);
        ctx.lineTo(r * 1.02, -r * 0.08);
        ctx.lineTo(r * 0.74, r * 0.56);
        ctx.lineTo(-r * 0.62, r * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#141418';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Top faceted bevel highlight
        ctx.fillStyle = isLava ? 'rgba(255, 118, 60, 0.16)' : 'rgba(182, 192, 218, 0.16)';
        ctx.beginPath();
        ctx.moveTo(-r * 0.72, -r * 0.66);
        ctx.lineTo(-r * 0.12, -r * 0.96);
        ctx.lineTo(r * 0.56, -r * 0.7);
        ctx.lineTo(0, -r * 0.22);
        ctx.closePath();
        ctx.fill();
        break;
      }

      case 'ruin': {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
        ctx.beginPath();
        ctx.ellipse(6, 7, r * 1.18, r * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();

        // Weathered gravestone / broken gothic masonry wall
        const h = r * 1.45 + 10;
        ctx.fillStyle = '#383a46';
        ctx.beginPath();
        ctx.moveTo(-r * 0.85, 6);
        ctx.lineTo(-r * 0.8, -h * 0.78);
        ctx.lineTo(-r * 0.25, -h);
        ctx.lineTo(r * 0.35, -h * 0.86);
        ctx.lineTo(r * 0.82, -h * 0.52);
        ctx.lineTo(r * 0.85, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#181920';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Etched gothic cross / crack
        ctx.strokeStyle = 'rgba(175, 184, 220, 0.22)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.72);
        ctx.lineTo(0, -h * 0.2);
        ctx.moveTo(-r * 0.32, -h * 0.52);
        ctx.lineTo(r * 0.32, -h * 0.52);
        ctx.stroke();
        break;
      }

      case 'torch': {
        // Iron brazier post shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.ellipse(4, 5, 12, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        // Iron pedestal & shaft
        ctx.fillStyle = '#2c2726';
        ctx.fillRect(-3.5, -34, 7, 36);
        ctx.strokeStyle = '#121010';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(-3.5, -34, 7, 36);

        // Iron ember basket
        ctx.fillStyle = '#3a302c';
        ctx.beginPath();
        ctx.moveTo(-11, -38);
        ctx.lineTo(11, -38);
        ctx.lineTo(7, -28);
        ctx.lineTo(-7, -28);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#171210';
        ctx.stroke();

        // Animated flickering multi-tongue flame
        const fl = Math.sin(time * 13 + seed) * 3.2;
        const flH = 18 + Math.sin(time * 19 + seed * 1.4) * 4;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        ctx.fillStyle = 'rgba(255, 76, 18, 0.85)';
        ctx.beginPath();
        ctx.moveTo(-8, -37);
        ctx.quadraticCurveTo(-5, -37 - flH * 0.7, fl, -37 - flH);
        ctx.quadraticCurveTo(6, -37 - flH * 0.65, 8, -37);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 198, 68, 0.92)';
        ctx.beginPath();
        ctx.moveTo(-5, -37);
        ctx.quadraticCurveTo(-2, -37 - flH * 0.5, fl * 0.6, -37 - flH * 0.72);
        ctx.quadraticCurveTo(3, -37 - flH * 0.45, 5, -37);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#fff9d6';
        ctx.beginPath();
        ctx.arc(fl * 0.2, -41, 3.4, 0, Math.PI * 2);
        ctx.fill();

        // Rising spark mote
        const spT = (time * 1.6 + seed * 0.03) % 1;
        ctx.fillStyle = `rgba(255, 214, 110, ${1 - spT})`;
        ctx.beginPath();
        ctx.arc(Math.sin(spT * 8 + seed) * 6, -44 - spT * 26, 1.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
        break;
      }

      case 'lava_vent': {
        // Obsidian volcanic crater rim
        ctx.fillStyle = '#241515';
        ctx.beginPath();
        ctx.ellipse(0, 2, r * 1.15, r * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#120909';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Bubbling incandescent magma core
        const pulse = 0.85 + 0.15 * Math.sin(time * 5.2 + seed);
        const magma = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.85);
        magma.addColorStop(0, '#fff09c');
        magma.addColorStop(0.45, '#ff771c');
        magma.addColorStop(0.85, '#b8220c');
        magma.addColorStop(1, '#3b0c08');
        ctx.fillStyle = magma;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 0.82 * pulse, r * 0.56 * pulse, 0, 0, Math.PI * 2);
        ctx.fill();

        // Rising ember sparks
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const t = (time * 1.1 + i * 0.33 + seed * 0.01) % 1;
          const ex = Math.sin(t * 7 + i * 2) * (r * 0.45);
          const ey = -t * 34;
          ctx.fillStyle = `rgba(255, 192, 76, ${1 - t})`;
          ctx.beginPath();
          ctx.arc(ex, ey, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        break;
      }
    }

    ctx.restore();
  }

  // --- NPCs (Blacksmith, Merchant, Bounty Master) ---
  private drawNpc(
    ctx: CanvasRenderingContext2D,
    npc: NpcEntity,
    time: number,
    hasClaimableQuest: boolean,
  ): void {
    ctx.save();
    ctx.translate(npc.x, npc.y);
    const bob = Math.sin(time * 2.4 + npc.x * 0.02) * 1.6;

    // Ground golden interaction aura
    const aura = ctx.createRadialGradient(0, 4, 4, 0, 4, 34);
    aura.addColorStop(0, `${npc.color}44`);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 4, 34, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `${npc.color}88`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 5, 22, 12, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 16, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    if (npc.role === 'blacksmith') {
      // Glowing anvil beside him
      const anvilGlow = 0.65 + 0.35 * Math.sin(time * 5.2);
      ctx.fillStyle = `rgba(255, 118, 32, ${0.28 * anvilGlow})`;
      ctx.beginPath();
      ctx.arc(-22, 2, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#3b3c46';
      ctx.beginPath();
      ctx.moveTo(-32, 0);
      ctx.lineTo(-14, -2);
      ctx.lineTo(-17, 7);
      ctx.lineTo(-29, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff9a38';
      ctx.fillRect(-26, -3, 8, 2.5);

      // Broad leather apron & muscular torso
      ctx.fillStyle = '#5c3824';
      drawRoundedRectPath(ctx, -13, -24 + bob, 26, 26, 6);
      ctx.fill();
      ctx.strokeStyle = '#1c120d';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Head & beard
      ctx.fillStyle = '#d9a47c';
      ctx.beginPath();
      ctx.arc(0, -30 + bob, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a2418';
      ctx.beginPath();
      ctx.arc(0, -26 + bob, 8.2, 0.15, Math.PI - 0.15);
      ctx.fill();

      // Smithing hammer raised rhythmically
      const swing = Math.sin(time * 3.8) * 0.35;
      ctx.save();
      ctx.translate(14, -18 + bob);
      ctx.rotate(-0.4 + swing);
      ctx.fillStyle = '#7c5334';
      ctx.fillRect(-2, -16, 4, 20);
      ctx.fillStyle = '#8b92a3';
      ctx.fillRect(-7, -20, 14, 7);
      ctx.restore();
    } else if (npc.role === 'merchant') {
      // Azure alchemist cloak & hood
      ctx.fillStyle = '#1f4e73';
      ctx.beginPath();
      ctx.moveTo(-14, 4);
      ctx.lineTo(-10, -25 + bob);
      ctx.lineTo(10, -25 + bob);
      ctx.lineTo(14, 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#6ecfff';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Hooded head
      ctx.fillStyle = '#183b59';
      ctx.beginPath();
      ctx.arc(0, -30 + bob, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e5be9e';
      ctx.beginPath();
      ctx.arc(0, -29 + bob, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Floating arcane lantern
      const ly = -24 + Math.sin(time * 3.6) * 3.5;
      const lanGrad = ctx.createRadialGradient(20, ly, 2, 20, ly, 20);
      lanGrad.addColorStop(0, 'rgba(130, 232, 255, 0.85)');
      lanGrad.addColorStop(1, 'rgba(78, 184, 232, 0)');
      ctx.fillStyle = lanGrad;
      ctx.beginPath();
      ctx.arc(20, ly, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ccf5ff';
      ctx.beginPath();
      ctx.arc(20, ly, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (npc.role === 'rift') {
      // Sanctuary Nephalem Rift Obelisk: swirling purple-gold portal vortex + floating dark-crystal monolith
      const pulse = 0.82 + 0.18 * Math.sin(time * 3.6);
      const floatY = Math.sin(time * 2.6) * 4.5;

      // Swirling purple-gold rift vortex rings on ground
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const portalGlow = ctx.createRadialGradient(0, 4, 4, 0, 4, 42 * pulse);
      portalGlow.addColorStop(0, 'rgba(218, 154, 255, 0.72)');
      portalGlow.addColorStop(0.5, 'rgba(154, 72, 245, 0.36)');
      portalGlow.addColorStop(0.85, 'rgba(255, 202, 78, 0.16)');
      portalGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = portalGlow;
      ctx.beginPath();
      ctx.ellipse(0, 4, 42 * pulse, 26 * pulse, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(0, 4);
      ctx.scale(1, 0.64);
      ctx.rotate(time * 1.45);
      ctx.strokeStyle = '#c47dff';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([12, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(-time * 3.1);
      ctx.strokeStyle = '#ffd466';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([8, 9]);
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Subtle rising rift portal beam behind obelisk
      const beam = ctx.createLinearGradient(0, 4, 0, -96);
      beam.addColorStop(0, 'rgba(180, 107, 255, 0.45)');
      beam.addColorStop(0.55, 'rgba(255, 204, 88, 0.18)');
      beam.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = beam;
      ctx.fillRect(-16, -96, 32, 100);
      ctx.restore();

      // Cracked ancient stone dais base
      ctx.fillStyle = '#241f30';
      ctx.beginPath();
      ctx.ellipse(0, 5, 20, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#9f68e8';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Floating faceted dark-crystal portal obelisk
      ctx.save();
      ctx.translate(0, floatY);

      ctx.fillStyle = '#1b1429';
      ctx.beginPath();
      ctx.moveTo(0, -56);
      ctx.lineTo(13, -34);
      ctx.lineTo(9, -6);
      ctx.lineTo(0, 0);
      ctx.lineTo(-9, -6);
      ctx.lineTo(-13, -34);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#b46bff';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Right crystal facet highlight
      ctx.fillStyle = 'rgba(196, 134, 255, 0.22)';
      ctx.beginPath();
      ctx.moveTo(0, -56);
      ctx.lineTo(13, -34);
      ctx.lineTo(9, -6);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();

      // Glowing vertical purple-gold rift core fissure inside monolith
      ctx.strokeStyle = '#ffe082';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -45);
      ctx.lineTo(-2.5, -28);
      ctx.lineTo(2.5, -18);
      ctx.lineTo(0, -8);
      ctx.stroke();

      // Flanking orbiting dark-crystal shards
      for (let side = -1; side <= 1; side += 2) {
        const sx = side * (22 + Math.sin(time * 2.8 + side) * 2.5);
        const sy = -28 + Math.cos(time * 3.1 + side) * 5;
        ctx.fillStyle = '#2d1e48';
        ctx.beginPath();
        ctx.moveTo(sx, sy - 9);
        ctx.lineTo(sx + 4.5, sy);
        ctx.lineTo(sx, sy + 9);
        ctx.lineTo(sx - 4.5, sy);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = side < 0 ? '#d89eff' : '#ffd866';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Radiant apex rift eye flare
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const eyeGrad = ctx.createRadialGradient(0, -61, 1, 0, -61, 15 * pulse);
      eyeGrad.addColorStop(0, '#fff7d6');
      eyeGrad.addColorStop(0.45, '#c270ff');
      eyeGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = eyeGrad;
      ctx.beginPath();
      ctx.arc(0, -61, 15 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    } else {
      // Bounty Master: gilded crimson-gold cloak & banner scroll
      ctx.fillStyle = '#6c1f24';
      ctx.beginPath();
      ctx.moveTo(-15, 4);
      ctx.lineTo(-11, -26 + bob);
      ctx.lineTo(11, -26 + bob);
      ctx.lineTo(15, 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#e6c85c';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Head & golden circlet
      ctx.fillStyle = '#e2b896';
      ctx.beginPath();
      ctx.arc(0, -31 + bob, 9.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffd866';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, -34 + bob, 8.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();

      // War banner staff
      ctx.fillStyle = '#8b683b';
      ctx.fillRect(16, -48, 3, 52);
      ctx.fillStyle = '#c83432';
      ctx.beginPath();
      ctx.moveTo(19, -46);
      ctx.lineTo(35, -42);
      ctx.lineTo(32, -24);
      ctx.lineTo(19, -28);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f2d06b';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Pulsing golden quest marker when claimable
      if (hasClaimableQuest) {
        const qy = -66 + Math.sin(time * 5.5) * 4;
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffe052';
        ctx.strokeStyle = '#1c1205';
        ctx.lineWidth = 4;
        ctx.strokeText('!', 0, qy);
        ctx.fillText('!', 0, qy);
      }
    }

    // Floating overhead role tag & name
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = 'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    const nameW = ctx.measureText(npc.name).width;
    ctx.font = '10px "PingFang SC", "Microsoft YaHei", sans-serif';
    const titleW = ctx.measureText(npc.title).width;
    const boxW = Math.max(nameW, titleW) + 18;
    const boxH = 31;
    const boxY = npc.role === 'rift' ? -104 : -74;

    drawRoundedRectPath(ctx, -boxW * 0.5, boxY, boxW, boxH, 5);
    ctx.fillStyle = 'rgba(10, 11, 16, 0.84)';
    ctx.fill();
    ctx.strokeStyle = npc.color;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = 'bold 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#fff0c4';
    ctx.fillText(npc.name, 0, boxY + 10);

    ctx.font = '10px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = npc.color;
    ctx.fillText(npc.title, 0, boxY + 23);

    ctx.restore();
  }

  // --- Player Hero (Warrior / Mage / Ranger) ---
  private drawPlayer(ctx: CanvasRenderingContext2D, player: PlayerState, time: number): void {
    const cls = HERO_CLASSES[player.classId];
    const moving = Math.hypot(player.vx, player.vy) > 12;
    const bob = moving ? Math.sin(time * 13) * 2.5 : Math.sin(time * 3.1) * 1.1;
    const facing = player.facing;
    const flipX = Math.cos(facing) < -0.15 ? -1 : 1;

    ctx.save();
    ctx.translate(player.x, player.y);

    // 1. Subtle class aura underfoot
    const aura = ctx.createRadialGradient(0, 4, 4, 0, 4, 34);
    aura.addColorStop(0, `${cls.accentColor}55`);
    aura.addColorStop(0.6, `${cls.accentColor}1c`);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 4, 34, 21, 0, 0, Math.PI * 2);
    ctx.fill();

    // Active Shrine Buff orbiting runic/energy ring underfoot
    if (player.activeBuffs.length > 0) {
      const primaryBuff = player.activeBuffs[0];
      const buffColor = primaryBuff.color;
      const buffPulse = 0.8 + 0.2 * Math.sin(time * 5.2);
      const remainRatio = clamp(primaryBuff.timer / Math.max(0.001, primaryBuff.maxTimer), 0, 1);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Soft pulsing energy wash
      const buffGlow = ctx.createRadialGradient(0, 4, 8, 0, 4, 42);
      buffGlow.addColorStop(0, `${buffColor}42`);
      buffGlow.addColorStop(0.65, `${buffColor}18`);
      buffGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = buffGlow;
      ctx.beginPath();
      ctx.ellipse(0, 4, 42, 26, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rotating runic ring
      ctx.save();
      ctx.translate(0, 4);
      ctx.scale(1, 0.64);
      ctx.rotate(time * 1.9);
      ctx.strokeStyle = buffColor;
      ctx.globalAlpha = 0.78 * buffPulse;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([10, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Remaining duration outer arc
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(
        0,
        4,
        36,
        23,
        0,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * remainRatio,
      );
      ctx.stroke();

      // Orbiting energy motes (supports multiple stacked shrine buffs visibly!)
      const orbCount = Math.max(3, player.activeBuffs.length * 2);
      for (let i = 0; i < orbCount; i++) {
        const b = player.activeBuffs[i % player.activeBuffs.length];
        const a = time * 2.8 + (i * Math.PI * 2) / orbCount;
        const ox = Math.cos(a) * 33;
        const oy = 4 + Math.sin(a) * 20;
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // Directional facing chevron arc on ground
    ctx.strokeStyle = `${cls.accentColor}cc`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 4, 24, 15, 0, facing - 0.55, facing + 0.55);
    ctx.stroke();

    // Whirlwind spinning steel/flame vortex!
    if (player.whirlwindTimer > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.rotate(time * 16);
      for (let i = 0; i < 3; i++) {
        const a0 = (i * Math.PI * 2) / 3;
        ctx.strokeStyle = i === 0 ? '#fff2be' : '#ff9a38';
        ctx.lineWidth = i === 0 ? 5 : 10;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.arc(0, -10, 68 + i * 14, a0, a0 + 1.45);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255, 224, 140, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -10, 118, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.54)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 17, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Invulnerability spectral shimmer
    if (player.invulnTimer > 0) {
      ctx.strokeStyle = 'rgba(196, 158, 255, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -14, 28, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Flowing dark-fantasy cape fluttering behind
    const capeFlutter = Math.sin(time * (moving ? 14 : 4)) * 4;
    ctx.fillStyle =
      player.classId === 'warrior'
        ? '#7d1b1b'
        : player.classId === 'mage'
          ? '#1e2e66'
          : '#184a36';
    ctx.beginPath();
    ctx.moveTo(-8 * flipX, -22 + bob);
    ctx.lineTo(-19 * flipX + capeFlutter * 0.4, 3);
    ctx.lineTo(-4 * flipX + capeFlutter, 7);
    ctx.lineTo(6 * flipX, -18 + bob);
    ctx.closePath();
    ctx.fill();

    // Class-distinct armored silhouette + weapon
    const atkRatio = clamp(player.attackAnim / 0.25, 0, 1);
    const weaponEnhance = player.equipment.weapon?.enhanceLevel ?? 0;

    // +10 Celestial Golden-Crimson Divine Halo pulsing around Hero's shoulders (Legend of Mir iconic!)
    if (weaponEnhance >= 10) {
      const divPulse = 0.84 + 0.16 * Math.sin(time * 6.2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const haloGrad = ctx.createRadialGradient(0, -18 + bob, 6, 0, -18 + bob, 38 * divPulse);
      haloGrad.addColorStop(0, 'rgba(255, 240, 178, 0.42)');
      haloGrad.addColorStop(0.45, 'rgba(255, 114, 34, 0.28)');
      haloGrad.addColorStop(0.8, 'rgba(220, 32, 28, 0.14)');
      haloGrad.addColorStop(1, 'rgba(220, 28, 24, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(0, -18 + bob, 38 * divPulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 214, 96, ${0.72 * divPulse})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, -18 + bob, 26, 0, Math.PI * 2);
      ctx.stroke();

      // Orbiting celestial divine embers around shoulders
      for (let i = 0; i < 4; i++) {
        const a = time * 3.4 + (i * Math.PI) / 2;
        ctx.fillStyle = i % 2 === 0 ? '#ffe788' : '#ff5626';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 26, -18 + bob + Math.sin(a) * 18, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (player.classId === 'warrior') {
      // Heavy breastplate & crimson-trimmed pauldrons
      ctx.fillStyle = '#484d5c';
      drawRoundedRectPath(ctx, -12, -25 + bob, 24, 25, 6);
      ctx.fill();
      ctx.strokeStyle = '#181a22';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Broad spiked pauldrons
      ctx.fillStyle = '#6b2323';
      ctx.beginPath();
      ctx.arc(-12, -20 + bob, 7.5, 0, Math.PI * 2);
      ctx.arc(12, -20 + bob, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d49d4c';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Horned iron helm
      ctx.fillStyle = '#606678';
      ctx.beginPath();
      ctx.arc(0, -32 + bob, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9842';
      ctx.fillRect(-4.5, -33 + bob, 9, 2.6);
      // Helm horns
      ctx.strokeStyle = '#d8d2c0';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-7, -36 + bob);
      ctx.lineTo(-13, -44 + bob);
      ctx.moveTo(7, -36 + bob);
      ctx.lineTo(13, -44 + bob);
      ctx.stroke();

      // Glowing Greatsword swinging along facing angle
      ctx.save();
      ctx.translate(0, -14 + bob);
      const swingAngle = facing + (atkRatio > 0 ? (0.5 - atkRatio) * 2.4 : -0.65 * flipX);

      // Subtle weapon slash motion smear during attack swing
      if (atkRatio > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const smearColor =
          weaponEnhance >= 10
            ? 'rgba(255, 198, 72, 0.55)'
            : weaponEnhance >= 7
              ? 'rgba(196, 120, 255, 0.5)'
              : weaponEnhance >= 4
                ? 'rgba(84, 192, 255, 0.5)'
                : 'rgba(255, 210, 140, 0.45)';
        ctx.strokeStyle = smearColor;
        ctx.lineWidth = 14 * atkRatio;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 34, swingAngle - 0.95, swingAngle + 0.08);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 250, 224, 0.72)';
        ctx.lineWidth = 3.5 * atkRatio;
        ctx.beginPath();
        ctx.arc(0, 0, 40, swingAngle - 0.72, swingAngle + 0.05);
        ctx.stroke();
        ctx.restore();
      }

      ctx.rotate(swingAngle);
      // Crossguard
      ctx.fillStyle = '#d8a64a';
      ctx.fillRect(10, -7, 4, 14);
      // Glowing blade
      const bladeGrad = ctx.createLinearGradient(14, 0, 44, 0);
      bladeGrad.addColorStop(0, '#cfd8e6');
      bladeGrad.addColorStop(0.6, '#ff9844');
      bladeGrad.addColorStop(1, '#fff3c4');
      ctx.fillStyle = bladeGrad;
      ctx.beginPath();
      ctx.moveTo(14, -3.6);
      ctx.lineTo(40, -2.2);
      ctx.lineTo(46, 0);
      ctx.lineTo(40, 2.2);
      ctx.lineTo(14, 3.6);
      ctx.closePath();
      ctx.fill();

      // Legend of Mir weapon enhancement aura along sword blade
      if (weaponEnhance >= 1) {
        this.drawWeaponEnhanceAura(ctx, weaponEnhance, 16, 46, 13, time);
      }
      ctx.restore();
    } else if (player.classId === 'mage') {
      // Ornate arcane mantle & gilded robe
      ctx.fillStyle = '#25356e';
      ctx.beginPath();
      ctx.moveTo(-13, 4);
      ctx.lineTo(-10, -25 + bob);
      ctx.lineTo(10, -25 + bob);
      ctx.lineTo(13, 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#6eb8ff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Golden chest rune
      ctx.fillStyle = '#ffd46b';
      ctx.beginPath();
      ctx.moveTo(0, -20 + bob);
      ctx.lineTo(4, -13 + bob);
      ctx.lineTo(0, -6 + bob);
      ctx.lineTo(-4, -13 + bob);
      ctx.closePath();
      ctx.fill();

      // Pointed arcane cowl/hat
      ctx.fillStyle = '#1c2854';
      ctx.beginPath();
      ctx.arc(0, -31 + bob, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-9, -34 + bob);
      ctx.lineTo(0, -49 + bob);
      ctx.lineTo(9, -34 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8ef0ff';
      ctx.fillRect(-4, -32 + bob, 3, 2.2);
      ctx.fillRect(1.5, -32 + bob, 3, 2.2);

      // Crystal arcane staff thrusting on cast
      ctx.save();
      ctx.translate(0, -14 + bob);
      ctx.rotate(facing);
      const thrust = atkRatio * 10;
      ctx.fillStyle = '#6c4930';
      ctx.fillRect(6 + thrust, -2, 26, 4);
      // Glowing crystal orb
      const orbGlow = ctx.createRadialGradient(34 + thrust, 0, 1, 34 + thrust, 0, 12);
      orbGlow.addColorStop(0, '#ffffff');
      orbGlow.addColorStop(0.45, '#5cc8ff');
      orbGlow.addColorStop(1, 'rgba(77, 168, 255, 0)');
      ctx.fillStyle = orbGlow;
      ctx.beginPath();
      ctx.arc(34 + thrust, 0, 12, 0, Math.PI * 2);
      ctx.fill();

      // Cast motion flare burst
      if (atkRatio > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(130, 224, 255, ${0.72 * atkRatio})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(34 + thrust, 0, 10 + (1 - atkRatio) * 14, -1.1, 1.1);
        ctx.stroke();
        ctx.restore();
      }

      // Legend of Mir weapon enhancement aura on staff tip
      if (weaponEnhance >= 1) {
        this.drawWeaponEnhanceAura(ctx, weaponEnhance, 24 + thrust, 42 + thrust, 15, time);
      }
      ctx.restore();
    } else {
      // Ranger: sleek dark-emerald leather brigandine & shadow hood
      ctx.fillStyle = '#254235';
      drawRoundedRectPath(ctx, -10, -24 + bob, 20, 24, 5);
      ctx.fill();
      ctx.strokeStyle = '#52e69c';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Hooded head with glowing hunter eyes
      ctx.fillStyle = '#1b3026';
      ctx.beginPath();
      ctx.arc(0, -31 + bob, 9.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7effbe';
      ctx.fillRect(-4, -32 + bob, 2.8, 2);
      ctx.fillRect(1.6, -32 + bob, 2.8, 2);

      // Recurve shadow longbow + glowing nocked arrow
      ctx.save();
      ctx.translate(0, -14 + bob);
      ctx.rotate(facing);
      ctx.strokeStyle = '#9c6e3c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(8, 0, 16, -1.1, 1.1);
      ctx.stroke();

      // Bowstring
      const pull = atkRatio * 7;
      ctx.strokeStyle = 'rgba(218, 255, 236, 0.78)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(8 + Math.cos(-1.1) * 16, Math.sin(-1.1) * 16);
      ctx.lineTo(10 - pull, 0);
      ctx.lineTo(8 + Math.cos(1.1) * 16, Math.sin(1.1) * 16);
      ctx.stroke();

      // Glowing energy arrow
      ctx.strokeStyle = '#6dffb5';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(10 - pull, 0);
      ctx.lineTo(31 - pull * 0.4, 0);
      ctx.stroke();

      // Bow release motion wind streak
      if (atkRatio > 0.05) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(116, 255, 186, ${0.75 * atkRatio})`;
        ctx.lineWidth = 3 * atkRatio;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.lineTo(46, 0);
        ctx.stroke();
        ctx.restore();
      }

      // Legend of Mir weapon enhancement aura along bow & arrow
      if (weaponEnhance >= 1) {
        this.drawWeaponEnhanceAura(ctx, weaponEnhance, 16, 36, 13, time);
      }
      ctx.restore();
    }

    // Hit flash overlay
    if (player.hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 92, 92, ${Math.min(0.75, player.hitFlash * 4)})`;
      ctx.beginPath();
      ctx.arc(0, -16 + bob, 20, 0, Math.PI * 2);
      ctx.fill();
    }

    // Compact HP bar above hero when injured
    const showHpBar = player.hp < player.stats.maxHp;
    if (showHpBar) {
      const bw = 46;
      const bh = 5;
      const by = -55;
      const hpRatio = clamp(player.hp / Math.max(1, player.stats.maxHp), 0, 1);
      ctx.fillStyle = 'rgba(8, 8, 12, 0.82)';
      ctx.fillRect(-bw * 0.5 - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#e03c42';
      ctx.fillRect(-bw * 0.5, by, bw * hpRatio, bh);
    }

    // Overhead Hero Honor Title Banner (Legend of Mir / Diablo prestige badge)
    if (player.activeTitle) {
      const titleDef = TITLE_DEFINITIONS.find((t) => t.id === player.activeTitle);
      if (titleDef) {
        const titleFloat = Math.sin(time * 2.4) * 1.4;
        const titleY = (showHpBar ? -71 : -63) + titleFloat;
        const pulse = 0.82 + 0.18 * Math.sin(time * 3.6);
        const titleText = `《${titleDef.name}》`;

        ctx.save();
        ctx.font = 'bold 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        const tw = ctx.measureText(titleText).width;
        const pillW = tw + 22;
        const pillH = 19;

        // Subtle colored prestige glow behind banner
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const glowGrad = ctx.createRadialGradient(0, titleY, 2, 0, titleY, pillW * 0.62);
        glowGrad.addColorStop(0, `${titleDef.color}48`);
        glowGrad.addColorStop(0.6, `${titleDef.color}16`);
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = pulse;
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.ellipse(0, titleY, pillW * 0.64, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Dark translucent honor ribbon pill
        drawRoundedRectPath(ctx, -pillW * 0.5, titleY - pillH * 0.5, pillW, pillH, 9);
        ctx.fillStyle = 'rgba(9, 8, 16, 0.78)';
        ctx.fill();
        ctx.strokeStyle = `${titleDef.color}bb`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Flanking ornamental metallic diamond accents
        ctx.fillStyle = titleDef.color;
        for (const side of [-1, 1]) {
          const dx = side * (pillW * 0.5 + 1);
          ctx.beginPath();
          ctx.moveTo(dx, titleY - 3.2);
          ctx.lineTo(dx + side * 3.5, titleY);
          ctx.lineTo(dx, titleY + 3.2);
          ctx.lineTo(dx - side * 2.2, titleY);
          ctx.closePath();
          ctx.fill();
        }

        // Crisp dark-outlined glowing honor title text
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(5, 4, 10, 0.96)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(titleText, 0, titleY + 0.5);

        ctx.fillStyle = titleDef.color;
        ctx.fillText(titleText, 0, titleY + 0.5);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  // --- Legend of Mir Weapon Enhancement Glow (+1..+3 / +4..+6 / +7..+9 / +10) ---
  private drawWeaponEnhanceAura(
    ctx: CanvasRenderingContext2D,
    enhanceLevel: number,
    x0: number,
    x1: number,
    radius: number,
    time: number,
  ): void {
    const midX = (x0 + x1) * 0.5;
    const pulse = 0.82 + 0.18 * Math.sin(time * 7.5);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    if (enhanceLevel <= 3) {
      // +1..+3: Subtle silver-white edge glint
      const glintT = (time * 1.8) % 1;
      const gx = x0 + (x1 - x0) * glintT;
      ctx.strokeStyle = 'rgba(235, 245, 255, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x1, 0);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(gx, 0, 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (enhanceLevel <= 6) {
      // +4..+6: Radiant sapphire / azure flame aura trailing along blade/tip
      const grad = ctx.createRadialGradient(midX, 0, 2, midX, 0, radius * 1.45);
      grad.addColorStop(0, `rgba(180, 240, 255, ${0.72 * pulse})`);
      grad.addColorStop(0.5, `rgba(54, 162, 255, ${0.48 * pulse})`);
      grad.addColorStop(1, 'rgba(32, 110, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(midX, 0, (x1 - x0) * 0.65, radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      // Flickering azure flame edge
      ctx.strokeStyle = `rgba(116, 218, 255, ${0.88 * pulse})`;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.quadraticCurveTo(midX, Math.sin(time * 14) * 4.5, x1 + 2, 0);
      ctx.stroke();

      ctx.fillStyle = '#e8fbff';
      ctx.beginPath();
      ctx.arc(x1, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (enhanceLevel <= 9) {
      // +7..+9: Crackling violet-gold lightning aura + orbiting spark motes
      const grad = ctx.createRadialGradient(midX, 0, 2, midX, 0, radius * 1.65);
      grad.addColorStop(0, `rgba(255, 232, 148, ${0.78 * pulse})`);
      grad.addColorStop(0.45, `rgba(186, 102, 255, ${0.56 * pulse})`);
      grad.addColorStop(1, 'rgba(130, 52, 220, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(midX, 0, (x1 - x0) * 0.72, radius * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();

      // Jagged crackling miniature lightning arc along weapon
      ctx.strokeStyle = '#f3d4ff';
      ctx.lineWidth = 2;
      const segs = 4;
      ctx.beginPath();
      for (let i = 0; i <= segs; i++) {
        const f = i / segs;
        const lx = x0 + (x1 - x0) * f;
        const ly = i === 0 || i === segs ? 0 : Math.sin(time * 32 + i * 5.7) * 6;
        if (i === 0) ctx.moveTo(lx, ly);
        else ctx.lineTo(lx, ly);
      }
      ctx.stroke();

      // Orbiting violet-gold spark motes
      for (let i = 0; i < 3; i++) {
        const a = time * 6.5 + (i * Math.PI * 2) / 3;
        const sx = midX + Math.cos(a) * ((x1 - x0) * 0.45);
        const sy = Math.sin(a) * (radius * 0.65);
        ctx.fillStyle = i % 2 === 0 ? '#ffe066' : '#d284ff';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // +10: Blazing celestial golden-crimson divine aura!
      const grad = ctx.createRadialGradient(midX, 0, 3, midX, 0, radius * 2.0);
      grad.addColorStop(0, `rgba(255, 250, 214, ${0.95 * pulse})`);
      grad.addColorStop(0.35, `rgba(255, 198, 66, ${0.72 * pulse})`);
      grad.addColorStop(0.7, `rgba(255, 62, 28, ${0.45 * pulse})`);
      grad.addColorStop(1, 'rgba(220, 20, 14, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(midX, 0, (x1 - x0) * 0.82, radius * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dual celestial gold + crimson flame ribbons
      ctx.strokeStyle = `rgba(255, 86, 32, ${0.85 * pulse})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.quadraticCurveTo(midX, Math.sin(time * 16) * 6, x1 + 4, 0);
      ctx.stroke();

      ctx.strokeStyle = '#fff5c4';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x1 + 3, 0);
      ctx.stroke();

      // Orbiting golden-crimson divine sparks
      for (let i = 0; i < 4; i++) {
        const a = time * 8 + (i * Math.PI) / 2;
        const sx = midX + Math.cos(a) * ((x1 - x0) * 0.52);
        const sy = Math.sin(a) * (radius * 0.78);
        ctx.fillStyle = i % 2 === 0 ? '#fff09c' : '#ff5626';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  // --- Spectral Spirit Wolf Summon ---
  private drawSummon(ctx: CanvasRenderingContext2D, summon: SummonEntity, time: number): void {
    const flip = Math.cos(summon.facing) < 0 ? -1 : 1;
    const bounce = Math.abs(Math.sin(time * 10 + summon.x * 0.05)) * 3;

    ctx.save();
    ctx.translate(summon.x, summon.y);

    // Emerald spirit aura
    const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
    aura.addColorStop(0, 'rgba(99, 255, 209, 0.45)');
    aura.addColorStop(1, 'rgba(61, 214, 140, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();

    // Spectral wolf silhouette
    ctx.save();
    ctx.scale(flip, 1);
    ctx.translate(0, -bounce);
    ctx.globalAlpha = 0.86;

    // Streaming spirit tail
    ctx.fillStyle = 'rgba(99, 255, 209, 0.55)';
    ctx.beginPath();
    ctx.moveTo(-10, -7);
    ctx.quadraticCurveTo(-22, -14 + Math.sin(time * 9) * 3, -24, -4);
    ctx.lineTo(-10, -2);
    ctx.closePath();
    ctx.fill();

    // Torso
    ctx.fillStyle = '#2fdba6';
    ctx.beginPath();
    ctx.ellipse(0, -7, 13, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d4fff2';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Wolf head & pointed ears
    ctx.fillStyle = '#5effcf';
    ctx.beginPath();
    ctx.arc(11, -12, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(8, -17);
    ctx.lineTo(10, -23);
    ctx.lineTo(13, -17);
    ctx.closePath();
    ctx.fill();

    // Bright cyan eye
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(13.5, -13, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Mini health bar
    const bw = 32;
    const by = -29;
    const hpRatio = clamp(summon.hp / Math.max(1, summon.maxHp), 0, 1);
    ctx.fillStyle = 'rgba(6, 12, 10, 0.82)';
    ctx.fillRect(-bw * 0.5 - 1, by - 1, bw + 2, 5);
    ctx.fillStyle = '#4ef2b8';
    ctx.fillRect(-bw * 0.5, by, bw * hpRatio, 3);

    ctx.restore();
  }

  // --- Enemies & Bosses (all 10 distinct dark-fantasy silhouettes) ---
  private drawEnemy(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyEntity,
    isSelected: boolean,
    time: number,
  ): void {
    const r = enemy.radius;
    const isBoss = enemy.tier === 'boss';
    const isElite = enemy.tier === 'elite';
    const flip = Math.cos(enemy.facing) < 0 ? -1 : 1;
    const moving = Math.hypot(enemy.vx, enemy.vy) > 8;
    const bob = moving ? Math.sin(time * 10 + hashString(enemy.id)) * 2.2 : Math.sin(time * 2.8) * 1;

    ctx.save();
    ctx.translate(enemy.x, enemy.y);

    // 1. Boss / Elite / Target underfoot rings
    if (isBoss) {
      const pulse = 0.82 + 0.18 * Math.sin(time * 3.8);
      const aura = ctx.createRadialGradient(0, 4, r * 0.25, 0, 4, r * 1.75);
      aura.addColorStop(0, `${enemy.accentColor}55`);
      aura.addColorStop(0.6, 'rgba(180, 24, 24, 0.22)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.ellipse(0, 4, r * 1.75, r * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.scale(1, 0.72);
      ctx.rotate(time * 0.9);
      ctx.strokeStyle = enemy.accentColor;
      ctx.globalAlpha = 0.85 * pulse;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([12, 7]);
      ctx.beginPath();
      ctx.arc(0, 6, r * 1.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    } else if (isElite) {
      const modColor = enemy.eliteModifier
        ? ELITE_MODIFIER_META[enemy.eliteModifier].color
        : '#d784ff';
      ctx.save();
      ctx.scale(1, 0.7);
      ctx.rotate(-time * 1.1);
      ctx.strokeStyle = modColor;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 6, r * 1.28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (isSelected) {
      ctx.strokeStyle = '#ff4a42';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 5, r * 1.15, r * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 6, r * 0.92, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Procedural silhouette per enemy.shape
    ctx.save();
    ctx.translate(0, bob);
    this.drawEnemyShape(ctx, enemy, flip, time);
    ctx.restore();

    // 3. Status effect overlays (slow, poison, stun, hitFlash)
    if (enemy.slowTimer > 0) {
      ctx.strokeStyle = 'rgba(116, 232, 255, 0.88)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, -r * 0.45, r * 0.98, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (enemy.poisonTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 3.5 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = 'rgba(98, 245, 92, 0.88)';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.75, -r * 0.5 + Math.sin(a * 2) * 7, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (enemy.stunTimer > 0) {
      for (let i = 0; i < 3; i++) {
        const a = time * 6 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#ffe566';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 12, -r * 1.55 + Math.sin(a) * 4, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (enemy.hitFlash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.75, enemy.hitFlash * 5.2)})`;
      ctx.beginPath();
      ctx.arc(0, -r * 0.45, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Overhead health bar & Elite/Boss name/crown
    const showBar = isBoss || isElite || isSelected || enemy.hp < enemy.maxHp;
    if (showBar) {
      const bw = isBoss ? 88 : isElite ? 56 : 38;
      const bh = isBoss ? 8 : isElite ? 6 : 4.5;
      const by = -(r * 1.55 + (isBoss ? 22 : 14));
      const hpRatio = clamp(enemy.hp / Math.max(1, enemy.maxHp), 0, 1);

      ctx.fillStyle = 'rgba(8, 8, 12, 0.88)';
      ctx.fillRect(-bw * 0.5 - 1.5, by - 1.5, bw + 3, bh + 3);
      ctx.strokeStyle = isBoss ? '#ff9d3b' : isElite ? '#c678ff' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-bw * 0.5 - 1.5, by - 1.5, bw + 3, bh + 3);

      ctx.fillStyle = isBoss ? '#e82e24' : isElite ? '#b654ff' : '#d93d38';
      ctx.fillRect(-bw * 0.5, by, bw * hpRatio, bh);

      if (isBoss || isElite) {
        const modMeta =
          isElite && enemy.eliteModifier ? ELITE_MODIFIER_META[enemy.eliteModifier] : null;
        ctx.font = isBoss
          ? 'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif'
          : 'bold 11px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textBaseline = 'bottom';
        ctx.strokeStyle = 'rgba(6, 6, 10, 0.94)';
        ctx.lineWidth = 3.2;

        if (modMeta) {
          const modTag = `★ [${modMeta.label}] `;
          const rest = `Lv.${enemy.level} ${enemy.name}`;
          const tagW = ctx.measureText(modTag).width;
          const restW = ctx.measureText(rest).width;
          const startX = -(tagW + restW) * 0.5;

          ctx.textAlign = 'left';
          ctx.strokeText(modTag, startX, by - 4);
          ctx.fillStyle = modMeta.color;
          ctx.fillText(modTag, startX, by - 4);

          ctx.strokeText(rest, startX + tagW, by - 4);
          ctx.fillStyle = '#deb0ff';
          ctx.fillText(rest, startX + tagW, by - 4);
        } else {
          const prefix = isBoss ? '♛ ' : '★ ';
          const label = `${prefix}Lv.${enemy.level} ${enemy.name}`;
          ctx.textAlign = 'center';
          ctx.strokeText(label, 0, by - 4);
          ctx.fillStyle = isBoss ? '#ffb454' : '#deb0ff';
          ctx.fillText(label, 0, by - 4);
        }
      }
    }

    ctx.restore();
  }

  private drawEnemyShape(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyEntity,
    flip: number,
    time: number,
  ): void {
    const r = enemy.radius;
    ctx.save();
    ctx.scale(flip, 1);

    switch (enemy.shape) {
      case 'goblin': {
        // Hunched green goblin with long pointed ears & jagged dagger
        ctx.fillStyle = '#4b3822';
        ctx.beginPath();
        ctx.ellipse(0, -6, r * 0.62, r * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.arc(2, -16, r * 0.48, 0, Math.PI * 2);
        ctx.fill();
        // Long pointy ears
        ctx.beginPath();
        ctx.moveTo(-4, -17);
        ctx.lineTo(-15, -23);
        ctx.lineTo(-4, -13);
        ctx.moveTo(8, -17);
        ctx.lineTo(17, -22);
        ctx.lineTo(8, -13);
        ctx.fill();
        // Glowing yellow eyes
        ctx.fillStyle = '#ffeb55';
        ctx.fillRect(1, -18, 2.5, 2.2);
        ctx.fillRect(5.5, -18, 2.5, 2.2);
        // Curved jagged dagger
        ctx.strokeStyle = '#c8d0dc';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(10, -8);
        ctx.lineTo(20, -14);
        ctx.stroke();
        break;
      }

      case 'wolf': {
        // Low-slung corrupt forest wolf
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.ellipse(-2, -8, r * 0.85, r * 0.48, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1d222b';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Tail
        ctx.strokeStyle = '#3b4554';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, -8);
        ctx.lineTo(-r * 1.25, -14 + Math.sin(time * 9) * 3);
        ctx.stroke();

        // Head & pointed ears
        ctx.fillStyle = '#5c687d';
        ctx.beginPath();
        ctx.arc(r * 0.65, -13, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(r * 0.45, -18);
        ctx.lineTo(r * 0.58, -26);
        ctx.lineTo(r * 0.78, -18);
        ctx.fill();

        // Corrupt emerald eyes
        ctx.fillStyle = enemy.accentColor;
        ctx.beginPath();
        ctx.arc(r * 0.82, -14, 2.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'treant': {
        // Massive gnarled Treant Boss
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.moveTo(-r * 0.8, 6);
        ctx.lineTo(-r * 0.55, -r * 1.15);
        ctx.lineTo(r * 0.55, -r * 1.15);
        ctx.lineTo(r * 0.8, 6);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#241a12';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        // Knotted branch arms
        ctx.strokeStyle = '#3d2e20';
        ctx.lineWidth = 9;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r * 0.5, -r * 0.7);
        ctx.lineTo(-r * 1.15, -r * 0.45 + Math.sin(time * 3) * 5);
        ctx.moveTo(r * 0.5, -r * 0.7);
        ctx.lineTo(r * 1.18, -r * 0.55 - Math.sin(time * 3) * 5);
        ctx.stroke();

        // Corrupt glowing canopy crown
        ctx.fillStyle = '#1f4024';
        ctx.beginPath();
        ctx.arc(-12, -r * 1.25, r * 0.55, 0, Math.PI * 2);
        ctx.arc(14, -r * 1.2, r * 0.5, 0, Math.PI * 2);
        ctx.arc(0, -r * 1.48, r * 0.58, 0, Math.PI * 2);
        ctx.fill();

        // Glowing emerald spirit eyes & heart core
        ctx.fillStyle = enemy.accentColor;
        ctx.beginPath();
        ctx.arc(-9, -r * 0.85, 4.2, 0, Math.PI * 2);
        ctx.arc(9, -r * 0.85, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, -r * 0.42, 7, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'skeleton': {
        // Ivory ribcage & skull + rusted shield + iron sword
        ctx.fillStyle = '#2b2d38';
        ctx.fillRect(-6, -20, 12, 18);
        ctx.strokeStyle = enemy.bodyColor;
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(-6, -17 + i * 5);
          ctx.lineTo(6, -17 + i * 5);
          ctx.stroke();
        }
        // Skull
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.arc(0, -27, 8.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = enemy.accentColor;
        ctx.fillRect(-4, -28, 2.8, 2.8);
        ctx.fillRect(1.5, -28, 2.8, 2.8);
        // Heater shield
        ctx.fillStyle = '#4e5568';
        ctx.beginPath();
        ctx.ellipse(-11, -12, 5.5, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9aa6bf';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        // Notched blade
        ctx.strokeStyle = '#c8d2e6';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(9, -12);
        ctx.lineTo(22, -24);
        ctx.stroke();
        break;
      }

      case 'necromancer': {
        // Floating dark-violet lich robe + skull staff + orbiting soulfire
        const hover = Math.sin(time * 4.2) * 3;
        ctx.translate(0, hover);
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.moveTo(-14, 2);
        ctx.lineTo(-9, -28);
        ctx.lineTo(9, -28);
        ctx.lineTo(14, 2);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = enemy.accentColor;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Deep hood & glowing violet eyes
        ctx.fillStyle = '#24183b';
        ctx.beginPath();
        ctx.arc(0, -33, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e09cff';
        ctx.fillRect(-4, -34, 3, 2.4);
        ctx.fillRect(1.5, -34, 3, 2.4);

        // Staff + glowing soul orb
        ctx.strokeStyle = '#5c4b75';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(13, 0);
        ctx.lineTo(16, -38);
        ctx.stroke();
        ctx.fillStyle = '#d382ff';
        ctx.beginPath();
        ctx.arc(16, -40, 5.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'knight': {
        // Heavy black-plate Cursed Knight
        ctx.fillStyle = enemy.bodyColor;
        drawRoundedRectPath(ctx, -14, -29, 28, 29, 6);
        ctx.fill();
        ctx.strokeStyle = '#687696';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Horned greathelm
        ctx.fillStyle = '#232838';
        ctx.beginPath();
        ctx.arc(0, -35, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = enemy.accentColor;
        ctx.fillRect(-5.5, -36, 11, 2.8);

        // Tower shield
        ctx.fillStyle = '#1e2433';
        drawRoundedRectPath(ctx, -20, -24, 10, 22, 3);
        ctx.fill();
        ctx.strokeStyle = enemy.accentColor;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Heavy runeblade
        ctx.strokeStyle = '#9fd4ff';
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(14, -14);
        ctx.lineTo(31, -30);
        ctx.stroke();
        break;
      }

      case 'bonelord': {
        // Towering Skeletal King (Leoric homage)
        // Royal tattered purple cape
        ctx.fillStyle = '#3b1e54';
        ctx.beginPath();
        ctx.moveTo(-22, 6);
        ctx.lineTo(-16, -r * 1.05);
        ctx.lineTo(16, -r * 1.05);
        ctx.lineTo(24, 6);
        ctx.closePath();
        ctx.fill();

        // Armored bone torso + glowing soulfire chest core
        ctx.fillStyle = '#323442';
        drawRoundedRectPath(ctx, -20, -r * 1.05, 40, r * 0.95, 8);
        ctx.fill();
        ctx.strokeStyle = enemy.bodyColor;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.fillStyle = enemy.accentColor;
        ctx.beginPath();
        ctx.arc(0, -r * 0.62, 9, 0, Math.PI * 2);
        ctx.fill();

        // Skull & jagged iron crown
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.arc(0, -r * 1.28, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9c8cff';
        ctx.fillRect(-7, -r * 1.32, 4.5, 4);
        ctx.fillRect(2.5, -r * 1.32, 4.5, 4);

        // Jagged crown
        ctx.fillStyle = '#d4b464';
        ctx.beginPath();
        ctx.moveTo(-13, -r * 1.44);
        ctx.lineTo(-10, -r * 1.72);
        ctx.lineTo(-4, -r * 1.52);
        ctx.lineTo(0, -r * 1.78);
        ctx.lineTo(4, -r * 1.52);
        ctx.lineTo(10, -r * 1.72);
        ctx.lineTo(13, -r * 1.44);
        ctx.closePath();
        ctx.fill();

        // Massive two-handed bone mace
        ctx.strokeStyle = '#9e9788';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(22, -4);
        ctx.lineTo(36, -r * 1.35);
        ctx.stroke();
        ctx.fillStyle = '#6f658f';
        ctx.beginPath();
        ctx.arc(37, -r * 1.42, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c4b8ff';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        break;
      }

      case 'imp': {
        // Winged crimson flame imp
        const wingFlap = Math.sin(time * 14) * 5;
        ctx.fillStyle = '#7a1914';
        ctx.beginPath();
        ctx.moveTo(-4, -18);
        ctx.lineTo(-22, -28 + wingFlap);
        ctx.lineTo(-14, -10);
        ctx.moveTo(4, -18);
        ctx.lineTo(22, -28 + wingFlap);
        ctx.lineTo(14, -10);
        ctx.fill();

        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.ellipse(0, -14, 10, 12, 0, 0, Math.PI * 2);
        ctx.fill();

        // Curved demon horns
        ctx.strokeStyle = '#291514';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-5, -24);
        ctx.lineTo(-10, -33);
        ctx.moveTo(5, -24);
        ctx.lineTo(10, -33);
        ctx.stroke();

        // Glowing flame eyes & fire hand
        ctx.fillStyle = enemy.accentColor;
        ctx.fillRect(-4, -20, 3, 2.4);
        ctx.fillRect(1.5, -20, 3, 2.4);
        ctx.beginPath();
        ctx.arc(13, -12, 4.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'golem': {
        // Bulky obsidian rock golem with glowing magma cracks
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.moveTo(-r * 0.72, 4);
        ctx.lineTo(-r * 0.96, -r * 0.65);
        ctx.lineTo(-r * 0.55, -r * 1.25);
        ctx.lineTo(r * 0.55, -r * 1.25);
        ctx.lineTo(r * 0.96, -r * 0.65);
        ctx.lineTo(r * 0.72, 4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#140e0e';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Glowing molten cracks across torso
        ctx.strokeStyle = enemy.accentColor;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-r * 0.45, -r * 0.92);
        ctx.lineTo(0, -r * 0.62);
        ctx.lineTo(r * 0.48, -r * 0.88);
        ctx.moveTo(0, -r * 0.62);
        ctx.lineTo(-4, -r * 0.12);
        ctx.stroke();

        // Glowing molten eyes
        ctx.fillStyle = '#ffe072';
        ctx.fillRect(-8, -r * 1.12, 5, 3.5);
        ctx.fillRect(3, -r * 1.12, 5, 3.5);
        break;
      }

      case 'abysslord': {
        // Colossal Horned Demon Lord (Diablo homage!)
        const breath = Math.sin(time * 4) * 2.5;

        // Sweeping spiked demon tail
        ctx.strokeStyle = '#4a0d10';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-18, -8);
        ctx.quadraticCurveTo(-52, -16 + breath * 2, -58, -36);
        ctx.stroke();

        // Massive dorsal spikes / wing silhouette
        ctx.fillStyle = '#3d0a0d';
        ctx.beginPath();
        ctx.moveTo(-18, -r * 0.8);
        ctx.lineTo(-56, -r * 1.48);
        ctx.lineTo(-34, -r * 0.4);
        ctx.moveTo(18, -r * 0.8);
        ctx.lineTo(56, -r * 1.48);
        ctx.lineTo(34, -r * 0.4);
        ctx.fill();

        // Towering crimson-obsidian carapace
        ctx.fillStyle = enemy.bodyColor;
        ctx.beginPath();
        ctx.moveTo(-26, 8);
        ctx.lineTo(-34, -r * 0.88);
        ctx.lineTo(-18, -r * 1.25);
        ctx.lineTo(18, -r * 1.25);
        ctx.lineTo(34, -r * 0.88);
        ctx.lineTo(26, 8);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#240608';
        ctx.lineWidth = 2.8;
        ctx.stroke();

        // Incandescent molten hellfire veins across chest
        ctx.strokeStyle = '#ff8c24';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(-16, -r * 0.98);
        ctx.lineTo(0, -r * 0.56);
        ctx.lineTo(16, -r * 0.98);
        ctx.moveTo(0, -r * 0.56);
        ctx.lineTo(0, -10);
        ctx.stroke();

        // Horned demon head
        ctx.fillStyle = '#520f12';
        ctx.beginPath();
        ctx.arc(0, -r * 1.38 + breath * 0.3, 17, 0, Math.PI * 2);
        ctx.fill();

        // Massive curved obsidian horns
        ctx.strokeStyle = '#1e1010';
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(-12, -r * 1.48);
        ctx.quadraticCurveTo(-36, -r * 1.75, -28, -r * 2.1);
        ctx.moveTo(12, -r * 1.48);
        ctx.quadraticCurveTo(36, -r * 1.75, 28, -r * 2.1);
        ctx.stroke();

        // Blazing hellfire eyes
        ctx.fillStyle = '#fff080';
        ctx.beginPath();
        ctx.ellipse(-6.5, -r * 1.4, 4, 2.4, 0.2, 0, Math.PI * 2);
        ctx.ellipse(6.5, -r * 1.4, 4, 2.4, -0.2, 0, Math.PI * 2);
        ctx.fill();

        // Flaming clawed gauntlets
        ctx.fillStyle = '#ff6a18';
        ctx.beginPath();
        ctx.arc(-34, -r * 0.45, 9, 0, Math.PI * 2);
        ctx.arc(34, -r * 0.45, 9, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
    }

    ctx.restore();
  }

  // =========================================================================
  // 8. PROJECTILES & PARTICLES
  // =========================================================================

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const p of state.projectiles) {
      if (!this.inView(p.x, p.y, 80, left, top)) continue;
      this.drawSingleProjectile(ctx, p);
    }

    ctx.restore();
  }

  private drawSingleProjectile(ctx: CanvasRenderingContext2D, p: ProjectileEntity): void {
    const speed = Math.max(1, Math.hypot(p.vx, p.vy));
    const nx = p.vx / speed;
    const ny = p.vy / speed;
    const trailLen = Math.min(44, speed * 0.065);
    const tx = p.x - nx * trailLen;
    const ty = p.y - ny * trailLen;

    // Glowing tapered motion trail
    const trailGrad = ctx.createLinearGradient(p.x, p.y, tx, ty);
    trailGrad.addColorStop(0, p.glowColor || p.color);
    trailGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = Math.max(3, p.radius * 1.45);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    // Outer halo
    const halo = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.radius * 2.4);
    halo.addColorStop(0, '#ffffff');
    halo.addColorStop(0.4, p.color);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Bright inner core
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2.5, p.radius * 0.65), 0, Math.PI * 2);
    ctx.fill();
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const p of state.particles) {
      if (!this.inView(p.x, p.y, 24, left, top)) continue;
      const ratio = clamp(p.life / Math.max(0.001, p.maxLife), 0, 1);
      ctx.globalAlpha = clamp(p.alpha * ratio, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, p.size * (0.45 + ratio * 0.55)), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // =========================================================================
  // 9. READABLE GROUND LOOT TAGS WITH OVERLAP AVOIDANCE
  // =========================================================================

  private drawLootLabels(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    const boxes = this.labelQueue;
    boxes.length = 0;

    ctx.save();
    ctx.font = 'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif';

    for (const loot of state.loots) {
      if (!this.inView(loot.x, loot.y, 160, left, top)) continue;

      if (loot.kind === 'equipment' && loot.item) {
        const item = loot.item;
        const meta = RARITY_META[item.rarity];
        const setDef = item.setId ? ITEM_SETS[item.setId] : null;
        const enh = item.enhanceLevel > 0 ? ` +${item.enhanceLevel}` : '';
        const text = setDef
          ? `◆ [套装·${setDef.name}] ${item.name}${enh}`
          : `[${meta.label}] ${item.name}${enh}`;
        const tw = ctx.measureText(text).width;
        const isLeg = item.rarity === 'legendary';
        const isEpic = item.rarity === 'epic';
        const isSet = Boolean(setDef);
        boxes.push({
          x: loot.x,
          y: loot.y - 24,
          w: tw + (isSet ? 20 : 16),
          h: isSet || isLeg ? 23 : 20,
          text,
          color: isSet ? '#68ffb4' : meta.color,
          bg: isSet
            ? 'rgba(8, 28, 18, 0.94)'
            : isLeg
              ? 'rgba(34, 14, 6, 0.92)'
              : 'rgba(10, 11, 16, 0.88)',
          border: isSet ? '#38f59b' : meta.color,
          isLegendary: isLeg,
          isEpic,
          isSet,
          priority: isSet ? 6 : isLeg ? 5 : isEpic ? 4 : item.rarity === 'rare' ? 3 : 2,
        });
      } else if (loot.kind === 'hp_potion' || loot.kind === 'mp_potion') {
        const text = loot.kind === 'hp_potion' ? '生命药水' : '法力药水';
        const tw = ctx.measureText(text).width;
        boxes.push({
          x: loot.x,
          y: loot.y - 20,
          w: tw + 12,
          h: 18,
          text,
          color: loot.kind === 'hp_potion' ? '#ff7d87' : '#7ec2ff',
          bg: 'rgba(10, 11, 16, 0.78)',
          border: loot.kind === 'hp_potion' ? 'rgba(232, 72, 86, 0.65)' : 'rgba(72, 162, 245, 0.65)',
          isLegendary: false,
          isEpic: false,
          isSet: false,
          priority: 1,
        });
      } else if (loot.kind === 'gold' && (loot.amount ?? 0) > 0) {
        const text = `${loot.amount} 金币`;
        const tw = ctx.measureText(text).width;
        boxes.push({
          x: loot.x,
          y: loot.y - 18,
          w: tw + 12,
          h: 18,
          text,
          color: '#f7d86a',
          bg: 'rgba(12, 11, 8, 0.74)',
          border: 'rgba(235, 196, 76, 0.5)',
          isLegendary: false,
          isEpic: false,
          isSet: false,
          priority: 0,
        });
      }
    }

    // Sort bottom-to-top so vertical upward nudge cleanly stacks overlapping labels
    boxes.sort((a, b) => b.y - a.y || a.priority - b.priority);

    for (let i = 0; i < boxes.length; i++) {
      const cur = boxes[i];
      for (let j = 0; j < i; j++) {
        const prev = boxes[j];
        const overlapX = Math.abs(cur.x - prev.x) < (cur.w + prev.w) * 0.5 + 4;
        const overlapY = Math.abs(cur.y - prev.y) < (cur.h + prev.h) * 0.5 + 3;
        if (overlapX && overlapY) {
          cur.y = prev.y - (prev.h + cur.h) * 0.5 - 4;
        }
      }
    }

    // Draw lower-priority labels first so Legendary/Epic labels always sit crisply on top
    boxes.sort((a, b) => a.priority - b.priority);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const box of boxes) {
      const rx = box.x - box.w * 0.5;
      const ry = box.y - box.h * 0.5;

      // Subtle outer glow frame for Set / Legendary / Epic
      if (box.isSet || box.isLegendary || box.isEpic) {
        drawRoundedRectPath(ctx, rx - 2.5, ry - 2.5, box.w + 5, box.h + 5, 6);
        ctx.fillStyle = box.isSet
          ? 'rgba(43, 232, 138, 0.34)'
          : box.isLegendary
            ? 'rgba(255, 138, 36, 0.28)'
            : 'rgba(198, 120, 255, 0.22)';
        ctx.fill();
      }

      drawRoundedRectPath(ctx, rx, ry, box.w, box.h, 4);
      ctx.fillStyle = box.bg;
      ctx.fill();
      ctx.strokeStyle = box.border;
      ctx.lineWidth = box.isSet ? 2 : box.isLegendary ? 1.8 : 1.1;
      ctx.stroke();

      if (box.isSet) {
        // Inner golden shimmer trim for Set item pills
        drawRoundedRectPath(ctx, rx + 1.5, ry + 1.5, box.w - 3, box.h - 3, 3);
        ctx.strokeStyle = 'rgba(255, 214, 92, 0.55)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }

      ctx.font =
        box.isSet || box.isLegendary
          ? 'bold 12.5px "PingFang SC", "Microsoft YaHei", sans-serif'
          : 'bold 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = box.color;
      ctx.fillText(box.text, box.x, box.y + 0.5);
    }

    ctx.restore();
  }

  // =========================================================================
  // 10. FLOATING COMBAT TEXT
  // =========================================================================

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const ft of state.floatingTexts) {
      if (!this.inView(ft.x, ft.y, 120, left, top)) continue;
      this.drawSingleFloatingText(ctx, ft);
    }

    ctx.restore();
  }

  private drawSingleFloatingText(ctx: CanvasRenderingContext2D, ft: FloatingText): void {
    const maxLife = Math.max(0.001, ft.maxLife);
    const ratio = clamp(ft.life / maxLife, 0, 1);
    const elapsed = Math.max(0, maxLife - ft.life);
    const alpha = ratio < 0.28 ? ratio / 0.28 : 1;

    // Elastic pop-in curve over first 0.14s (1.38x -> 1.0x for crits, 1.18x -> 1.0x for normal)
    const isCritPop = ft.scale >= 1.2;
    let popScale = 1;
    if (elapsed < 0.14) {
      const p = elapsed / 0.14;
      const peak = isCritPop ? 0.38 : 0.18;
      if (p < 0.22) {
        popScale = 1 + peak * (0.45 + 0.55 * (p / 0.22));
      } else {
        const settle = (p - 0.22) / 0.78;
        const easeOut = 1 - settle;
        popScale = 1 + peak * easeOut * easeOut;
      }
    }

    const fontSize = Math.round(clamp(15 * ft.scale * popScale, 12, 42));

    ctx.globalAlpha = alpha;
    ctx.font = `900 ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.lineJoin = 'round';

    // Subtle explosive golden outer rim on high-scale crits
    if (isCritPop) {
      ctx.strokeStyle = 'rgba(255, 168, 36, 0.36)';
      ctx.lineWidth = Math.max(7, fontSize * 0.34);
      ctx.strokeText(ft.text, ft.x, ft.y);
    }

    ctx.strokeStyle = 'rgba(6, 4, 9, 0.96)';
    ctx.lineWidth = Math.max(3.4, fontSize * 0.24);
    ctx.strokeText(ft.text, ft.x, ft.y);

    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
  }

  // =========================================================================
  // 8B. DIEGETIC GOLDEN QUEST / BOSS COMPASS ARROW AROUND PLAYER (M8)
  // =========================================================================

  private resolveCompassTarget(
    state: WorldState,
  ): { tx: number; ty: number; label: string; color: string; minDist: number } | null {
    const px = state.player.x;
    const py = state.player.y;

    if (state.rift.active) {
      if (state.rift.guardianSpawned && !state.rift.cleared) {
        const boss = state.enemies.find((e) => e.tier === 'boss' && e.hp > 0);
        if (boss) {
          return {
            tx: boss.x,
            ty: boss.y,
            label: '守护者',
            color: '#ff5a4f',
            minDist: 260,
          };
        }
      }

      let nearest: EnemyEntity | null = null;
      let bestDistSq = Infinity;
      for (const e of state.enemies) {
        if (e.hp <= 0) continue;
        const dSq = (e.x - px) * (e.x - px) + (e.y - py) * (e.y - py);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          nearest = e;
        }
      }
      if (nearest) {
        return {
          tx: nearest.x,
          ty: nearest.y,
          label: '魔潮',
          color: '#c678ff',
          minDist: 360,
        };
      }
      return null;
    }

    // Overworld priority 1: Claimable completed bounty quest -> Bounty Master
    const hasClaimable = state.quests.some((q) => q.completed && !q.claimed);
    if (hasClaimable) {
      const bountyNpc = state.npcs.find((n) => n.role === 'bounty');
      return {
        tx: bountyNpc ? bountyNpc.x : 760,
        ty: bountyNpc ? bountyNpc.y : 500,
        label: '领取悬赏',
        color: '#66ffae',
        minDist: 260,
      };
    }

    // Overworld priority 2: First uncompleted quest in QUEST_DEFINITIONS
    for (const def of QUEST_DEFINITIONS) {
      const prog = state.quests.find((q) => q.id === def.id);
      if (prog?.completed) continue;

      if (def.targetTemplateId) {
        let bestEnemy: EnemyEntity | null = null;
        let bestDistSq = Infinity;
        for (const e of state.enemies) {
          if (e.hp <= 0 || e.templateId !== def.targetTemplateId) continue;
          const dSq = (e.x - px) * (e.x - px) + (e.y - py) * (e.y - py);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestEnemy = e;
          }
        }
        if (bestEnemy) {
          return {
            tx: bestEnemy.x,
            ty: bestEnemy.y,
            label: def.title,
            color: '#ff8a3d',
            minDist: 260,
          };
        }

        const camp = INITIAL_CAMPS.find((c) => c.templateIds.includes(def.targetTemplateId!));
        if (camp) {
          return {
            tx: camp.x,
            ty: camp.y,
            label: def.title,
            color: '#ff8a3d',
            minDist: 260,
          };
        }
      }

      if (def.targetZone) {
        if (state.currentZone !== def.targetZone) {
          const wp = ZONES[def.targetZone].waypoint;
          return {
            tx: wp.x,
            ty: wp.y,
            label: ZONES[def.targetZone].name,
            color: '#f5d04c',
            minDist: 260,
          };
        }

        // Already inside targetZone: point to nearest live enemy or camp when > 380px away
        let bestX: number | null = null;
        let bestY: number | null = null;
        let bestDistSq = Infinity;
        for (const e of state.enemies) {
          if (e.hp <= 0 || e.zone !== def.targetZone) continue;
          const dSq = (e.x - px) * (e.x - px) + (e.y - py) * (e.y - py);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestX = e.x;
            bestY = e.y;
          }
        }
        if (bestX === null || bestY === null) {
          for (const c of INITIAL_CAMPS) {
            if (c.zone !== def.targetZone) continue;
            const dSq = (c.x - px) * (c.x - px) + (c.y - py) * (c.y - py);
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestX = c.x;
              bestY = c.y;
            }
          }
        }
        if (bestX !== null && bestY !== null) {
          return {
            tx: bestX,
            ty: bestY,
            label: ZONES[def.targetZone].name,
            color: '#f5d04c',
            minDist: 380,
          };
        }
      }

      break;
    }

    return null;
  }

  private drawQuestCompass(ctx: CanvasRenderingContext2D, state: WorldState): void {
    const target = this.resolveCompassTarget(state);
    if (!target) return;

    const originX = state.player.x;
    const originY = state.player.y - 6;
    const dx = target.tx - originX;
    const dy = target.ty - originY;
    const dist = Math.hypot(dx, dy);
    if (dist <= Math.max(260, target.minDist)) return;

    const angle = Math.atan2(dy, dx);
    const orbitR = 66;
    const cx = originX + Math.cos(angle) * orbitR;
    const cy = originY + Math.sin(angle) * orbitR;

    const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.8);
    const alpha = 0.72 + 0.22 * pulse;

    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Subtle radial rune glow behind orbiting chevron
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 18);
    glow.addColorStop(0, `${target.color}72`);
    glow.addColorStop(0.55, `${target.color}28`);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Sleek Diablo/Mir ornate rune chevron pointing toward target
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Subtle trailing echo chevron
    ctx.strokeStyle = `${target.color}88`;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, -5.5);
    ctx.lineTo(-5.5, 0);
    ctx.lineTo(-11, 5.5);
    ctx.stroke();

    // Primary pointed rune arrowhead
    ctx.fillStyle = target.color;
    ctx.strokeStyle = 'rgba(8, 6, 12, 0.92)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-4.5, -7.2);
    ctx.lineTo(-1.2, 0);
    ctx.lineTo(-4.5, 7.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner bright specular highlight needle
    ctx.fillStyle = '#fff9de';
    ctx.beginPath();
    ctx.moveTo(6.2, 0);
    ctx.lineTo(-1.5, -2.2);
    ctx.lineTo(-0.4, 0);
    ctx.lineTo(-1.5, 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 3. Compact crisp distance pill offset outward (extra clearance if pointing straight up above hero title)
    const pointingUp = Math.sin(angle) < -0.62;
    const pillOrbitR = pointingUp ? 98 : 88;
    const px = originX + Math.cos(angle) * pillOrbitR;
    const py = originY + Math.sin(angle) * pillOrbitR;
    const text = `${target.label} ${Math.round(dist / 10)}m`;

    ctx.font = 'bold 10.5px "PingFang SC", "Microsoft YaHei", sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 12;
    const ph = 17;

    drawRoundedRectPath(ctx, px - pw * 0.5, py - ph * 0.5, pw, ph, 4);
    ctx.fillStyle = 'rgba(9, 10, 16, 0.8)';
    ctx.fill();
    ctx.strokeStyle = `${target.color}aa`;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = target.color;
    ctx.fillText(text, px, py + 0.5);

    ctx.restore();
  }

  // =========================================================================
  // 11. DARK FANTASY ATMOSPHERE POST-PASS (LANTERN + VIGNETTE)
  // =========================================================================

  private drawAtmospherePostPass(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    left: number,
    top: number,
  ): void {
    const w = this.viewW;
    const h = this.viewH;

    // 1. Soft warm lantern light centered on the hero
    const px = state.started ? state.player.x - left : w * 0.5;
    const py = state.started ? state.player.y - top : h * 0.5;
    const flicker = 0.96 + 0.04 * Math.sin(state.time * 6.5);
    const lanternR = Math.min(w, h) * 0.44 * flicker;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lantern = ctx.createRadialGradient(px, py, 16, px, py, lanternR);
    lantern.addColorStop(0, 'rgba(255, 206, 134, 0.11)');
    lantern.addColorStop(0.5, 'rgba(255, 164, 84, 0.045)');
    lantern.addColorStop(1, 'rgba(255, 140, 60, 0)');
    ctx.fillStyle = lantern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 2. Classic Diablo radial vignette framing the dark-gothic viewport
    const cx = w * 0.5;
    const cy = h * 0.5;
    const innerR = Math.min(w, h) * 0.34;
    const outerR = Math.hypot(cx, cy) * 1.06;

    const vignette = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    if (state.rift.active) {
      const guardianActive = state.rift.guardianSpawned && !state.rift.cleared;
      vignette.addColorStop(0, 'rgba(4, 2, 10, 0)');
      vignette.addColorStop(
        0.65,
        guardianActive ? 'rgba(38, 6, 10, 0.28)' : 'rgba(18, 8, 34, 0.28)',
      );
      vignette.addColorStop(
        1,
        guardianActive ? 'rgba(22, 2, 6, 0.72)' : 'rgba(6, 2, 16, 0.72)',
      );
    } else {
      vignette.addColorStop(0, 'rgba(4, 4, 8, 0)');
      vignette.addColorStop(0.68, 'rgba(4, 4, 9, 0.24)');
      vignette.addColorStop(1, 'rgba(2, 2, 6, 0.64)');
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }
}
