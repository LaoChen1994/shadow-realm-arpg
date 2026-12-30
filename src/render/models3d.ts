import * as THREE from 'three';
import type {
  EnemyEntity,
  HeroClassId,
  NpcEntity,
  SummonEntity,
  SummonKind,
  WorldInteractable,
} from '../shared/types.ts';
import {
  createRealisticEnemyRig,
  createRealisticHeroRig,
  createRealisticInteractableRig,
  createRealisticNpcRig,
  createRealisticSummonRig,
  type SharedRigHelpers,
} from './realisticModels3d.ts';
import type {
  EnemyRigController,
  HeroRigController,
  InteractableRigController,
  NpcRigController,
} from './types3d.ts';

// ---------------------------------------------------------------------------
// Geometry Cache for Accent FX (MU Wings, Halos, Ground Rune Rings)
// ---------------------------------------------------------------------------
const _geoCache = new Map<string, THREE.BufferGeometry>();

function cachedGeo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  const hit = _geoCache.get(key);
  if (hit) return hit as T;
  const created = factory();
  _geoCache.set(key, created);
  return created;
}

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

function createRuneAuraRing(
  radius: number,
  colorHex: THREE.ColorRepresentation,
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
    opacity: subtle ? 0.40 : 0.66,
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
    opacity: subtle ? 0.22 : 0.40,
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
      opacity: subtle ? 0.18 : 0.28,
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

function buildDivineHalo(): { group: THREE.Group; mat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffd562,
    emissive: 0xff981a,
    emissiveIntensity: 1.85,
    roughness: 0.18,
    metalness: 0.92,
    transparent: true,
    opacity: 0.92,
  });

  const ringGeo = cachedGeo('divine_halo_ring', () => new THREE.TorusGeometry(0.72, 0.032, 8, 28));
  group.add(new THREE.Mesh(ringGeo, mat));

  const innerRingGeo = cachedGeo('divine_halo_inner', () => new THREE.TorusGeometry(0.55, 0.018, 6, 24));
  group.add(new THREE.Mesh(innerRingGeo, mat));

  const rayGeo = cachedGeo('divine_halo_ray', () => new THREE.ConeGeometry(0.048, 0.28, 4));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ray = new THREE.Mesh(rayGeo, mat);
    const len = i % 2 === 0 ? 1.15 : 0.78;
    ray.position.set(Math.cos(a) * 0.84, Math.sin(a) * 0.84, 0);
    ray.rotation.z = a - Math.PI * 0.5;
    ray.scale.set(1, len, 0.6);
    group.add(ray);
  }

  group.visible = false;
  return { group, mat };
}

function buildHeroEnergyWings(classId: HeroClassId) {
  const palette =
    classId === 'warrior'
      ? { outer: 0xff6622, outerEm: 0xff4411, inner: 0xffcc44, innerEm: 0xffa822, arch: 0xd49a3a }
      : classId === 'mage'
        ? { outer: 0x44aaff, outerEm: 0x1e88ff, inner: 0xa8e8ff, innerEm: 0x62d4ff, arch: 0xd8c070 }
        : { outer: 0x38e89b, outerEm: 0x1cd884, inner: 0xb466ff, innerEm: 0x983dff, arch: 0xcab068 };

  const root = new THREE.Group();
  root.position.set(0, 1.56, -0.28);

  const archMat = new THREE.MeshStandardMaterial({
    color: palette.arch,
    emissive: palette.outerEm,
    emissiveIntensity: 0.42,
    metalness: 0.88,
    roughness: 0.24,
  });

  const outerMat = new THREE.MeshStandardMaterial({
    color: palette.outer,
    emissive: palette.outerEm,
    emissiveIntensity: 0.78,
    transparent: true,
    opacity: 0.36,
    roughness: 0.22,
    metalness: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const innerMat = new THREE.MeshStandardMaterial({
    color: palette.inner,
    emissive: palette.innerEm,
    emissiveIntensity: 1.05,
    transparent: true,
    opacity: 0.44,
    roughness: 0.18,
    metalness: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const clasp = new THREE.Mesh(cachedGeo('hw_clasp', () => new THREE.OctahedronGeometry(0.14, 0)), innerMat);
  clasp.scale.set(0.9, 1.35, 0.55);
  root.add(clasp);

  const buildOneWing = (side: 1 | -1) => {
    const wing = new THREE.Group();
    wing.position.set(side * 0.14, 0.04, -0.02);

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
    wing.add(new THREE.Mesh(archGeo, archMat));

    const primaryConfigs = [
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
      wing.add(m);
    }

    const innerConfigs = [
      { x: 0.56, y: 0.38, z: -0.12, len: 0.78, w: 0.18, rz: 0.14 },
      { x: 0.42, y: 0.24, z: -0.09, len: 0.76, w: 0.18, rz: -0.20 },
      { x: 0.26, y: 0.10, z: -0.06, len: 0.62, w: 0.16, rz: -0.56 },
    ];
    for (const c of innerConfigs) {
      const m = new THREE.Mesh(createEnergyFeatherGeo(c.len, c.w), innerMat);
      m.position.set(side * c.x, c.y, c.z);
      m.rotation.set(0, -side * 0.12, side * c.rz);
      if (side < 0) m.scale.x = -1;
      wing.add(m);
    }

    const tier2 = new THREE.Group();
    const grandUpper = new THREE.Mesh(createEnergyFeatherGeo(1.42, 0.30), innerMat);
    grandUpper.position.set(side * 0.96, 0.62, -0.24);
    grandUpper.rotation.set(0, -side * 0.26, side * 0.44);
    if (side < 0) grandUpper.scale.x = -1;
    tier2.add(grandUpper);

    const grandMid = new THREE.Mesh(createEnergyFeatherGeo(1.36, 0.28), outerMat);
    grandMid.position.set(side * 0.84, 0.46, -0.22);
    grandMid.rotation.set(0, -side * 0.24, side * 0.12);
    if (side < 0) grandMid.scale.x = -1;
    tier2.add(grandMid);

    const grandLower = new THREE.Mesh(createEnergyFeatherGeo(1.06, 0.24), innerMat);
    grandLower.position.set(side * 0.34, -0.04, -0.08);
    grandLower.rotation.set(0, -side * 0.16, -side * 1.18);
    if (side < 0) grandLower.scale.x = -1;
    tier2.add(grandLower);
    tier2.visible = false;
    wing.add(tier2);

    const tier3 = new THREE.Group();
    const seraphMat = new THREE.MeshStandardMaterial({
      color: 0xff6238,
      emissive: 0xff9e3b,
      emissiveIntensity: 1.95,
      roughness: 0.2,
      metalness: 0.35,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
    });
    const seraphUpper = new THREE.Mesh(createEnergyFeatherGeo(1.72, 0.34), seraphMat);
    seraphUpper.position.set(side * 1.12, 0.96, -0.32);
    seraphUpper.rotation.set(0, -side * 0.32, side * 0.68);
    if (side < 0) seraphUpper.scale.x = -1;
    tier3.add(seraphUpper);

    const seraphMid = new THREE.Mesh(createEnergyFeatherGeo(1.56, 0.30), seraphMat);
    seraphMid.position.set(side * 1.18, 0.34, -0.30);
    seraphMid.rotation.set(0, -side * 0.28, -side * 0.08);
    if (side < 0) seraphMid.scale.x = -1;
    tier3.add(seraphMid);

    const seraphLower = new THREE.Mesh(createEnergyFeatherGeo(1.32, 0.26), seraphMat);
    seraphLower.position.set(side * 0.56, -0.26, -0.16);
    seraphLower.rotation.set(0, -side * 0.22, -side * 1.42);
    if (side < 0) seraphLower.scale.x = -1;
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
      emissiveIntensity: 2.0,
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

const SHARED_HELPERS: SharedRigHelpers = {
  createRuneAuraRing,
  buildHeroEnergyWings,
  buildDivineHalo,
};

// ---------------------------------------------------------------------------
// Public V7 AAA Realistic Rig Entrypoints
// ---------------------------------------------------------------------------
export function createHeroRig(classId: HeroClassId): HeroRigController {
  return createRealisticHeroRig(classId, SHARED_HELPERS);
}

export function createEnemyRig(enemy: EnemyEntity): EnemyRigController {
  return createRealisticEnemyRig(enemy, SHARED_HELPERS);
}

export function createNpcRig(npc: NpcEntity): NpcRigController {
  return createRealisticNpcRig(npc, SHARED_HELPERS);
}

export function createSummonRig(kind: SummonKind = 'wolf'): {
  root: THREE.Group;
  update(summon: SummonEntity, time: number): void;
} {
  return createRealisticSummonRig(kind, SHARED_HELPERS);
}

export function createInteractableRig(item: WorldInteractable): InteractableRigController {
  return createRealisticInteractableRig(item, SHARED_HELPERS);
}
