import * as THREE from 'three';
import { ELITE_MODIFIER_META, SHRINE_META } from '../shared/config.ts';
import type {
  EnemyEntity,
  HeroClassId,
  NpcEntity,
  PlayerState,
  SummonEntity,
  SummonKind,
  WorldInteractable,
} from '../shared/types.ts';
import {
  facingToYaw,
  WORLD_SCALE,
  type AnimatedRig,
  type EnemyRigController,
  type HeroRigController,
  type InteractableRigController,
  type NpcRigController,
} from './types3d.ts';
import { getSharedSurfaceMaps } from './textures3d.ts';

// ---------------------------------------------------------------------------
// Module-level reusable scratch colors (zero per-frame allocations)
// ---------------------------------------------------------------------------
const _tmpColor = new THREE.Color();
const _flashColor = new THREE.Color(0xff8844);
const _slowColor = new THREE.Color(0x42d6ff);
const _poisonColor = new THREE.Color(0x46eb56);

// ---------------------------------------------------------------------------
// Procedural Sculpted Geometry Builders & Cache
// ---------------------------------------------------------------------------
const _geoCache = new Map<string, THREE.BufferGeometry>();

function cachedGeo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  const hit = _geoCache.get(key);
  if (hit) return hit as T;
  const created = factory();
  _geoCache.set(key, created);
  return created;
}

/**
 * Smooth sculpted LatheGeometry anatomical armor cuirass / torso (16 radial segments).
 * Replaces rigid 8-sided cylinder torsos with tapered waist, flared ribcage & chest curve.
 */
function createSculptedTorsoGeo(
  key: string,
  hipR: number,
  waistR: number,
  chestR: number,
  shoulderR: number,
  height: number,
): THREE.BufferGeometry {
  return cachedGeo(`lathe_torso_${key}`, () => {
    const h = height;
    const pts = [
      new THREE.Vector2(hipR * 0.65, -h * 0.5),
      new THREE.Vector2(hipR, -h * 0.44),
      new THREE.Vector2(waistR, -h * 0.16),
      new THREE.Vector2(chestR, h * 0.22),
      new THREE.Vector2(shoulderR, h * 0.43),
      new THREE.Vector2(shoulderR * 0.68, h * 0.5),
    ];
    return new THREE.LatheGeometry(pts, 16);
  });
}

/**
 * Smooth sculpted LatheGeometry flared medieval robe / skirt with gentle bell drape.
 */
function createSculptedRobeGeo(
  key: string,
  waistR: number,
  midR: number,
  hemR: number,
  height: number,
): THREE.BufferGeometry {
  return cachedGeo(`lathe_robe_${key}`, () => {
    const h = height;
    const pts = [
      new THREE.Vector2(hemR * 1.04, -h * 0.5),
      new THREE.Vector2(hemR, -h * 0.42),
      new THREE.Vector2(midR * 1.02, -h * 0.12),
      new THREE.Vector2(midR * 0.88, h * 0.22),
      new THREE.Vector2(waistR, h * 0.5),
    ];
    return new THREE.LatheGeometry(pts, 18);
  });
}

/**
 * Contoured LatheGeometry alchemical glass potion flask with bulb, narrow neck & lip.
 */
function createSculptedFlaskGeo(scale = 1): THREE.BufferGeometry {
  return cachedGeo(`lathe_flask_${scale.toFixed(2)}`, () => {
    const s = scale;
    const pts = [
      new THREE.Vector2(0.01 * s, 0),
      new THREE.Vector2(0.11 * s, 0.01 * s),
      new THREE.Vector2(0.145 * s, 0.08 * s),
      new THREE.Vector2(0.125 * s, 0.16 * s),
      new THREE.Vector2(0.048 * s, 0.22 * s),
      new THREE.Vector2(0.044 * s, 0.28 * s),
      new THREE.Vector2(0.068 * s, 0.30 * s),
      new THREE.Vector2(0.050 * s, 0.31 * s),
    ];
    return new THREE.LatheGeometry(pts, 14);
  });
}

/**
 * True beveled medieval blacksmith anvil profile (stepped foot, waisted body, sweeping horn).
 */
function createSculptedAnvilGeo(): THREE.BufferGeometry {
  return cachedGeo('sculpted_anvil_v6', () => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.34, 0.0);
    shape.lineTo(0.32, 0.0);
    shape.lineTo(0.28, 0.10);
    shape.quadraticCurveTo(0.16, 0.16, 0.18, 0.28);
    shape.lineTo(0.36, 0.34);
    shape.quadraticCurveTo(0.62, 0.42, 0.68, 0.46); // curved tapered horn
    shape.lineTo(0.36, 0.50);
    shape.lineTo(-0.36, 0.50); // flat forging face
    shape.lineTo(-0.42, 0.42);
    shape.lineTo(-0.24, 0.32);
    shape.quadraticCurveTo(-0.18, 0.18, -0.30, 0.10);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.30,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.022,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -0.15);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Builds a smooth organically tapered 3D tube along a CatmullRom spline.
 * Used for curved demon horns, gnarled branches, recurve bows, crooked staves, and tails.
 */
function createTaperedCurveGeometry(
  points: THREE.Vector3[],
  baseRadius: number,
  tipRadius: number,
  tubularSegments = 14,
  radialSegments = 7,
  exponent = 0.85,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const radius = baseRadius + (tipRadius - baseRadius) * Math.pow(t, exponent);

    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);

      normal.x = cos * N.x + sin * B.x;
      normal.y = cos * N.y + sin * B.y;
      normal.z = cos * N.z + sin * B.z;
      normal.normalize();

      vertex.x = p.x + radius * normal.x;
      vertex.y = p.y + radius * normal.y;
      vertex.z = p.z + radius * normal.z;

      positions.push(vertex.x, vertex.y, vertex.z);
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(t, j / radialSegments);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Beveled double-edged medieval greatsword / runeblade profile oriented along +Y.
 */
function createSwordBladeGeo(length: number, width: number, thickness: number): THREE.BufferGeometry {
  const key = `blade_${length}_${width}_${thickness}`;
  return cachedGeo(key, () => {
    const shape = new THREE.Shape();
    const hw = width * 0.5;
    shape.moveTo(-hw * 0.92, 0);
    shape.lineTo(-hw, length * 0.14);
    shape.lineTo(-hw * 0.78, length * 0.8);
    shape.lineTo(0, length);
    shape.lineTo(hw * 0.78, length * 0.8);
    shape.lineTo(hw, length * 0.14);
    shape.lineTo(hw * 0.92, 0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: thickness,
      bevelEnabled: true,
      bevelThickness: thickness * 0.65,
      bevelSize: width * 0.08,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -thickness * 0.5);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Sculpted kite or tower shield extruded with crisp beveled edge.
 */
function createShieldGeo(width: number, height: number, tower: boolean): THREE.BufferGeometry {
  const key = `shield_${width}_${height}_${tower ? 1 : 0}`;
  return cachedGeo(key, () => {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const shape = new THREE.Shape();
    if (tower) {
      shape.moveTo(-hw, hh * 0.85);
      shape.quadraticCurveTo(0, hh * 1.12, hw, hh * 0.85);
      shape.lineTo(hw * 0.92, -hh * 0.58);
      shape.lineTo(0, -hh);
      shape.lineTo(-hw * 0.92, -hh * 0.58);
      shape.closePath();
    } else {
      shape.moveTo(-hw, hh * 0.76);
      shape.quadraticCurveTo(0, hh * 1.05, hw, hh * 0.76);
      shape.quadraticCurveTo(hw * 0.85, -hh * 0.25, 0, -hh);
      shape.quadraticCurveTo(-hw * 0.85, -hh * 0.25, -hw, hh * 0.76);
      shape.closePath();
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -0.03);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Sculpted swept bat/demon wing membrane extending along +X (mirror X for opposite side).
 */
function createWingMembraneGeo(span: number, height: number): THREE.BufferGeometry {
  const key = `wing_mem_${span}_${height}`;
  return cachedGeo(key, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.1 * height);
    s.lineTo(span * 0.44, height * 0.52);
    s.lineTo(span, height * 0.34);
    s.quadraticCurveTo(span * 0.82, height * 0.04, span * 0.72, -height * 0.28);
    s.quadraticCurveTo(span * 0.54, -height * 0.06, span * 0.42, -height * 0.45);
    s.quadraticCurveTo(span * 0.22, -height * 0.16, 0.04, -height * 0.38);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.035,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -0.0175);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Sculpted flared cape silhouette hanging down along -Y from pivot at y=0.
 */
function createCapeGeo(topW: number, bottomW: number, length: number): THREE.BufferGeometry {
  const key = `cape_${topW}_${bottomW}_${length}`;
  return cachedGeo(key, () => {
    const s = new THREE.Shape();
    s.moveTo(-topW * 0.5, 0);
    s.lineTo(topW * 0.5, 0);
    s.lineTo(bottomW * 0.5, -length);
    s.lineTo(bottomW * 0.2, -length * 0.9);
    s.lineTo(0, -length * 1.03);
    s.lineTo(-bottomW * 0.2, -length * 0.9);
    s.lineTo(-bottomW * 0.5, -length);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -0.02);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Curved vaulted treasure chest lid extruded along X (width), pivoting at back bottom (z=0, y=0)
 * extending forward to +depth in Z.
 */
function createChestLidGeo(width: number, depth: number, archHeight: number): THREE.BufferGeometry {
  const key = `chest_lid_${width}_${depth}_${archHeight}`;
  return cachedGeo(key, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(depth, 0);
    s.quadraticCurveTo(depth * 0.92, archHeight, depth * 0.5, archHeight);
    s.quadraticCurveTo(depth * 0.08, archHeight, 0, 0);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    // Currently shape is in X (0..depth), Y (0..arch), extrude along Z (0..width).
    // Rotate so width is along X (-width/2..+width/2), depth along +Z (0..depth), arch along +Y.
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(-Math.PI * 0.5);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Sculpted sweeping MU-Online translucent energy feather blade extending along +X / +Y.
 */
function createEnergyFeatherGeo(length: number, width: number): THREE.BufferGeometry {
  const key = `ef_blade_${length.toFixed(2)}_${width.toFixed(2)}`;
  return cachedGeo(key, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(length * 0.35, width * 0.62, length * 0.78, width * 0.28);
    s.lineTo(length, 0.02);
    s.quadraticCurveTo(length * 0.68, -width * 0.42, length * 0.26, -width * 0.34);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -0.011);
    geo.computeVertexNormals();
    return geo;
  });
}

/**
 * Creates a crisp ground rune aura group lying flat on XZ at y = 0.04.
 */
function createRuneAuraRing(
  radius: number,
  colorHex: number | string,
  doubleLayer = false,
  subtle = false,
): { group: THREE.Group; materials: THREE.MeshBasicMaterial[] } {
  const group = new THREE.Group();
  group.position.y = 0.045;
  const col = new THREE.Color(colorHex);
  const materials: THREE.MeshBasicMaterial[] = [];

  const outerMat = new THREE.MeshBasicMaterial({
    color: col,
    transparent: true,
    opacity: subtle ? 0.44 : 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  materials.push(outerMat);

  const outerRing = new THREE.Mesh(
    cachedGeo(`ring_${radius.toFixed(2)}_o`, () => {
      const g = new THREE.RingGeometry(radius * 0.84, radius, 32);
      g.rotateX(-Math.PI * 0.5);
      return g;
    }),
    outerMat,
  );
  group.add(outerRing);

  const innerMat = new THREE.MeshBasicMaterial({
    color: subtle ? col : col.clone().lerp(new THREE.Color(0xffffff), 0.35),
    transparent: true,
    opacity: subtle ? 0.24 : 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  materials.push(innerMat);

  const innerRing = new THREE.Mesh(
    cachedGeo(`ring_${radius.toFixed(2)}_i`, () => {
      const g = new THREE.RingGeometry(radius * 0.62, radius * 0.69, 28);
      g.rotateX(-Math.PI * 0.5);
      return g;
    }),
    innerMat,
  );
  group.add(innerRing);

  // Cardinal rune ticks around the ring for unmistakable Diablo/ARPG silhouette
  const tickCount = doubleLayer ? 8 : 6;
  const tickGeo = cachedGeo(`rtick_${radius.toFixed(2)}`, () => {
    const g = new THREE.PlaneGeometry(radius * 0.14, radius * 0.28);
    g.rotateX(-Math.PI * 0.5);
    return g;
  });
  for (let i = 0; i < tickCount; i++) {
    const ang = (i / tickCount) * Math.PI * 2;
    const tick = new THREE.Mesh(tickGeo, outerMat);
    tick.position.set(Math.sin(ang) * radius * 0.92, 0.005, Math.cos(ang) * radius * 0.92);
    tick.rotation.y = ang;
    group.add(tick);
  }

  if (doubleLayer) {
    const hexMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: subtle ? 0.20 : 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    materials.push(hexMat);
    const starRing = new THREE.Mesh(
      cachedGeo(`ring_${radius.toFixed(2)}_hex`, () => {
        const g = new THREE.RingGeometry(radius * 1.05, radius * 1.15, 6);
        g.rotateX(-Math.PI * 0.5);
        return g;
      }),
      hexMat,
    );
    starRing.position.y = 0.008;
    group.add(starRing);
  }

  return { group, materials };
}

// ---------------------------------------------------------------------------
// Rig Builder Context & Status Effect / HitFlash Manager
// ---------------------------------------------------------------------------
class RigBuilder {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hitMaterials: THREE.MeshStandardMaterial[] = [];
  readonly baseEmissiveHex: number[] = [];
  readonly baseEmissiveIntensity: number[] = [];

  constructor() {
    this.root.add(this.body);
  }

  mat(
    color: number | string,
    opts: {
      roughness?: number;
      metalness?: number;
      emissive?: number | string;
      emissiveIntensity?: number;
      transparent?: boolean;
      opacity?: number;
      flatShading?: boolean;
      side?: THREE.Side;
      trackHit?: boolean;
      surface?: 'metal' | 'cloth' | 'stone' | 'wood' | 'organic' | 'none';
    } = {},
  ): THREE.MeshStandardMaterial {
    const metalness = opts.metalness ?? 0.15;
    const roughness = opts.roughness ?? 0.55;
    const emissiveIntensity = opts.emissiveIntensity ?? 0;

    let bumpMap: THREE.Texture | null = null;
    let bumpScale = 0.018;
    if (opts.surface !== 'none' && emissiveIntensity < 1.2 && !opts.transparent) {
      const maps = getSharedSurfaceMaps();
      if (opts.surface) {
        bumpMap = maps[opts.surface];
        bumpScale = opts.surface === 'stone' ? 0.036 : opts.surface === 'wood' ? 0.028 : 0.02;
      } else if (metalness >= 0.55) {
        bumpMap = maps.metal;
        bumpScale = 0.018;
      } else if (opts.flatShading) {
        bumpMap = maps.stone;
        bumpScale = 0.034;
      } else if (roughness >= 0.72) {
        bumpMap = maps.cloth;
        bumpScale = 0.016;
      } else {
        bumpMap = maps.organic;
        bumpScale = 0.014;
      }
    }

    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      roughness,
      metalness,
      bumpMap,
      bumpScale,
      envMapIntensity: metalness >= 0.5 ? 1.45 : 0.92,
      emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      flatShading: opts.flatShading ?? false,
      side: opts.side ?? THREE.FrontSide,
    });
    if (opts.trackHit !== false) {
      this.hitMaterials.push(m);
      this.baseEmissiveHex.push(m.emissive.getHex());
      this.baseEmissiveIntensity.push(m.emissiveIntensity);
    }
    return m;
  }

  mesh(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    pos?: [number, number, number],
    rot?: [number, number, number],
    scale?: [number, number, number],
    castShadow = true,
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, material);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (scale) m.scale.set(scale[0], scale[1], scale[2]);
    m.castShadow = castShadow;
    m.receiveShadow = castShadow;
    return m;
  }

  finalize(height: number, extras: Partial<AnimatedRig> = {}): AnimatedRig {
    return {
      root: this.root,
      body: this.body,
      hitMaterials: this.hitMaterials,
      baseEmissiveHex: this.baseEmissiveHex,
      baseEmissiveIntensity: this.baseEmissiveIntensity,
      height,
      ...extras,
    };
  }
}

interface StatusTracker {
  dirty: boolean;
}

function applyRigStatus(
  rig: AnimatedRig,
  tracker: StatusTracker,
  hitFlash: number,
  slowTimer: number,
  poisonTimer: number,
  time: number,
): void {
  const hasFlash = hitFlash > 0.001;
  const hasSlow = slowTimer > 0.001;
  const hasPoison = poisonTimer > 0.001;

  if (!hasFlash && !hasSlow && !hasPoison) {
    if (tracker.dirty) {
      for (let i = 0; i < rig.hitMaterials.length; i++) {
        rig.hitMaterials[i].emissive.setHex(rig.baseEmissiveHex[i]);
        rig.hitMaterials[i].emissiveIntensity = rig.baseEmissiveIntensity[i];
      }
      tracker.dirty = false;
    }
    return;
  }

  tracker.dirty = true;
  const flashFactor = hasFlash ? Math.min(1, hitFlash * 4.5) : 0;
  const pulse = 0.85 + 0.15 * Math.sin(time * 9);

  for (let i = 0; i < rig.hitMaterials.length; i++) {
    const m = rig.hitMaterials[i];
    const baseHex = rig.baseEmissiveHex[i];
    const baseInt = rig.baseEmissiveIntensity[i];
    const isNonEmissive = baseInt <= 0.05;

    if (hasFlash) {
      // Controlled warm fiery-amber rim/flash pulse that preserves full 3D depth & PBR contrast
      if (isNonEmissive) {
        m.emissive.copy(_flashColor);
        m.emissiveIntensity = Math.min(0.45, 0.12 + flashFactor * 0.30);
      } else {
        _tmpColor.setHex(baseHex).lerp(_flashColor, 0.25);
        m.emissive.copy(_tmpColor);
        m.emissiveIntensity = baseInt + 0.35 * flashFactor;
      }
    } else if (hasSlow) {
      if (isNonEmissive) {
        m.emissive.copy(_slowColor);
        m.emissiveIntensity = 0.26 * pulse;
      } else {
        _tmpColor.setHex(baseHex).lerp(_slowColor, 0.45);
        m.emissive.copy(_tmpColor);
        m.emissiveIntensity = baseInt;
      }
    } else if (hasPoison) {
      if (isNonEmissive) {
        m.emissive.copy(_poisonColor);
        m.emissiveIntensity = 0.24 * pulse;
      } else {
        _tmpColor.setHex(baseHex).lerp(_poisonColor, 0.45);
        m.emissive.copy(_tmpColor);
        m.emissiveIntensity = baseInt;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Reusable Sculpted Sub-Assemblies (Pauldrons, Boots, Horns, Divine Halo)
// ---------------------------------------------------------------------------
function buildSpikedPauldron(
  rb: RigBuilder,
  armorMat: THREE.Material,
  trimMat: THREE.Material,
  spikeMat: THREE.Material,
  sideSign: 1 | -1,
  scale = 1,
  withSpikes = true,
): THREE.Group {
  const g = new THREE.Group();

  // Upper curved armor shell
  const domeGeo = cachedGeo('pauldron_dome', () => new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58));
  const upper = rb.mesh(domeGeo, armorMat, [0, 0.04, 0], [0, 0, -sideSign * 0.25], [1.18, 0.92, 1.08]);
  g.add(upper);

  // Lower overlapping lame plate
  const lower = rb.mesh(domeGeo, armorMat, [sideSign * 0.06, -0.06, 0], [0, 0, -sideSign * 0.48], [1.05, 0.72, 0.98]);
  g.add(lower);

  // Gilded/bronze rim crescent
  const rimGeo = cachedGeo('pauldron_rim', () => new THREE.TorusGeometry(0.24, 0.026, 6, 14, Math.PI * 1.15));
  const rim = rb.mesh(
    rimGeo,
    trimMat,
    [sideSign * 0.03, -0.01, 0],
    [Math.PI * 0.5, sideSign * 0.32, sideSign > 0 ? -Math.PI * 0.08 : Math.PI * 0.92],
  );
  g.add(rim);

  if (withSpikes) {
    const spikeGeo = cachedGeo('pauldron_spike', () => new THREE.ConeGeometry(0.042, 0.26, 6));
    const sp1 = rb.mesh(spikeGeo, spikeMat, [sideSign * 0.14, 0.18, 0.02], [0.06, 0, -sideSign * 0.58]);
    const sp2 = rb.mesh(spikeGeo, spikeMat, [sideSign * 0.08, 0.19, -0.11], [-0.28, 0, -sideSign * 0.35], [0.78, 0.82, 0.78]);
    g.add(sp1, sp2);
  }

  g.scale.setScalar(scale);
  return g;
}

function buildArmoredLeg(
  rb: RigBuilder,
  thighMat: THREE.Material,
  plateMat: THREE.Material,
  trimMat: THREE.Material,
  bootMat: THREE.Material,
  legLength = 0.96,
): THREE.Group {
  const leg = new THREE.Group();
  const s = legLength / 0.96;

  // Thigh
  const thighGeo = cachedGeo('hero_thigh', () => new THREE.CylinderGeometry(0.135, 0.115, 0.42, 9));
  leg.add(rb.mesh(thighGeo, thighMat, [0, -0.22 * s, 0], undefined, [1, s, 1]));

  // Knee poleyn
  const kneeGeo = cachedGeo('hero_knee', () => new THREE.OctahedronGeometry(0.11, 1));
  leg.add(rb.mesh(kneeGeo, trimMat, [0, -0.45 * s, 0.06], [0, 0, 0], [0.95, 1.08, 0.72]));

  // Shin greave
  const shinGeo = cachedGeo('hero_shin', () => new THREE.CylinderGeometry(0.112, 0.095, 0.38, 9));
  leg.add(rb.mesh(shinGeo, plateMat, [0, -0.66 * s, 0], undefined, [1, s, 1]));

  // Armored sabaton boot grounded at y = -legLength
  const bootGeo = cachedGeo('hero_boot', () => new THREE.BoxGeometry(0.19, 0.16, 0.34));
  leg.add(rb.mesh(bootGeo, bootMat, [0, -0.88 * s, 0.055], undefined, [1, s, 1]));

  // Beveled steel toe cap
  const toeGeo = cachedGeo('hero_toe', () => new THREE.ConeGeometry(0.095, 0.14, 5));
  leg.add(rb.mesh(toeGeo, trimMat, [0, -0.90 * s, 0.25], [Math.PI * 0.5, 0, 0], [1.0, 1.0, 0.72]));

  return leg;
}

function buildDivineHalo(): { group: THREE.Group; mat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffd562,
    emissive: 0xff981a,
    emissiveIntensity: 2.0,
    roughness: 0.18,
    metalness: 0.92,
    transparent: true,
    opacity: 0.94,
  });

  const ringGeo = cachedGeo('divine_halo_ring', () => new THREE.TorusGeometry(0.72, 0.032, 8, 28));
  const outerRing = new THREE.Mesh(ringGeo, mat);
  outerRing.castShadow = false;
  group.add(outerRing);

  const innerRingGeo = cachedGeo('divine_halo_inner', () => new THREE.TorusGeometry(0.55, 0.018, 6, 24));
  const innerRing = new THREE.Mesh(innerRingGeo, mat);
  innerRing.castShadow = false;
  group.add(innerRing);

  const rayGeo = cachedGeo('divine_halo_ray', () => new THREE.ConeGeometry(0.048, 0.28, 4));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ray = new THREE.Mesh(rayGeo, mat);
    const len = i % 2 === 0 ? 1.15 : 0.78;
    ray.position.set(Math.cos(a) * 0.84, Math.sin(a) * 0.84, 0);
    ray.rotation.z = a - Math.PI * 0.5;
    ray.scale.set(1, len, 0.6);
    ray.castShadow = false;
    group.add(ray);
  }

  group.visible = false;
  return { group, mat };
}

interface HeroWingBundle {
  root: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  tier2GroupL: THREE.Group;
  tier2GroupR: THREE.Group;
  tier3GroupL: THREE.Group;
  tier3GroupR: THREE.Group;
  seraphHalo: THREE.Mesh;
  outerMat: THREE.MeshStandardMaterial;
  innerMat: THREE.MeshStandardMaterial;
}

/**
 * Iconic MU Online / Legend of Mir Translucent Multi-Feather Energy Wings.
 * Warrior: Fiery Crimson-Gold Demon/Archangel Wings
 * Mage: Sapphire-Cyan Celestial Arcane Wings
 * Summoner: Emerald-Violet Phantom Spirit Wings
 */
function buildHeroEnergyWings(classId: HeroClassId): HeroWingBundle {
  const palette =
    classId === 'warrior'
      ? { outer: 0xff6622, outerEm: 0xff4411, inner: 0xffcc44, innerEm: 0xffa822, arch: 0xd49a3a }
      : classId === 'mage'
        ? { outer: 0x44aaff, outerEm: 0x1e88ff, inner: 0xa8e8ff, innerEm: 0x62d4ff, arch: 0xd8c070 }
        : { outer: 0x38e89b, outerEm: 0x1cd884, inner: 0xb466ff, innerEm: 0x983dff, arch: 0xcab068 };

  const root = new THREE.Group();
  root.position.set(0, 1.66, -0.32);

  const archMat = new THREE.MeshStandardMaterial({
    color: palette.arch,
    emissive: palette.outerEm,
    emissiveIntensity: 0.45,
    metalness: 0.88,
    roughness: 0.24,
  });

  const outerMat = new THREE.MeshStandardMaterial({
    color: palette.outer,
    emissive: palette.outerEm,
    emissiveIntensity: 1.55,
    transparent: true,
    opacity: 0.62,
    roughness: 0.16,
    metalness: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const innerMat = new THREE.MeshStandardMaterial({
    color: palette.inner,
    emissive: palette.innerEm,
    emissiveIntensity: 2.15,
    transparent: true,
    opacity: 0.72,
    roughness: 0.14,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  // Central gilded wing-root crest clasp between shoulder blades
  const clasp = new THREE.Mesh(cachedGeo('hw_clasp', () => new THREE.OctahedronGeometry(0.14, 0)), innerMat);
  clasp.scale.set(0.9, 1.35, 0.55);
  clasp.castShadow = false;
  root.add(clasp);

  const buildOneWing = (side: 1 | -1): { wing: THREE.Group; tier2: THREE.Group; tier3: THREE.Group } => {
    const wing = new THREE.Group();
    wing.position.set(side * 0.14, 0.04, -0.02);

    // Sculpted curving metallic wing spine arch
    const archGeo = cachedGeo(`hw_arch_${side}`, () =>
      createTaperedCurveGeometry(
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(side * 0.52, 0.42, -0.14),
          new THREE.Vector3(side * 1.18, 0.62, -0.26),
        ],
        0.055,
        0.018,
        10,
        6,
      ),
    );
    const archMesh = new THREE.Mesh(archGeo, archMat);
    archMesh.castShadow = false;
    wing.add(archMesh);

    // 5 Primary Translucent Energy Feathers fanning dynamically from the wing arch!
    const primaryConfigs: Array<{ x: number; y: number; z: number; len: number; w: number; rz: number; ry: number }> = [
      { x: 0.92, y: 0.56, z: -0.22, len: 1.05, w: 0.24, rz: 0.24, ry: -0.20 },
      { x: 0.76, y: 0.44, z: -0.18, len: 1.14, w: 0.26, rz: -0.04, ry: -0.18 },
      { x: 0.58, y: 0.30, z: -0.14, len: 1.04, w: 0.25, rz: -0.34, ry: -0.16 },
      { x: 0.40, y: 0.16, z: -0.10, len: 0.88, w: 0.23, rz: -0.66, ry: -0.14 },
      { x: 0.24, y: 0.02, z: -0.06, len: 0.72, w: 0.20, rz: -0.98, ry: -0.12 },
    ];
    for (const c of primaryConfigs) {
      const m = new THREE.Mesh(createEnergyFeatherGeo(c.len, c.w), outerMat);
      m.position.set(side * c.x, c.y, c.z);
      m.rotation.set(0, side * c.ry, side * c.rz);
      if (side < 0) m.scale.x = -1;
      m.castShadow = false;
      wing.add(m);
    }

    // 3 Brighter Inner Luminous Core Feathers creating MU-style radiant depth
    const innerConfigs: Array<{ x: number; y: number; z: number; len: number; w: number; rz: number }> = [
      { x: 0.56, y: 0.38, z: -0.12, len: 0.78, w: 0.18, rz: 0.14 },
      { x: 0.42, y: 0.24, z: -0.09, len: 0.76, w: 0.18, rz: -0.20 },
      { x: 0.26, y: 0.10, z: -0.06, len: 0.62, w: 0.16, rz: -0.56 },
    ];
    for (const c of innerConfigs) {
      const m = new THREE.Mesh(createEnergyFeatherGeo(c.len, c.w), innerMat);
      m.position.set(side * c.x, c.y, c.z);
      m.rotation.set(0, -side * 0.12, side * c.rz);
      if (side < 0) m.scale.x = -1;
      m.castShadow = false;
      wing.add(m);
    }

    // Tier-2 Grand Seraph / Overlord Plumes (unlocked at Lv.15+ or Weapon +5+)
    const tier2 = new THREE.Group();
    const grandUpper = new THREE.Mesh(createEnergyFeatherGeo(1.42, 0.30), innerMat);
    grandUpper.position.set(side * 0.96, 0.62, -0.24);
    grandUpper.rotation.set(0, -side * 0.26, side * 0.44);
    if (side < 0) grandUpper.scale.x = -1;
    grandUpper.castShadow = false;
    tier2.add(grandUpper);

    const grandMid = new THREE.Mesh(createEnergyFeatherGeo(1.36, 0.28), outerMat);
    grandMid.position.set(side * 0.84, 0.46, -0.22);
    grandMid.rotation.set(0, -side * 0.24, side * 0.12);
    if (side < 0) grandMid.scale.x = -1;
    grandMid.castShadow = false;
    tier2.add(grandMid);

    const grandLower = new THREE.Mesh(createEnergyFeatherGeo(1.06, 0.24), innerMat);
    grandLower.position.set(side * 0.34, -0.04, -0.08);
    grandLower.rotation.set(0, -side * 0.16, -side * 1.18);
    if (side < 0) grandLower.scale.x = -1;
    grandLower.castShadow = false;
    tier2.add(grandLower);

    tier2.visible = false;
    wing.add(tier2);

    // Tier-3 Mythic Crimson-Gold 6-Wing Seraph Crown Plumes!
    const tier3 = new THREE.Group();
    const seraphMat = new THREE.MeshStandardMaterial({
      color: 0xff6238,
      emissive: 0xff9e3b,
      emissiveIntensity: 2.1,
      roughness: 0.2,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });
    const seraphUpper = new THREE.Mesh(createEnergyFeatherGeo(1.72, 0.34), seraphMat);
    seraphUpper.position.set(side * 1.12, 0.96, -0.32);
    seraphUpper.rotation.set(0, -side * 0.32, side * 0.68);
    if (side < 0) seraphUpper.scale.x = -1;
    seraphUpper.castShadow = false;
    tier3.add(seraphUpper);

    const seraphMid = new THREE.Mesh(createEnergyFeatherGeo(1.56, 0.30), seraphMat);
    seraphMid.position.set(side * 1.18, 0.34, -0.30);
    seraphMid.rotation.set(0, -side * 0.28, -side * 0.08);
    if (side < 0) seraphMid.scale.x = -1;
    seraphMid.castShadow = false;
    tier3.add(seraphMid);

    const seraphLower = new THREE.Mesh(createEnergyFeatherGeo(1.32, 0.26), seraphMat);
    seraphLower.position.set(side * 0.56, -0.26, -0.16);
    seraphLower.rotation.set(0, -side * 0.22, -side * 1.42);
    if (side < 0) seraphLower.scale.x = -1;
    seraphLower.castShadow = false;
    tier3.add(seraphLower);

    tier3.visible = false;
    wing.add(tier3);

    root.add(wing);
    return { wing, tier2, tier3 };
  };

  const left = buildOneWing(1);
  const right = buildOneWing(-1);

  const seraphHalo = new THREE.Mesh(
    cachedGeo('seraph_halo', () => new THREE.TorusGeometry(0.56, 0.036, 10, 32)),
    new THREE.MeshStandardMaterial({
      color: 0xffd86b,
      emissive: 0xff8028,
      emissiveIntensity: 2.2,
      roughness: 0.18,
      metalness: 0.85,
    }),
  );
  seraphHalo.position.set(0, 0.34, -0.14);
  seraphHalo.visible = false;
  root.add(seraphHalo);

  root.visible = false;

  return {
    root,
    leftWing: left.wing,
    rightWing: right.wing,
    tier2GroupL: left.tier2,
    tier2GroupR: right.tier2,
    tier3GroupL: left.tier3,
    tier3GroupR: right.tier3,
    seraphHalo,
    outerMat,
    innerMat,
  };
}

// ---------------------------------------------------------------------------
// 1. PLAYABLE HEROES (createHeroRig)
// ---------------------------------------------------------------------------
interface HeroExtras {
  weaponGlowMat: THREE.MeshStandardMaterial;
  weaponGlowMesh: THREE.Group;
  divineHalo: THREE.Group;
  heroWings: HeroWingBundle;
  auraRing: THREE.Group;
  auraMats: THREE.MeshBasicMaterial[];
  whirlwindDisc?: THREE.Group;
  mageOrb?: THREE.Group;
  mageSigil?: THREE.Group;
  summonerGrimoire?: THREE.Group;
  summonerOrb?: THREE.Group;
  summonerPageMat?: THREE.MeshStandardMaterial;
  capeTail?: THREE.Object3D;
}

function buildWarriorHero(): { rig: AnimatedRig; extras: HeroExtras } {
  const rb = new RigBuilder();

  const darkSteel = rb.mat(0x4f5c73, { metalness: 0.86, roughness: 0.28, surface: 'metal' });
  const brightSteel = rb.mat(0xa8b6cc, { metalness: 0.92, roughness: 0.22, surface: 'metal' });
  const bronzeTrim = rb.mat(0xe6b454, { metalness: 0.90, roughness: 0.22, surface: 'metal' });
  const darkLeather = rb.mat(0x3e2d24, { metalness: 0.10, roughness: 0.82, surface: 'cloth' });
  const crimsonCloth = rb.mat(0xa61d24, { metalness: 0.08, roughness: 0.78, side: THREE.DoubleSide, surface: 'cloth' });
  const visorGlow = rb.mat(0xff9c2b, {
    emissive: 0xff7b14,
    emissiveIntensity: 2.4,
    roughness: 0.15,
    metalness: 0.1,
  });
  const runeAmber = rb.mat(0xffb547, {
    emissive: 0xff6e1a,
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.4,
  });

  // Legs (hips at y = 0.96, feet at y = 0)
  const leftLeg = buildArmoredLeg(rb, darkLeather, darkSteel, bronzeTrim, darkSteel, 0.96);
  leftLeg.position.set(0.20, 0.96, 0);
  rb.body.add(leftLeg);

  const rightLeg = buildArmoredLeg(rb, darkLeather, darkSteel, bronzeTrim, darkSteel, 0.96);
  rightLeg.position.set(-0.20, 0.96, 0);
  rb.body.add(rightLeg);

  // Pelvis & Heavy War Belt
  const pelvisGeo = cachedGeo('w_pelvis', () => new THREE.CylinderGeometry(0.32, 0.28, 0.26, 8));
  rb.body.add(rb.mesh(pelvisGeo, darkLeather, [0, 1.04, 0], undefined, [1.15, 1, 0.82]));

  const beltGeo = cachedGeo('w_belt', () => new THREE.BoxGeometry(0.72, 0.15, 0.50));
  rb.body.add(rb.mesh(beltGeo, bronzeTrim, [0, 1.12, 0]));

  // Ornate belt buckle
  const buckleGeo = cachedGeo('w_buckle', () => new THREE.OctahedronGeometry(0.11, 0));
  rb.body.add(rb.mesh(buckleGeo, runeAmber, [0, 1.12, 0.26], [0, 0, Math.PI * 0.25], [1.1, 0.95, 0.5]));

  // Crimson Front & Back War Tabard + Armored Hip Tassets
  const tabardGeo = cachedGeo('w_tabard', () => createCapeGeo(0.28, 0.34, 0.62));
  rb.body.add(rb.mesh(tabardGeo, crimsonCloth, [0, 1.06, 0.25], [0.06, 0, 0]));
  rb.body.add(rb.mesh(tabardGeo, crimsonCloth, [0, 1.06, -0.24], [-0.08, 0, 0]));

  const tassetGeo = cachedGeo('w_tasset', () => new THREE.BoxGeometry(0.10, 0.42, 0.36));
  rb.body.add(rb.mesh(tassetGeo, darkSteel, [0.36, 0.88, 0], [0, 0, 0.22]));
  rb.body.add(rb.mesh(tassetGeo, darkSteel, [-0.36, 0.88, 0], [0, 0, -0.22]));

  // Broad Layered V-Shaped Sculpted Gothic Cuirass with Fluted Ribs & Gold War-Emblem
  const chestGeo = createSculptedTorsoGeo('w_cuirass_v6', 0.31, 0.27, 0.45, 0.49, 0.72);
  rb.body.add(rb.mesh(chestGeo, darkSteel, [0, 1.48, 0], undefined, [1.12, 1, 0.82]));

  // Front sculpted pectoral plates + metallic rib ridges
  const pecGeo = cachedGeo('w_pec', () => new THREE.BoxGeometry(0.34, 0.30, 0.17));
  rb.body.add(rb.mesh(pecGeo, brightSteel, [0.17, 1.56, 0.25], [-0.14, 0.22, -0.06]));
  rb.body.add(rb.mesh(pecGeo, brightSteel, [-0.17, 1.56, 0.25], [-0.14, -0.22, 0.06]));
  // Central sternum armor ridge & lower segmented rib bands
  rb.body.add(rb.mesh(cachedGeo('w_sternum', () => new THREE.BoxGeometry(0.085, 0.56, 0.12)), bronzeTrim, [0, 1.46, 0.31]));
  const ribPlateGeo = cachedGeo('w_ribplate', () => new THREE.BoxGeometry(0.56, 0.08, 0.14));
  rb.body.add(rb.mesh(ribPlateGeo, brightSteel, [0, 1.34, 0.27], [0.06, 0, 0]));
  rb.body.add(rb.mesh(ribPlateGeo, darkSteel, [0, 1.24, 0.25], [0.08, 0, 0], [0.88, 1, 1]));

  // Gilded War-Emblem Medallion & Glowing Chest Rune Core
  rb.body.add(rb.mesh(cachedGeo('w_medallion', () => new THREE.TorusGeometry(0.125, 0.028, 6, 12)), bronzeTrim, [0, 1.55, 0.33]));
  const coreGeo = cachedGeo('w_chest_core', () => new THREE.OctahedronGeometry(0.105, 0));
  rb.body.add(rb.mesh(coreGeo, runeAmber, [0, 1.55, 0.35], [0, 0, 0], [0.9, 1.28, 0.45]));

  // Armored Gorget Collar
  const gorgetGeo = cachedGeo('w_gorget', () => new THREE.TorusGeometry(0.24, 0.075, 7, 14));
  rb.body.add(rb.mesh(gorgetGeo, bronzeTrim, [0, 1.81, 0.02], [Math.PI * 0.5, 0, 0]));

  // Flowing Crimson War Cape (articulated 2-segment)
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.78, -0.28);
  const capeUpper = rb.mesh(
    cachedGeo('w_cape_u', () => createCapeGeo(0.76, 0.88, 0.72)),
    crimsonCloth,
    [0, 0, 0],
    [0.16, 0, 0],
  );
  capePivot.add(capeUpper);
  const capeTail = new THREE.Group();
  capeTail.position.set(0, -0.68, -0.11);
  capeTail.add(
    rb.mesh(
      cachedGeo('w_cape_l', () => createCapeGeo(0.84, 1.06, 0.74)),
      crimsonCloth,
      [0, 0, 0],
      [0.08, 0, 0],
    ),
  );
  // Gold hem trim strip
  capeTail.add(
    rb.mesh(
      cachedGeo('w_cape_hem', () => new THREE.BoxGeometry(0.92, 0.05, 0.055)),
      bronzeTrim,
      [0, -0.68, 0.03],
    ),
  );
  capePivot.add(capeTail);
  rb.body.add(capePivot);

  // Horned Greathelm Head with Gleaming Silver-Gold T-Crest & Glowing Eyes
  const head = new THREE.Group();
  head.position.set(0, 1.90, 0.02);
  const helmGeo = cachedGeo('w_helm', () => new THREE.CylinderGeometry(0.21, 0.24, 0.42, 8));
  head.add(rb.mesh(helmGeo, darkSteel, [0, 0.21, 0], [0, Math.PI / 8, 0]));
  const domeGeo = cachedGeo('w_helm_dome', () => new THREE.SphereGeometry(0.22, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.55));
  head.add(rb.mesh(domeGeo, brightSteel, [0, 0.38, 0]));

  // Angled faceplate + sharp silver-gold T-crest & nasal guard
  const faceGeo = cachedGeo('w_faceplate', () => new THREE.ConeGeometry(0.19, 0.35, 4));
  head.add(rb.mesh(faceGeo, brightSteel, [0, 0.19, 0.14], [Math.PI, Math.PI * 0.25, 0], [1.12, 1, 0.68]));
  // Gleaming T-Crest (dorsal blade + brow bar + nasal spine)
  const crestGeo = cachedGeo('w_helm_crest', () => new THREE.BoxGeometry(0.065, 0.22, 0.48));
  head.add(rb.mesh(crestGeo, bronzeTrim, [0, 0.50, -0.02], [-0.14, 0, 0]));
  head.add(rb.mesh(cachedGeo('w_t_brow', () => new THREE.BoxGeometry(0.36, 0.065, 0.085)), bronzeTrim, [0, 0.31, 0.21]));
  head.add(rb.mesh(cachedGeo('w_t_nasal', () => new THREE.BoxGeometry(0.052, 0.24, 0.075)), brightSteel, [0, 0.20, 0.23]));

  // Dark recessed visor slit + blazing amber-gold eyes
  const visorSlotMat = rb.mat(0x0c0b10, { roughness: 0.95 });
  head.add(rb.mesh(cachedGeo('w_visor_bg', () => new THREE.BoxGeometry(0.28, 0.068, 0.06)), visorSlotMat, [0, 0.24, 0.20]));
  const eyeGeo = cachedGeo('w_eye', () => new THREE.BoxGeometry(0.085, 0.036, 0.045));
  head.add(rb.mesh(eyeGeo, visorGlow, [0.082, 0.245, 0.225], [0, 0, -0.12], undefined, false));
  head.add(rb.mesh(eyeGeo, visorGlow, [-0.082, 0.245, 0.225], [0, 0, 0.12], undefined, false));

  // Sweeping Steel Bull/Demon Horns
  const hornLGeo = cachedGeo('w_horn_L', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0.17, 0.34, 0.02),
        new THREE.Vector3(0.36, 0.43, 0.06),
        new THREE.Vector3(0.45, 0.62, 0.14),
        new THREE.Vector3(0.38, 0.78, 0.18),
      ],
      0.068,
      0.012,
      12,
      7,
    ),
  );
  const hornRGeo = cachedGeo('w_horn_R', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(-0.17, 0.34, 0.02),
        new THREE.Vector3(-0.36, 0.43, 0.06),
        new THREE.Vector3(-0.45, 0.62, 0.14),
        new THREE.Vector3(-0.38, 0.78, 0.18),
      ],
      0.068,
      0.012,
      12,
      7,
    ),
  );
  head.add(rb.mesh(hornLGeo, bronzeTrim));
  head.add(rb.mesh(hornRGeo, bronzeTrim));
  rb.body.add(head);

  // Arms + Heavy Spiked Pauldrons
  const upperArmGeo = cachedGeo('w_uarm', () => new THREE.CylinderGeometry(0.12, 0.105, 0.36, 8));
  const forearmGeo = cachedGeo('w_farm', () => new THREE.CylinderGeometry(0.115, 0.095, 0.38, 8));
  const fistGeo = cachedGeo('w_fist', () => new THREE.BoxGeometry(0.16, 0.17, 0.18));

  const leftArm = new THREE.Group();
  leftArm.position.set(0.50, 1.70, 0);
  leftArm.add(buildSpikedPauldron(rb, darkSteel, bronzeTrim, brightSteel, 1, 1.24, true));
  leftArm.add(rb.mesh(upperArmGeo, darkLeather, [0.05, -0.22, 0], [0, 0, 0.08]));
  leftArm.add(rb.mesh(forearmGeo, darkSteel, [0.08, -0.52, 0.06], [-0.28, 0, 0.06]));
  leftArm.add(rb.mesh(fistGeo, bronzeTrim, [0.08, -0.74, 0.13]));
  // Armored vambrace crest on left arm
  leftArm.add(rb.mesh(createShieldGeo(0.32, 0.44, false), darkSteel, [0.16, -0.52, 0.08], [-0.25, Math.PI * 0.45, 0]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.50, 1.70, 0);
  rightArm.add(buildSpikedPauldron(rb, darkSteel, bronzeTrim, brightSteel, -1, 1.24, true));
  rightArm.add(rb.mesh(upperArmGeo, darkLeather, [-0.05, -0.22, 0], [0, 0, -0.08]));
  rightArm.add(rb.mesh(forearmGeo, darkSteel, [-0.08, -0.52, 0.06], [-0.28, 0, -0.06]));
  rightArm.add(rb.mesh(fistGeo, bronzeTrim, [-0.08, -0.74, 0.13]));
  rb.body.add(rightArm);

  // Massive Ornate Runed Greatsword in weaponPivot
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.08, -0.74, 0.15);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, 0.08);

  // Pommel & Grip
  weaponPivot.add(rb.mesh(cachedGeo('gs_pommel', () => new THREE.OctahedronGeometry(0.085, 0)), bronzeTrim, [0, -0.34, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('gs_grip', () => new THREE.CylinderGeometry(0.042, 0.045, 0.36, 7)), darkLeather, [0, -0.14, 0]));

  // Winged Ornate Crossguard
  weaponPivot.add(rb.mesh(cachedGeo('gs_guard', () => new THREE.BoxGeometry(0.56, 0.10, 0.11)), bronzeTrim, [0, 0.06, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('gs_guard_wing', () => new THREE.ConeGeometry(0.06, 0.22, 4)), bronzeTrim, [0.30, 0.12, 0], [0, 0, -0.45]));
  weaponPivot.add(rb.mesh(cachedGeo('gs_guard_wing', () => new THREE.ConeGeometry(0.06, 0.22, 4)), bronzeTrim, [-0.30, 0.12, 0], [0, 0, 0.45]));
  weaponPivot.add(rb.mesh(cachedGeo('gs_gem', () => new THREE.OctahedronGeometry(0.072, 0)), runeAmber, [0, 0.06, 0.06], undefined, [1, 1.2, 0.6]));

  // Broad Legendary Beveled Greatsword Blade + Bright Central Rune Fuller
  const bladeGeo = createSwordBladeGeo(1.68, 0.34, 0.052);
  weaponPivot.add(rb.mesh(bladeGeo, brightSteel, [0, 0.11, 0]));
  // Darkened central fuller bevel channel framing the bright glowing rune strip
  weaponPivot.add(rb.mesh(cachedGeo('gs_fuller_bg', () => new THREE.BoxGeometry(0.13, 1.28, 0.062)), darkSteel, [0, 0.78, 0]));

  // Vivid Glowing Runic Fuller Inlay & Twin Runic Etch Diamonds
  const runeStripGeo = cachedGeo('gs_rune', () => new THREE.BoxGeometry(0.068, 1.24, 0.078));
  weaponPivot.add(rb.mesh(runeStripGeo, runeAmber, [0, 0.78, 0], undefined, undefined, false));
  const runeNodeGeo = cachedGeo('gs_rnode', () => new THREE.OctahedronGeometry(0.072, 0));
  weaponPivot.add(rb.mesh(runeNodeGeo, runeAmber, [0, 0.42, 0], undefined, [1.15, 1.4, 0.7], false));
  weaponPivot.add(rb.mesh(runeNodeGeo, runeAmber, [0, 0.92, 0], undefined, [1.05, 1.35, 0.65], false));

  // Weapon Enhancement Glow Shell
  const weaponGlowMesh = new THREE.Group();
  const weaponGlowMat = new THREE.MeshStandardMaterial({
    color: 0x6ec6ff,
    emissive: 0x3da8ff,
    emissiveIntensity: 1.8,
    transparent: true,
    opacity: 0.42,
    roughness: 0.15,
    metalness: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glowShell = new THREE.Mesh(createSwordBladeGeo(1.78, 0.44, 0.105), weaponGlowMat);
  glowShell.position.set(0, 0.08, 0);
  glowShell.castShadow = false;
  weaponGlowMesh.add(glowShell);
  weaponGlowMesh.visible = false;
  weaponPivot.add(weaponGlowMesh);

  rightArm.add(weaponPivot);

  // Whirlwind Blazing Slash Disc (attached to body, hidden unless whirlwindTimer > 0)
  const whirlwindDisc = new THREE.Group();
  whirlwindDisc.position.set(0, 1.25, 0);
  const wwOuterMat = new THREE.MeshBasicMaterial({
    color: 0xffa838,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const wwInnerMat = new THREE.MeshBasicMaterial({
    color: 0xfff0b8,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const wwRing1 = new THREE.Mesh(
    cachedGeo('ww_disc_1', () => {
      const g = new THREE.RingGeometry(1.15, 2.35, 28, 1, 0, Math.PI * 1.45);
      g.rotateX(-Math.PI * 0.5);
      return g;
    }),
    wwOuterMat,
  );
  const wwRing2 = new THREE.Mesh(
    cachedGeo('ww_disc_2', () => {
      const g = new THREE.RingGeometry(1.45, 2.55, 28, 1, Math.PI, Math.PI * 1.15);
      g.rotateX(-Math.PI * 0.5);
      return g;
    }),
    wwInnerMat,
  );
  wwRing2.position.y = 0.08;
  whirlwindDisc.add(wwRing1, wwRing2);
  whirlwindDisc.visible = false;
  rb.body.add(whirlwindDisc);

  // MU Online Translucent Energy Wings (Crimson-Gold Demon/Archangel)
  const heroWings = buildHeroEnergyWings('warrior');
  rb.body.add(heroWings.root);

  // Divine +10 Halo & Underfoot Shrine Buff Ring
  const { group: divineHalo } = buildDivineHalo();
  divineHalo.position.set(0, 1.88, -0.34);
  rb.body.add(divineHalo);

  const { group: auraRing, materials: auraMats } = createRuneAuraRing(1.05, 0xff9a38, false);
  auraRing.visible = false;
  rb.root.add(auraRing);

  const rig = rb.finalize(2.4, {
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponPivot,
    cape: capePivot,
    wingsLeft: heroWings.leftWing,
    wingsRight: heroWings.rightWing,
    auraRing,
    weaponGlowMesh,
    divineHalo,
  });

  return {
    rig,
    extras: {
      weaponGlowMat,
      weaponGlowMesh,
      divineHalo,
      heroWings,
      auraRing,
      auraMats,
      whirlwindDisc,
      capeTail,
    },
  };
}

function buildMageHero(): { rig: AnimatedRig; extras: HeroExtras } {
  const rb = new RigBuilder();

  const sapphireRobe = rb.mat(0x1b4294, { metalness: 0.16, roughness: 0.72, side: THREE.DoubleSide });
  const deepVelvet = rb.mat(0x0f2152, { metalness: 0.12, roughness: 0.80, side: THREE.DoubleSide });
  const goldTrim = rb.mat(0xefc558, { metalness: 0.92, roughness: 0.20 });
  const ebonyWood = rb.mat(0x281e24, { metalness: 0.18, roughness: 0.68 });
  const arcaneBlue = rb.mat(0x66e0ff, {
    emissive: 0x2eb4ff,
    emissiveIntensity: 2.7,
    roughness: 0.12,
    metalness: 0.15,
  });
  const flameCore = rb.mat(0xffaa44, {
    emissive: 0xff6218,
    emissiveIntensity: 2.8,
    roughness: 0.14,
    metalness: 0.1,
  });

  // Legs beneath split robe skirt
  const leftLeg = buildArmoredLeg(rb, deepVelvet, deepVelvet, goldTrim, ebonyWood, 0.92);
  leftLeg.position.set(0.16, 0.92, 0);
  rb.body.add(leftLeg);

  const rightLeg = buildArmoredLeg(rb, deepVelvet, deepVelvet, goldTrim, ebonyWood, 0.92);
  rightLeg.position.set(-0.16, 0.92, 0);
  rb.body.add(rightLeg);

  // Layered Arcane Battle-Robe Skirt (Sculpted Fluted Bell Drape)
  const skirtGeo = createSculptedRobeGeo('m_skirt_v6', 0.25, 0.40, 0.56, 0.94);
  rb.body.add(rb.mesh(skirtGeo, sapphireRobe, [0, 0.56, 0]));
  const skirtTrimGeo = cachedGeo('m_skirt_trim', () => new THREE.TorusGeometry(0.55, 0.038, 8, 22));
  rb.body.add(rb.mesh(skirtTrimGeo, goldTrim, [0, 0.12, 0], [Math.PI * 0.5, 0, 0]));
  rb.body.add(rb.mesh(cachedGeo('m_skirt_glow', () => new THREE.TorusGeometry(0.51, 0.018, 8, 22)), arcaneBlue, [0, 0.18, 0], [Math.PI * 0.5, 0, 0], undefined, false));

  // Gold-embroidered Front Stole & Belt Sash
  const stoleGeo = cachedGeo('m_stole', () => createCapeGeo(0.22, 0.28, 0.86));
  rb.body.add(rb.mesh(stoleGeo, goldTrim, [0, 1.02, 0.26], [-0.14, 0, 0]));
  rb.body.add(rb.mesh(cachedGeo('m_sash', () => new THREE.TorusGeometry(0.27, 0.065, 8, 18)), goldTrim, [0, 1.04, 0], [Math.PI * 0.5, 0, 0]));

  // Regal Sculpted Tunic Torso
  const torsoGeo = createSculptedTorsoGeo('m_torso_v6', 0.26, 0.23, 0.35, 0.39, 0.72);
  rb.body.add(rb.mesh(torsoGeo, sapphireRobe, [0, 1.42, 0], undefined, [1.05, 1, 0.80]));
  // Ornate gilded V-chest overlay + glowing sternum mana crystal
  rb.body.add(rb.mesh(cachedGeo('m_vtrim', () => new THREE.ConeGeometry(0.28, 0.52, 4)), goldTrim, [0, 1.48, 0.21], [Math.PI, Math.PI * 0.25, 0], [1, 1, 0.25]));
  rb.body.add(rb.mesh(cachedGeo('m_brooch', () => new THREE.OctahedronGeometry(0.095, 0)), arcaneBlue, [0, 1.56, 0.28], undefined, [0.9, 1.25, 0.55]));

  // High Gothic Flaring Collar
  const collarGeo = cachedGeo('m_collar', () => new THREE.CylinderGeometry(0.38, 0.24, 0.36, 9, 1, true, Math.PI * 0.25, Math.PI * 1.5));
  rb.body.add(rb.mesh(collarGeo, deepVelvet, [0, 1.88, -0.02], [-0.12, Math.PI, 0]));
  const collarRim = cachedGeo('m_collar_rim', () => new THREE.TorusGeometry(0.37, 0.025, 6, 14, Math.PI * 1.45));
  rb.body.add(rb.mesh(collarRim, goldTrim, [0, 2.04, -0.05], [Math.PI * 0.5 - 0.12, 0, Math.PI * 0.28]));

  // Floating Arcane Shoulder Sigil Ring (animated!)
  const mageSigil = new THREE.Group();
  mageSigil.position.set(0, 1.86, -0.26);
  const sigilRingMat = new THREE.MeshBasicMaterial({
    color: 0x5ed6ff,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sRing = new THREE.Mesh(cachedGeo('m_sigil_ring', () => new THREE.TorusGeometry(0.46, 0.018, 6, 24)), sigilRingMat);
  mageSigil.add(sRing);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const node = new THREE.Mesh(cachedGeo('m_sigil_node', () => new THREE.OctahedronGeometry(0.055, 0)), arcaneBlue);
    node.position.set(Math.cos(a) * 0.46, Math.sin(a) * 0.46, 0);
    node.castShadow = false;
    mageSigil.add(node);
  }
  rb.body.add(mageSigil);

  // Flowing Sapphire Mantle Cape
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.72, -0.24);
  capePivot.add(rb.mesh(cachedGeo('m_cape', () => createCapeGeo(0.68, 0.96, 1.24)), deepVelvet, [0, 0, 0], [0.16, 0, 0]));
  rb.body.add(capePivot);

  // Pointed Wizard Hood/Helm with Glowing Arcane Eyes
  const head = new THREE.Group();
  head.position.set(0, 1.84, 0.02);
  // Shadowed inner face
  const faceVoid = rb.mat(0x090c18, { roughness: 0.95, metalness: 0.0 });
  head.add(rb.mesh(cachedGeo('m_face', () => new THREE.SphereGeometry(0.165, 10, 8)), faceVoid, [0, 0.16, 0.03]));
  // Glowing arcane eyes
  const eyeGeo = cachedGeo('m_eye', () => new THREE.SphereGeometry(0.032, 6, 6));
  head.add(rb.mesh(eyeGeo, arcaneBlue, [0.065, 0.18, 0.175], undefined, [1.2, 0.75, 0.6], false));
  head.add(rb.mesh(eyeGeo, arcaneBlue, [-0.065, 0.18, 0.175], undefined, [1.2, 0.75, 0.6], false));

  // Hood cowl & swept pointed wizard crown
  const cowlGeo = cachedGeo('m_cowl', () => new THREE.ConeGeometry(0.25, 0.42, 8));
  head.add(rb.mesh(cowlGeo, sapphireRobe, [0, 0.28, -0.02], [-0.22, Math.PI / 8, 0]));
  const hatTipGeo = cachedGeo('m_hattip', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0, 0.36, -0.03),
        new THREE.Vector3(0, 0.56, -0.11),
        new THREE.Vector3(0.02, 0.72, -0.26),
      ],
      0.16,
      0.015,
      10,
      7,
    ),
  );
  head.add(rb.mesh(hatTipGeo, sapphireRobe));
  // Gold diadem brow band
  head.add(rb.mesh(cachedGeo('m_brow', () => new THREE.TorusGeometry(0.19, 0.024, 6, 14, Math.PI)), goldTrim, [0, 0.27, 0.04], [0.22, 0, 0]));
  rb.body.add(head);

  // Arms with Gilded Mantle Pauldrons & Bell Sleeves
  const sleeveGeo = cachedGeo('m_sleeve', () => new THREE.CylinderGeometry(0.10, 0.155, 0.56, 8));
  const handGeo = cachedGeo('m_hand', () => new THREE.SphereGeometry(0.075, 7, 6));

  const leftArm = new THREE.Group();
  leftArm.position.set(0.41, 1.66, 0);
  leftArm.add(buildSpikedPauldron(rb, sapphireRobe, goldTrim, goldTrim, 1, 0.96, false));
  leftArm.add(rb.mesh(sleeveGeo, sapphireRobe, [0.05, -0.34, 0.04], [-0.18, 0, 0.12]));
  leftArm.add(rb.mesh(handGeo, goldTrim, [0.09, -0.64, 0.11]));
  // Floating miniature arcane wisp above left palm
  leftArm.add(rb.mesh(cachedGeo('m_palm_wisp', () => new THREE.OctahedronGeometry(0.075, 0)), arcaneBlue, [0.10, -0.58, 0.25], undefined, undefined, false));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.41, 1.66, 0);
  rightArm.add(buildSpikedPauldron(rb, sapphireRobe, goldTrim, goldTrim, -1, 0.96, false));
  rightArm.add(rb.mesh(sleeveGeo, sapphireRobe, [-0.05, -0.34, 0.04], [-0.18, 0, -0.12]));
  rightArm.add(rb.mesh(handGeo, goldTrim, [-0.09, -0.64, 0.11]));
  rb.body.add(rightArm);

  // Tall Crooked Eldritch Crystal Staff in weaponPivot
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.09, -0.62, 0.14);
  weaponPivot.rotation.set(0.24, 0, 0.06);

  const shaftGeo = cachedGeo('m_staff_shaft', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0, -0.92, 0),
        new THREE.Vector3(0.02, -0.25, 0.02),
        new THREE.Vector3(-0.04, 0.45, -0.02),
        new THREE.Vector3(0.05, 1.05, 0.04),
        new THREE.Vector3(0.0, 1.38, 0.08),
      ],
      0.042,
      0.056,
      16,
      7,
    ),
  );
  weaponPivot.add(rb.mesh(shaftGeo, ebonyWood));

  // Ornate Gold Crescent Cradle at Staff Head
  const cradleGeo = cachedGeo('m_cradle', () => new THREE.TorusGeometry(0.27, 0.044, 7, 16, Math.PI * 1.48));
  weaponPivot.add(rb.mesh(cradleGeo, goldTrim, [0, 1.56, 0.08], [0, 0, -Math.PI * 0.24]));
  // Prongs cradling crystal
  const prongGeo = cachedGeo('m_prong', () => new THREE.ConeGeometry(0.042, 0.30, 5));
  weaponPivot.add(rb.mesh(prongGeo, goldTrim, [0.22, 1.72, 0.08], [0, 0, 0.35]));
  weaponPivot.add(rb.mesh(prongGeo, goldTrim, [-0.22, 1.72, 0.08], [0, 0, -0.35]));

  // Radiant Orbiting Arcane-Fire Staff Crystal Core
  const mageOrb = new THREE.Group();
  mageOrb.position.set(0, 1.66, 0.08);
  mageOrb.add(rb.mesh(cachedGeo('m_orb_core', () => new THREE.OctahedronGeometry(0.21, 0)), flameCore, undefined, undefined, [0.95, 1.32, 0.95], false));
  mageOrb.add(rb.mesh(cachedGeo('m_orb_ring', () => new THREE.TorusGeometry(0.29, 0.022, 6, 18)), arcaneBlue, undefined, [Math.PI * 0.35, 0, 0], undefined, false));
  const orbShardGeo = cachedGeo('m_orb_shard', () => new THREE.OctahedronGeometry(0.068, 0));
  mageOrb.add(rb.mesh(orbShardGeo, arcaneBlue, [0.30, 0.08, 0], undefined, undefined, false));
  mageOrb.add(rb.mesh(orbShardGeo, arcaneBlue, [-0.30, -0.08, 0], undefined, undefined, false));
  weaponPivot.add(mageOrb);

  // Weapon Enhancement Glow Shell around staff head & shaft
  const weaponGlowMesh = new THREE.Group();
  const weaponGlowMat = new THREE.MeshStandardMaterial({
    color: 0x6ec6ff,
    emissive: 0x3da8ff,
    emissiveIntensity: 1.9,
    transparent: true,
    opacity: 0.45,
    roughness: 0.12,
    metalness: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const staffHalo = new THREE.Mesh(cachedGeo('m_staff_glow', () => new THREE.IcosahedronGeometry(0.28, 1)), weaponGlowMat);
  staffHalo.position.set(0, 1.62, 0.08);
  staffHalo.castShadow = false;
  weaponGlowMesh.add(staffHalo);
  weaponGlowMesh.visible = false;
  weaponPivot.add(weaponGlowMesh);

  rightArm.add(weaponPivot);

  // MU Online Translucent Energy Wings (Sapphire-Cyan Celestial Arcane)
  const heroWings = buildHeroEnergyWings('mage');
  rb.body.add(heroWings.root);

  const { group: divineHalo } = buildDivineHalo();
  divineHalo.position.set(0, 1.88, -0.34);
  rb.body.add(divineHalo);

  const { group: auraRing, materials: auraMats } = createRuneAuraRing(1.05, 0x4da8ff, false);
  auraRing.visible = false;
  rb.root.add(auraRing);

  const rig = rb.finalize(2.34, {
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponPivot,
    cape: capePivot,
    wingsLeft: heroWings.leftWing,
    wingsRight: heroWings.rightWing,
    auraRing,
    weaponGlowMesh,
    divineHalo,
  });

  return {
    rig,
    extras: {
      weaponGlowMat,
      weaponGlowMesh,
      divineHalo,
      heroWings,
      auraRing,
      auraMats,
      mageOrb,
      mageSigil,
    },
  };
}

function buildSummonerHero(): { rig: AnimatedRig; extras: HeroExtras } {
  const rb = new RigBuilder();

  // MU Online / Diablo Necromancer / Legend Taoist Fusion Palette
  const obsidianViolet = rb.mat(0x211438, { metalness: 0.16, roughness: 0.76, side: THREE.DoubleSide });
  const shadowVelvet = rb.mat(0x130c22, { metalness: 0.12, roughness: 0.84, side: THREE.DoubleSide });
  const boneGold = rb.mat(0xdcb868, { metalness: 0.88, roughness: 0.25 });
  const carvedBone = rb.mat(0xded6c0, { metalness: 0.10, roughness: 0.56 });
  const darkLeather = rb.mat(0x2a1c28, { metalness: 0.14, roughness: 0.78 });
  const parchmentMat = rb.mat(0xe6dcc2, { roughness: 0.82, metalness: 0.04 });
  const emeraldSpirit = rb.mat(0x42ffc8, {
    emissive: 0x1ee8a6,
    emissiveIntensity: 2.35,
    roughness: 0.14,
    metalness: 0.12,
  });
  const runeViolet = rb.mat(0xb86bff, {
    emissive: 0x8f33ff,
    emissiveIntensity: 1.85,
    roughness: 0.18,
    metalness: 0.15,
  });
  const grimoirePageMat = rb.mat(0x66ffd8, {
    emissive: 0x26f0b0,
    emissiveIntensity: 2.0,
    roughness: 0.2,
    metalness: 0.08,
  });

  // Articulated Legs striding cleanly beneath layered priest robe
  const leftLeg = buildArmoredLeg(rb, shadowVelvet, obsidianViolet, boneGold, shadowVelvet, 0.94);
  leftLeg.position.set(0.17, 0.94, 0);
  rb.body.add(leftLeg);

  const rightLeg = buildArmoredLeg(rb, shadowVelvet, obsidianViolet, boneGold, shadowVelvet, 0.94);
  rightLeg.position.set(-0.17, 0.94, 0);
  rb.body.add(rightLeg);

  // Layered Obsidian-Violet & Emerald-Trimmed Sculpted Priest Robe Skirt
  const skirtGeo = createSculptedRobeGeo('s_skirt_v6', 0.26, 0.42, 0.58, 0.96);
  rb.body.add(rb.mesh(skirtGeo, obsidianViolet, [0, 0.56, 0]));
  rb.body.add(rb.mesh(cachedGeo('s_hem_gold', () => new THREE.TorusGeometry(0.57, 0.036, 8, 22)), boneGold, [0, 0.10, 0], [Math.PI * 0.5, 0, 0]));
  rb.body.add(rb.mesh(cachedGeo('s_hem_em', () => new THREE.TorusGeometry(0.53, 0.020, 8, 22)), emeraldSpirit, [0, 0.17, 0], [Math.PI * 0.5, 0, 0], undefined, false));

  // Ornate Ritual Belt + Gilded Hanging Talismans & Spirit Seal
  rb.body.add(rb.mesh(cachedGeo('s_sash', () => new THREE.TorusGeometry(0.28, 0.068, 7, 14)), boneGold, [0, 1.04, 0], [Math.PI * 0.5, 0, 0]));
  rb.body.add(rb.mesh(cachedGeo('s_seal', () => new THREE.OctahedronGeometry(0.095, 0)), emeraldSpirit, [0, 1.04, 0.28], undefined, [1.0, 1.25, 0.45], false));
  // Front & side gilded Taoist/necromantic talisman plaques
  const talismanGeo = cachedGeo('s_talisman', () => new THREE.BoxGeometry(0.11, 0.44, 0.035));
  rb.body.add(rb.mesh(talismanGeo, boneGold, [0, 0.78, 0.30], [-0.12, 0, 0]));
  rb.body.add(rb.mesh(talismanGeo, boneGold, [0.24, 0.80, 0.16], [-0.08, 0.55, 0.12], [0.85, 0.9, 1]));
  rb.body.add(rb.mesh(talismanGeo, boneGold, [-0.24, 0.80, 0.16], [-0.08, -0.55, -0.12], [0.85, 0.9, 1]));
  // Glowing emerald rune inlays on front talisman
  rb.body.add(rb.mesh(cachedGeo('s_tal_rune', () => new THREE.BoxGeometry(0.042, 0.30, 0.045)), emeraldSpirit, [0, 0.78, 0.31], [-0.12, 0, 0], undefined, false));

  // Layered Sculpted Priest Robe Torso + Bone-Gold Rib Collar Crest
  rb.body.add(rb.mesh(createSculptedTorsoGeo('s_torso_v6', 0.25, 0.23, 0.36, 0.40, 0.72), obsidianViolet, [0, 1.42, 0], undefined, [1.08, 1, 0.80]));
  // Ornate V-stole & glowing soul-pact chest medallion
  rb.body.add(rb.mesh(cachedGeo('s_vtrim', () => new THREE.ConeGeometry(0.30, 0.54, 4)), boneGold, [0, 1.48, 0.22], [Math.PI, Math.PI * 0.25, 0], [1, 1, 0.26]));
  rb.body.add(rb.mesh(cachedGeo('s_chest_orb', () => new THREE.OctahedronGeometry(0.10, 0)), emeraldSpirit, [0, 1.56, 0.30], undefined, [0.92, 1.32, 0.52], false));

  // High Ritual Shoulder Mantle & Carved Bone Collar
  rb.body.add(rb.mesh(cachedGeo('s_collar', () => new THREE.CylinderGeometry(0.40, 0.26, 0.34, 9, 1, true, Math.PI * 0.25, Math.PI * 1.5)), shadowVelvet, [0, 1.88, -0.02], [-0.14, Math.PI, 0]));
  rb.body.add(rb.mesh(cachedGeo('s_collar_trim', () => new THREE.TorusGeometry(0.39, 0.028, 6, 14, Math.PI * 1.45)), boneGold, [0, 2.02, -0.05], [Math.PI * 0.5 - 0.14, 0, Math.PI * 0.28]));

  // Articulated 2-Segment Flowing Dark-Violet Cape with Emerald Rune Hem
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.76, -0.26);
  capePivot.add(rb.mesh(cachedGeo('s_cape_u', () => createCapeGeo(0.76, 0.90, 0.74)), shadowVelvet, [0, 0, 0], [0.16, 0, 0]));
  const capeTail = new THREE.Group();
  capeTail.position.set(0, -0.70, -0.11);
  capeTail.add(rb.mesh(cachedGeo('s_cape_l', () => createCapeGeo(0.86, 1.12, 0.74)), obsidianViolet, [0, 0, 0], [0.08, 0, 0]));
  capeTail.add(rb.mesh(cachedGeo('s_cape_trim', () => new THREE.BoxGeometry(0.96, 0.048, 0.055)), emeraldSpirit, [0, -0.68, 0.03], undefined, undefined, false));
  capePivot.add(capeTail);
  rb.body.add(capePivot);

  // Sculpted Pointed Ritual Cowl/Hood + Horned Bone-Gold Brow Diadem + Emerald-Cyan Eyes!
  const head = new THREE.Group();
  head.position.set(0, 1.86, 0.02);
  const faceVoid = rb.mat(0x07060e, { roughness: 0.96, metalness: 0.0 });
  head.add(rb.mesh(cachedGeo('s_face', () => new THREE.SphereGeometry(0.155, 9, 8)), faceVoid, [0, 0.16, 0.03]));
  // Angular pointed ritual hood shell + overhanging gothic brow peak
  head.add(rb.mesh(cachedGeo('s_cowl', () => new THREE.ConeGeometry(0.27, 0.48, 6)), obsidianViolet, [0, 0.30, -0.02], [-0.38, Math.PI / 6, 0], [1.06, 1.02, 1.20]));
  head.add(rb.mesh(cachedGeo('s_peak', () => new THREE.ConeGeometry(0.19, 0.34, 4)), shadowVelvet, [0, 0.28, 0.16], [1.18, Math.PI * 0.25, 0], [1.22, 1.0, 0.56]));
  // Swept pointed hood tail
  const sHoodTail = cachedGeo('s_hood_tail', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0, 0.38, -0.04),
        new THREE.Vector3(0, 0.42, -0.24),
        new THREE.Vector3(0, 0.26, -0.48),
      ],
      0.16,
      0.018,
      10,
      6,
    ),
  );
  head.add(rb.mesh(sHoodTail, obsidianViolet));

  // Horned Bone-Gold Brow Diadem!
  head.add(rb.mesh(cachedGeo('s_diadem', () => new THREE.TorusGeometry(0.20, 0.028, 6, 14, Math.PI * 1.1)), boneGold, [0, 0.27, 0.07], [0.28, 0, -0.15]));
  head.add(rb.mesh(cachedGeo('s_diadem_gem', () => new THREE.OctahedronGeometry(0.056, 0)), emeraldSpirit, [0, 0.32, 0.24], undefined, undefined, false));
  const diademHornL = cachedGeo('s_dhorn_L', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0.14, 0.32, 0.12),
        new THREE.Vector3(0.29, 0.48, 0.08),
        new THREE.Vector3(0.26, 0.68, -0.04),
      ],
      0.046,
      0.010,
      10,
      6,
    ),
  );
  const diademHornR = cachedGeo('s_dhorn_R', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(-0.14, 0.32, 0.12),
        new THREE.Vector3(-0.29, 0.48, 0.08),
        new THREE.Vector3(-0.26, 0.68, -0.04),
      ],
      0.046,
      0.010,
      10,
      6,
    ),
  );
  head.add(rb.mesh(diademHornL, carvedBone));
  head.add(rb.mesh(diademHornR, carvedBone));

  // Piercing Glowing Emerald-Cyan Eyes
  const eyeGeo = cachedGeo('s_eye', () => new THREE.BoxGeometry(0.062, 0.028, 0.036));
  head.add(rb.mesh(eyeGeo, emeraldSpirit, [0.064, 0.18, 0.18], [0, 0, -0.14], undefined, false));
  head.add(rb.mesh(eyeGeo, emeraldSpirit, [-0.064, 0.18, 0.18], [0, 0, 0.14], undefined, false));
  rb.body.add(head);

  // Floating Grimoire (悬浮冥界魔典) orbiting & bobbing beside Summoner's left shoulder!
  const summonerGrimoire = new THREE.Group();
  summonerGrimoire.position.set(0.66, 1.88, 0.20);
  summonerGrimoire.rotation.set(0.32, -0.45, -0.12);
  // Spine + Open Dark-Leather Book Covers + Cream Pages + Glowing Emerald Rune Pages!
  summonerGrimoire.add(rb.mesh(cachedGeo('s_bk_spine', () => new THREE.CylinderGeometry(0.035, 0.035, 0.38, 6)), boneGold, [0, 0, 0]));
  // Left open half
  const coverHalfGeo = cachedGeo('s_bk_cov', () => new THREE.BoxGeometry(0.26, 0.38, 0.032));
  const pageHalfGeo = cachedGeo('s_bk_pg', () => new THREE.BoxGeometry(0.23, 0.34, 0.038));
  const runePageGeo = cachedGeo('s_bk_rpg', () => new THREE.BoxGeometry(0.18, 0.26, 0.012));
  summonerGrimoire.add(rb.mesh(coverHalfGeo, darkLeather, [0.13, 0, 0.04], [0, -0.38, 0]));
  summonerGrimoire.add(rb.mesh(pageHalfGeo, parchmentMat, [0.12, 0, 0.065], [0, -0.38, 0]));
  summonerGrimoire.add(rb.mesh(runePageGeo, grimoirePageMat, [0.12, 0, 0.088], [0, -0.38, 0], undefined, false));
  // Right open half
  summonerGrimoire.add(rb.mesh(coverHalfGeo, darkLeather, [-0.13, 0, 0.04], [0, 0.38, 0]));
  summonerGrimoire.add(rb.mesh(pageHalfGeo, parchmentMat, [-0.12, 0, 0.065], [0, 0.38, 0]));
  summonerGrimoire.add(rb.mesh(runePageGeo, grimoirePageMat, [-0.12, 0, 0.088], [0, 0.38, 0], undefined, false));
  // Floating arcane spirit sigil hovering just above the open pages
  summonerGrimoire.add(rb.mesh(cachedGeo('s_bk_sigil', () => new THREE.OctahedronGeometry(0.072, 0)), runeViolet, [0, 0.04, 0.22], undefined, [1, 1.3, 0.6], false));
  rb.body.add(summonerGrimoire);

  // Arms with Ritual Bone-Trimmed Pauldrons & Bell Sleeves
  const sleeveGeo = cachedGeo('s_sleeve', () => new THREE.CylinderGeometry(0.098, 0.155, 0.56, 8));
  const handGeo = cachedGeo('s_hand', () => new THREE.SphereGeometry(0.075, 7, 6));

  const leftArm = new THREE.Group();
  leftArm.position.set(0.42, 1.66, 0);
  leftArm.add(buildSpikedPauldron(rb, obsidianViolet, boneGold, carvedBone, 1, 1.02, true));
  leftArm.add(rb.mesh(sleeveGeo, obsidianViolet, [0.05, -0.34, 0.04], [-0.24, 0, 0.12]));
  leftArm.add(rb.mesh(handGeo, boneGold, [0.09, -0.64, 0.12]));
  // Spirit flame hovering over left summoning palm
  leftArm.add(rb.mesh(cachedGeo('s_palm_orb', () => new THREE.OctahedronGeometry(0.082, 0)), emeraldSpirit, [0.10, -0.58, 0.26], undefined, undefined, false));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.42, 1.66, 0);
  rightArm.add(buildSpikedPauldron(rb, obsidianViolet, boneGold, carvedBone, -1, 1.02, true));
  rightArm.add(rb.mesh(sleeveGeo, obsidianViolet, [-0.05, -0.34, 0.04], [-0.22, 0, -0.12]));
  rightArm.add(rb.mesh(handGeo, boneGold, [-0.09, -0.64, 0.12]));
  rb.body.add(rightArm);

  // Tall Bone & Emerald Soul Scepter / Staff in weaponPivot (right hand)
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.09, -0.62, 0.15);
  weaponPivot.rotation.set(0.24, 0, 0.06);

  const scepterShaftGeo = cachedGeo('s_staff_shaft', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0, -0.92, 0),
        new THREE.Vector3(-0.02, -0.20, 0.02),
        new THREE.Vector3(0.03, 0.50, -0.02),
        new THREE.Vector3(-0.03, 1.06, 0.04),
        new THREE.Vector3(0, 1.36, 0.06),
      ],
      0.040,
      0.056,
      16,
      7,
    ),
  );
  weaponPivot.add(rb.mesh(scepterShaftGeo, darkLeather));
  // Bone-gold ritual shaft rings
  const ringGeo = cachedGeo('s_sring', () => new THREE.TorusGeometry(0.066, 0.018, 6, 12));
  weaponPivot.add(rb.mesh(ringGeo, boneGold, [0, 0.55, -0.01], [Math.PI * 0.5, 0, 0]));
  weaponPivot.add(rb.mesh(ringGeo, boneGold, [0, 1.18, 0.04], [Math.PI * 0.5, 0, 0]));

  // Carved Miniature Ivory Skull at Scepter Crown cradling Pulsing Emerald Spirit Orb!
  weaponPivot.add(rb.mesh(cachedGeo('s_sk_head', () => new THREE.SphereGeometry(0.145, 9, 8)), carvedBone, [0, 1.44, 0.06], undefined, [0.95, 1.08, 1.04]));
  weaponPivot.add(rb.mesh(cachedGeo('s_sk_jaw', () => new THREE.BoxGeometry(0.14, 0.08, 0.13)), carvedBone, [0, 1.32, 0.10]));
  const skEyeGeo = cachedGeo('s_sk_eye', () => new THREE.SphereGeometry(0.028, 6, 6));
  weaponPivot.add(rb.mesh(skEyeGeo, emeraldSpirit, [0.05, 1.45, 0.19], undefined, undefined, false));
  weaponPivot.add(rb.mesh(skEyeGeo, emeraldSpirit, [-0.05, 1.45, 0.19], undefined, undefined, false));

  // Curved bone antlers rising from skull to cradle the emerald spirit orb
  const cradleHornL = cachedGeo('s_chorn_L', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.10, 1.52, 0.06), new THREE.Vector3(0.28, 1.72, 0.06), new THREE.Vector3(0.16, 1.98, 0.06)],
      0.042,
      0.012,
      10,
      6,
    ),
  );
  const cradleHornR = cachedGeo('s_chorn_R', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.10, 1.52, 0.06), new THREE.Vector3(-0.28, 1.72, 0.06), new THREE.Vector3(-0.16, 1.98, 0.06)],
      0.042,
      0.012,
      10,
      6,
    ),
  );
  weaponPivot.add(rb.mesh(cradleHornL, carvedBone));
  weaponPivot.add(rb.mesh(cradleHornR, carvedBone));

  // Pulsing Emerald Spirit Orb + Orbiting Soul Shards
  const summonerOrb = new THREE.Group();
  summonerOrb.position.set(0, 1.78, 0.06);
  summonerOrb.add(rb.mesh(cachedGeo('s_orb_core', () => new THREE.OctahedronGeometry(0.175, 0)), emeraldSpirit, undefined, undefined, [0.95, 1.25, 0.95], false));
  summonerOrb.add(rb.mesh(cachedGeo('s_orb_ring', () => new THREE.TorusGeometry(0.25, 0.018, 6, 18)), runeViolet, undefined, [Math.PI * 0.38, 0, 0], undefined, false));
  const orbShardGeo = cachedGeo('s_orb_shard', () => new THREE.OctahedronGeometry(0.055, 0));
  summonerOrb.add(rb.mesh(orbShardGeo, emeraldSpirit, [0.27, 0.05, 0], undefined, undefined, false));
  summonerOrb.add(rb.mesh(orbShardGeo, runeViolet, [-0.27, -0.05, 0], undefined, undefined, false));
  weaponPivot.add(summonerOrb);

  // Weapon Enhancement Glow Aura (+1/+4/+7/+10 compatible!)
  const weaponGlowMesh = new THREE.Group();
  const weaponGlowMat = new THREE.MeshStandardMaterial({
    color: 0x42ffc8,
    emissive: 0x1ee8a6,
    emissiveIntensity: 1.9,
    transparent: true,
    opacity: 0.45,
    roughness: 0.14,
    metalness: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const scepterHalo = new THREE.Mesh(cachedGeo('s_staff_glow', () => new THREE.IcosahedronGeometry(0.32, 1)), weaponGlowMat);
  scepterHalo.position.set(0, 1.78, 0.06);
  scepterHalo.castShadow = false;
  weaponGlowMesh.add(scepterHalo);
  weaponGlowMesh.visible = false;
  weaponPivot.add(weaponGlowMesh);

  rightArm.add(weaponPivot);

  // MU Online Translucent Energy Wings (Emerald-Violet Phantom Spirit)
  const heroWings = buildHeroEnergyWings('summoner');
  rb.body.add(heroWings.root);

  const { group: divineHalo } = buildDivineHalo();
  divineHalo.position.set(0, 1.88, -0.34);
  rb.body.add(divineHalo);

  const { group: auraRing, materials: auraMats } = createRuneAuraRing(1.08, 0x38ffc4, false);
  auraRing.visible = false;
  rb.root.add(auraRing);

  const rig = rb.finalize(2.36, {
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponPivot,
    cape: capePivot,
    wingsLeft: heroWings.leftWing,
    wingsRight: heroWings.rightWing,
    auraRing,
    weaponGlowMesh,
    divineHalo,
  });

  return {
    rig,
    extras: {
      weaponGlowMat,
      weaponGlowMesh,
      divineHalo,
      heroWings,
      auraRing,
      auraMats,
      summonerGrimoire,
      summonerOrb,
      summonerPageMat: grimoirePageMat,
      capeTail,
    },
  };
}

function getEnhanceTier(level: number): number {
  if (level >= 10) return 4;
  if (level >= 7) return 3;
  if (level >= 4) return 2;
  if (level >= 1) return 1;
  return 0;
}

function applyWeaponEnhanceTier(rig: AnimatedRig, extras: HeroExtras, level: number): void {
  const tier = getEnhanceTier(level);
  if (rig.lastEnhanceTier === tier) return;
  rig.lastEnhanceTier = tier;

  if (tier === 0) {
    extras.weaponGlowMesh.visible = false;
    extras.divineHalo.visible = false;
    return;
  }

  extras.weaponGlowMesh.visible = true;
  if (tier === 1) {
    // +1..+3: crisp silver-edge sheen
    extras.weaponGlowMat.color.setHex(0xdceaff);
    extras.weaponGlowMat.emissive.setHex(0x98c4ff);
    extras.weaponGlowMat.emissiveIntensity = 1.05;
    extras.weaponGlowMat.opacity = 0.28;
    extras.divineHalo.visible = false;
  } else if (tier === 2) {
    // +4..+6: azure flame aura
    extras.weaponGlowMat.color.setHex(0x63c5ff);
    extras.weaponGlowMat.emissive.setHex(0x228dff);
    extras.weaponGlowMat.emissiveIntensity = 1.75;
    extras.weaponGlowMat.opacity = 0.44;
    extras.divineHalo.visible = false;
  } else if (tier === 3) {
    // +7..+9: violet-gold crackling crystal aura
    extras.weaponGlowMat.color.setHex(0xd888ff);
    extras.weaponGlowMat.emissive.setHex(0xb444ff);
    extras.weaponGlowMat.emissiveIntensity = 2.25;
    extras.weaponGlowMat.opacity = 0.56;
    extras.divineHalo.visible = false;
  } else {
    // +10: blazing celestial golden-crimson blade aura + rotating golden divine shoulder halo!
    extras.weaponGlowMat.color.setHex(0xffd266);
    extras.weaponGlowMat.emissive.setHex(0xff5b1a);
    extras.weaponGlowMat.emissiveIntensity = 2.85;
    extras.weaponGlowMat.opacity = 0.68;
    extras.divineHalo.visible = true;
  }
}

export function createHeroRig(classId: HeroClassId): HeroRigController {
  const built =
    classId === 'warrior'
      ? buildWarriorHero()
      : classId === 'mage'
        ? buildMageHero()
        : buildSummonerHero();

  const { rig, extras } = built;
  const statusTracker: StatusTracker = { dirty: false };
  let walkPhase = 0;

  return {
    rig,
    classId,
    update(player: PlayerState, time: number, dt: number): void {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.1);

      // Sync world transform (+Z forward via facingToYaw)
      rig.root.position.set(player.x * WORLD_SCALE, 0, player.y * WORLD_SCALE);
      rig.root.rotation.y = facingToYaw(player.facing);

      // Speed & Stride Cycle
      const speed = Math.hypot(player.vx, player.vy);
      const moveFactor = Math.min(1, speed / 165);
      if (moveFactor > 0.04) {
        walkPhase += safeDt * (5.5 + moveFactor * 7.5);
      }

      const stride = Math.sin(walkPhase) * moveFactor;
      const strideBob = Math.abs(Math.cos(walkPhase)) * 0.09 * moveFactor;
      const idleBreath = Math.sin(time * 2.8) * 0.025 * (1 - moveFactor);

      rig.body.position.y = strideBob + idleBreath;
      rig.body.rotation.x = 0.12 * moveFactor;

      // Leg Stride
      if (rig.leftLeg && rig.rightLeg) {
        rig.leftLeg.rotation.x = -stride * 0.68;
        rig.rightLeg.rotation.x = stride * 0.68;
      }

      // Base Idle / Stride Arm Swing
      let lArmX = stride * 0.52;
      let rArmX = -stride * 0.52;
      let lArmZ = 0.08;
      let rArmZ = -0.08;
      let bodyYaw = 0;

      // Attack Animation (attackAnim counts down from ~0.32 -> 0)
      if (player.attackAnim > 0) {
        const p = 1 - Math.min(1, player.attackAnim / 0.34);
        if (classId === 'warrior') {
          if (p < 0.28) {
            // Explosive overhead wind-up
            const w = p / 0.28;
            rArmX = -2.35 * w;
            rArmZ = -0.45 * w;
            lArmX = -0.75 * w;
            bodyYaw = -0.48 * w;
          } else {
            // Fierce diagonal greatsword cleave!
            const s = (p - 0.28) / 0.72;
            const swing = Math.sin(Math.min(1, s * 1.18) * Math.PI * 0.5);
            rArmX = -2.35 + swing * 2.95;
            rArmZ = -0.45 + swing * 0.92;
            lArmX = -0.75 + swing * 1.15;
            bodyYaw = -0.48 + swing * 1.18;
          }
        } else if (classId === 'mage') {
          const cast = Math.sin(p * Math.PI);
          rArmX = -1.62 * cast;
          lArmX = -1.25 * cast;
          rArmZ = -0.25 * cast;
          bodyYaw = -0.22 * cast;
          if (extras.mageOrb) {
            const sc = 1 + cast * 0.55;
            extras.mageOrb.scale.setScalar(sc);
          }
        } else {
          // Summoner ritual cast & summoning gesture: raises Soul Scepter aloft while floating Grimoire flares!
          const cast = Math.sin(p * Math.PI);
          rArmX = -2.18 * cast;
          rArmZ = -0.32 * cast;
          lArmX = -1.35 * cast;
          lArmZ = 0.28 * cast;
          bodyYaw = -0.26 * cast;
          if (extras.summonerOrb) {
            extras.summonerOrb.scale.setScalar(1 + cast * 0.62);
          }
          if (extras.summonerGrimoire) {
            extras.summonerGrimoire.scale.setScalar(1 + cast * 0.34);
            extras.summonerGrimoire.position.set(0.68 + cast * 0.14, 1.92 + cast * 0.28, 0.24 + cast * 0.22);
          }
          if (extras.summonerPageMat) {
            extras.summonerPageMat.emissiveIntensity = 2.0 + cast * 1.6;
          }
        }
      } else {
        if (extras.mageOrb) extras.mageOrb.scale.setScalar(1);
        if (extras.summonerOrb) extras.summonerOrb.scale.setScalar(1);
        if (extras.summonerGrimoire) {
          extras.summonerGrimoire.scale.setScalar(1);
        }
        if (extras.summonerPageMat) {
          extras.summonerPageMat.emissiveIntensity = 1.9 + 0.35 * Math.sin(time * 4.2);
        }
      }

      // Whirlwind Spin Override (Warrior skill 4)
      if (player.whirlwindTimer > 0) {
        bodyYaw = (time * 16.5) % (Math.PI * 2);
        rArmX = -1.52;
        rArmZ = -1.15;
        lArmX = -1.22;
        lArmZ = 0.95;
        rig.body.rotation.x = 0.06;
        if (extras.whirlwindDisc) {
          extras.whirlwindDisc.visible = true;
          extras.whirlwindDisc.rotation.y = time * 11;
        }
      } else if (extras.whirlwindDisc) {
        extras.whirlwindDisc.visible = false;
      }

      rig.body.rotation.y = bodyYaw;

      if (rig.leftArm && rig.rightArm) {
        rig.leftArm.rotation.x = lArmX;
        rig.leftArm.rotation.z = lArmZ;
        rig.rightArm.rotation.x = rArmX;
        rig.rightArm.rotation.z = rArmZ;
      }

      // Flowing Cape Flutter
      if (rig.cape) {
        const billow = 0.14 + moveFactor * 0.44 + (player.whirlwindTimer > 0 ? 0.52 : 0);
        rig.cape.rotation.x = billow + Math.sin(time * (4.5 + moveFactor * 6.5)) * (0.06 + moveFactor * 0.12);
        if (extras.capeTail) {
          extras.capeTail.rotation.x = 0.08 + Math.sin(time * (5.5 + moveFactor * 7) - 0.8) * (0.08 + moveFactor * 0.14);
        }
      }

      // Mage ambient orbiting crystal & floating shoulder sigil
      if (extras.mageOrb) {
        extras.mageOrb.rotation.y = time * 2.8;
        extras.mageOrb.rotation.x = Math.sin(time * 2.1) * 0.35;
      }
      if (extras.mageSigil) {
        extras.mageSigil.rotation.z = time * 1.4;
        extras.mageSigil.position.y = 1.86 + Math.sin(time * 2.5) * 0.05;
      }

      // Summoner ambient orbiting Soul Orb & bobbing Floating Grimoire
      if (extras.summonerOrb) {
        extras.summonerOrb.rotation.y = time * 2.6;
        extras.summonerOrb.rotation.z = Math.sin(time * 1.9) * 0.28;
      }
      if (extras.summonerGrimoire && player.attackAnim <= 0) {
        const orbitAng = time * 1.15;
        extras.summonerGrimoire.position.set(
          0.66 + Math.cos(orbitAng) * 0.08,
          1.88 + Math.sin(time * 2.8) * 0.10,
          0.20 + Math.sin(orbitAng) * 0.08,
        );
        extras.summonerGrimoire.rotation.y = -0.45 + Math.sin(time * 1.6) * 0.24;
        extras.summonerGrimoire.rotation.x = 0.32 + Math.cos(time * 2.2) * 0.08;
      }

      // Weapon Enhancement Glow Tiers
      const enhanceLv = player.equipment.weapon?.enhanceLevel ?? 0;
      applyWeaponEnhanceTier(rig, extras, enhanceLv);
      if (extras.weaponGlowMesh.visible) {
        const pulse = 0.85 + 0.25 * Math.sin(time * 7.5);
        const tier = rig.lastEnhanceTier ?? 1;
        const baseI = tier === 4 ? 2.8 : tier === 3 ? 2.2 : tier === 2 ? 1.7 : 1.05;
        extras.weaponGlowMat.emissiveIntensity = baseI * pulse;
      }
      if (extras.divineHalo.visible) {
        extras.divineHalo.rotation.z = time * 1.15;
      }

      // Iconic MU Online Translucent Energy Wings (Progression Unlock & Majestic Breathing Beat)
      let hasEpicOrLegendary = false;
      for (const eq of Object.values(player.equipment)) {
        if (eq && (eq.rarity === 'epic' || eq.rarity === 'legendary')) {
          hasEpicOrLegendary = true;
          break;
        }
      }
      const autoWingTier =
        player.level >= 15 || enhanceLv >= 5
          ? 2
          : player.level >= 8 || hasEpicOrLegendary
            ? 1
            : 0;
      const wingTier = Math.max(player.wingTier ?? 0, autoWingTier);

      const hw = extras.heroWings;
      if (wingTier === 0) {
        hw.root.visible = false;
      } else {
        hw.root.visible = true;
        const isGrand = wingTier >= 2;
        const isSeraph = wingTier >= 3;
        hw.tier2GroupL.visible = isGrand;
        hw.tier2GroupR.visible = isGrand;
        hw.tier3GroupL.visible = isSeraph;
        hw.tier3GroupR.visible = isSeraph;
        hw.seraphHalo.visible = isSeraph;
        if (isSeraph) {
          hw.seraphHalo.rotation.z = time * 1.4;
          hw.seraphHalo.scale.setScalar(1 + 0.06 * Math.sin(time * 4.2));
        }
        const wingScale = isSeraph ? 1.28 : isGrand ? 1.16 : 0.94;
        hw.root.scale.setScalar(wingScale);

        const attackSpread =
          player.attackAnim > 0
            ? Math.sin((1 - Math.min(1, player.attackAnim / 0.34)) * Math.PI) * 0.34
            : 0;
        const beat = Math.sin(time * 3.0) * 0.16;
        const yawSpread = -0.30 - beat - attackSpread;
        const liftZ = 0.08 + beat * 0.35 + attackSpread * 0.18;

        hw.leftWing.rotation.y = yawSpread;
        hw.leftWing.rotation.z = liftZ;
        hw.rightWing.rotation.y = -yawSpread;
        hw.rightWing.rotation.z = -liftZ;

        const shimmer = 0.88 + 0.14 * Math.sin(time * 4.4);
        hw.outerMat.emissiveIntensity = (isGrand ? 1.78 : 1.48) * shimmer;
        hw.innerMat.emissiveIntensity = (isGrand ? 2.45 : 2.05) * shimmer;
      }

      // Active Shrine Buff Underfoot Ring
      if (player.activeBuffs.length > 0) {
        extras.auraRing.visible = true;
        extras.auraRing.rotation.y = time * 1.5;
        const buffCol = _tmpColor.set(player.activeBuffs[0].color);
        for (const m of extras.auraMats) {
          m.color.copy(buffCol);
        }
        const s = 1 + 0.07 * Math.sin(time * 5.2);
        extras.auraRing.scale.set(s, 1, s);
      } else {
        extras.auraRing.visible = false;
      }

      // Hit Flash Restoration
      applyRigStatus(rig, statusTracker, player.hitFlash, 0, 0, time);
    },
  };
}

// ---------------------------------------------------------------------------
// 2. ALL 10 ENEMY & BOSS RIGS (createEnemyRig)
// ---------------------------------------------------------------------------
interface EnemyExtras {
  mode: 'biped' | 'quadruped' | 'hover' | 'boss_winged' | 'treant' | 'golem';
  tail?: THREE.Object3D;
  backLeftLeg?: THREE.Object3D;
  backRightLeg?: THREE.Object3D;
  orbitGroup?: THREE.Object3D;
  coreMat?: THREE.MeshStandardMaterial;
  coreBaseIntensity?: number;
  baseHoverY?: number;
  auraMats?: THREE.MeshBasicMaterial[];
}

function buildGoblin(enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const skin = rb.mat(enemy.bodyColor || 0x4f9a3e, { roughness: 0.68, metalness: 0.05, surface: 'organic' });
  const darkSkin = rb.mat(0x366d2b, { roughness: 0.74, metalness: 0.04, surface: 'organic' });
  const vest = rb.mat(0x5a3a22, { roughness: 0.84, metalness: 0.08, surface: 'cloth' });
  const clubWood = rb.mat(0x634024, { roughness: 0.86, metalness: 0.05, surface: 'wood' });
  const iron = rb.mat(0x8a96a8, { metalness: 0.86, roughness: 0.28, surface: 'metal' });
  const tuskMat = rb.mat(0xebe4ce, { roughness: 0.42, metalness: 0.05, surface: 'organic' });
  const eyeGlow = rb.mat(0xff641e, { emissive: 0xff3b0c, emissiveIntensity: 1.85, roughness: 0.16, surface: 'none' });

  // Crouched Bent Articulated Goblin Legs with Leather Shin Wraps
  const makeGobLeg = (side: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.16, 0.52, 0);
    leg.add(rb.mesh(cachedGeo('gob_thigh_v6', () => new THREE.CylinderGeometry(0.088, 0.068, 0.28, 10)), skin, [0, -0.12, 0.04], [-0.35, 0, 0]));
    leg.add(rb.mesh(cachedGeo('gob_shin_v6', () => new THREE.CylinderGeometry(0.066, 0.054, 0.28, 10)), vest, [0, -0.34, 0.02], [0.24, 0, 0]));
    leg.add(rb.mesh(cachedGeo('gob_foot_v6', () => new THREE.SphereGeometry(0.095, 10, 8)), vest, [0, -0.47, 0.07], undefined, [0.82, 0.52, 1.45]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeGobLeg(1);
  const rightLeg = makeGobLeg(-1);

  // Hunched Sculpted LatheGeometry Pot-Bellied Raider Torso + Patched Leather Armor & Loincloth
  const torso = new THREE.Group();
  torso.position.set(0, 0.52, 0);
  torso.rotation.x = 0.44;
  torso.add(rb.mesh(createSculptedTorsoGeo('gob_torso_v6', 0.21, 0.26, 0.27, 0.24, 0.56), vest, [0, 0.28, 0], undefined, [1.08, 1, 0.96]));
  torso.add(rb.mesh(cachedGeo('gob_hump_v6', () => new THREE.SphereGeometry(0.19, 10, 8)), darkSkin, [0, 0.44, -0.14], undefined, [1.18, 0.86, 0.92]));
  torso.add(rb.mesh(cachedGeo('gob_belt_v6', () => new THREE.TorusGeometry(0.24, 0.042, 8, 16)), iron, [0, 0.10, 0], [Math.PI * 0.5, 0, 0]));
  torso.add(rb.mesh(cachedGeo('gob_loin_v6', () => createCapeGeo(0.24, 0.30, 0.34)), vest, [0, 0.08, 0.18], [-0.25, 0, 0]));
  // Strapped hip iron cleaver
  torso.add(rb.mesh(createSwordBladeGeo(0.38, 0.10, 0.022), iron, [0.24, 0.08, 0.04], [0.2, 0, -0.48]));
  rb.body.add(torso);

  // Expressive Sculpted Goblin Head (Heavy Brow, Swept Pointed Ears, Hooked Nose, Snarling Jaw & Tusks)
  const head = new THREE.Group();
  head.position.set(0, 1.00, 0.24);
  head.add(rb.mesh(cachedGeo('gob_head_v6', () => new THREE.SphereGeometry(0.23, 14, 12)), skin, [0, 0.15, 0], undefined, [1.12, 0.90, 1.08]));
  head.add(rb.mesh(cachedGeo('gob_brow_v6', () => new THREE.BoxGeometry(0.28, 0.055, 0.12)), darkSkin, [0, 0.22, 0.18], [0.15, 0, 0]));
  head.add(rb.mesh(cachedGeo('gob_jaw_v6', () => new THREE.BoxGeometry(0.20, 0.09, 0.16)), darkSkin, [0, 0.03, 0.15]));
  // Swept curved goblin ears (tapered spline!)
  const earL = cachedGeo('gob_ear_L_v6', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.18, 0.17, 0.0), new THREE.Vector3(0.36, 0.22, -0.08), new THREE.Vector3(0.48, 0.18, -0.18)],
      0.068,
      0.012,
      8,
      6,
    ),
  );
  const earR = cachedGeo('gob_ear_R_v6', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.18, 0.17, 0.0), new THREE.Vector3(-0.36, 0.22, -0.08), new THREE.Vector3(-0.48, 0.18, -0.18)],
      0.068,
      0.012,
      8,
      6,
    ),
  );
  head.add(rb.mesh(earL, skin));
  head.add(rb.mesh(earR, skin));
  // Hooked nose & curved lower tusks
  head.add(rb.mesh(cachedGeo('gob_nose_v6', () => new THREE.ConeGeometry(0.052, 0.20, 8)), darkSkin, [0, 0.11, 0.24], [1.82, 0, 0]));
  const tuskGeo = cachedGeo('gob_tusk_v6', () => new THREE.ConeGeometry(0.024, 0.10, 6));
  head.add(rb.mesh(tuskGeo, tuskMat, [0.075, 0.05, 0.21], [0.22, 0, -0.25]));
  head.add(rb.mesh(tuskGeo, tuskMat, [-0.075, 0.05, 0.21], [0.22, 0, 0.25]));
  // Fierce glowing amber eyes
  const eyeGeo = cachedGeo('gob_eye_v6', () => new THREE.SphereGeometry(0.042, 8, 8));
  head.add(rb.mesh(eyeGeo, eyeGlow, [0.092, 0.17, 0.20], undefined, [1.2, 0.72, 0.7], false));
  head.add(rb.mesh(eyeGeo, eyeGlow, [-0.092, 0.17, 0.20], undefined, [1.2, 0.72, 0.7], false));
  rb.body.add(head);

  // Articulated Arms + Iron-Rimmed Wooden Buckler + Spiked Raider Club
  const armGeo = cachedGeo('gob_arm_v6', () => new THREE.CylinderGeometry(0.072, 0.056, 0.48, 10));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.30, 0.94, 0.11);
  leftArm.add(buildSpikedPauldron(rb, vest, iron, iron, 1, 0.56, false));
  leftArm.add(rb.mesh(armGeo, skin, [0.04, -0.22, 0.05], [-0.32, 0, 0.16]));
  leftArm.add(rb.mesh(cachedGeo('gob_buckler_v6', () => new THREE.CylinderGeometry(0.25, 0.25, 0.055, 14)), clubWood, [0.14, -0.36, 0.16], [0, 0, Math.PI * 0.45]));
  leftArm.add(rb.mesh(cachedGeo('gob_brim_v6', () => new THREE.TorusGeometry(0.25, 0.022, 6, 16)), iron, [0.14, -0.36, 0.16], [0, Math.PI * 0.5, 0]));
  leftArm.add(rb.mesh(cachedGeo('gob_boss_v6', () => new THREE.SphereGeometry(0.078, 8, 6)), iron, [0.17, -0.36, 0.16]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.30, 0.94, 0.11);
  rightArm.add(rb.mesh(armGeo, skin, [-0.04, -0.22, 0.05], [-0.32, 0, -0.16]));
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.06, -0.44, 0.15);
  weaponPivot.rotation.set(Math.PI * 0.45, 0, 0);
  weaponPivot.add(rb.mesh(cachedGeo('gob_club_v6', () => new THREE.CylinderGeometry(0.125, 0.044, 0.66, 10)), clubWood, [0, 0.26, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('gob_cband_v6', () => new THREE.TorusGeometry(0.106, 0.024, 6, 12)), iron, [0, 0.45, 0], [Math.PI * 0.5, 0, 0]));
  const nailGeo = cachedGeo('gob_nail_v6', () => new THREE.ConeGeometry(0.028, 0.14, 5));
  weaponPivot.add(rb.mesh(nailGeo, iron, [0.12, 0.47, 0], [0, 0, -Math.PI * 0.5]));
  weaponPivot.add(rb.mesh(nailGeo, iron, [-0.12, 0.47, 0], [0, 0, Math.PI * 0.5]));
  weaponPivot.add(rb.mesh(nailGeo, iron, [0, 0.47, 0.12], [Math.PI * 0.5, 0, 0]));
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  return {
    rig: rb.finalize(1.44, { head, leftArm, rightArm, leftLeg, rightLeg, weaponPivot }),
    extras: { mode: 'biped' },
  };
}

function buildWolfRig(
  bodyColor: string | number,
  eyeColor: string | number,
  spectral = false,
): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const fur = rb.mat(bodyColor, {
    roughness: spectral ? 0.25 : 0.84,
    metalness: spectral ? 0.12 : 0.05,
    emissive: spectral ? 0x1ee8a6 : 0x000000,
    emissiveIntensity: spectral ? 1.05 : 0,
    transparent: spectral,
    opacity: spectral ? 0.76 : 1,
    surface: spectral ? 'none' : 'cloth',
  });
  const darkFur = rb.mat(spectral ? 0x62ffd0 : 0x262e3d, {
    roughness: spectral ? 0.22 : 0.88,
    metalness: 0.06,
    emissive: spectral ? 0x28ffbd : 0x000000,
    emissiveIntensity: spectral ? 1.25 : 0,
    transparent: spectral,
    opacity: spectral ? 0.68 : 1,
    surface: spectral ? 'none' : 'cloth',
  });
  const eyeMat = rb.mat(eyeColor, {
    emissive: eyeColor,
    emissiveIntensity: 2.1,
    roughness: 0.12,
    surface: 'none',
  });
  const fangMat = rb.mat(0xf2efe4, { roughness: 0.3, emissive: spectral ? 0x99ffe6 : 0x000000, emissiveIntensity: spectral ? 1.0 : 0, surface: 'organic' });

  // Continuous Organic Sculpted LatheGeometry Wolf Torso (Deep Ribcage -> Tucked Belly -> Muscular Haunches!)
  const wolfBodyGeo = cachedGeo('wolf_body_lathe_v6', () => {
    const pts = [
      new THREE.Vector2(0.01, -0.64),
      new THREE.Vector2(0.18, -0.56),
      new THREE.Vector2(0.24, -0.34), // muscular haunches
      new THREE.Vector2(0.18, -0.06), // tucked athletic waist
      new THREE.Vector2(0.30, 0.28), // deep predator ribcage
      new THREE.Vector2(0.26, 0.50),
      new THREE.Vector2(0.01, 0.60),
    ];
    const g = new THREE.LatheGeometry(pts, 16);
    g.rotateX(Math.PI * 0.5);
    return g;
  });
  rb.body.add(rb.mesh(wolfBodyGeo, fur, [0, 0.74, -0.02], undefined, [0.96, 1.06, 1.04], !spectral));

  // Sculpted Shaggy Neck Mane Tufts & Dorsal Spine Ridge
  const ruffGeo = cachedGeo('wolf_ruff_v6', () => new THREE.ConeGeometry(0.28, 0.42, 10));
  rb.body.add(rb.mesh(ruffGeo, darkFur, [0, 0.84, 0.40], [-0.95, 0, 0], [1.18, 1, 0.92], !spectral));
  const maneTuftGeo = cachedGeo('wolf_tuft_v6', () => new THREE.ConeGeometry(0.11, 0.30, 6));
  for (let i = -1; i <= 1; i++) {
    rb.body.add(rb.mesh(maneTuftGeo, darkFur, [i * 0.16, 0.94, 0.34], [-0.72, 0, -i * 0.35], undefined, !spectral));
  }
  const spikeGeo = cachedGeo('wolf_spine_v6', () => new THREE.ConeGeometry(0.052, 0.22, 6));
  for (let i = 0; i < 4; i++) {
    rb.body.add(rb.mesh(spikeGeo, spectral ? eyeMat : darkFur, [0, 1.02 - i * 0.04, 0.22 - i * 0.20], [-0.55, 0, 0], undefined, !spectral));
  }

  // Sculpted Predator Wolf Head (Cranium, Cheek Ruff, Tapered Muzzle, Fangs, Pointed Ears & Glowing Eyes)
  const head = new THREE.Group();
  head.position.set(0, 0.90, 0.54);
  head.add(rb.mesh(cachedGeo('wolf_cranium_v6', () => new THREE.SphereGeometry(0.21, 14, 12)), fur, [0, 0.08, 0.10], undefined, [0.96, 0.88, 1.15], !spectral));
  head.add(rb.mesh(cachedGeo('wolf_snout_v6', () => new THREE.CylinderGeometry(0.075, 0.145, 0.36, 10)), fur, [0, 0.03, 0.38], [Math.PI * 0.5, 0, 0], [1.02, 1, 0.80], !spectral));
  head.add(rb.mesh(cachedGeo('wolf_nose_v6', () => new THREE.SphereGeometry(0.058, 8, 6)), darkFur, [0, 0.05, 0.56], undefined, [1.1, 0.78, 0.85], !spectral));
  // Lower snarling jaw & sharp fangs
  head.add(rb.mesh(cachedGeo('wolf_jaw_v6', () => new THREE.CylinderGeometry(0.055, 0.10, 0.28, 8)), darkFur, [0, -0.06, 0.34], [Math.PI * 0.5 + 0.16, 0, 0], [1.0, 1, 0.7], !spectral));
  const fangGeo = cachedGeo('wolf_fang_v6', () => new THREE.ConeGeometry(0.024, 0.095, 5));
  head.add(rb.mesh(fangGeo, fangMat, [0.055, -0.03, 0.46], [Math.PI, 0, 0], undefined, false));
  head.add(rb.mesh(fangGeo, fangMat, [-0.055, -0.03, 0.46], [Math.PI, 0, 0], undefined, false));
  // Alert swept-back pointed ears
  const earGeo = cachedGeo('wolf_ear_v6', () => new THREE.ConeGeometry(0.072, 0.25, 6));
  head.add(rb.mesh(earGeo, darkFur, [0.13, 0.27, 0.04], [-0.22, 0, -0.22], undefined, !spectral));
  head.add(rb.mesh(earGeo, darkFur, [-0.13, 0.27, 0.04], [-0.22, 0, 0.22], undefined, !spectral));
  // Glowing predator eyes
  const eyeGeo = cachedGeo('wolf_eye_v6', () => new THREE.SphereGeometry(0.038, 8, 8));
  head.add(rb.mesh(eyeGeo, eyeMat, [0.11, 0.12, 0.24], undefined, [1.2, 0.72, 0.7], false));
  head.add(rb.mesh(eyeGeo, eyeMat, [-0.11, 0.12, 0.24], undefined, [1.2, 0.72, 0.7], false));
  rb.body.add(head);

  // Plush Curved Sweeping Wolf Tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.78, -0.58);
  const tailGeo = cachedGeo('wolf_tail_v6', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0.10, -0.28),
        new THREE.Vector3(0, 0.02, -0.56),
        new THREE.Vector3(0, -0.08, -0.74),
      ],
      0.105,
      0.026,
      12,
      8,
    ),
  );
  tail.add(rb.mesh(tailGeo, darkFur, undefined, undefined, undefined, !spectral));
  rb.body.add(tail);

  // 4 Articulated Digitigrade Quadruped Legs (Angled Thighs, Hocks & Claws!)
  const makeWolfLeg = (x: number, z: number, isBack: boolean): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.64, z);
    const upperRot = isBack ? 0.28 : -0.14;
    const lowerRot = isBack ? -0.34 : 0.16;
    leg.add(rb.mesh(cachedGeo('wolf_uleg_v6', () => new THREE.CylinderGeometry(isBack ? 0.115 : 0.095, 0.068, 0.36, 10)), fur, [0, -0.16, isBack ? -0.04 : 0.02], [upperRot, 0, 0], undefined, !spectral));
    leg.add(rb.mesh(cachedGeo('wolf_lleg_v6', () => new THREE.CylinderGeometry(0.064, 0.052, 0.34, 10)), darkFur, [0, -0.44, isBack ? -0.04 : 0.04], [lowerRot, 0, 0], undefined, !spectral));
    leg.add(rb.mesh(cachedGeo('wolf_paw_v6', () => new THREE.SphereGeometry(0.082, 8, 6)), darkFur, [0, -0.59, 0.05], undefined, [0.88, 0.55, 1.35], !spectral));
    rb.body.add(leg);
    return leg;
  };

  const frontLeft = makeWolfLeg(0.21, 0.34, false);
  const frontRight = makeWolfLeg(-0.21, 0.34, false);
  const backLeft = makeWolfLeg(0.20, -0.38, true);
  const backRight = makeWolfLeg(-0.20, -0.38, true);

  return {
    rig: rb.finalize(1.26, {
      head,
      leftArm: frontLeft,
      rightArm: frontRight,
      leftLeg: backLeft,
      rightLeg: backRight,
      cape: tail,
    }),
    extras: {
      mode: 'quadruped',
      tail,
      backLeftLeg: backLeft,
      backRightLeg: backRight,
    },
  };
}

function buildTreantBoss(enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const bark = rb.mat(enemy.bodyColor || 0x4b3826, { roughness: 0.92, metalness: 0.04, flatShading: true });
  const darkBark = rb.mat(0x2e2116, { roughness: 0.94, metalness: 0.04, flatShading: true });
  const foliage = rb.mat(0x1f5228, { roughness: 0.82, metalness: 0.05, flatShading: true });
  const heartCore = rb.mat(0x4eff7a, {
    emissive: 0x2de860,
    emissiveIntensity: 2.4,
    roughness: 0.16,
    metalness: 0.1,
  });

  // Heavy Gnarled Root-Trunk Legs (hips at y=1.35)
  const makeRootLeg = (x: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 1.35, 0);
    leg.add(rb.mesh(cachedGeo('tr_leg', () => new THREE.CylinderGeometry(0.38, 0.52, 1.35, 7)), bark, [0, -0.68, 0]));
    // Flared surface roots
    const rootToe = cachedGeo('tr_root', () => new THREE.ConeGeometry(0.20, 0.68, 5));
    leg.add(rb.mesh(rootToe, darkBark, [0, -1.24, 0.38], [1.32, 0, 0]));
    leg.add(rb.mesh(rootToe, darkBark, [x > 0 ? 0.34 : -0.34, -1.24, 0.1], [0.2, 0, x > 0 ? -1.2 : 1.2]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeRootLeg(0.56);
  const rightLeg = makeRootLeg(-0.56);

  // Colossal Twisted Bark Trunk Torso with Open Heartwood Core
  rb.body.add(rb.mesh(cachedGeo('tr_trunk', () => new THREE.CylinderGeometry(0.95, 0.72, 1.85, 8)), bark, [0, 2.15, -0.08], undefined, [1.08, 1, 0.85]));
  // Curved bark ribcage bars framing glowing core
  const ribGeo = cachedGeo('tr_rib', () => new THREE.TorusGeometry(0.56, 0.11, 6, 12, Math.PI * 0.85));
  rb.body.add(rb.mesh(ribGeo, darkBark, [0, 2.24, 0.32], [0.25, 0, Math.PI * 0.08]));
  rb.body.add(rb.mesh(ribGeo, darkBark, [0, 1.92, 0.30], [-0.15, 0, Math.PI * 0.08]));

  // Glowing Emerald Heartwood Crystal Core embedded in chest!
  rb.body.add(rb.mesh(cachedGeo('tr_core', () => new THREE.OctahedronGeometry(0.42, 0)), heartCore, [0, 2.18, 0.44], [0, 0, 0.15], [0.9, 1.35, 0.72], false));

  // Bark Head + Glowing Emerald Eye Hollows + Towering Branching Canopy Crown
  const head = new THREE.Group();
  head.position.set(0, 3.05, 0.12);
  head.add(rb.mesh(cachedGeo('tr_head', () => new THREE.CylinderGeometry(0.58, 0.66, 0.82, 7)), bark, [0, 0.34, 0]));
  // Glowing eyes & moss brow
  const eyeGeo = cachedGeo('tr_eye', () => new THREE.BoxGeometry(0.18, 0.09, 0.10));
  head.add(rb.mesh(eyeGeo, heartCore, [0.22, 0.38, 0.54], [0, 0.2, -0.18], undefined, false));
  head.add(rb.mesh(eyeGeo, heartCore, [-0.22, 0.38, 0.54], [0, -0.2, 0.18], undefined, false));

  // Branching Crown Antlers + Lush Leafy Clusters
  const crownBranchL = cachedGeo('tr_br_L', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0.28, 0.65, 0),
        new THREE.Vector3(0.76, 1.15, -0.1),
        new THREE.Vector3(1.18, 1.52, 0.12),
      ],
      0.16,
      0.04,
      10,
      6,
    ),
  );
  const crownBranchR = cachedGeo('tr_br_R', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(-0.28, 0.65, 0),
        new THREE.Vector3(-0.76, 1.15, -0.1),
        new THREE.Vector3(-1.18, 1.52, 0.12),
      ],
      0.16,
      0.04,
      10,
      6,
    ),
  );
  head.add(rb.mesh(crownBranchL, darkBark));
  head.add(rb.mesh(crownBranchR, darkBark));

  const leafClusterGeo = cachedGeo('tr_leaf', () => new THREE.DodecahedronGeometry(0.58, 0));
  head.add(rb.mesh(leafClusterGeo, foliage, [0, 1.05, -0.05], [0.2, 0.4, 0], [1.35, 0.82, 1.15]));
  head.add(rb.mesh(leafClusterGeo, foliage, [0.95, 1.28, 0.06], [0.5, 0.2, 0.4], [0.95, 0.72, 0.92]));
  head.add(rb.mesh(leafClusterGeo, foliage, [-0.95, 1.28, 0.06], [0.1, 0.7, 0.2], [0.95, 0.72, 0.92]));
  // Glowing moss crown accents
  head.add(rb.mesh(cachedGeo('tr_moss', () => new THREE.OctahedronGeometry(0.16, 0)), heartCore, [0, 0.82, 0.44], undefined, undefined, false));
  rb.body.add(head);

  // Massive Branching Club Arms with Leafy Shoulders
  const makeTreantArm = (side: 1 | -1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.15, 2.75, 0);
    // Shoulder canopy boulder
    arm.add(rb.mesh(cachedGeo('tr_sh_leaf', () => new THREE.DodecahedronGeometry(0.48, 0)), foliage, [side * 0.14, 0.24, 0]));
    arm.add(rb.mesh(cachedGeo('tr_uarm', () => new THREE.CylinderGeometry(0.28, 0.24, 1.05, 7)), bark, [side * 0.16, -0.45, 0], [0, 0, side * 0.18]));
    arm.add(rb.mesh(cachedGeo('tr_farm', () => new THREE.CylinderGeometry(0.26, 0.34, 1.12, 7)), darkBark, [side * 0.28, -1.32, 0.18], [-0.32, 0, side * 0.08]));
    // 3 gnarled branch claws at end of fist
    const clawGeo = cachedGeo('tr_claw', () => new THREE.ConeGeometry(0.085, 0.48, 5));
    for (let i = -1; i <= 1; i++) {
      arm.add(rb.mesh(clawGeo, bark, [side * 0.30 + i * 0.14, -1.96, 0.34], [Math.PI - 0.35, 0, i * 0.2]));
    }
    arm.add(rb.mesh(cachedGeo('tr_sap', () => new THREE.OctahedronGeometry(0.12, 0)), heartCore, [side * 0.32, -1.32, 0.44], undefined, undefined, false));
    rb.body.add(arm);
    return arm;
  };
  const leftArm = makeTreantArm(1);
  const rightArm = makeTreantArm(-1);

  return {
    rig: rb.finalize(3.95, { head, leftArm, rightArm, leftLeg, rightLeg }),
    extras: { mode: 'treant', coreMat: heartCore, coreBaseIntensity: 2.4 },
  };
}

function buildSkeleton(_enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  // Brighter aged-ivory bone contrast popping vividly against dark dungeon floors
  const bone = rb.mat(0xede6d5, { roughness: 0.48, metalness: 0.12 });
  const rustSteel = rb.mat(0x4b5364, { metalness: 0.84, roughness: 0.34 });
  const bladeGlint = rb.mat(0x9aa8bc, { metalness: 0.94, roughness: 0.20 });
  const cloth = rb.mat(0x1e3464, { roughness: 0.84, metalness: 0.08, side: THREE.DoubleSide });
  const soulCyan = rb.mat(0x52dcff, { emissive: 0x2ec8ff, emissiveIntensity: 2.6, roughness: 0.15 });

  // Skeletal Legs
  const makeBoneLeg = (x: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.90, 0);
    leg.add(rb.mesh(cachedGeo('sk_femur', () => new THREE.CylinderGeometry(0.055, 0.048, 0.42, 6)), bone, [0, -0.21, 0]));
    leg.add(rb.mesh(cachedGeo('sk_joint', () => new THREE.SphereGeometry(0.068, 7, 6)), bone, [0, -0.44, 0]));
    leg.add(rb.mesh(cachedGeo('sk_tibia', () => new THREE.CylinderGeometry(0.050, 0.042, 0.40, 6)), bone, [0, -0.66, 0]));
    leg.add(rb.mesh(cachedGeo('sk_foot', () => new THREE.BoxGeometry(0.12, 0.08, 0.24)), rustSteel, [0, -0.86, 0.05]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeBoneLeg(0.16);
  const rightLeg = makeBoneLeg(-0.16);

  // Pelvis + Iron Buckle + Rich Double-Layered Tattered Dark-Blue Loincloth
  rb.body.add(rb.mesh(cachedGeo('sk_pelvis', () => new THREE.BoxGeometry(0.42, 0.18, 0.24)), bone, [0, 0.96, 0]));
  rb.body.add(rb.mesh(cachedGeo('sk_buckle', () => new THREE.BoxGeometry(0.14, 0.12, 0.08)), bladeGlint, [0, 0.98, 0.14]));
  rb.body.add(rb.mesh(cachedGeo('sk_loin', () => createCapeGeo(0.28, 0.36, 0.56)), cloth, [0, 0.94, 0.15], [0.06, 0, 0]));
  rb.body.add(rb.mesh(cachedGeo('sk_loin', () => createCapeGeo(0.28, 0.36, 0.56)), cloth, [0, 0.94, -0.14], [-0.08, 0, 0]));

  // Exposed Vertebrae Spine + 4 Distinct Curved Ribs!
  rb.body.add(rb.mesh(cachedGeo('sk_spine', () => new THREE.CylinderGeometry(0.058, 0.058, 0.72, 6)), bone, [0, 1.36, -0.05]));
  const ribGeo = cachedGeo('sk_rib', () => new THREE.TorusGeometry(0.22, 0.032, 6, 12, Math.PI * 1.45));
  for (let i = 0; i < 4; i++) {
    const s = 0.82 + (i === 1 || i === 2 ? 0.24 : 0.04);
    rb.body.add(rb.mesh(ribGeo, bone, [0, 1.24 + i * 0.12, 0.01], [Math.PI * 0.5, 0, Math.PI * 0.78], [s, 0.78, 1]));
  }
  // Collarbone clavicles
  rb.body.add(rb.mesh(cachedGeo('sk_clav', () => new THREE.BoxGeometry(0.62, 0.06, 0.08)), bone, [0, 1.66, 0.02]));

  // Distinct Ivory Skull with Deep Dark Sockets & Glowing Cyan Eyes
  const head = new THREE.Group();
  head.position.set(0, 1.72, 0.02);
  head.add(rb.mesh(cachedGeo('sk_cranium', () => new THREE.SphereGeometry(0.185, 10, 8)), bone, [0, 0.21, -0.01], undefined, [0.95, 1.06, 1.04]));
  head.add(rb.mesh(cachedGeo('sk_jaw', () => new THREE.BoxGeometry(0.19, 0.11, 0.18)), bone, [0, 0.06, 0.06]));
  const socketVoid = rb.mat(0x080a10, { roughness: 0.96 });
  head.add(rb.mesh(cachedGeo('sk_sock', () => new THREE.SphereGeometry(0.054, 6, 6)), socketVoid, [0.068, 0.19, 0.14]));
  head.add(rb.mesh(cachedGeo('sk_sock', () => new THREE.SphereGeometry(0.054, 6, 6)), socketVoid, [-0.068, 0.19, 0.14]));
  const eyeGeo = cachedGeo('sk_eye', () => new THREE.SphereGeometry(0.029, 6, 6));
  head.add(rb.mesh(eyeGeo, soulCyan, [0.068, 0.19, 0.175], undefined, undefined, false));
  head.add(rb.mesh(eyeGeo, soulCyan, [-0.068, 0.19, 0.175], undefined, undefined, false));
  rb.body.add(head);

  // Arms + Pauldrons + Steel-Bossed Kite Shield + Sharper Jagged Broadsword Glint
  const boneArmGeo = cachedGeo('sk_arm', () => new THREE.CylinderGeometry(0.046, 0.04, 0.56, 6));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.36, 1.62, 0);
  leftArm.add(buildSpikedPauldron(rb, rustSteel, bladeGlint, bone, 1, 0.88, false));
  leftArm.add(rb.mesh(boneArmGeo, bone, [0.03, -0.30, 0.04], [-0.25, 0, 0.08]));
  leftArm.add(rb.mesh(createShieldGeo(0.54, 0.78, false), rustSteel, [0.14, -0.44, 0.18], [-0.12, 0.45, 0]));
  leftArm.add(rb.mesh(cachedGeo('sk_sh_boss', () => new THREE.OctahedronGeometry(0.09, 0)), bladeGlint, [0.18, -0.42, 0.22]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.36, 1.62, 0);
  rightArm.add(buildSpikedPauldron(rb, rustSteel, bladeGlint, bone, -1, 0.88, false));
  rightArm.add(rb.mesh(boneArmGeo, bone, [-0.03, -0.30, 0.04], [-0.25, 0, -0.08]));
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.04, -0.58, 0.14);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, 0);
  weaponPivot.add(rb.mesh(cachedGeo('sk_guard', () => new THREE.BoxGeometry(0.34, 0.065, 0.075)), rustSteel, [0, 0.02, 0]));
  weaponPivot.add(rb.mesh(createSwordBladeGeo(1.06, 0.17, 0.032), bladeGlint, [0, 0.06, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('sk_sw_edge', () => new THREE.BoxGeometry(0.032, 0.72, 0.046)), soulCyan, [0, 0.48, 0], undefined, undefined, false));
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  return {
    rig: rb.finalize(2.02, { head, leftArm, rightArm, leftLeg, rightLeg, weaponPivot }),
    extras: { mode: 'biped' },
  };
}

function buildNecromancer(enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const robe = rb.mat(enemy.bodyColor || 0x3b265e, { roughness: 0.84, metalness: 0.12, side: THREE.DoubleSide });
  const obsidian = rb.mat(0x181326, { roughness: 0.55, metalness: 0.45 });
  const bone = rb.mat(0xd8d0be, { roughness: 0.62, metalness: 0.08 });
  const violetGlow = rb.mat(0xc866ff, { emissive: 0xa233ff, emissiveIntensity: 2.6, roughness: 0.15 });

  // Levitating Tattered Dark-Violet Robe (hovers cleanly above ground)
  rb.body.add(rb.mesh(cachedGeo('nec_skirt', () => new THREE.CylinderGeometry(0.24, 0.52, 1.15, 9, 1, true)), robe, [0, 0.72, 0]));
  rb.body.add(rb.mesh(cachedGeo('nec_torso', () => new THREE.CylinderGeometry(0.34, 0.24, 0.68, 8)), robe, [0, 1.54, 0]));
  // Glowing violet rune hem
  rb.body.add(rb.mesh(cachedGeo('nec_hem', () => new THREE.TorusGeometry(0.50, 0.025, 6, 16)), violetGlow, [0, 0.18, 0], [Math.PI * 0.5, 0, 0], undefined, false));
  // Bone rib-shoulder mantle
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.82, -0.22);
  capePivot.add(rb.mesh(cachedGeo('nec_cape', () => createCapeGeo(0.68, 0.96, 1.38)), obsidian, [0, 0, 0], [0.18, 0, 0]));
  rb.body.add(capePivot);

  // Horned Bone Crown & Hooded Skull Face
  const head = new THREE.Group();
  head.position.set(0, 1.92, 0.02);
  const voidFace = rb.mat(0x0a0612, { roughness: 0.95 });
  head.add(rb.mesh(cachedGeo('nec_face', () => new THREE.SphereGeometry(0.16, 9, 8)), voidFace, [0, 0.16, 0.02]));
  head.add(rb.mesh(cachedGeo('nec_hood', () => new THREE.ConeGeometry(0.26, 0.46, 8)), robe, [0, 0.28, -0.02], [-0.18, 0, 0]));
  // Glowing purple eyes
  const eyeGeo = cachedGeo('nec_eye', () => new THREE.SphereGeometry(0.036, 6, 6));
  head.add(rb.mesh(eyeGeo, violetGlow, [0.068, 0.18, 0.165], undefined, undefined, false));
  head.add(rb.mesh(eyeGeo, violetGlow, [-0.068, 0.18, 0.165], undefined, undefined, false));
  // Horned Bone Crown
  const crownHornL = cachedGeo('nec_horn_L', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.14, 0.30, 0.04), new THREE.Vector3(0.32, 0.48, 0.06), new THREE.Vector3(0.28, 0.72, 0.0)],
      0.048,
      0.01,
      10,
      6,
    ),
  );
  const crownHornR = cachedGeo('nec_horn_R', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.14, 0.30, 0.04), new THREE.Vector3(-0.32, 0.48, 0.06), new THREE.Vector3(-0.28, 0.72, 0.0)],
      0.048,
      0.01,
      10,
      6,
    ),
  );
  head.add(rb.mesh(crownHornL, bone));
  head.add(rb.mesh(crownHornR, bone));
  rb.body.add(head);

  // Arms + Skull-Topped Staff + Orbiting Violet Soul Wisps
  const sleeveGeo = cachedGeo('nec_slv', () => new THREE.CylinderGeometry(0.095, 0.15, 0.56, 7));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.39, 1.78, 0);
  leftArm.add(buildSpikedPauldron(rb, obsidian, bone, bone, 1, 0.98, true));
  leftArm.add(rb.mesh(sleeveGeo, robe, [0.04, -0.32, 0.04], [-0.25, 0, 0.14]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.39, 1.78, 0);
  rightArm.add(buildSpikedPauldron(rb, obsidian, bone, bone, -1, 0.98, true));
  rightArm.add(rb.mesh(sleeveGeo, robe, [-0.04, -0.32, 0.04], [-0.25, 0, -0.14]));

  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.08, -0.58, 0.16);
  weaponPivot.rotation.set(0.22, 0, 0.05);
  weaponPivot.add(rb.mesh(cachedGeo('nec_shaft', () => new THREE.CylinderGeometry(0.036, 0.044, 2.05, 7)), obsidian, [0, 0.35, 0]));
  // Skull topper
  weaponPivot.add(rb.mesh(cachedGeo('nec_sktop', () => new THREE.SphereGeometry(0.14, 9, 7)), bone, [0, 1.44, 0]));
  weaponPivot.add(rb.mesh(eyeGeo, violetGlow, [0.05, 1.46, 0.12], undefined, undefined, false));
  weaponPivot.add(rb.mesh(eyeGeo, violetGlow, [-0.05, 1.46, 0.12], undefined, undefined, false));
  // 3 Orbiting Violet Soul Wisps
  const orbitGroup = new THREE.Group();
  orbitGroup.position.set(0, 1.48, 0);
  const wispGeo = cachedGeo('nec_wisp', () => new THREE.OctahedronGeometry(0.072, 0));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    orbitGroup.add(rb.mesh(wispGeo, violetGlow, [Math.cos(a) * 0.32, Math.sin(a * 2) * 0.08, Math.sin(a) * 0.32], undefined, undefined, false));
  }
  weaponPivot.add(orbitGroup);
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  return {
    rig: rb.finalize(2.38, { head, leftArm, rightArm, weaponPivot, cape: capePivot }),
    extras: { mode: 'hover', orbitGroup, baseHoverY: 0.22 },
  };
}

function buildDeathKnight(_enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  // Deeper high-contrast metallic specular blackened-steel armor
  const blackIron = rb.mat(0x1f273b, { metalness: 0.92, roughness: 0.22 });
  const trimSteel = rb.mat(0x8a9db8, { metalness: 0.94, roughness: 0.20 });
  const azureCape = rb.mat(0x1b3e72, { roughness: 0.78, metalness: 0.12, side: THREE.DoubleSide });
  const iceGlow = rb.mat(0x62d0ff, { emissive: 0x2da6ff, emissiveIntensity: 2.5, roughness: 0.14 });

  // Heavy Full-Plate Legs
  const leftLeg = buildArmoredLeg(rb, blackIron, blackIron, trimSteel, blackIron, 1.06);
  leftLeg.position.set(0.22, 1.06, 0);
  rb.body.add(leftLeg);
  const rightLeg = buildArmoredLeg(rb, blackIron, blackIron, trimSteel, blackIron, 1.06);
  rightLeg.position.set(-0.22, 1.06, 0);
  rb.body.add(rightLeg);

  // Broad Blackened-Iron Cuirass + Specular Silver Chest Ridge + Ice Chest Rune
  rb.body.add(rb.mesh(cachedGeo('dk_chest', () => new THREE.CylinderGeometry(0.46, 0.34, 0.78, 8)), blackIron, [0, 1.56, 0], [0, Math.PI / 8, 0], [1.14, 1, 0.82]));
  rb.body.add(rb.mesh(cachedGeo('dk_cridge', () => new THREE.BoxGeometry(0.10, 0.64, 0.14)), trimSteel, [0, 1.58, 0.31]));
  rb.body.add(rb.mesh(cachedGeo('dk_belt', () => new THREE.BoxGeometry(0.74, 0.16, 0.52)), trimSteel, [0, 1.16, 0]));
  rb.body.add(rb.mesh(cachedGeo('dk_rune', () => new THREE.OctahedronGeometry(0.11, 0)), iceGlow, [0, 1.62, 0.38], undefined, [0.85, 1.4, 0.4], false));

  // Tattered Azure Cape
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.92, -0.28);
  capePivot.add(rb.mesh(cachedGeo('dk_cape', () => createCapeGeo(0.80, 1.06, 1.42)), azureCape, [0, 0, 0], [0.16, 0, 0]));
  rb.body.add(capePivot);

  // Tall Horned Death Knight Helm + Sweeping Crested Helm Plume + Ice-Blue Soul Visor
  const head = new THREE.Group();
  head.position.set(0, 2.00, 0.02);
  head.add(rb.mesh(cachedGeo('dk_helm', () => new THREE.CylinderGeometry(0.20, 0.24, 0.44, 8)), blackIron, [0, 0.22, 0]));
  head.add(rb.mesh(cachedGeo('dk_crest', () => new THREE.ConeGeometry(0.19, 0.30, 6)), trimSteel, [0, 0.52, 0]));
  // Taller dramatic swept helm plume rising above crest!
  const dkPlumeGeo = cachedGeo('dk_plume', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0, 0.54, 0.04),
        new THREE.Vector3(0, 0.82, -0.14),
        new THREE.Vector3(0, 0.72, -0.44),
        new THREE.Vector3(0, 0.44, -0.62),
      ],
      0.085,
      0.018,
      12,
      6,
    ),
  );
  head.add(rb.mesh(dkPlumeGeo, azureCape));
  head.add(rb.mesh(cachedGeo('dk_plume_bar', () => new THREE.BoxGeometry(0.055, 0.24, 0.42)), trimSteel, [0, 0.56, -0.02], [-0.18, 0, 0]));
  head.add(rb.mesh(cachedGeo('dk_visor', () => new THREE.BoxGeometry(0.28, 0.065, 0.09)), iceGlow, [0, 0.25, 0.21], undefined, undefined, false));
  const dkHornL = cachedGeo('dk_horn_L', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.18, 0.36, 0), new THREE.Vector3(0.38, 0.54, 0.06), new THREE.Vector3(0.34, 0.84, 0.14)],
      0.065,
      0.012,
      11,
      6,
    ),
  );
  const dkHornR = cachedGeo('dk_horn_R', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.18, 0.36, 0), new THREE.Vector3(-0.38, 0.54, 0.06), new THREE.Vector3(-0.34, 0.84, 0.14)],
      0.065,
      0.012,
      11,
      6,
    ),
  );
  head.add(rb.mesh(dkHornL, trimSteel));
  head.add(rb.mesh(dkHornR, trimSteel));
  rb.body.add(head);

  // Arms + Tower Shield + Glowing Frost Runeblade
  const armGeo = cachedGeo('dk_arm', () => new THREE.CylinderGeometry(0.125, 0.105, 0.68, 8));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.54, 1.82, 0);
  leftArm.add(buildSpikedPauldron(rb, blackIron, trimSteel, iceGlow, 1, 1.28, true));
  leftArm.add(rb.mesh(armGeo, blackIron, [0.06, -0.36, 0.05], [-0.22, 0, 0.08]));
  // Heavy Tower Shield with Glowing Cross-Rune
  const towerShield = new THREE.Group();
  towerShield.position.set(0.22, -0.46, 0.22);
  towerShield.rotation.set(-0.08, 0.42, 0);
  towerShield.add(rb.mesh(createShieldGeo(0.76, 1.26, true), blackIron));
  towerShield.add(rb.mesh(cachedGeo('dk_sh_v', () => new THREE.BoxGeometry(0.08, 0.88, 0.09)), iceGlow, [0, 0.02, 0.03], undefined, undefined, false));
  towerShield.add(rb.mesh(cachedGeo('dk_sh_h', () => new THREE.BoxGeometry(0.46, 0.08, 0.09)), iceGlow, [0, 0.18, 0.03], undefined, undefined, false));
  leftArm.add(towerShield);
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.54, 1.82, 0);
  rightArm.add(buildSpikedPauldron(rb, blackIron, trimSteel, iceGlow, -1, 1.28, true));
  rightArm.add(rb.mesh(armGeo, blackIron, [-0.06, -0.36, 0.05], [-0.22, 0, -0.08]));

  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.08, -0.70, 0.16);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, 0);
  weaponPivot.add(rb.mesh(cachedGeo('dk_guard', () => new THREE.BoxGeometry(0.52, 0.09, 0.10)), trimSteel, [0, 0.04, 0]));
  weaponPivot.add(rb.mesh(createSwordBladeGeo(1.42, 0.22, 0.045), trimSteel, [0, 0.09, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('dk_bl_glow', () => new THREE.BoxGeometry(0.06, 1.05, 0.068)), iceGlow, [0, 0.66, 0], undefined, undefined, false));
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  return {
    rig: rb.finalize(2.58, { head, leftArm, rightArm, leftLeg, rightLeg, weaponPivot, cape: capePivot }),
    extras: { mode: 'biped' },
  };
}

function buildBoneLordBoss(enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const bone = rb.mat(enemy.bodyColor || 0xe5dfc8, { roughness: 0.56, metalness: 0.12 });
  const royalArmor = rb.mat(0x282436, { metalness: 0.85, roughness: 0.30 });
  const royalGold = rb.mat(0xe6b847, { metalness: 0.92, roughness: 0.22 });
  const royalMantle = rb.mat(0x4a1d6b, { roughness: 0.84, metalness: 0.12, side: THREE.DoubleSide });
  const soulAmethyst = rb.mat(0xb866ff, { emissive: 0x943dff, emissiveIntensity: 2.6, roughness: 0.14 });

  // Towering Armored Skeletal Legs (hips at y=1.62)
  const leftLeg = buildArmoredLeg(rb, bone, royalArmor, royalGold, royalArmor, 1.62);
  leftLeg.position.set(0.36, 1.62, 0);
  rb.body.add(leftLeg);
  const rightLeg = buildArmoredLeg(rb, bone, royalArmor, royalGold, royalArmor, 1.62);
  rightLeg.position.set(-0.36, 1.62, 0);
  rb.body.add(rightLeg);

  // Royal Pelvis, Gold Belt & Tattered Tabard
  rb.body.add(rb.mesh(cachedGeo('bl_pelvis', () => new THREE.BoxGeometry(0.88, 0.32, 0.48)), royalArmor, [0, 1.72, 0]));
  rb.body.add(rb.mesh(cachedGeo('bl_belt', () => new THREE.BoxGeometry(0.96, 0.18, 0.54)), royalGold, [0, 1.84, 0]));
  rb.body.add(rb.mesh(cachedGeo('bl_tabard', () => createCapeGeo(0.42, 0.56, 1.08)), royalMantle, [0, 1.76, 0.28], [0.06, 0, 0]));

  // Ornate Skull-and-Ribcage Royal Armor + Glowing Spectral Soul Core!
  rb.body.add(rb.mesh(cachedGeo('bl_spine', () => new THREE.CylinderGeometry(0.14, 0.12, 1.32, 8)), bone, [0, 2.48, -0.08]));
  rb.body.add(rb.mesh(cachedGeo('bl_soulcore', () => new THREE.OctahedronGeometry(0.32, 0)), soulAmethyst, [0, 2.52, 0.10], undefined, [0.9, 1.35, 0.85], false));
  const ribGeo = cachedGeo('bl_rib', () => new THREE.TorusGeometry(0.46, 0.062, 7, 14, Math.PI * 1.42));
  for (let i = 0; i < 4; i++) {
    const s = 0.88 + (i >= 1 && i <= 2 ? 0.24 : 0.04);
    rb.body.add(rb.mesh(ribGeo, bone, [0, 2.18 + i * 0.22, 0.06], [Math.PI * 0.5, 0, Math.PI * 0.79], [s, 0.82, 1]));
  }
  // Ornate Gilded Collar Gorget
  rb.body.add(rb.mesh(cachedGeo('bl_gorget', () => new THREE.TorusGeometry(0.44, 0.10, 7, 16)), royalGold, [0, 3.08, 0.02], [Math.PI * 0.5, 0, 0]));

  // Grand Tattered Violet Royal Mantle
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 3.05, -0.44);
  capePivot.add(rb.mesh(cachedGeo('bl_cape', () => createCapeGeo(1.42, 2.02, 2.48)), royalMantle, [0, 0, 0], [0.16, 0, 0]));
  rb.body.add(capePivot);

  // Towering Regal Skeleton King Skull + Hollow Sockets + 8-Spike Gleaming Gold Crown
  const head = new THREE.Group();
  head.position.set(0, 3.16, 0.05);
  head.add(rb.mesh(cachedGeo('bl_skull', () => new THREE.SphereGeometry(0.35, 12, 9)), bone, [0, 0.36, 0], undefined, [0.94, 1.10, 1.06]));
  head.add(rb.mesh(cachedGeo('bl_brow', () => new THREE.BoxGeometry(0.46, 0.10, 0.20)), bone, [0, 0.45, 0.24]));
  head.add(rb.mesh(cachedGeo('bl_jaw', () => new THREE.BoxGeometry(0.32, 0.20, 0.30)), bone, [0, 0.11, 0.12]));
  const socketDark = rb.mat(0x0b0812, { roughness: 0.96 });
  head.add(rb.mesh(cachedGeo('bl_sock', () => new THREE.SphereGeometry(0.095, 7, 6)), socketDark, [0.13, 0.34, 0.26]));
  head.add(rb.mesh(cachedGeo('bl_sock', () => new THREE.SphereGeometry(0.095, 7, 6)), socketDark, [-0.13, 0.34, 0.26]));
  const eyeGeo = cachedGeo('bl_eye', () => new THREE.SphereGeometry(0.058, 7, 6));
  head.add(rb.mesh(eyeGeo, soulAmethyst, [0.13, 0.34, 0.32], undefined, undefined, false));
  head.add(rb.mesh(eyeGeo, soulAmethyst, [-0.13, 0.34, 0.32], undefined, undefined, false));

  // Jagged Gleaming Gold Royal Crown (8 alternating spikes + amethyst jewels)!
  head.add(rb.mesh(cachedGeo('bl_crown_band', () => new THREE.CylinderGeometry(0.38, 0.34, 0.22, 8)), royalGold, [0, 0.62, 0]));
  const crownSpikeGeo = cachedGeo('bl_crown_sp', () => new THREE.ConeGeometry(0.072, 0.52, 4));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const hScale = i % 2 === 0 ? 1.38 : 0.86;
    head.add(
      rb.mesh(
        crownSpikeGeo,
        royalGold,
        [Math.sin(a) * 0.33, 0.88 + (hScale - 1) * 0.16, Math.cos(a) * 0.33],
        [Math.cos(a) * 0.20, 0, -Math.sin(a) * 0.20],
        [1, hScale, 1],
      ),
    );
  }
  head.add(rb.mesh(cachedGeo('bl_crown_gem', () => new THREE.OctahedronGeometry(0.11, 0)), soulAmethyst, [0, 0.68, 0.39], undefined, undefined, false));
  rb.body.add(head);

  // Massive Spiked Royal Pauldrons + Arms + Gigantic Two-Handed Soul Mace!
  const armGeo = cachedGeo('bl_arm', () => new THREE.CylinderGeometry(0.18, 0.15, 1.15, 8));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.86, 2.94, 0);
  leftArm.add(buildSpikedPauldron(rb, royalArmor, royalGold, royalGold, 1, 1.95, true));
  leftArm.add(rb.mesh(armGeo, royalArmor, [0.10, -0.60, 0.08], [-0.25, 0, 0.10]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.86, 2.94, 0);
  rightArm.add(buildSpikedPauldron(rb, royalArmor, royalGold, royalGold, -1, 1.95, true));
  rightArm.add(rb.mesh(armGeo, royalArmor, [-0.10, -0.60, 0.08], [-0.25, 0, -0.10]));

  // Gigantic Two-Handed Glowing Amethyst/Gold Soul Mace
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.14, -1.16, 0.24);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, 0.10);
  weaponPivot.add(rb.mesh(cachedGeo('bl_mace_haft', () => new THREE.CylinderGeometry(0.068, 0.078, 3.05, 8)), royalArmor, [0, 0.88, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('bl_mace_pommel', () => new THREE.OctahedronGeometry(0.16, 0)), royalGold, [0, -0.68, 0]));
  // Ornate Flanged Gold/Obsidian Mace Head encasing pulsing amethyst core
  const maceHead = new THREE.Group();
  maceHead.position.set(0, 2.38, 0);
  maceHead.add(rb.mesh(cachedGeo('bl_mace_core', () => new THREE.OctahedronGeometry(0.36, 0)), soulAmethyst, undefined, undefined, undefined, false));
  const flangeGeo = cachedGeo('bl_flange', () => new THREE.BoxGeometry(0.10, 0.78, 0.88));
  for (let i = 0; i < 3; i++) {
    maceHead.add(rb.mesh(flangeGeo, royalGold, [0, 0, 0], [0, (i / 3) * Math.PI, 0]));
  }
  maceHead.add(rb.mesh(cachedGeo('bl_mace_tip', () => new THREE.ConeGeometry(0.16, 0.44, 5)), royalGold, [0, 0.54, 0]));
  weaponPivot.add(maceHead);
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  return {
    rig: rb.finalize(4.25, { head, leftArm, rightArm, leftLeg, rightLeg, weaponPivot, cape: capePivot }),
    extras: { mode: 'biped', coreMat: soulAmethyst, coreBaseIntensity: 2.6 },
  };
}

function buildFlameImp(enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const hide = rb.mat(enemy.bodyColor || 0xb52b1e, { roughness: 0.66, metalness: 0.12 });
  const darkHide = rb.mat(0x47100c, { roughness: 0.78, metalness: 0.15, side: THREE.DoubleSide });
  const blackHorn = rb.mat(0x1a1518, { roughness: 0.35, metalness: 0.45 });
  const goldEye = rb.mat(0xffcc33, { emissive: 0xffa614, emissiveIntensity: 2.8, roughness: 0.12 });
  const magmaFire = rb.mat(0xff7722, { emissive: 0xff5212, emissiveIntensity: 2.7, roughness: 0.15 });

  // Agile Hovering Demon Torso & Bent Clawed Legs
  rb.body.add(rb.mesh(cachedGeo('imp_torso', () => new THREE.CylinderGeometry(0.24, 0.16, 0.54, 8)), hide, [0, 0.74, 0]));
  const legGeo = cachedGeo('imp_leg', () => new THREE.CylinderGeometry(0.068, 0.045, 0.46, 6));
  const leftLeg = new THREE.Group();
  leftLeg.position.set(0.13, 0.48, 0);
  leftLeg.add(rb.mesh(legGeo, darkHide, [0, -0.22, -0.04], [0.28, 0, 0]));
  rb.body.add(leftLeg);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(-0.13, 0.48, 0);
  rightLeg.add(rb.mesh(legGeo, darkHide, [0, -0.22, -0.04], [0.28, 0, 0]));
  rb.body.add(rightLeg);

  // Barbed Demon Tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.50, -0.18);
  tail.add(
    rb.mesh(
      cachedGeo('imp_tail', () =>
        createTaperedCurveGeometry(
          [
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, -0.12, -0.28),
            new THREE.Vector3(0, 0.08, -0.52),
          ],
          0.048,
          0.015,
          9,
          6,
        ),
      ),
      darkHide,
    ),
  );
  tail.add(rb.mesh(cachedGeo('imp_tbarb', () => new THREE.ConeGeometry(0.06, 0.16, 4)), blackHorn, [0, 0.08, -0.56], [-1.3, 0, 0]));
  rb.body.add(tail);

  // Horned Imp Head + Golden Glowing Eyes
  const head = new THREE.Group();
  head.position.set(0, 1.04, 0.04);
  head.add(rb.mesh(cachedGeo('imp_head', () => new THREE.DodecahedronGeometry(0.21, 1)), hide, [0, 0.16, 0], undefined, [1.05, 0.96, 1.08]));
  const eyeGeo = cachedGeo('imp_eye', () => new THREE.SphereGeometry(0.042, 6, 6));
  head.add(rb.mesh(eyeGeo, goldEye, [0.08, 0.18, 0.18], undefined, [1.2, 0.7, 0.6], false));
  head.add(rb.mesh(eyeGeo, goldEye, [-0.08, 0.18, 0.18], undefined, [1.2, 0.7, 0.6], false));
  const impHornL = cachedGeo('imp_horn_L', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.12, 0.28, 0.02), new THREE.Vector3(0.28, 0.44, -0.08), new THREE.Vector3(0.24, 0.56, -0.26)],
      0.055,
      0.012,
      10,
      6,
    ),
  );
  const impHornR = cachedGeo('imp_horn_R', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.12, 0.28, 0.02), new THREE.Vector3(-0.28, 0.44, -0.08), new THREE.Vector3(-0.24, 0.56, -0.26)],
      0.055,
      0.012,
      10,
      6,
    ),
  );
  head.add(rb.mesh(impHornL, blackHorn));
  head.add(rb.mesh(impHornR, blackHorn));
  rb.body.add(head);

  // Flapping Leathery Bat Wings
  const wingGeo = createWingMembraneGeo(0.95, 0.78);
  const wingsLeft = new THREE.Group();
  wingsLeft.position.set(0.16, 0.92, -0.18);
  wingsLeft.add(rb.mesh(wingGeo, darkHide, [0, 0, 0], [0, -0.35, 0]));
  rb.body.add(wingsLeft);

  const wingsRight = new THREE.Group();
  wingsRight.position.set(-0.16, 0.92, -0.18);
  const wingMeshR = rb.mesh(wingGeo, darkHide, [0, 0, 0], [0, 0.35, 0], [-1, 1, 1]);
  wingsRight.add(wingMeshR);
  rb.body.add(wingsRight);

  // Arms Holding Blazing Magma Fireballs in Both Hands!
  const armGeo = cachedGeo('imp_arm', () => new THREE.CylinderGeometry(0.058, 0.045, 0.48, 6));
  const fireGeo = cachedGeo('imp_fire', () => new THREE.OctahedronGeometry(0.14, 0));

  const leftArm = new THREE.Group();
  leftArm.position.set(0.28, 0.94, 0.02);
  leftArm.add(rb.mesh(armGeo, hide, [0.05, -0.22, 0.08], [-0.45, 0, 0.18]));
  leftArm.add(rb.mesh(fireGeo, magmaFire, [0.10, -0.46, 0.26], undefined, undefined, false));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.28, 0.94, 0.02);
  rightArm.add(rb.mesh(armGeo, hide, [-0.05, -0.22, 0.08], [-0.45, 0, -0.18]));
  rightArm.add(rb.mesh(fireGeo, magmaFire, [-0.10, -0.46, 0.26], undefined, undefined, false));
  rb.body.add(rightArm);

  return {
    rig: rb.finalize(1.68, { head, leftArm, rightArm, leftLeg, rightLeg, wingsLeft, wingsRight }),
    extras: { mode: 'hover', tail, baseHoverY: 0.34, coreMat: magmaFire, coreBaseIntensity: 2.7 },
  };
}

function buildLavaGolem(enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  const obsidian = rb.mat(enemy.bodyColor || 0x342a2e, { roughness: 0.78, metalness: 0.34, flatShading: true, surface: 'stone' });
  const darkRock = rb.mat(0x221b1f, { roughness: 0.84, metalness: 0.36, flatShading: true, surface: 'stone' });
  const magmaCore = rb.mat(0xff4a0d, {
    emissive: 0xff3b08,
    emissiveIntensity: 1.48,
    roughness: 0.22,
    metalness: 0.08,
    surface: 'none',
  });

  // Heavy Stubby Basalt Pillar Legs
  const makeRockLeg = (x: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.96, 0);
    leg.add(rb.mesh(cachedGeo('gol_leg', () => new THREE.DodecahedronGeometry(0.36, 0)), obsidian, [0, -0.42, 0], [0.1, 0.3, 0], [0.95, 1.32, 1.02]));
    leg.add(rb.mesh(cachedGeo('gol_foot', () => new THREE.BoxGeometry(0.56, 0.28, 0.66)), darkRock, [0, -0.82, 0.08]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeRockLeg(0.52);
  const rightLeg = makeRockLeg(-0.52);

  // Blazing Molten-Orange Magma Core + Floating Beveled Obsidian Chest Plates!
  rb.body.add(rb.mesh(cachedGeo('gol_core', () => new THREE.OctahedronGeometry(0.54, 1)), magmaCore, [0, 1.66, 0], undefined, [1.05, 1.18, 0.95], false));
  // Floating basalt armor slabs surrounding the core
  rb.body.add(rb.mesh(cachedGeo('gol_slab_f1', () => new THREE.DodecahedronGeometry(0.42, 0)), obsidian, [0.44, 1.88, 0.36], [0.2, 0.4, -0.2], [1.1, 0.9, 0.72]));
  rb.body.add(rb.mesh(cachedGeo('gol_slab_f2', () => new THREE.DodecahedronGeometry(0.42, 0)), obsidian, [-0.44, 1.88, 0.36], [0.2, -0.4, 0.2], [1.1, 0.9, 0.72]));
  rb.body.add(rb.mesh(cachedGeo('gol_slab_back', () => new THREE.DodecahedronGeometry(0.66, 0)), darkRock, [0, 1.84, -0.42], [0.1, 0.2, 0], [1.25, 1.15, 0.72]));
  rb.body.add(rb.mesh(cachedGeo('gol_waist', () => new THREE.CylinderGeometry(0.52, 0.44, 0.44, 6)), darkRock, [0, 1.12, 0]));

  // Jagged Obsidian Monolith Head with Molten Eyes
  const head = new THREE.Group();
  head.position.set(0, 2.26, 0.14);
  head.add(rb.mesh(cachedGeo('gol_head', () => new THREE.DodecahedronGeometry(0.38, 0)), obsidian, [0, 0.26, 0], [0.1, 0.2, 0], [1.05, 1.12, 0.98]));
  const eyeGeo = cachedGeo('gol_eye', () => new THREE.BoxGeometry(0.14, 0.065, 0.08));
  head.add(rb.mesh(eyeGeo, magmaCore, [0.13, 0.28, 0.34], [0, 0.15, -0.15], undefined, false));
  head.add(rb.mesh(eyeGeo, magmaCore, [-0.13, 0.28, 0.34], [0, -0.15, 0.15], undefined, false));
  rb.body.add(head);

  // Orbiting Floating Volcanic Shards around Shoulders
  const orbitGroup = new THREE.Group();
  orbitGroup.position.set(0, 2.15, 0);
  const shardGeo = cachedGeo('gol_shard', () => new THREE.OctahedronGeometry(0.16, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    orbitGroup.add(rb.mesh(shardGeo, darkRock, [Math.cos(a) * 1.38, Math.sin(a * 2) * 0.18, Math.sin(a) * 1.38]));
  }
  rb.body.add(orbitGroup);

  // Titanic Floating Boulder Shoulders & Fist Boulders
  const makeGolemArm = (side: 1 | -1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.06, 2.08, 0);
    // Huge shoulder boulder floating slightly over glowing magma joint
    arm.add(rb.mesh(cachedGeo('gol_sh', () => new THREE.DodecahedronGeometry(0.52, 0)), obsidian, [side * 0.14, 0.14, 0], [0.3, side * 0.4, 0]));
    arm.add(rb.mesh(cachedGeo('gol_mjoint', () => new THREE.OctahedronGeometry(0.20, 0)), magmaCore, [side * 0.12, -0.34, 0.05], undefined, undefined, false));
    // Giant volcanic boulder fist
    arm.add(rb.mesh(cachedGeo('gol_fist', () => new THREE.DodecahedronGeometry(0.46, 0)), darkRock, [side * 0.16, -0.96, 0.14], [0.2, 0.5, 0.1], [1.02, 1.32, 1.05]));
    rb.body.add(arm);
    return arm;
  };
  const leftArm = makeGolemArm(1);
  const rightArm = makeGolemArm(-1);

  return {
    rig: rb.finalize(2.88, { head, leftArm, rightArm, leftLeg, rightLeg }),
    extras: { mode: 'golem', orbitGroup, coreMat: magmaCore, coreBaseIntensity: 1.48 },
  };
}

function buildAbyssLordBoss(_enemy: EnemyEntity): { rig: AnimatedRig; extras: EnemyExtras } {
  const rb = new RigBuilder();
  // Rich sculpted crimson-bronze demon hide with organic scale bump (NO red plastic cylinder!)
  const demonHide = rb.mat(0x882022, { metalness: 0.18, roughness: 0.56, surface: 'organic' });
  // Forged dark-gunmetal hell-steel armor plates (catches IBL rim highlights cleanly!)
  const hellPlate = rb.mat(0x362e3d, { metalness: 0.86, roughness: 0.28, surface: 'metal' });
  const hellGold = rb.mat(0xd4963c, { metalness: 0.90, roughness: 0.24, surface: 'metal' });
  // Gleaming carved obsidian horns & articulated wing finger-bones
  const obsidianHorn = rb.mat(0x28202e, { metalness: 0.72, roughness: 0.24, surface: 'stone' });
  // Deep crimson-veined leathery bat wing membrane
  const wingMembrane = rb.mat(0x6e141c, { roughness: 0.62, metalness: 0.12, side: THREE.DoubleSide, surface: 'organic' });
  // Controlled molten-orange lava heart (1.35 intensity avoids ACES clipping to flat white!)
  const moltenCore = rb.mat(0xff4a0a, {
    emissive: 0xff3b08,
    emissiveIntensity: 1.38,
    roughness: 0.22,
    metalness: 0.08,
    surface: 'none',
  });
  const goldenEye = rb.mat(0xffc933, {
    emissive: 0xff9210,
    emissiveIntensity: 1.9,
    roughness: 0.14,
    metalness: 0.1,
    surface: 'none',
  });
  const blazingClaw = rb.mat(0xff8424, {
    emissive: 0xff4c0c,
    emissiveIntensity: 1.55,
    roughness: 0.20,
    metalness: 0.35,
    surface: 'metal',
  });

  // Towering Digitigrade Demonic Legs with Armored Knee Spikes & Cloven Obsidian Hooves
  const makeDemonLeg = (side: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.52, 1.84, 0);
    // Muscular upper thigh angled forward
    leg.add(rb.mesh(createSculptedTorsoGeo('ab_thigh_v6', 0.24, 0.30, 0.34, 0.28, 0.92), demonHide, [0, -0.42, 0.10], [-0.28, 0, 0]));
    // Armored thigh plate & knee horn spike
    leg.add(rb.mesh(cachedGeo('ab_kguard_v6', () => new THREE.DodecahedronGeometry(0.28, 0)), hellPlate, [0, -0.86, 0.24], [0.2, 0, 0]));
    leg.add(rb.mesh(cachedGeo('ab_kspike_v6', () => new THREE.ConeGeometry(0.09, 0.42, 6)), obsidianHorn, [0, -0.84, 0.46], [1.2, 0, 0]));
    // Lower armored shin angled back to digitigrade hock
    leg.add(rb.mesh(cachedGeo('ab_shin_v6', () => new THREE.CylinderGeometry(0.22, 0.16, 0.86, 10)), hellPlate, [0, -1.32, 0.04], [0.26, 0, 0]));
    // Cloven obsidian hoof & fiery heel spur
    leg.add(rb.mesh(cachedGeo('ab_hoof_v6', () => new THREE.CylinderGeometry(0.18, 0.28, 0.26, 8)), obsidianHorn, [side * 0.04, -1.72, 0.14]));
    leg.add(rb.mesh(cachedGeo('ab_spur_v6', () => new THREE.ConeGeometry(0.065, 0.28, 5)), hellGold, [0, -1.62, -0.14], [-1.1, 0, 0]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeDemonLeg(1);
  const rightLeg = makeDemonLeg(-1);

  // Sculpted Broad-Shouldered Muscular Demon Torso (LatheGeometry V-Taper + Segmented Hell-Steel Skirt!)
  rb.body.add(rb.mesh(createSculptedTorsoGeo('ab_torso_v6', 0.56, 0.48, 1.06, 1.24, 2.02), demonHide, [0, 2.74, 0], [0.10, 0, 0], [1.14, 1, 0.86]));
  // Armored demon war-belt & tasset plates hanging over thighs
  rb.body.add(rb.mesh(cachedGeo('ab_belt_v6', () => new THREE.TorusGeometry(0.58, 0.12, 8, 18)), hellPlate, [0, 1.88, 0.02], [Math.PI * 0.5, 0, 0], [1.14, 0.92, 1]));
  rb.body.add(rb.mesh(cachedGeo('ab_buckle_v6', () => new THREE.OctahedronGeometry(0.22, 0)), hellGold, [0, 1.88, 0.56], undefined, [1.1, 1.35, 0.55]));
  const tassetGeo = cachedGeo('ab_tasset_v6', () => createCapeGeo(0.46, 0.58, 0.86));
  rb.body.add(rb.mesh(tassetGeo, hellPlate, [0, 1.80, 0.48], [0.14, 0, 0]));
  rb.body.add(rb.mesh(tassetGeo, hellPlate, [0.58, 1.82, 0.04], [0, Math.PI * 0.5, 0.22], [0.85, 0.9, 1]));
  rb.body.add(rb.mesh(tassetGeo, hellPlate, [-0.58, 1.82, 0.04], [0, -Math.PI * 0.5, -0.22], [0.85, 0.9, 1]));

  // Recessed Volcanic Furnace Ribcage (Glowing Lava Fissure Core Caged Inside 6 Curved Obsidian Ribs — clearly protruding over chest!)
  rb.body.add(rb.mesh(cachedGeo('ab_core_v6', () => new THREE.SphereGeometry(0.46, 12, 10)), moltenCore, [0, 2.96, 0.72], undefined, [1.02, 1.20, 0.42], false));
  const ribCurveL = (y: number, scale: number) =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.06, y, 0.96), new THREE.Vector3(0.62 * scale, y + 0.08, 0.84), new THREE.Vector3(1.02 * scale, y - 0.04, 0.28)],
      0.095,
      0.048,
      10,
      7,
    );
  const ribCurveR = (y: number, scale: number) =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.06, y, 0.96), new THREE.Vector3(-0.62 * scale, y + 0.08, 0.84), new THREE.Vector3(-1.02 * scale, y - 0.04, 0.28)],
      0.095,
      0.048,
      10,
      7,
    );
  for (let i = 0; i < 3; i++) {
    const ry = 2.66 + i * 0.30;
    const sc = 0.88 + i * 0.14;
    rb.body.add(rb.mesh(cachedGeo(`ab_ribL_v6_${i}`, () => ribCurveL(ry, sc)), hellPlate));
    rb.body.add(rb.mesh(cachedGeo(`ab_ribR_v6_${i}`, () => ribCurveR(ry, sc)), hellPlate));
  }
  // Ornate Hell-Gold Sternum Spine Crest
  rb.body.add(rb.mesh(cachedGeo('ab_sternum_v6', () => new THREE.ConeGeometry(0.20, 0.76, 6)), hellGold, [0, 3.04, 0.98], [Math.PI + 0.14, 0, 0]));

  // Heavy Sculpted Shoulder Collar Spikes & 6 Dorsal Spine Blades
  const collarSpikeGeo = cachedGeo('ab_cspike_v6', () => new THREE.ConeGeometry(0.13, 0.56, 6));
  rb.body.add(rb.mesh(collarSpikeGeo, obsidianHorn, [0.62, 3.74, 0.14], [0.18, 0, -0.45]));
  rb.body.add(rb.mesh(collarSpikeGeo, obsidianHorn, [-0.62, 3.74, 0.14], [0.18, 0, 0.45]));
  const spineSpikeGeo = cachedGeo('ab_spine_v6', () => new THREE.ConeGeometry(0.15, 0.78, 6));
  for (let i = 0; i < 6; i++) {
    rb.body.add(rb.mesh(spineSpikeGeo, i % 2 === 0 ? obsidianHorn : hellGold, [0, 3.78 - i * 0.34, -0.68 - i * 0.04], [-1.05 - i * 0.08, 0, 0]));
  }

  // Sweeping Segmented Barbed Demon Tail with Glowing Tip
  const tail = new THREE.Group();
  tail.position.set(0, 1.92, -0.58);
  tail.add(
    rb.mesh(
      cachedGeo('ab_tail_v6', () =>
        createTaperedCurveGeometry(
          [
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, -0.35, -0.86),
            new THREE.Vector3(0, -0.16, -1.72),
            new THREE.Vector3(0, 0.32, -2.38),
          ],
          0.20,
          0.045,
          16,
          8,
        ),
      ),
      demonHide,
    ),
  );
  tail.add(rb.mesh(cachedGeo('ab_tbarb_v6', () => new THREE.ConeGeometry(0.18, 0.54, 4)), obsidianHorn, [0, 0.38, -2.48], [-1.2, 0, 0]));
  rb.body.add(tail);

  // Sculpted Roaring Lord of Terror Skull-Helm + Curved Obsidian Horns + Blazing Eyes + Fanged Jaw!
  const head = new THREE.Group();
  head.position.set(0, 3.74, 0.28);
  head.add(rb.mesh(cachedGeo('ab_head_v6', () => new THREE.SphereGeometry(0.45, 14, 12)), demonHide, [0, 0.36, 0], undefined, [1.02, 1.12, 1.18]));
  // Armored obsidian skull mask & heavy brow plates
  head.add(rb.mesh(cachedGeo('ab_brow_v6', () => new THREE.BoxGeometry(0.74, 0.16, 0.36)), hellPlate, [0, 0.52, 0.26], [0.22, 0, 0]));
  head.add(rb.mesh(cachedGeo('ab_snout_v6', () => new THREE.ConeGeometry(0.32, 0.46, 6)), hellPlate, [0, 0.26, 0.36], [Math.PI * 0.46, 0, 0]));
  head.add(rb.mesh(cachedGeo('ab_jaw_v6', () => new THREE.BoxGeometry(0.46, 0.22, 0.44)), hellPlate, [0, 0.04, 0.24], [0.24, 0, 0]));
  // Glowing molten mouth cavity & sharp fangs
  head.add(rb.mesh(cachedGeo('ab_mouth_v6', () => new THREE.BoxGeometry(0.30, 0.10, 0.22)), moltenCore, [0, 0.14, 0.32], undefined, undefined, false));
  const eyeGeo = cachedGeo('ab_eye_v6', () => new THREE.BoxGeometry(0.19, 0.072, 0.09));
  head.add(rb.mesh(eyeGeo, goldenEye, [0.17, 0.41, 0.45], [0, 0.22, -0.24], undefined, false));
  head.add(rb.mesh(eyeGeo, goldenEye, [-0.17, 0.41, 0.45], [0, -0.22, 0.24], undefined, false));

  // Sweeping Ridged Twin Obsidian Crown Horns + Forehead Soulstone Gem!
  const giantHornL = cachedGeo('ab_horn_L_v6', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(0.26, 0.56, 0.06),
        new THREE.Vector3(0.96, 0.98, -0.14),
        new THREE.Vector3(1.56, 1.38, -0.58),
        new THREE.Vector3(1.28, 1.84, -0.94),
      ],
      0.20,
      0.025,
      18,
      9,
    ),
  );
  const giantHornR = cachedGeo('ab_horn_R_v6', () =>
    createTaperedCurveGeometry(
      [
        new THREE.Vector3(-0.26, 0.56, 0.06),
        new THREE.Vector3(-0.96, 0.98, -0.14),
        new THREE.Vector3(-1.56, 1.38, -0.58),
        new THREE.Vector3(-1.28, 1.84, -0.94),
      ],
      0.20,
      0.025,
      18,
      9,
    ),
  );
  head.add(rb.mesh(giantHornL, obsidianHorn));
  head.add(rb.mesh(giantHornR, obsidianHorn));
  // Glowing Crimson Soulstone embedded in Diablo's forehead!
  head.add(rb.mesh(cachedGeo('ab_soulstone', () => new THREE.OctahedronGeometry(0.14, 0)), moltenCore, [0, 0.64, 0.36], [0.2, 0, 0], [0.75, 1.45, 0.75], false));
  const browSpikeGeo = cachedGeo('ab_brow_sp_v6', () => new THREE.ConeGeometry(0.09, 0.52, 6));
  head.add(rb.mesh(browSpikeGeo, obsidianHorn, [0.38, 0.22, 0.14], [0.25, 0, -1.05], [0.75, 0.72, 0.75]));
  head.add(rb.mesh(browSpikeGeo, obsidianHorn, [-0.38, 0.22, 0.14], [0.25, 0, 1.05], [0.75, 0.72, 0.75]));
  rb.body.add(head);

  // Huge Articulated Bat-Like Demon Wings (~6.0m span) with Obsidian Finger-Bones & Glowing Veins!
  const makeDemonWing = (side: 1 | -1): THREE.Group => {
    const wg = new THREE.Group();
    wg.position.set(side * 0.56, 3.34, -0.56);

    const leadingBone = cachedGeo(`ab_wbone_lead_v6_${side}`, () =>
      createTaperedCurveGeometry(
        [
          new THREE.Vector3(0, 0.12, 0),
          new THREE.Vector3(side * 1.24, 1.34, -0.16),
          new THREE.Vector3(side * 2.76, 0.92, -0.34),
        ],
        0.15,
        0.038,
        14,
        8,
      ),
    );
    wg.add(rb.mesh(leadingBone, obsidianHorn));

    const finger1 = cachedGeo(`ab_wfing1_v6_${side}`, () =>
      createTaperedCurveGeometry(
        [new THREE.Vector3(side * 1.22, 1.30, -0.15), new THREE.Vector3(side * 1.84, 0.30, -0.22), new THREE.Vector3(side * 2.02, -0.72, -0.24)],
        0.08,
        0.022,
        10,
        7,
      ),
    );
    const finger2 = cachedGeo(`ab_wfing2_v6_${side}`, () =>
      createTaperedCurveGeometry(
        [new THREE.Vector3(side * 1.22, 1.30, -0.15), new THREE.Vector3(side * 1.26, 0.08, -0.18), new THREE.Vector3(side * 1.14, -1.12, -0.18)],
        0.074,
        0.020,
        10,
        7,
      ),
    );
    const finger3 = cachedGeo(`ab_wfing3_v6_${side}`, () =>
      createTaperedCurveGeometry(
        [new THREE.Vector3(side * 1.22, 1.30, -0.15), new THREE.Vector3(side * 0.64, 0.06, -0.14), new THREE.Vector3(side * 0.24, -0.96, -0.12)],
        0.068,
        0.018,
        9,
        7,
      ),
    );
    wg.add(rb.mesh(finger1, obsidianHorn));
    wg.add(rb.mesh(finger2, obsidianHorn));
    wg.add(rb.mesh(finger3, obsidianHorn));
    wg.add(rb.mesh(cachedGeo('ab_whook_v6', () => new THREE.ConeGeometry(0.11, 0.56, 6)), hellGold, [side * 1.24, 1.54, -0.14], [0.25, 0, -side * 0.35]));

    const mem = rb.mesh(createWingMembraneGeo(2.78, 2.58), wingMembrane, [0, 0, -0.14], [0, -side * 0.14, 0], [side, 1, 1]);
    wg.add(mem);
    wg.add(rb.mesh(cachedGeo('ab_wvein1_v6', () => new THREE.CylinderGeometry(0.032, 0.014, 2.02, 6)), moltenCore, [side * 1.54, 0.44, -0.17], [0, 0, side * 0.42], undefined, false));
    wg.add(rb.mesh(cachedGeo('ab_wvein2_v6', () => new THREE.CylinderGeometry(0.028, 0.012, 1.82, 6)), moltenCore, [side * 1.08, 0.18, -0.16], [0, 0, -side * 0.06], undefined, false));

    rb.body.add(wg);
    return wg;
  };
  const wingsLeft = makeDemonWing(1);
  const wingsRight = makeDemonWing(-1);

  // Massive Sculpted Muscular Demon Arms + Hell-Steel Spiked Gauntlets + Blazing Claws!
  const makeAbyssArm = (side: 1 | -1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.30, 3.44, 0.04);
    arm.add(buildSpikedPauldron(rb, hellPlate, hellGold, obsidianHorn, side, 2.35, true));
    arm.add(rb.mesh(cachedGeo('ab_sh_horn_v6', () => new THREE.ConeGeometry(0.15, 0.78, 6)), obsidianHorn, [side * 0.38, 0.56, -0.04], [-0.15, 0, -side * 0.52]));
    // Sculpted bicep + armored forearm vambrace with elbow spike
    arm.add(rb.mesh(createSculptedTorsoGeo('ab_bicep_v6', 0.24, 0.32, 0.30, 0.24, 1.06), demonHide, [side * 0.18, -0.52, 0], [0, 0, side * 0.16]));
    arm.add(rb.mesh(cachedGeo('ab_elbow_v6', () => new THREE.ConeGeometry(0.11, 0.44, 6)), obsidianHorn, [side * 0.30, -0.96, -0.16], [-1.3, 0, side * 0.2]));
    arm.add(rb.mesh(createSculptedTorsoGeo('ab_vambrace_v6', 0.26, 0.30, 0.28, 0.22, 1.12), hellPlate, [side * 0.28, -1.36, 0.24], [-0.46, 0, side * 0.08]));
    arm.add(rb.mesh(cachedGeo('ab_wrist_gold', () => new THREE.TorusGeometry(0.26, 0.045, 8, 16)), hellGold, [side * 0.30, -1.78, 0.42], [Math.PI * 0.5 - 0.46, 0, 0]));
    // 3 Curved Blazing Magma Claws per hand!
    const clawGeo = cachedGeo('ab_claw_v6', () => new THREE.ConeGeometry(0.086, 0.80, 6));
    for (let i = -1; i <= 1; i++) {
      arm.add(rb.mesh(clawGeo, blazingClaw, [side * 0.32 + i * 0.16, -2.10, 0.52], [Math.PI - 0.56, 0, i * 0.18], undefined, false));
    }
    rb.body.add(arm);
    return arm;
  };
  const leftArm = makeAbyssArm(1);
  const rightArm = makeAbyssArm(-1);

  return {
    rig: rb.finalize(4.95, { head, leftArm, rightArm, leftLeg, rightLeg, wingsLeft, wingsRight }),
    extras: { mode: 'boss_winged', tail, coreMat: moltenCore, coreBaseIntensity: 1.38 },
  };
}

export function createEnemyRig(enemy: EnemyEntity): EnemyRigController {
  let built: { rig: AnimatedRig; extras: EnemyExtras };

  switch (enemy.shape) {
    case 'goblin':
      built = buildGoblin(enemy);
      break;
    case 'wolf':
      built = buildWolfRig(enemy.bodyColor || 0x455064, enemy.accentColor || 0x7effa8, false);
      break;
    case 'treant':
      built = buildTreantBoss(enemy);
      break;
    case 'skeleton':
      built = buildSkeleton(enemy);
      break;
    case 'necromancer':
      built = buildNecromancer(enemy);
      break;
    case 'knight':
      built = buildDeathKnight(enemy);
      break;
    case 'bonelord':
      built = buildBoneLordBoss(enemy);
      break;
    case 'imp':
      built = buildFlameImp(enemy);
      break;
    case 'golem':
      built = buildLavaGolem(enemy);
      break;
    case 'abysslord':
      built = buildAbyssLordBoss(enemy);
      break;
  }

  const { rig, extras } = built;

  // Attach Elite / Boss Underfoot Rune Ring
  if (enemy.tier === 'elite') {
    const modColor = enemy.eliteModifier ? ELITE_MODIFIER_META[enemy.eliteModifier].color : enemy.accentColor;
    const ringRadius = Math.max(1.15, enemy.radius * WORLD_SCALE * 1.15);
    const { group: eliteRing, materials: auraMats } = createRuneAuraRing(ringRadius, modColor, false);
    rig.root.add(eliteRing);
    rig.eliteRing = eliteRing;
    extras.auraMats = auraMats;
  } else if (enemy.tier === 'boss') {
    const ringRadius = Math.max(2.15, enemy.radius * WORLD_SCALE * 1.18);
    const bossRingColor = enemy.shape === 'abysslord' ? '#d94816' : enemy.accentColor;
    // Subtle translucent runic boss ring so underfoot glare never washes out the boss silhouette
    const { group: eliteRing, materials: auraMats } = createRuneAuraRing(ringRadius, bossRingColor, true, true);
    rig.root.add(eliteRing);
    rig.eliteRing = eliteRing;
    extras.auraMats = auraMats;
  }

  const statusTracker: StatusTracker = { dirty: false };
  let walkPhase = Math.random() * Math.PI * 2;

  return {
    rig,
    templateId: enemy.templateId,
    update(e: EnemyEntity, time: number, dt: number): void {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.1);
      const speedScale = e.slowTimer > 0 ? 0.5 : 1.0;

      // Sync world transform (+Z forward)
      rig.root.position.set(e.x * WORLD_SCALE, 0, e.y * WORLD_SCALE);
      rig.root.rotation.y = facingToYaw(e.facing);

      const speed = Math.hypot(e.vx, e.vy);
      const moveFactor = e.stunTimer > 0 ? 0 : Math.min(1, speed / Math.max(70, e.moveSpeed * 0.72));
      if (moveFactor > 0.04) {
        walkPhase += safeDt * speedScale * (4.8 + moveFactor * 7.2);
      }

      const stride = Math.sin(walkPhase) * moveFactor;
      const isEnragedBoss = e.tier === 'boss' && e.bossPhase >= 2;

      // Attack swing window: right after an attack resets attackTimer -> attackCooldown
      const sinceAttack = Math.max(0, e.attackCooldown - e.attackTimer);
      const attackBurst = sinceAttack < 0.30 ? Math.sin((sinceAttack / 0.30) * Math.PI) : 0;
      const telegraphAmt = e.telegraph ? Math.min(1, 1 - e.telegraph.timer / Math.max(0.1, e.telegraph.maxTimer)) : 0;

      // Body vertical motion & posture
      if (extras.mode === 'hover') {
        const hoverY = (extras.baseHoverY ?? 0.25) + Math.sin(time * 3.4 * speedScale) * 0.14;
        rig.body.position.y = hoverY;
        rig.body.rotation.x = 0.16 * moveFactor;
      } else if (extras.mode === 'quadruped') {
        rig.body.position.y = Math.abs(Math.sin(walkPhase)) * 0.14 * moveFactor;
        rig.body.rotation.x = Math.cos(walkPhase) * 0.12 * moveFactor - attackBurst * 0.22;
      } else {
        rig.body.position.y = Math.abs(Math.cos(walkPhase)) * 0.09 * moveFactor + Math.sin(time * 2.4) * 0.02;
        rig.body.rotation.x = 0.10 * moveFactor + attackBurst * 0.16 - telegraphAmt * 0.14;
        // Heroic 3/4 commanding combat angle for Abyss Lord & Bone Lord so chest core, horns, crown & wings read dramatically
        if (e.shape === 'abysslord' || e.shape === 'bonelord') {
          rig.body.rotation.y = 0.22 + Math.sin(time * 1.5) * 0.06 - attackBurst * 0.42;
        }
      }

      // Limb locomotion & Attack choreography
      if (extras.mode === 'quadruped') {
        // Galloping 4-leg stride
        if (rig.leftArm && rig.rightArm && extras.backLeftLeg && extras.backRightLeg) {
          const gallop = Math.sin(walkPhase) * 0.72 * moveFactor;
          rig.leftArm.rotation.x = gallop - attackBurst * 0.75;
          rig.rightArm.rotation.x = gallop * 0.92 - attackBurst * 0.75;
          extras.backLeftLeg.rotation.x = -gallop;
          extras.backRightLeg.rotation.x = -gallop * 0.92;
        }
        if (extras.tail) {
          extras.tail.rotation.y = Math.sin(time * 6.5) * 0.32;
        }
      } else {
        if (rig.leftLeg && rig.rightLeg) {
          const legAmp = e.tier === 'boss' ? 0.45 : 0.62;
          rig.leftLeg.rotation.x = -stride * legAmp;
          rig.rightLeg.rotation.x = stride * legAmp;
        }
        if (rig.leftArm && rig.rightArm) {
          let lX = stride * 0.46;
          let rX = -stride * 0.46;
          if (telegraphAmt > 0) {
            // Dramatic Boss Telegraph Wind-up (arms raised high!)
            lX = -2.15 * telegraphAmt;
            rX = -2.25 * telegraphAmt;
          } else if (attackBurst > 0) {
            if (extras.mode === 'treant' || extras.mode === 'golem' || extras.mode === 'boss_winged') {
              // Heavy two-armed smash / infernal claw cleave
              lX = -1.65 * attackBurst;
              rX = -1.85 * attackBurst;
            } else {
              rX = -1.95 * attackBurst;
              lX = -0.45 * attackBurst;
            }
          }
          rig.leftArm.rotation.x = lX;
          rig.rightArm.rotation.x = rX;
        }
      }

      // Wings Flap (Flame Imp rapid beat / Abyss Lord imposing deep demonic beat!)
      if (rig.wingsLeft && rig.wingsRight) {
        const isAbyss = extras.mode === 'boss_winged';
        const flapFreq = isAbyss ? (isEnragedBoss ? 4.8 : 3.2) : 13.5;
        const flapAmp = isAbyss ? 0.42 : 0.68;
        const beat = Math.sin(time * flapFreq * speedScale) * flapAmp;
        rig.wingsLeft.rotation.y = -0.28 + beat;
        rig.wingsRight.rotation.y = 0.28 - beat;
        if (isAbyss) {
          rig.wingsLeft.rotation.z = beat * 0.22;
          rig.wingsRight.rotation.z = -beat * 0.22;
        }
      }

      // Cape & Tail sway
      if (rig.cape && extras.mode !== 'quadruped') {
        rig.cape.rotation.x = 0.14 + moveFactor * 0.36 + Math.sin(time * 4.5) * 0.08;
      }
      if (extras.tail && extras.mode !== 'quadruped') {
        extras.tail.rotation.y = Math.sin(time * 3.8) * 0.36;
      }

      // Orbiting Soul Wisps / Volcanic Shards
      if (extras.orbitGroup) {
        extras.orbitGroup.rotation.y = time * 2.2 * speedScale;
      }

      // Stunned dizzy head wobble
      if (rig.head) {
        if (e.stunTimer > 0) {
          rig.head.rotation.z = Math.sin(time * 16) * 0.36;
          rig.head.rotation.y = Math.cos(time * 12) * 0.28;
        } else {
          rig.head.rotation.z = 0;
          rig.head.rotation.y = 0;
        }
      }

      // Pulsing Glowing Core (Treant / Bone Lord / Golem / Abyss Lord)
      if (extras.coreMat && extras.coreBaseIntensity !== undefined) {
        const boost = isEnragedBoss ? 1.55 : 1 + telegraphAmt * 0.85;
        extras.coreMat.emissiveIntensity = extras.coreBaseIntensity * boost * (0.86 + 0.14 * Math.sin(time * 5.2));
      }

      // Elite & Boss Underfoot Ring Rotation + Pulse
      if (rig.eliteRing) {
        const spinRate = e.tier === 'boss' ? (isEnragedBoss ? 1.85 : 0.95) : 1.25;
        rig.eliteRing.rotation.y = time * spinRate;
        const pulse = 1 + (e.tier === 'boss' ? 0.08 : 0.05) * Math.sin(time * (isEnragedBoss ? 7.5 : 4.2));
        rig.eliteRing.scale.set(pulse, 1, pulse);
      }

      // HitFlash, Frost Slow & Poison Tints
      applyRigStatus(rig, statusTracker, e.hitFlash, e.slowTimer, e.poisonTimer, time);
    },
  };
}

// ---------------------------------------------------------------------------
// 3. SANCTUARY NPCS (createNpcRig) — V6 High-Detail Sculpted Dioramas
// ---------------------------------------------------------------------------
function buildBlacksmithNpc(): {
  rig: AnimatedRig;
  extraAnim: (time: number, hasClaimable: boolean) => void;
} {
  const rb = new RigBuilder();
  const skin = rb.mat(0xd59f7a, { roughness: 0.68, metalness: 0.04, surface: 'organic' });
  const tunic = rb.mat(0x3a322d, { roughness: 0.84, metalness: 0.06, surface: 'cloth' });
  const apron = rb.mat(0x6b3a1e, { roughness: 0.78, metalness: 0.08, surface: 'cloth' });
  const forgedIron = rb.mat(0x525c6e, { metalness: 0.88, roughness: 0.30, surface: 'metal' });
  const brass = rb.mat(0xd9a84a, { metalness: 0.88, roughness: 0.25, surface: 'metal' });
  const stoneBrick = rb.mat(0x464148, { roughness: 0.90, metalness: 0.06, surface: 'stone' });
  const wood = rb.mat(0x5d3b22, { roughness: 0.86, metalness: 0.04, surface: 'wood' });
  const beardMat = rb.mat(0x3f2d21, { roughness: 0.90, surface: 'cloth' });
  const redHot = rb.mat(0xff7222, { emissive: 0xff480a, emissiveIntensity: 2.8, roughness: 0.18, surface: 'none' });
  const emberGold = rb.mat(0xffc94d, { emissive: 0xff8c1a, emissiveIntensity: 2.5, roughness: 0.15, surface: 'none' });

  // Broad-Stance Sturdy Blacksmith Body (Sculpted Lathe Torso + Riveted Leather Apron)
  const leftLeg = buildArmoredLeg(rb, tunic, tunic, forgedIron, apron, 0.88);
  leftLeg.position.set(0.21, 0.88, 0);
  rb.body.add(leftLeg);
  const rightLeg = buildArmoredLeg(rb, tunic, tunic, forgedIron, apron, 0.88);
  rightLeg.position.set(-0.21, 0.88, 0);
  rb.body.add(rightLeg);

  rb.body.add(rb.mesh(createSculptedTorsoGeo('bs_torso_v6', 0.33, 0.31, 0.43, 0.47, 0.78), tunic, [0, 1.35, 0], undefined, [1.08, 1, 0.86]));
  // Contoured Draped Blacksmith Leather Apron + Brass Rivet Belt & Shoulder Straps
  rb.body.add(rb.mesh(cachedGeo('bs_apron_v6', () => createCapeGeo(0.50, 0.62, 1.06)), apron, [0, 1.66, 0.28], [-0.08, 0, 0]));
  rb.body.add(rb.mesh(cachedGeo('bs_belt_v6', () => new THREE.TorusGeometry(0.35, 0.055, 8, 18)), apron, [0, 1.04, 0], [Math.PI * 0.5, 0, 0], [1.08, 0.90, 1]));
  rb.body.add(rb.mesh(cachedGeo('bs_buckle_v6', () => new THREE.BoxGeometry(0.14, 0.11, 0.06)), brass, [0, 1.04, 0.33]));
  // Shoulder leather straps & heavy metal shoulder guard on left forge-arm
  rb.body.add(rb.mesh(cachedGeo('bs_strap_v6', () => new THREE.TorusGeometry(0.22, 0.032, 6, 14)), apron, [0.18, 1.56, 0.04], [0, Math.PI * 0.5, 0.12]));
  rb.body.add(rb.mesh(cachedGeo('bs_strap_v6', () => new THREE.TorusGeometry(0.22, 0.032, 6, 14)), apron, [-0.18, 1.56, 0.04], [0, Math.PI * 0.5, -0.12]));

  // Sculpted Bearded Smith Head (Brow, Nose, Braided Full Beard & Forged Headband)
  const head = new THREE.Group();
  head.position.set(0, 1.78, 0.03);
  head.add(rb.mesh(cachedGeo('bs_head_v6', () => new THREE.SphereGeometry(0.20, 14, 12)), skin, [0, 0.21, 0], undefined, [0.96, 1.06, 0.98]));
  head.add(rb.mesh(cachedGeo('bs_nose_v6', () => new THREE.ConeGeometry(0.038, 0.09, 6)), skin, [0, 0.19, 0.20], [Math.PI * 0.42, 0, 0]));
  head.add(rb.mesh(cachedGeo('bs_brow_v6', () => new THREE.BoxGeometry(0.24, 0.042, 0.08)), beardMat, [0, 0.25, 0.16]));
  head.add(rb.mesh(cachedGeo('bs_mustache_v6', () => new THREE.TorusGeometry(0.09, 0.032, 6, 10, Math.PI)), beardMat, [0, 0.12, 0.17], [0.2, 0, 0]));
  head.add(rb.mesh(cachedGeo('bs_beard_v6', () => createSculptedRobeGeo('bs_beard', 0.16, 0.14, 0.04, 0.30)), beardMat, [0, 0.02, 0.12], [Math.PI, 0, 0]));
  head.add(rb.mesh(cachedGeo('bs_hair_v6', () => new THREE.SphereGeometry(0.212, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)), beardMat, [0, 0.24, -0.02]));
  head.add(rb.mesh(cachedGeo('bs_band_v6', () => new THREE.TorusGeometry(0.205, 0.024, 6, 16)), brass, [0, 0.28, 0], [Math.PI * 0.5, 0, 0]));
  rb.body.add(head);

  // Articulated Muscular Arms with Leather Bracers + Heavy Beveled Forge Hammer & Tongs
  const upperArmGeo = cachedGeo('bs_uarm_v6', () => new THREE.CylinderGeometry(0.13, 0.11, 0.36, 10));
  const forearmGeo = cachedGeo('bs_farm_v6', () => new THREE.CylinderGeometry(0.105, 0.09, 0.34, 10));
  const bracerGeo = cachedGeo('bs_bracer_v6', () => new THREE.CylinderGeometry(0.115, 0.10, 0.20, 10));
  const fistGeo = cachedGeo('bs_fist_v6', () => new THREE.SphereGeometry(0.088, 10, 8));

  const leftArm = new THREE.Group();
  leftArm.position.set(0.47, 1.64, 0);
  leftArm.add(buildSpikedPauldron(rb, forgedIron, brass, brass, 1, 0.72, false));
  leftArm.add(rb.mesh(upperArmGeo, skin, [0.05, -0.18, 0.04], [-0.25, 0, 0.14]));
  leftArm.add(rb.mesh(forearmGeo, skin, [0.07, -0.44, 0.15], [-0.72, 0, 0.06]));
  leftArm.add(rb.mesh(bracerGeo, apron, [0.07, -0.46, 0.17], [-0.72, 0, 0.06]));
  leftArm.add(rb.mesh(fistGeo, skin, [0.06, -0.56, 0.28]));
  // Iron smith tongs in left hand
  leftArm.add(rb.mesh(cachedGeo('bs_tongs_v6', () => new THREE.CylinderGeometry(0.022, 0.028, 0.56, 6)), forgedIron, [0.06, -0.56, 0.48], [Math.PI * 0.48, 0, 0]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.47, 1.64, 0);
  rightArm.add(rb.mesh(upperArmGeo, skin, [-0.05, -0.18, 0.04], [-0.28, 0, -0.14]));
  rightArm.add(rb.mesh(forearmGeo, skin, [-0.06, -0.44, 0.16], [-0.78, 0, -0.06]));
  rightArm.add(rb.mesh(bracerGeo, apron, [-0.06, -0.46, 0.18], [-0.78, 0, -0.06]));
  rightArm.add(rb.mesh(fistGeo, skin, [-0.06, -0.56, 0.30]));
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.06, -0.56, 0.32);
  weaponPivot.rotation.set(Math.PI * 0.46, 0, 0);
  weaponPivot.add(rb.mesh(cachedGeo('bs_hhaft_v6', () => new THREE.CylinderGeometry(0.036, 0.044, 0.74, 8)), wood, [0, 0.26, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('bs_hhead_v6', () => new THREE.CylinderGeometry(0.11, 0.11, 0.38, 8)), forgedIron, [0, 0.62, 0], [Math.PI * 0.5, 0, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('bs_hband_v6', () => new THREE.TorusGeometry(0.112, 0.022, 6, 12)), brass, [0, 0.62, 0]));
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  // Diorama Prop 1: Sculpted Medieval Horned Anvil on Iron-Banded Oak Stump + Glowing Sword Blank!
  const anvilGroup = new THREE.Group();
  anvilGroup.position.set(1.08, 0, 0.28);
  anvilGroup.add(rb.mesh(cachedGeo('bs_stump_v6', () => new THREE.CylinderGeometry(0.40, 0.48, 0.58, 12)), wood, [0, 0.29, 0]));
  anvilGroup.add(rb.mesh(cachedGeo('bs_stump_ring', () => new THREE.TorusGeometry(0.43, 0.028, 6, 18)), forgedIron, [0, 0.46, 0], [Math.PI * 0.5, 0, 0]));
  anvilGroup.add(rb.mesh(cachedGeo('bs_stump_ring2', () => new THREE.TorusGeometry(0.46, 0.028, 6, 18)), forgedIron, [0, 0.16, 0], [Math.PI * 0.5, 0, 0]));
  anvilGroup.add(rb.mesh(createSculptedAnvilGeo(), forgedIron, [0, 0.58, 0], [0, -0.35, 0]));
  // Red-hot glowing half-forged runeblade resting on anvil face!
  anvilGroup.add(rb.mesh(createSwordBladeGeo(0.76, 0.13, 0.03), redHot, [-0.14, 1.11, 0.04], [Math.PI * 0.5, 0.12, -1.2], undefined, false));
  rb.root.add(anvilGroup);

  // Diorama Prop 2: Arched Stone Forge Hearth with Glowing Coal Bed & Chimney Hood!
  const hearth = new THREE.Group();
  hearth.position.set(-1.18, 0, -0.26);
  hearth.rotation.y = 0.42;
  hearth.add(rb.mesh(cachedGeo('bs_h_base', () => new THREE.BoxGeometry(1.16, 0.88, 0.92)), stoneBrick, [0, 0.44, 0]));
  hearth.add(rb.mesh(cachedGeo('bs_h_lip', () => new THREE.BoxGeometry(1.26, 0.12, 1.02)), forgedIron, [0, 0.90, 0]));
  // Back chimney pillars & hooded flue
  hearth.add(rb.mesh(cachedGeo('bs_h_pil', () => new THREE.BoxGeometry(0.22, 1.05, 0.24)), stoneBrick, [-0.46, 1.44, -0.28]));
  hearth.add(rb.mesh(cachedGeo('bs_h_pil', () => new THREE.BoxGeometry(0.22, 1.05, 0.24)), stoneBrick, [0.46, 1.44, -0.28]));
  hearth.add(rb.mesh(cachedGeo('bs_h_back', () => new THREE.BoxGeometry(1.04, 1.05, 0.16)), stoneBrick, [0, 1.44, -0.36]));
  hearth.add(rb.mesh(cachedGeo('bs_h_hood', () => new THREE.CylinderGeometry(0.32, 0.78, 0.76, 4)), forgedIron, [0, 2.30, -0.10], [0, Math.PI * 0.25, 0]));
  hearth.add(rb.mesh(cachedGeo('bs_coals_v6', () => new THREE.DodecahedronGeometry(0.42, 1)), redHot, [0, 1.02, 0.04], undefined, [1.22, 0.42, 0.95], false));
  const flame = rb.mesh(cachedGeo('bs_flame_v6', () => new THREE.ConeGeometry(0.26, 0.68, 8)), emberGold, [0, 1.36, 0.04], undefined, undefined, false);
  hearth.add(flame);
  rb.root.add(hearth);

  // Diorama Prop 3: Wooden Weapon Rack with Forged Swords behind Blacksmith
  const rack = new THREE.Group();
  rack.position.set(0.05, 0, -1.02);
  rack.add(rb.mesh(cachedGeo('bs_rpost', () => new THREE.CylinderGeometry(0.055, 0.065, 1.32, 8)), wood, [-0.52, 0.66, 0]));
  rack.add(rb.mesh(cachedGeo('bs_rpost', () => new THREE.CylinderGeometry(0.055, 0.065, 1.32, 8)), wood, [0.52, 0.66, 0]));
  rack.add(rb.mesh(cachedGeo('bs_rbar', () => new THREE.BoxGeometry(1.16, 0.09, 0.10)), wood, [0, 1.12, 0]));
  rack.add(rb.mesh(cachedGeo('bs_rbar', () => new THREE.BoxGeometry(1.16, 0.09, 0.10)), wood, [0, 0.42, 0]));
  for (let i = -1; i <= 1; i++) {
    rack.add(rb.mesh(createSwordBladeGeo(0.95, 0.14, 0.028), forgedIron, [i * 0.30, 0.45, 0.08], [0.18, 0, 0]));
    rack.add(rb.mesh(cachedGeo('bs_rguard', () => new THREE.BoxGeometry(0.26, 0.05, 0.06)), brass, [i * 0.30, 0.44, 0.08], [0.18, 0, 0]));
  }
  rb.root.add(rack);

  const rig = rb.finalize(2.22, { head, leftArm, rightArm, leftLeg, rightLeg, weaponPivot });
  return {
    rig,
    extraAnim(time: number): void {
      rig.body.position.y = Math.sin(time * 2.2) * 0.02;
      rightArm.rotation.x = -0.32 + Math.sin(time * 3.0) * 0.34;
      leftArm.rotation.x = -0.20 + Math.cos(time * 3.0) * 0.08;
      flame.scale.set(0.88 + 0.18 * Math.sin(time * 11), 0.84 + 0.34 * Math.cos(time * 9.5), 0.88 + 0.18 * Math.sin(time * 11));
      redHot.emissiveIntensity = 2.4 + 0.65 * Math.sin(time * 7.5);
    },
  };
}

function buildMerchantNpc(): {
  rig: AnimatedRig;
  extraAnim: (time: number, hasClaimable: boolean) => void;
} {
  const rb = new RigBuilder();
  const robeBlue = rb.mat(0x1f558c, { roughness: 0.74, metalness: 0.14, side: THREE.DoubleSide, surface: 'cloth' });
  const deepIndigo = rb.mat(0x122a4e, { roughness: 0.82, metalness: 0.10, side: THREE.DoubleSide, surface: 'cloth' });
  const shawlGold = rb.mat(0xe6be5c, { metalness: 0.90, roughness: 0.22, surface: 'metal' });
  const darkWood = rb.mat(0x523420, { roughness: 0.84, metalness: 0.05, surface: 'wood' });
  const parchment = rb.mat(0xe8d7b4, { roughness: 0.86, surface: 'cloth' });
  const cork = rb.mat(0x9a7048, { roughness: 0.92, surface: 'wood' });
  const sapphireGlow = rb.mat(0x4dd8ff, { emissive: 0x24b4ff, emissiveIntensity: 2.5, roughness: 0.12, surface: 'none' });
  const rubyPotion = rb.mat(0xff3b58, { emissive: 0xe61c38, emissiveIntensity: 2.2, roughness: 0.14, surface: 'none' });
  const emeraldElixir = rb.mat(0x40f09e, { emissive: 0x16c776, emissiveIntensity: 2.1, roughness: 0.14, surface: 'none' });

  // Sculpted LatheGeometry Layered Apothecary Robe + Golden Embroidered Mantle
  rb.body.add(rb.mesh(createSculptedRobeGeo('mr_skirt_v6', 0.24, 0.38, 0.54, 1.06), robeBlue, [0, 0.54, 0]));
  rb.body.add(rb.mesh(cachedGeo('mr_hem_v6', () => new THREE.TorusGeometry(0.53, 0.034, 8, 22)), shawlGold, [0, 0.06, 0], [Math.PI * 0.5, 0, 0]));
  rb.body.add(rb.mesh(createSculptedTorsoGeo('mr_torso_v6', 0.25, 0.22, 0.34, 0.38, 0.70), deepIndigo, [0, 1.38, 0]));
  rb.body.add(rb.mesh(cachedGeo('mr_stole_v6', () => createCapeGeo(0.22, 0.26, 0.96)), shawlGold, [0, 1.62, 0.24], [-0.14, 0, 0]));
  // Draped Layered Shoulder Capelet + Gilded Clasp
  rb.body.add(rb.mesh(createSculptedRobeGeo('mr_mantle_v6', 0.22, 0.40, 0.52, 0.36), robeBlue, [0, 1.58, 0]));
  rb.body.add(rb.mesh(cachedGeo('mr_clasp_v6', () => new THREE.OctahedronGeometry(0.085, 0)), sapphireGlow, [0, 1.64, 0.30], undefined, [1.0, 1.25, 0.5], false));

  // Sculpted Hooded Mystic Head with Gilded Rim & Glowing Eyes
  const head = new THREE.Group();
  head.position.set(0, 1.76, 0.02);
  const shadowFace = rb.mat(0x0b1020, { roughness: 0.95, surface: 'none' });
  head.add(rb.mesh(cachedGeo('mr_face_v6', () => new THREE.SphereGeometry(0.16, 12, 10)), shadowFace, [0, 0.18, 0.02]));
  head.add(rb.mesh(cachedGeo('mr_hood_v6', () => new THREE.ConeGeometry(0.27, 0.48, 10)), robeBlue, [0, 0.30, -0.02], [-0.28, 0, 0], [1.04, 1.0, 1.15]));
  head.add(rb.mesh(cachedGeo('mr_hood_trim', () => new THREE.TorusGeometry(0.20, 0.026, 8, 16, Math.PI * 1.2)), shawlGold, [0, 0.22, 0.07], [0.22, 0, -0.2]));
  const eyeGeo = cachedGeo('mr_eye_v6', () => new THREE.SphereGeometry(0.030, 8, 8));
  head.add(rb.mesh(eyeGeo, sapphireGlow, [0.062, 0.19, 0.175], undefined, undefined, false));
  head.add(rb.mesh(eyeGeo, sapphireGlow, [-0.062, 0.19, 0.175], undefined, undefined, false));
  rb.body.add(head);

  // Bell-Sleeved Arms + Ornate Astrolabe Apothecary Staff
  const slvGeo = cachedGeo('mr_slv_v6', () => createSculptedRobeGeo('mr_slv', 0.09, 0.13, 0.17, 0.54));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.38, 1.60, 0);
  leftArm.add(rb.mesh(slvGeo, robeBlue, [0.04, -0.28, 0.06], [-0.36, 0, 0.14]));
  // Holding glowing ruby elixir flask in left hand!
  leftArm.add(rb.mesh(createSculptedFlaskGeo(0.75), rubyPotion, [0.06, -0.52, 0.24], undefined, undefined, false));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.38, 1.60, 0);
  rightArm.add(rb.mesh(slvGeo, robeBlue, [-0.04, -0.28, 0.06], [-0.28, 0, -0.14]));
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.08, -0.54, 0.16);
  const staffCurve = cachedGeo('mr_staff_v6', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0, -0.58, 0), new THREE.Vector3(0.02, 0.45, 0), new THREE.Vector3(-0.04, 1.15, 0.04), new THREE.Vector3(0.04, 1.44, 0)],
      0.042,
      0.028,
      14,
      8,
    ),
  );
  weaponPivot.add(rb.mesh(staffCurve, shawlGold));
  const staffOrb = new THREE.Group();
  staffOrb.position.set(0.02, 1.50, 0);
  staffOrb.add(rb.mesh(cachedGeo('mr_sorb_v6', () => new THREE.OctahedronGeometry(0.16, 1)), sapphireGlow, undefined, undefined, undefined, false));
  staffOrb.add(rb.mesh(cachedGeo('mr_sring_v6', () => new THREE.TorusGeometry(0.24, 0.022, 8, 18)), shawlGold, undefined, [0.5, 0.3, 0]));
  weaponPivot.add(staffOrb);
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  // Diorama Prop 1: Ornate Apothecary Counter with Awning Canopy & Contoured Lathe Glass Flasks!
  const stand = new THREE.Group();
  stand.position.set(1.16, 0, 0.18);
  stand.rotation.y = -0.22;
  // Counter cabinet base + beveled wooden counter top
  stand.add(rb.mesh(cachedGeo('mr_cab_v6', () => new THREE.BoxGeometry(1.12, 0.78, 0.56)), darkWood, [0, 0.39, 0]));
  stand.add(rb.mesh(cachedGeo('mr_top_v6', () => new THREE.BoxGeometry(1.26, 0.10, 0.68)), darkWood, [0, 0.82, 0]));
  stand.add(rb.mesh(cachedGeo('mr_trim_v6', () => new THREE.BoxGeometry(1.28, 0.045, 0.70)), shawlGold, [0, 0.87, 0]));
  // Timber canopy posts & sloped blue velvet awning
  const postGeo = cachedGeo('mr_post_v6', () => new THREE.CylinderGeometry(0.042, 0.048, 1.45, 8));
  stand.add(rb.mesh(postGeo, darkWood, [-0.54, 1.54, -0.24]));
  stand.add(rb.mesh(postGeo, darkWood, [0.54, 1.54, -0.24]));
  stand.add(rb.mesh(cachedGeo('mr_awn_v6', () => new THREE.BoxGeometry(1.36, 0.08, 0.86)), robeBlue, [0, 2.24, 0.02], [0.22, 0, 0]));
  stand.add(rb.mesh(cachedGeo('mr_awn_t', () => new THREE.BoxGeometry(1.38, 0.045, 0.06)), shawlGold, [0, 2.15, 0.44]));
  // Sculpted LatheGeometry Glass Potion Flasks with Cork Stoppers!
  const addFlask = (x: number, z: number, mat: THREE.Material, sc: number): void => {
    stand.add(rb.mesh(createSculptedFlaskGeo(sc), mat, [x, 0.89, z], undefined, undefined, false));
    stand.add(rb.mesh(cachedGeo('mr_cork', () => new THREE.CylinderGeometry(0.032, 0.026, 0.06, 8)), cork, [x, 0.89 + 0.31 * sc, z]));
  };
  addFlask(-0.38, 0.10, rubyPotion, 1.05);
  addFlask(-0.18, -0.08, rubyPotion, 0.88);
  addFlask(0.04, 0.08, emeraldElixir, 0.96);
  addFlask(0.24, 0.10, sapphireGlow, 1.08);
  addFlask(0.42, -0.06, sapphireGlow, 0.84);
  // Rolled Alchemy Scroll & Brass Candle on counter
  stand.add(rb.mesh(cachedGeo('mr_scroll', () => new THREE.CylinderGeometry(0.045, 0.045, 0.32, 8)), parchment, [-0.36, 0.93, -0.16], [0, 0.4, Math.PI * 0.5]));
  rb.root.add(stand);

  // Diorama Prop 2: Orbiting Gilded Arcane Crystal Lantern
  const lantern = new THREE.Group();
  lantern.position.set(-1.02, 1.92, 0.12);
  lantern.add(rb.mesh(cachedGeo('mr_lant_cage_v6', () => new THREE.TorusGeometry(0.26, 0.026, 8, 20)), shawlGold, undefined, [0.4, 0.2, 0]));
  lantern.add(rb.mesh(cachedGeo('mr_lant_cage2_v6', () => new THREE.TorusGeometry(0.22, 0.022, 8, 20)), shawlGold, undefined, [-0.5, 0.8, 0.4]));
  lantern.add(rb.mesh(cachedGeo('mr_lant_core_v6', () => new THREE.OctahedronGeometry(0.14, 1)), sapphireGlow, undefined, undefined, undefined, false));
  rb.root.add(lantern);

  const rig = rb.finalize(2.24, { head, leftArm, rightArm, weaponPivot });
  return {
    rig,
    extraAnim(time: number): void {
      rig.body.position.y = Math.sin(time * 2.1) * 0.025;
      staffOrb.rotation.y = time * 1.9;
      lantern.position.y = 1.92 + Math.sin(time * 2.6) * 0.14;
      lantern.rotation.y = time * 1.25;
    },
  };
}

function buildBountyNpc(): {
  rig: AnimatedRig;
  extraAnim: (time: number, hasClaimable: boolean) => void;
} {
  const rb = new RigBuilder();
  const crimsonRobe = rb.mat(0x881d26, { roughness: 0.76, metalness: 0.12, side: THREE.DoubleSide, surface: 'cloth' });
  const deepCrimson = rb.mat(0x521018, { roughness: 0.82, metalness: 0.10, side: THREE.DoubleSide, surface: 'cloth' });
  const goldTrim = rb.mat(0xebbf56, { metalness: 0.90, roughness: 0.22, surface: 'metal' });
  const skin = rb.mat(0xd8aa88, { roughness: 0.70, surface: 'organic' });
  const silverBeard = rb.mat(0xe2e4ee, { roughness: 0.82, surface: 'cloth' });
  const wood = rb.mat(0x563822, { roughness: 0.85, surface: 'wood' });
  const shingle = rb.mat(0x3a2d36, { roughness: 0.88, surface: 'stone' });
  const parchment = rb.mat(0xebdcba, { roughness: 0.86, surface: 'cloth' });
  const waxRed = rb.mat(0xc42228, { roughness: 0.42, metalness: 0.1, surface: 'none' });
  const questGold = rb.mat(0xffe054, { emissive: 0xffb21a, emissiveIntensity: 2.6, roughness: 0.14, metalness: 0.6, surface: 'none' });

  // Wise Sage Elder Cain in Layered Sculpted Crimson & Gold Robes
  rb.body.add(rb.mesh(createSculptedRobeGeo('bn_skirt_v6', 0.25, 0.40, 0.54, 1.06), crimsonRobe, [0, 0.54, 0]));
  rb.body.add(rb.mesh(cachedGeo('bn_hem_v6', () => new THREE.TorusGeometry(0.53, 0.032, 8, 22)), goldTrim, [0, 0.06, 0], [Math.PI * 0.5, 0, 0]));
  rb.body.add(rb.mesh(createSculptedTorsoGeo('bn_torso_v6', 0.26, 0.24, 0.35, 0.40, 0.70), deepCrimson, [0, 1.38, 0]));
  rb.body.add(rb.mesh(createSculptedRobeGeo('bn_mantle_v6', 0.24, 0.42, 0.52, 0.34), crimsonRobe, [0, 1.60, 0]));
  rb.body.add(rb.mesh(cachedGeo('bn_stole_v6', () => createCapeGeo(0.24, 0.30, 1.12)), goldTrim, [0, 1.68, 0.24], [-0.14, 0, 0]));

  const head = new THREE.Group();
  head.position.set(0, 1.78, 0.02);
  head.add(rb.mesh(cachedGeo('bn_head_v6', () => new THREE.SphereGeometry(0.185, 14, 12)), skin, [0, 0.19, 0]));
  head.add(rb.mesh(cachedGeo('bn_beard_v6', () => createSculptedRobeGeo('bn_beard', 0.14, 0.11, 0.03, 0.38)), silverBeard, [0, 0.0, 0.12], [Math.PI, 0, 0]));
  head.add(rb.mesh(cachedGeo('bn_hood_v6', () => new THREE.SphereGeometry(0.22, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.66)), crimsonRobe, [0, 0.23, -0.02]));
  head.add(rb.mesh(cachedGeo('bn_hood_rim', () => new THREE.TorusGeometry(0.21, 0.024, 8, 16, Math.PI * 1.15)), goldTrim, [0, 0.22, 0.05], [0.22, 0, -0.15]));
  rb.body.add(head);

  const armGeo = cachedGeo('bn_arm_v6', () => createSculptedRobeGeo('bn_slv', 0.09, 0.13, 0.16, 0.52));
  const leftArm = new THREE.Group();
  leftArm.position.set(0.38, 1.60, 0);
  leftArm.add(rb.mesh(armGeo, crimsonRobe, [0.04, -0.26, 0.06], [-0.46, 0, 0.12]));
  // Ornate Gilded Horadric Tome with Glowing Bookmark
  leftArm.add(rb.mesh(cachedGeo('bn_tome_v6', () => new THREE.BoxGeometry(0.28, 0.09, 0.36)), goldTrim, [0.06, -0.50, 0.24], [0.25, 0, 0]));
  leftArm.add(rb.mesh(cachedGeo('bn_pages_v6', () => new THREE.BoxGeometry(0.24, 0.07, 0.32)), parchment, [0.06, -0.49, 0.25], [0.25, 0, 0]));
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.38, 1.60, 0);
  rightArm.add(rb.mesh(armGeo, crimsonRobe, [-0.04, -0.26, 0.06], [-0.26, 0, -0.12]));
  // Sage Lantern Staff
  rightArm.add(rb.mesh(cachedGeo('bn_staff_v6', () => new THREE.CylinderGeometry(0.036, 0.044, 1.98, 8)), wood, [-0.08, -0.22, 0.16]));
  rightArm.add(rb.mesh(cachedGeo('bn_lantern_v6', () => new THREE.OctahedronGeometry(0.14, 1)), questGold, [-0.08, 0.86, 0.16], undefined, undefined, false));
  rb.body.add(rightArm);

  // Diorama Prop 1: Timber-Framed Gothic Bounty Notice Board with Pitched Shingled Roof & Wax-Sealed Scrolls!
  const board = new THREE.Group();
  board.position.set(1.22, 0, -0.14);
  board.rotation.y = -0.28;
  const postGeo = cachedGeo('bn_post_v6', () => new THREE.BoxGeometry(0.13, 2.15, 0.13));
  board.add(rb.mesh(postGeo, wood, [-0.62, 1.07, 0]));
  board.add(rb.mesh(postGeo, wood, [0.62, 1.07, 0]));
  board.add(rb.mesh(cachedGeo('bn_panel_v6', () => new THREE.BoxGeometry(1.24, 1.02, 0.10)), wood, [0, 1.44, 0]));
  // Pitched gabled roof over board
  board.add(rb.mesh(cachedGeo('bn_roof_l', () => new THREE.BoxGeometry(1.52, 0.08, 0.42)), shingle, [0, 2.16, 0.14], [0.42, 0, 0]));
  board.add(rb.mesh(cachedGeo('bn_roof_r', () => new THREE.BoxGeometry(1.52, 0.08, 0.42)), shingle, [0, 2.16, -0.14], [-0.42, 0, 0]));
  board.add(rb.mesh(cachedGeo('bn_ridge', () => new THREE.CylinderGeometry(0.055, 0.055, 1.54, 8)), goldTrim, [0, 2.26, 0], [0, 0, Math.PI * 0.5]));
  // Pinned bounty notices with crimson wax seals!
  const paperGeo = cachedGeo('bn_paper_v6', () => new THREE.BoxGeometry(0.30, 0.38, 0.02));
  const sealGeo = cachedGeo('bn_seal_v6', () => new THREE.CylinderGeometry(0.036, 0.036, 0.025, 8));
  const pins: Array<[number, number, number]> = [[-0.32, 1.54, 0.06], [0.04, 1.44, -0.05], [0.36, 1.56, 0.04]];
  for (const [px, py, rotZ] of pins) {
    board.add(rb.mesh(paperGeo, parchment, [px, py, 0.065], [0, 0, rotZ]));
    board.add(rb.mesh(sealGeo, waxRed, [px, py + 0.13, 0.08], [Math.PI * 0.5, 0, 0]));
  }
  rb.root.add(board);

  // Diorama Prop 2: Tall Gilded Sanctuary Standard Banner
  const banner = new THREE.Group();
  banner.position.set(-1.10, 0, -0.22);
  banner.add(rb.mesh(cachedGeo('bn_pole_v6', () => new THREE.CylinderGeometry(0.044, 0.052, 2.85, 8)), goldTrim, [0, 1.425, 0]));
  banner.add(rb.mesh(cachedGeo('bn_finial_v6', () => new THREE.OctahedronGeometry(0.11, 0)), goldTrim, [0, 2.92, 0], undefined, [0.85, 1.5, 0.85]));
  banner.add(rb.mesh(cachedGeo('bn_cross_v6', () => new THREE.CylinderGeometry(0.034, 0.034, 0.92, 8)), goldTrim, [0, 2.66, 0], [0, 0, Math.PI * 0.5]));
  banner.add(rb.mesh(cachedGeo('bn_cloth_v6', () => createCapeGeo(0.76, 0.66, 1.56)), crimsonRobe, [0, 2.62, 0.03]));
  rb.root.add(banner);

  // Overhead Bobbing Golden 3D `!` Crystal Marker
  const questMarker = new THREE.Group();
  questMarker.position.set(0, 2.82, 0);
  questMarker.add(rb.mesh(cachedGeo('bn_qbar_v6', () => new THREE.CylinderGeometry(0.12, 0.055, 0.56, 8)), questGold, [0, 0.36, 0], undefined, undefined, false));
  questMarker.add(rb.mesh(cachedGeo('bn_qdot_v6', () => new THREE.OctahedronGeometry(0.11, 0)), questGold, [0, -0.06, 0], undefined, undefined, false));
  questMarker.visible = false;
  rb.root.add(questMarker);

  const rig = rb.finalize(2.22, { head, leftArm, rightArm });
  return {
    rig,
    extraAnim(time: number, hasClaimable: boolean): void {
      rig.body.position.y = Math.sin(time * 2.0) * 0.02;
      questMarker.visible = hasClaimable;
      if (hasClaimable) {
        questMarker.position.y = 2.80 + Math.sin(time * 4.5) * 0.16;
        questMarker.rotation.y = time * 2.2;
      }
    },
  };
}

function buildRiftObeliskNpc(): {
  rig: AnimatedRig;
  extraAnim: (time: number, hasClaimable: boolean) => void;
} {
  const rb = new RigBuilder();
  const obsidian = rb.mat(0x282136, { roughness: 0.40, metalness: 0.62, flatShading: true, surface: 'stone' });
  const carvedGranite = rb.mat(0x3a3448, { roughness: 0.72, metalness: 0.25, flatShading: true, surface: 'stone' });
  const runeGold = rb.mat(0xe8be56, { metalness: 0.92, roughness: 0.20, surface: 'metal' });
  const riftViolet = rb.mat(0xc05cff, { emissive: 0x9b2aff, emissiveIntensity: 2.9, roughness: 0.12, surface: 'none' });
  const riftCore = rb.mat(0xfff2b8, { emissive: 0xffc84d, emissiveIntensity: 3.1, roughness: 0.1, surface: 'none' });

  // 3-Tier Stepped Carved Octagonal Stone Dais with Golden Trim Rings
  rb.root.add(rb.mesh(cachedGeo('rf_base1_v6', () => new THREE.CylinderGeometry(1.42, 1.62, 0.24, 8)), carvedGranite, [0, 0.12, 0]));
  rb.root.add(rb.mesh(cachedGeo('rf_base2_v6', () => new THREE.CylinderGeometry(1.12, 1.28, 0.24, 8)), obsidian, [0, 0.34, 0]));
  rb.root.add(rb.mesh(cachedGeo('rf_base3_v6', () => new THREE.CylinderGeometry(0.84, 0.98, 0.20, 8)), carvedGranite, [0, 0.54, 0]));
  rb.root.add(rb.mesh(cachedGeo('rf_dais_gold', () => new THREE.TorusGeometry(1.14, 0.036, 8, 24)), runeGold, [0, 0.46, 0], [Math.PI * 0.5, 0, 0]));

  // Monumental Twin Carved Gothic Archway Spires + Golden Rune Bands!
  const makeSpire = (side: 1 | -1): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(side * 0.68, 0.58, 0);
    g.rotation.z = -side * 0.08;
    g.add(rb.mesh(cachedGeo('rf_spire_b', () => new THREE.CylinderGeometry(0.22, 0.36, 2.55, 6)), obsidian, [0, 1.28, 0]));
    g.add(rb.mesh(cachedGeo('rf_spire_cap', () => new THREE.ConeGeometry(0.26, 0.92, 6)), carvedGranite, [0, 3.00, 0]));
    g.add(rb.mesh(cachedGeo('rf_band_v6', () => new THREE.TorusGeometry(0.30, 0.042, 8, 12)), runeGold, [0, 0.72, 0], [Math.PI * 0.5, 0, 0]));
    g.add(rb.mesh(cachedGeo('rf_band_v6', () => new THREE.TorusGeometry(0.26, 0.038, 8, 12)), runeGold, [0, 1.85, 0], [Math.PI * 0.5, 0, 0]));
    // Vertical glowing violet rune inlay strip facing inward
    g.add(rb.mesh(cachedGeo('rf_rune_strip', () => new THREE.BoxGeometry(0.055, 2.15, 0.07)), riftViolet, [-side * 0.24, 1.38, 0], undefined, undefined, false));
    return g;
  };
  rb.body.add(makeSpire(1), makeSpire(-1));

  // Curved Carved Arch Keystone crowning the twin spires
  rb.body.add(rb.mesh(cachedGeo('rf_arch_v6', () => new THREE.TorusGeometry(0.76, 0.14, 8, 18, Math.PI)), obsidian, [0, 2.92, 0]));
  rb.body.add(rb.mesh(cachedGeo('rf_keystone', () => new THREE.OctahedronGeometry(0.24, 0)), runeGold, [0, 3.72, 0], undefined, [0.95, 1.4, 0.65]));

  // Blazing Multi-Layer Violet-Gold Dimensional Rift Vortex!
  const tearOuter = rb.mesh(cachedGeo('rf_tear_o_v6', () => new THREE.OctahedronGeometry(0.46, 1)), riftViolet, [0, 2.02, 0], undefined, [0.85, 2.45, 0.30], false);
  const tearInner = rb.mesh(cachedGeo('rf_tear_i_v6', () => new THREE.OctahedronGeometry(0.26, 1)), riftCore, [0, 2.02, 0], undefined, [0.55, 2.05, 0.22], false);
  rb.body.add(tearOuter, tearInner);

  // Two Counter-Rotating Gilded Astrolabe Portal Rings!
  const ring1 = new THREE.Group();
  ring1.position.set(0, 2.06, 0);
  ring1.rotation.set(0.45, 0, 0.35);
  ring1.add(rb.mesh(cachedGeo('rf_ring1_v6', () => new THREE.TorusGeometry(1.18, 0.048, 8, 32)), runeGold, undefined, undefined, undefined, false));
  rb.body.add(ring1);

  const ring2 = new THREE.Group();
  ring2.position.set(0, 2.06, 0);
  ring2.rotation.set(-0.55, 0, -0.42);
  ring2.add(rb.mesh(cachedGeo('rf_ring2_v6', () => new THREE.TorusGeometry(0.92, 0.040, 8, 28)), riftViolet, undefined, undefined, undefined, false));
  rb.body.add(ring2);

  // 6 Orbiting Levitating Beveled Obsidian Shards!
  const shards = new THREE.Group();
  shards.position.set(0, 2.05, 0);
  const shardGeo = cachedGeo('rf_shard_v6', () => new THREE.OctahedronGeometry(0.19, 0));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const s = rb.mesh(shardGeo, i % 2 === 0 ? obsidian : runeGold, [Math.cos(a) * 1.48, (i % 2 === 0 ? 0.36 : -0.30), Math.sin(a) * 1.48], [0.25, a, 0.15], [0.72, 1.95, 0.72]);
    shards.add(s);
  }
  rb.body.add(shards);

  // Underfoot Glowing Portal Ring
  const { group: auraRing } = createRuneAuraRing(1.68, 0xb866ff, true);
  rb.root.add(auraRing);

  const rig = rb.finalize(4.2, { auraRing });
  return {
    rig,
    extraAnim(time: number): void {
      ring1.rotation.z = time * 1.25;
      ring1.rotation.y = time * 0.55;
      ring2.rotation.z = -time * 1.65;
      ring2.rotation.x = -0.55 + Math.sin(time * 0.9) * 0.25;
      shards.rotation.y = time * 0.78;
      shards.position.y = 2.05 + Math.sin(time * 2.2) * 0.16;
      const p = 0.92 + 0.14 * Math.sin(time * 5.2);
      tearOuter.scale.set(0.85 * p, 2.45, 0.30 * p);
      tearInner.rotation.y = time * 2.5;
      auraRing.rotation.y = -time * 0.65;
    },
  };
}

export function createNpcRig(npc: NpcEntity): NpcRigController {
  const built =
    npc.role === 'blacksmith'
      ? buildBlacksmithNpc()
      : npc.role === 'merchant'
        ? buildMerchantNpc()
        : npc.role === 'bounty'
          ? buildBountyNpc()
          : buildRiftObeliskNpc();

  const { rig, extraAnim } = built;

  // Crisp subtle NPC sanctuary underfoot indicator
  if (!rig.auraRing) {
    const { group: npcRing } = createRuneAuraRing(1.18, npc.color || '#e6c85c', false);
    rig.root.add(npcRing);
    rig.auraRing = npcRing;
  }

  return {
    rig,
    role: npc.role,
    update(entity: NpcEntity, time: number, hasClaimableQuest: boolean): void {
      rig.root.position.set(entity.x * WORLD_SCALE, 0, entity.y * WORLD_SCALE);
      extraAnim(time, hasClaimableQuest);
      if (rig.auraRing && entity.role !== 'rift') {
        rig.auraRing.rotation.y = time * 0.55;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 4. 3 DISTINCT 3D SUMMONS (createSummonRig: wolf / skeleton_guard / infernal_golem)
// ---------------------------------------------------------------------------
function buildSkeletonGuardSummon(): {
  rig: AnimatedRig;
  coreMat: THREE.MeshStandardMaterial;
  auraRing: THREE.Group;
} {
  const rb = new RigBuilder();
  const bone = rb.mat(0xe2dac6, { roughness: 0.58, metalness: 0.10 });
  const verdigrisSteel = rb.mat(0x284d46, { metalness: 0.80, roughness: 0.34 });
  const tarnishedTrim = rb.mat(0x52b898, { metalness: 0.85, roughness: 0.28 });
  const cloth = rb.mat(0x193832, { roughness: 0.84, metalness: 0.08, side: THREE.DoubleSide });
  const spiritEmerald = rb.mat(0x4affc4, {
    emissive: 0x20e6a4,
    emissiveIntensity: 2.35,
    roughness: 0.15,
    metalness: 0.12,
  });

  // Articulated Skeletal Legs (hips at y = 0.88)
  const makeLeg = (x: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.88, 0);
    leg.add(rb.mesh(cachedGeo('sg_femur', () => new THREE.CylinderGeometry(0.054, 0.048, 0.40, 6)), bone, [0, -0.20, 0]));
    leg.add(rb.mesh(cachedGeo('sg_knee', () => new THREE.OctahedronGeometry(0.075, 0)), tarnishedTrim, [0, -0.42, 0.04]));
    leg.add(rb.mesh(cachedGeo('sg_tibia', () => new THREE.CylinderGeometry(0.050, 0.044, 0.38, 6)), bone, [0, -0.64, 0]));
    leg.add(rb.mesh(cachedGeo('sg_boot', () => new THREE.BoxGeometry(0.14, 0.10, 0.26)), verdigrisSteel, [0, -0.83, 0.05]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeLeg(0.16);
  const rightLeg = makeLeg(-0.16);

  // Pelvis + Emerald-Trimmed Loincloth
  rb.body.add(rb.mesh(cachedGeo('sg_pelvis', () => new THREE.BoxGeometry(0.42, 0.17, 0.24)), bone, [0, 0.94, 0]));
  rb.body.add(rb.mesh(cachedGeo('sg_loin', () => createCapeGeo(0.26, 0.32, 0.50)), cloth, [0, 0.90, 0.14], [0.06, 0, 0]));

  // Exposed Spine, 4 Curved Ivory Ribs & Glowing Spectral Emerald Ribcage Flame
  rb.body.add(rb.mesh(cachedGeo('sg_spine', () => new THREE.CylinderGeometry(0.056, 0.056, 0.70, 6)), bone, [0, 1.32, -0.05]));
  rb.body.add(rb.mesh(cachedGeo('sg_core', () => new THREE.OctahedronGeometry(0.14, 0)), spiritEmerald, [0, 1.36, 0.03], undefined, [0.9, 1.35, 0.8], false));
  const ribGeo = cachedGeo('sg_rib', () => new THREE.TorusGeometry(0.22, 0.032, 6, 12, Math.PI * 1.44));
  for (let i = 0; i < 4; i++) {
    const s = 0.84 + (i === 1 || i === 2 ? 0.24 : 0.04);
    rb.body.add(rb.mesh(ribGeo, bone, [0, 1.18 + i * 0.12, 0.02], [Math.PI * 0.5, 0, Math.PI * 0.78], [s, 0.80, 1]));
  }
  rb.body.add(rb.mesh(cachedGeo('sg_clav', () => new THREE.BoxGeometry(0.62, 0.065, 0.085)), bone, [0, 1.62, 0.02]));

  // Sculpted Skull + Tarnished Spectral-Emerald Helm Crest + Glowing Eyes
  const head = new THREE.Group();
  head.position.set(0, 1.66, 0.02);
  head.add(rb.mesh(cachedGeo('sg_skull', () => new THREE.SphereGeometry(0.18, 10, 8)), bone, [0, 0.20, 0], undefined, [0.94, 1.06, 1.04]));
  head.add(rb.mesh(cachedGeo('sg_jaw', () => new THREE.BoxGeometry(0.18, 0.10, 0.17)), bone, [0, 0.06, 0.06]));
  // Tarnished spectral-emerald helm cap & central crest
  head.add(rb.mesh(cachedGeo('sg_helm_cap', () => new THREE.SphereGeometry(0.20, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52)), verdigrisSteel, [0, 0.24, -0.01]));
  head.add(rb.mesh(cachedGeo('sg_helm_crest', () => new THREE.BoxGeometry(0.055, 0.18, 0.40)), tarnishedTrim, [0, 0.42, -0.02], [-0.15, 0, 0]));
  const eyeGeo = cachedGeo('sg_eye', () => new THREE.SphereGeometry(0.032, 6, 6));
  head.add(rb.mesh(eyeGeo, spiritEmerald, [0.068, 0.19, 0.17], undefined, undefined, false));
  head.add(rb.mesh(eyeGeo, spiritEmerald, [-0.068, 0.19, 0.17], undefined, undefined, false));
  rb.body.add(head);

  // Arms + Tarnished Spectral-Emerald Pauldrons + Glowing Emerald-Rimmed Kite Shield + Bone Broadsword
  const boneArmGeo = cachedGeo('sg_arm', () => new THREE.CylinderGeometry(0.048, 0.042, 0.56, 6));

  const leftArm = new THREE.Group();
  leftArm.position.set(0.36, 1.58, 0);
  leftArm.add(buildSpikedPauldron(rb, verdigrisSteel, tarnishedTrim, spiritEmerald, 1, 0.96, true));
  leftArm.add(rb.mesh(boneArmGeo, bone, [0.04, -0.28, 0.05], [-0.28, 0, 0.08]));
  // Glowing Emerald-Rimmed Kite Shield
  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(0.16, -0.44, 0.20);
  shieldGroup.rotation.set(-0.10, 0.46, 0);
  shieldGroup.add(rb.mesh(createShieldGeo(0.56, 0.80, false), verdigrisSteel));
  shieldGroup.add(rb.mesh(cachedGeo('sg_sh_rune', () => new THREE.OctahedronGeometry(0.11, 0)), spiritEmerald, [0, 0.06, 0.05], undefined, [0.85, 1.5, 0.35], false));
  shieldGroup.add(rb.mesh(cachedGeo('sg_sh_bar', () => new THREE.BoxGeometry(0.38, 0.045, 0.07)), spiritEmerald, [0, 0.20, 0.04], undefined, undefined, false));
  leftArm.add(shieldGroup);
  rb.body.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.36, 1.58, 0);
  rightArm.add(buildSpikedPauldron(rb, verdigrisSteel, tarnishedTrim, spiritEmerald, -1, 0.96, true));
  rightArm.add(rb.mesh(boneArmGeo, bone, [-0.04, -0.28, 0.05], [-0.28, 0, -0.08]));
  // Bone Broadsword with Glowing Emerald Rune Edge
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(-0.05, -0.56, 0.14);
  weaponPivot.rotation.set(Math.PI * 0.42, 0, 0);
  weaponPivot.add(rb.mesh(cachedGeo('sg_guard', () => new THREE.BoxGeometry(0.34, 0.068, 0.078)), tarnishedTrim, [0, 0.03, 0]));
  weaponPivot.add(rb.mesh(createSwordBladeGeo(1.04, 0.17, 0.032), bone, [0, 0.07, 0]));
  weaponPivot.add(rb.mesh(cachedGeo('sg_sw_glow', () => new THREE.BoxGeometry(0.045, 0.78, 0.048)), spiritEmerald, [0, 0.48, 0], undefined, undefined, false));
  rightArm.add(weaponPivot);
  rb.body.add(rightArm);

  const { group: auraRing } = createRuneAuraRing(0.92, 0x3effc0, false);
  rb.root.add(auraRing);

  return {
    rig: rb.finalize(1.95, { head, leftArm, rightArm, leftLeg, rightLeg, weaponPivot, auraRing }),
    coreMat: spiritEmerald,
    auraRing,
  };
}

function buildInfernalGolemSummon(): {
  rig: AnimatedRig;
  coreMat: THREE.MeshStandardMaterial;
  orbitGroup: THREE.Group;
  auraRing: THREE.Group;
} {
  const rb = new RigBuilder();
  const obsidian = rb.mat(0x241b20, { roughness: 0.84, metalness: 0.26, flatShading: true });
  const darkBasalt = rb.mat(0x161014, { roughness: 0.88, metalness: 0.30, flatShading: true });
  const hornObsidian = rb.mat(0x120d12, { roughness: 0.32, metalness: 0.65 });
  // Blazing cracked orange-gold molten chest core (emissiveIntensity: 2.0)
  const moltenCore = rb.mat(0xff8424, {
    emissive: 0xff5a12,
    emissiveIntensity: 2.0,
    roughness: 0.16,
    metalness: 0.08,
  });
  const fieryEye = rb.mat(0xffdc4d, {
    emissive: 0xffa014,
    emissiveIntensity: 2.4,
    roughness: 0.12,
  });

  // Heavy Stomping Obsidian Pillar Legs (hips at y = 0.94)
  const makeLeg = (x: number): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.94, 0);
    leg.add(rb.mesh(cachedGeo('ig_leg', () => new THREE.DodecahedronGeometry(0.34, 0)), obsidian, [0, -0.40, 0], [0.1, 0.3, 0], [0.95, 1.32, 1.02]));
    leg.add(rb.mesh(cachedGeo('ig_foot', () => new THREE.BoxGeometry(0.54, 0.26, 0.64)), darkBasalt, [0, -0.80, 0.08]));
    rb.body.add(leg);
    return leg;
  };
  const leftLeg = makeLeg(0.48);
  const rightLeg = makeLeg(-0.48);

  // Towering Hulking Obsidian Torso + Blazing Cracked Orange-Gold Molten Chest Core!
  rb.body.add(rb.mesh(cachedGeo('ig_waist', () => new THREE.CylinderGeometry(0.48, 0.42, 0.42, 6)), darkBasalt, [0, 1.08, 0]));
  rb.body.add(rb.mesh(cachedGeo('ig_core', () => new THREE.OctahedronGeometry(0.54, 1)), moltenCore, [0, 1.62, 0.06], undefined, [1.08, 1.22, 0.95], false));
  // Dark obsidian cracked rib-slabs framing the blazing magma heart
  rb.body.add(rb.mesh(cachedGeo('ig_slab_f', () => new THREE.DodecahedronGeometry(0.40, 0)), obsidian, [0.44, 1.82, 0.36], [0.15, 0.4, -0.2], [1.1, 0.88, 0.68]));
  rb.body.add(rb.mesh(cachedGeo('ig_slab_f', () => new THREE.DodecahedronGeometry(0.40, 0)), obsidian, [-0.44, 1.82, 0.36], [0.15, -0.4, 0.2], [1.1, 0.88, 0.68]));
  const crackBar = cachedGeo('ig_crack', () => new THREE.BoxGeometry(0.76, 0.075, 0.12));
  rb.body.add(rb.mesh(crackBar, darkBasalt, [0, 1.68, 0.56], [0, 0, 0.30]));
  rb.body.add(rb.mesh(crackBar, darkBasalt, [0, 1.50, 0.56], [0, 0, -0.28]));
  rb.body.add(rb.mesh(cachedGeo('ig_back', () => new THREE.DodecahedronGeometry(0.64, 0)), darkBasalt, [0, 1.80, -0.42], [0.1, 0.2, 0], [1.22, 1.15, 0.72]));

  // Monstrous Horned Obsidian Head with Glowing Fiery Eyes
  const head = new THREE.Group();
  head.position.set(0, 2.18, 0.14);
  head.add(rb.mesh(cachedGeo('ig_head', () => new THREE.DodecahedronGeometry(0.36, 0)), obsidian, [0, 0.24, 0], [0.1, 0.2, 0], [1.06, 1.08, 1.0]));
  const eyeGeo = cachedGeo('ig_eye', () => new THREE.BoxGeometry(0.14, 0.065, 0.08));
  head.add(rb.mesh(eyeGeo, fieryEye, [0.13, 0.26, 0.32], [0, 0.16, -0.18], undefined, false));
  head.add(rb.mesh(eyeGeo, fieryEye, [-0.13, 0.26, 0.32], [0, -0.16, 0.18], undefined, false));
  const headHornL = cachedGeo('ig_hhorn_L', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(0.20, 0.40, 0.02), new THREE.Vector3(0.46, 0.62, -0.06), new THREE.Vector3(0.38, 0.86, -0.18)],
      0.085,
      0.018,
      10,
      6,
    ),
  );
  const headHornR = cachedGeo('ig_hhorn_R', () =>
    createTaperedCurveGeometry(
      [new THREE.Vector3(-0.20, 0.40, 0.02), new THREE.Vector3(-0.46, 0.62, -0.06), new THREE.Vector3(-0.38, 0.86, -0.18)],
      0.085,
      0.018,
      10,
      6,
    ),
  );
  head.add(rb.mesh(headHornL, hornObsidian));
  head.add(rb.mesh(headHornR, hornObsidian));
  rb.body.add(head);

  // Orbiting Floating Volcanic Ember Shards
  const orbitGroup = new THREE.Group();
  orbitGroup.position.set(0, 2.02, 0);
  const shardGeo = cachedGeo('ig_shard', () => new THREE.OctahedronGeometry(0.14, 0));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    orbitGroup.add(rb.mesh(shardGeo, i % 2 === 0 ? obsidian : moltenCore, [Math.cos(a) * 1.32, Math.sin(a * 2) * 0.16, Math.sin(a) * 1.32], undefined, undefined, i % 2 === 0));
  }
  rb.body.add(orbitGroup);

  // Jagged Horned Magma Shoulders & Massive Rocky Slamming Fists!
  const makeArm = (side: 1 | -1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 1.02, 2.02, 0);
    // Floating basalt shoulder boulder + jagged magma horn spikes!
    arm.add(rb.mesh(cachedGeo('ig_sh', () => new THREE.DodecahedronGeometry(0.50, 0)), obsidian, [side * 0.14, 0.14, 0], [0.25, side * 0.35, 0]));
    arm.add(rb.mesh(cachedGeo('ig_sh_horn', () => new THREE.ConeGeometry(0.11, 0.54, 5)), hornObsidian, [side * 0.34, 0.56, -0.04], [-0.15, 0, -side * 0.45]));
    arm.add(rb.mesh(cachedGeo('ig_mjoint', () => new THREE.OctahedronGeometry(0.20, 0)), moltenCore, [side * 0.14, -0.34, 0.06], undefined, undefined, false));
    // Massive rocky fist boulder with glowing molten knuckles
    arm.add(rb.mesh(cachedGeo('ig_fist', () => new THREE.DodecahedronGeometry(0.46, 0)), darkBasalt, [side * 0.18, -0.94, 0.16], [0.2, 0.4, 0.1], [1.05, 1.32, 1.08]));
    arm.add(rb.mesh(cachedGeo('ig_knuck', () => new THREE.BoxGeometry(0.32, 0.16, 0.16)), moltenCore, [side * 0.18, -1.10, 0.50], undefined, undefined, false));
    rb.body.add(arm);
    return arm;
  };
  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  // Pulsing Double-Layered Volcanic Underfoot Aura!
  const { group: auraRing } = createRuneAuraRing(1.48, 0xff5e1a, true);
  rb.root.add(auraRing);

  return {
    rig: rb.finalize(2.75, { head, leftArm, rightArm, leftLeg, rightLeg, auraRing }),
    coreMat: moltenCore,
    orbitGroup,
    auraRing,
  };
}

export function createSummonRig(kind: SummonKind = 'wolf'): {
  root: THREE.Group;
  update(summon: SummonEntity, time: number): void;
} {
  let prevX = NaN;
  let prevY = NaN;
  let prevTime = NaN;
  let prevAttackTimer = 0;
  let swingTimer = 0;
  let walkPhase = Math.random() * Math.PI * 2;

  const stepMotion = (summon: SummonEntity, time: number): { dt: number; speed: number; swing: number } => {
    let dt = 0.016;
    let speed = 0;
    if (!Number.isNaN(prevX) && !Number.isNaN(prevTime)) {
      dt = Math.max(0.001, Math.min(0.1, time - prevTime));
      speed = Math.hypot(summon.x - prevX, summon.y - prevY) / dt;
    }
    prevX = summon.x;
    prevY = summon.y;
    prevTime = time;

    // Detect attack trigger whenever attackTimer jumps upward on cooldown reset
    if (summon.attackTimer > prevAttackTimer + 0.12) {
      swingTimer = 0.36;
    }
    prevAttackTimer = summon.attackTimer;
    if (swingTimer > 0) {
      swingTimer = Math.max(0, swingTimer - dt);
    }
    const swing = swingTimer > 0 ? Math.sin((1 - swingTimer / 0.36) * Math.PI) : 0;
    return { dt, speed, swing };
  };

  if (kind === 'skeleton_guard') {
    const { rig, coreMat, auraRing } = buildSkeletonGuardSummon();
    return {
      root: rig.root,
      update(summon: SummonEntity, time: number): void {
        rig.root.position.set(summon.x * WORLD_SCALE, 0, summon.y * WORLD_SCALE);
        rig.root.rotation.y = facingToYaw(summon.facing);

        const { dt, speed, swing } = stepMotion(summon, time);
        const moveFactor = Math.min(1, speed / 140);
        if (moveFactor > 0.04) {
          walkPhase += dt * (5.2 + moveFactor * 7.8);
        }
        const stride = Math.sin(walkPhase) * moveFactor;

        rig.body.position.y = Math.abs(Math.cos(walkPhase)) * 0.08 * moveFactor + Math.sin(time * 2.8) * 0.02;
        rig.body.rotation.x = 0.09 * moveFactor + swing * 0.15;
        rig.body.rotation.y = -swing * 0.55;

        if (rig.leftLeg && rig.rightLeg) {
          rig.leftLeg.rotation.x = -stride * 0.66;
          rig.rightLeg.rotation.x = stride * 0.66;
        }
        if (rig.leftArm && rig.rightArm) {
          // Shield arm braces forward; sword arm slashes diagonally
          rig.leftArm.rotation.x = -0.35 + stride * 0.35 - swing * 0.45;
          rig.rightArm.rotation.x = -stride * 0.55 - swing * 2.15;
          rig.rightArm.rotation.z = -0.08 + swing * 0.55;
        }

        coreMat.emissiveIntensity = 2.1 + 0.4 * Math.sin(time * 5.2);
        auraRing.rotation.y = time * 1.4;
        const fade = summon.lifeTimer < 1.5 ? Math.max(0.2, summon.lifeTimer / 1.5) : 1;
        rig.body.scale.setScalar(0.95 + 0.05 * fade);
      },
    };
  }

  if (kind === 'infernal_golem') {
    const { rig, coreMat, orbitGroup, auraRing } = buildInfernalGolemSummon();
    return {
      root: rig.root,
      update(summon: SummonEntity, time: number): void {
        rig.root.position.set(summon.x * WORLD_SCALE, 0, summon.y * WORLD_SCALE);
        rig.root.rotation.y = facingToYaw(summon.facing);

        const { dt, speed, swing } = stepMotion(summon, time);
        const moveFactor = Math.min(1, speed / 120);
        if (moveFactor > 0.04) {
          walkPhase += dt * (3.8 + moveFactor * 5.8);
        }
        const stride = Math.sin(walkPhase) * moveFactor;

        // Heavy stomping hulk locomotion + overhead slam swing
        rig.body.position.y = Math.abs(Math.cos(walkPhase)) * 0.12 * moveFactor + Math.sin(time * 2.1) * 0.03;
        rig.body.rotation.x = 0.08 * moveFactor + swing * 0.24;
        rig.body.rotation.z = Math.sin(walkPhase) * 0.05 * moveFactor;

        if (rig.leftLeg && rig.rightLeg) {
          rig.leftLeg.rotation.x = -stride * 0.46;
          rig.rightLeg.rotation.x = stride * 0.46;
        }
        if (rig.leftArm && rig.rightArm) {
          // Massive two-fisted overhead slam when attacking!
          const slamAngle = swing > 0 ? -2.35 * Math.sin(swing * Math.PI * 0.72) : 0;
          rig.leftArm.rotation.x = stride * 0.42 + slamAngle;
          rig.rightArm.rotation.x = -stride * 0.42 + slamAngle;
        }

        orbitGroup.rotation.y = time * 2.0;
        coreMat.emissiveIntensity = (2.0 + swing * 0.9) * (0.88 + 0.12 * Math.sin(time * 5.6));
        auraRing.rotation.y = time * 1.1;
        const p = 1 + 0.08 * Math.sin(time * 4.8);
        auraRing.scale.set(p, 1, p);
      },
    };
  }

  // Default: 'wolf' (幽冥灵狼) — Translucent glowing emerald-cyan quadruped spirit wolf
  const { rig, extras } = buildWolfRig(0x2ef0b4, 0xd8fff6, true);
  rig.body.scale.setScalar(0.95);

  const { group: spiritRing } = createRuneAuraRing(0.88, 0x4effc8, false);
  rig.root.add(spiritRing);

  return {
    root: rig.root,
    update(summon: SummonEntity, time: number): void {
      rig.root.position.set(summon.x * WORLD_SCALE, 0, summon.y * WORLD_SCALE);
      rig.root.rotation.y = facingToYaw(summon.facing);

      const { dt, speed, swing } = stepMotion(summon, time);
      const moveFactor = Math.min(1, speed / 150);
      walkPhase += dt * (4.2 + moveFactor * 10.5);

      const gallop = Math.sin(walkPhase) * 0.78 * Math.max(0.18, moveFactor);
      const lunge = Math.max(swing, summon.attackTimer > 0.65 ? Math.sin(((summon.attackTimer - 0.65) / 0.35) * Math.PI) : 0);

      rig.body.position.y = Math.abs(Math.sin(walkPhase)) * 0.14 * moveFactor + Math.sin(time * 4.5) * 0.04;
      rig.body.rotation.x = Math.cos(walkPhase) * 0.11 * moveFactor - lunge * 0.25;

      if (rig.leftArm && rig.rightArm && extras.backLeftLeg && extras.backRightLeg) {
        rig.leftArm.rotation.x = gallop - lunge * 0.72;
        rig.rightArm.rotation.x = gallop * 0.9 - lunge * 0.72;
        extras.backLeftLeg.rotation.x = -gallop;
        extras.backRightLeg.rotation.x = -gallop * 0.9;
      }
      if (extras.tail) {
        extras.tail.rotation.y = Math.sin(time * 8.5) * 0.38;
      }

      // Spectral shimmer & graceful fade-out near end of summon duration
      const fade = summon.lifeTimer < 2.0 ? Math.max(0.12, summon.lifeTimer / 2.0) : 1;
      for (const m of rig.hitMaterials) {
        if (m.transparent) {
          m.opacity = 0.72 * fade;
        }
      }
      spiritRing.rotation.y = time * 2.1;
      spiritRing.scale.setScalar(0.95 + 0.08 * Math.sin(time * 6));
    },
  };
}

// ---------------------------------------------------------------------------
// 5. 3D TREASURE CHESTS & ANCIENT SHRINES (createInteractableRig)
// ---------------------------------------------------------------------------
function buildChestInteractable(): InteractableRigController {
  const root = new THREE.Group();
  const surf = getSharedSurfaceMaps();

  const oakWood = new THREE.MeshStandardMaterial({ color: 0x5c3720, bumpMap: surf.wood, bumpScale: 0.04, roughness: 0.80, metalness: 0.08 });
  const goldBand = new THREE.MeshStandardMaterial({ color: 0xe6b84c, bumpMap: surf.metal, bumpScale: 0.022, metalness: 0.92, roughness: 0.22, envMapIntensity: 1.45 });
  const darkIron = new THREE.MeshStandardMaterial({ color: 0x3f4756, bumpMap: surf.metal, bumpScale: 0.025, metalness: 0.86, roughness: 0.34, envMapIntensity: 1.35 });
  const treasureGlow = new THREE.MeshStandardMaterial({
    color: 0xffd24d,
    emissive: 0xff9a14,
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0.80,
  });
  const gemRuby = new THREE.MeshStandardMaterial({
    color: 0xff3b52,
    emissive: 0xd81834,
    emissiveIntensity: 1.45,
    roughness: 0.15,
  });

  const addSolid = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot?: [number, number, number],
    cast = true,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = cast;
    m.receiveShadow = cast;
    parent.add(m);
    return m;
  };

  // Iron Claw Feet at y = 0
  const footGeo = cachedGeo('ch_foot', () => new THREE.BoxGeometry(0.16, 0.10, 0.16));
  addSolid(root, footGeo, darkIron, [0.54, 0.05, 0.32]);
  addSolid(root, footGeo, darkIron, [-0.54, 0.05, 0.32]);
  addSolid(root, footGeo, darkIron, [0.54, 0.05, -0.32]);
  addSolid(root, footGeo, darkIron, [-0.54, 0.05, -0.32]);

  // Medieval Dark-Oak Chest Box Body
  addSolid(root, cachedGeo('ch_body', () => new THREE.BoxGeometry(1.24, 0.50, 0.80)), oakWood, [0, 0.34, 0]);
  // Gold Corner Straps & Bands
  const bandGeo = cachedGeo('ch_band', () => new THREE.BoxGeometry(0.11, 0.54, 0.84));
  addSolid(root, bandGeo, goldBand, [0.52, 0.34, 0]);
  addSolid(root, bandGeo, goldBand, [-0.52, 0.34, 0]);
  addSolid(root, cachedGeo('ch_trim_b', () => new THREE.BoxGeometry(1.30, 0.08, 0.86)), goldBand, [0, 0.12, 0]);
  addSolid(root, cachedGeo('ch_trim_t', () => new THREE.BoxGeometry(1.30, 0.08, 0.86)), goldBand, [0, 0.56, 0]);

  // Ornate Front Golden Lock Clasp
  addSolid(root, cachedGeo('ch_lock', () => new THREE.BoxGeometry(0.24, 0.28, 0.10)), goldBand, [0, 0.50, 0.42]);
  addSolid(root, cachedGeo('ch_keyhole', () => new THREE.BoxGeometry(0.05, 0.10, 0.04)), darkIron, [0, 0.48, 0.47], undefined, false);

  // Side Iron Carry Rings
  const carryGeo = cachedGeo('ch_ring', () => new THREE.TorusGeometry(0.11, 0.024, 6, 12));
  addSolid(root, carryGeo, darkIron, [0.65, 0.36, 0], [0, Math.PI * 0.5, 0]);
  addSolid(root, carryGeo, darkIron, [-0.65, 0.36, 0], [0, Math.PI * 0.5, 0]);

  // Glowing Treasure Spill Inside Chest Cavity (revealed dramatically when lid opens!)
  const treasurePile = new THREE.Group();
  treasurePile.position.set(0, 0.54, 0);
  addSolid(treasurePile, cachedGeo('ch_gold_mound', () => new THREE.DodecahedronGeometry(0.32, 0)), treasureGlow, [0, 0.04, 0], [0.2, 0.4, 0], false);
  addSolid(treasurePile, cachedGeo('ch_gold_s', () => new THREE.DodecahedronGeometry(0.22, 0)), treasureGlow, [0.30, 0.02, 0.08], undefined, false);
  addSolid(treasurePile, cachedGeo('ch_gold_s', () => new THREE.DodecahedronGeometry(0.22, 0)), treasureGlow, [-0.28, 0.02, -0.06], undefined, false);
  addSolid(treasurePile, cachedGeo('ch_gem', () => new THREE.OctahedronGeometry(0.11, 0)), gemRuby, [0.12, 0.18, 0.10], undefined, false);
  root.add(treasurePile);

  // Arched Vaulted Lid Pivoted Along Back Top Hinge (z = -0.40, y = 0.58)
  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, 0.58, -0.40);
  addSolid(lidPivot, createChestLidGeo(1.24, 0.80, 0.34), oakWood, [0, 0, 0]);
  // Curved gold arch straps on lid
  const lidBandGeo = createChestLidGeo(0.12, 0.83, 0.365);
  addSolid(lidPivot, lidBandGeo, goldBand, [0.52, 0, -0.015]);
  addSolid(lidPivot, lidBandGeo, goldBand, [-0.52, 0, -0.015]);
  addSolid(lidPivot, lidBandGeo, goldBand, [0, 0, -0.015]);
  root.add(lidPivot);

  // Pulsing Golden Floor Halo & Unopened Shimmer Beacon
  const { group: auraRing } = createRuneAuraRing(1.18, 0xffcc42, false);
  root.add(auraRing);

  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xffd55c,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beacon = new THREE.Mesh(cachedGeo('ch_beacon', () => new THREE.CylinderGeometry(0.22, 0.62, 2.8, 12, 1, true)), beaconMat);
  beacon.position.y = 1.45;
  beacon.castShadow = false;
  root.add(beacon);

  let currentLidAngle = 0;

  return {
    root,
    kind: 'chest',
    lidPivot,
    beacon,
    auraRing,
    update(item: WorldInteractable, time: number): void {
      root.position.set(item.x * WORLD_SCALE, 0, item.y * WORLD_SCALE);

      // Smoothly swing lid open to -70 deg (-1.2217 rad) when opened!
      const targetAngle = item.opened ? -1.2217 : 0;
      currentLidAngle += (targetAngle - currentLidAngle) * 0.14;
      lidPivot.rotation.x = currentLidAngle;

      if (item.opened) {
        auraRing.visible = false;
        beacon.visible = false;
        treasureGlow.emissiveIntensity = 1.4 + 0.3 * Math.sin(time * 4.0);
      } else {
        auraRing.visible = true;
        beacon.visible = true;
        auraRing.rotation.y = time * 1.1;
        const p = 1 + 0.08 * Math.sin(time * 4.2);
        auraRing.scale.set(p, 1, p);
        beaconMat.opacity = 0.18 + 0.10 * Math.sin(time * 3.8);
      }
    },
  };
}

function buildShrineInteractable(item: WorldInteractable): InteractableRigController {
  const root = new THREE.Group();
  const surf = getSharedSurfaceMaps();
  const shrineMeta = SHRINE_META[item.shrineKind ?? 'frenzy'];
  const shrineColor = new THREE.Color(shrineMeta.color);

  const obsidian = new THREE.MeshStandardMaterial({ color: 0x302e3e, bumpMap: surf.stone, bumpScale: 0.04, roughness: 0.58, metalness: 0.48, envMapIntensity: 1.3, flatShading: true });
  const bronze = new THREE.MeshStandardMaterial({ color: 0xd4a44a, bumpMap: surf.metal, bumpScale: 0.022, metalness: 0.90, roughness: 0.24, envMapIntensity: 1.45 });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: shrineColor.clone().lerp(new THREE.Color(0xffffff), 0.15),
    emissive: shrineColor.clone(),
    emissiveIntensity: 1.45,
    roughness: 0.14,
    metalness: 0.32,
  });

  const addSolid = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot?: [number, number, number],
    scale?: [number, number, number],
    cast = true,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (scale) m.scale.set(scale[0], scale[1], scale[2]);
    m.castShadow = cast;
    m.receiveShadow = cast;
    parent.add(m);
    return m;
  };

  // Carved Stepped Obsidian Altar Pedestal (y = 0..0.56)
  addSolid(root, cachedGeo('sh_step1', () => new THREE.CylinderGeometry(0.92, 1.08, 0.24, 8)), obsidian, [0, 0.12, 0]);
  addSolid(root, cachedGeo('sh_step2', () => new THREE.CylinderGeometry(0.68, 0.84, 0.24, 8)), obsidian, [0, 0.36, 0]);
  addSolid(root, cachedGeo('sh_trim', () => new THREE.TorusGeometry(0.76, 0.036, 6, 16)), bronze, [0, 0.48, 0], [Math.PI * 0.5, 0, 0]);

  // Tall Sculpted Fluted 4-Pillar Gothic Rune Obelisk Cradle + Orbiting Astrolabe Ring (y = 0.48..2.2)
  addSolid(root, cachedGeo('sh_col_v6', () => new THREE.CylinderGeometry(0.30, 0.42, 1.42, 8)), obsidian, [0, 1.18, 0]);
  addSolid(root, cachedGeo('sh_col_ring', () => new THREE.TorusGeometry(0.36, 0.036, 8, 18)), bronze, [0, 1.24, 0], [Math.PI * 0.5, 0, 0]);
  const pillarGeo = cachedGeo('sh_minipil', () => new THREE.CylinderGeometry(0.065, 0.085, 1.48, 8));
  const prongGeo = cachedGeo('sh_prong_v6', () => new THREE.ConeGeometry(0.11, 0.84, 6));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addSolid(root, pillarGeo, obsidian, [Math.cos(a) * 0.52, 1.22, Math.sin(a) * 0.52]);
    addSolid(
      root,
      prongGeo,
      bronze,
      [Math.cos(a) * 0.46, 2.02, Math.sin(a) * 0.46],
      [Math.sin(a) * 0.24, 0, -Math.cos(a) * 0.24],
    );
  }

  // Levitating Rotating Radiant Hexagonal Crystal + Gilded Astrolabe Halo + Mini Shards!
  const crystal = new THREE.Group();
  crystal.position.set(0, 2.58, 0);
  addSolid(crystal, cachedGeo('sh_cryst_v6', () => new THREE.OctahedronGeometry(0.38, 0)), crystalMat, [0, 0, 0], undefined, [0.85, 1.55, 0.85], false);
  addSolid(crystal, cachedGeo('sh_halo_v6', () => new THREE.TorusGeometry(0.60, 0.030, 8, 24)), bronze, [0, 0, 0], [0.55, 0.25, 0], undefined, false);
  const miniGeo = cachedGeo('sh_mini_v6', () => new THREE.OctahedronGeometry(0.11, 0));
  addSolid(crystal, miniGeo, crystalMat, [0.62, 0.10, 0], undefined, undefined, false);
  addSolid(crystal, miniGeo, crystalMat, [-0.62, -0.10, 0], undefined, undefined, false);
  root.add(crystal);

  // Translucent Glowing Energy Column Beacon & Base Rune Halo
  const beaconMat = new THREE.MeshBasicMaterial({
    color: shrineColor.clone(),
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beacon = new THREE.Mesh(cachedGeo('sh_beacon', () => new THREE.CylinderGeometry(0.24, 0.72, 4.2, 14, 1, true)), beaconMat);
  beacon.position.y = 2.15;
  beacon.castShadow = false;
  root.add(beacon);

  const { group: auraRing, materials: auraMats } = createRuneAuraRing(1.36, shrineMeta.color, true);
  root.add(auraRing);

  return {
    root,
    kind: 'shrine',
    crystal,
    beacon,
    auraRing,
    update(wItem: WorldInteractable, time: number): void {
      root.position.set(wItem.x * WORLD_SCALE, 0, wItem.y * WORLD_SCALE);

      if (wItem.opened) {
        // Depleted shrine: dim cleanly, settle crystal lower, hide energy beacon
        crystal.position.y = 2.12 + Math.sin(time * 1.2) * 0.03;
        crystal.rotation.y = time * 0.35;
        crystalMat.emissiveIntensity = 0.22;
        beacon.visible = false;
        auraRing.rotation.y = time * 0.2;
        for (const m of auraMats) m.opacity = 0.12;
      } else {
        // Radiant active ancient shrine!
        crystal.position.y = 2.48 + Math.sin(time * 2.8) * 0.16;
        crystal.rotation.y = time * 1.65;
        crystalMat.emissiveIntensity = 2.3 + 0.55 * Math.sin(time * 5.2);
        beacon.visible = true;
        beaconMat.opacity = 0.20 + 0.10 * Math.sin(time * 4.0);
        auraRing.rotation.y = time * 1.2;
        const p = 1 + 0.07 * Math.sin(time * 4.5);
        auraRing.scale.set(p, 1, p);
        for (let i = 0; i < auraMats.length; i++) {
          auraMats[i].opacity = i === 0 ? 0.74 : i === 1 ? 0.48 : 0.34;
        }
      }
    },
  };
}

export function createInteractableRig(item: WorldInteractable): InteractableRigController {
  return item.kind === 'chest' ? buildChestInteractable() : buildShrineInteractable(item);
}
