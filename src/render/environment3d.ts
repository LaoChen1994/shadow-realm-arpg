import * as THREE from 'three';
import {
  RIFT_ARENA,
  SHRINE_META,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONES,
  ZONE_ORDER,
} from '../shared/config.ts';
import type {
  WaypointEntity,
  WorldObstacle,
  WorldState,
  ZoneId,
} from '../shared/types.ts';
import { mountGltfIntoGroup } from './gltfAssets.ts';
import { createRoadTexture, getSharedSurfaceMaps, loadPolyHavenPbrSet } from './textures3d.ts';
import { WORLD_SCALE, type ZoneTextureMap } from './types3d.ts';

// Exact road network matching src/core/world.ts for zero obstacle collision & seamless navigation
const ROAD_SEGMENTS: Array<[number, number, number, number, number]> = [
  [760, 740, 1960, 760, 150],
  [760, 740, 820, 2150, 150],
  [1960, 760, 3050, 980, 130],
  [3050, 980, 3720, 620, 140],
  [1960, 760, 2640, 2560, 142],
  [820, 2150, 2640, 2560, 142],
  [820, 2150, 960, 3180, 134],
  [960, 3180, 640, 3860, 142],
  [2640, 2560, 3240, 2740, 134],
  [3240, 2740, 3840, 3860, 148],
];

interface BiomeAtmosphere {
  bg: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  dirColor: THREE.Color;
  dirIntensity: number;
  heroLightColor: THREE.Color;
  heroLightIntensity: number;
}

const BIOME_ATMOSPHERE: Record<ZoneId | 'rift' | 'rift_boss' | 'rift_clear', BiomeAtmosphere> = {
  sanctuary: {
    bg: new THREE.Color('#0c0a0d'),
    fog: new THREE.Color('#141013'),
    fogDensity: 0.0094,
    hemiSky: new THREE.Color('#7a92c4'),
    hemiGround: new THREE.Color('#2a1c14'),
    hemiIntensity: 0.68,
    dirColor: new THREE.Color('#ffd09e'),
    dirIntensity: 2.35,
    heroLightColor: new THREE.Color('#ffa84e'),
    heroLightIntensity: 11.2,
  },
  darkwood: {
    bg: new THREE.Color('#060c09'),
    fog: new THREE.Color('#0a1410'),
    fogDensity: 0.0112,
    hemiSky: new THREE.Color('#6a88b0'),
    hemiGround: new THREE.Color('#1c150f'),
    hemiIntensity: 0.64,
    dirColor: new THREE.Color('#a4d4c0'),
    dirIntensity: 2.2,
    heroLightColor: new THREE.Color('#ffaa52'),
    heroLightIntensity: 13.0,
  },
  bonegrave: {
    bg: new THREE.Color('#070a14'),
    fog: new THREE.Color('#0d1222'),
    fogDensity: 0.0116,
    hemiSky: new THREE.Color('#748ec8'),
    hemiGround: new THREE.Color('#1a1418'),
    hemiIntensity: 0.66,
    dirColor: new THREE.Color('#a8beff'),
    dirIntensity: 2.25,
    heroLightColor: new THREE.Color('#ffae5c'),
    heroLightIntensity: 12.6,
  },
  lavacavern: {
    bg: new THREE.Color('#120605'),
    fog: new THREE.Color('#1e0a07'),
    fogDensity: 0.0118,
    hemiSky: new THREE.Color('#8f5642'),
    hemiGround: new THREE.Color('#2e1008'),
    hemiIntensity: 0.72,
    dirColor: new THREE.Color('#ff9668'),
    dirIntensity: 2.2,
    heroLightColor: new THREE.Color('#ff8e3c'),
    heroLightIntensity: 11.2,
  },
  rift: {
    bg: new THREE.Color('#06050d'),
    fog: new THREE.Color('#0b0716'),
    fogDensity: 0.0094,
    hemiSky: new THREE.Color('#7e94c8'),
    hemiGround: new THREE.Color('#1a1026'),
    hemiIntensity: 0.66,
    dirColor: new THREE.Color('#c2b4ff'),
    dirIntensity: 2.2,
    heroLightColor: new THREE.Color('#ffb870'),
    heroLightIntensity: 11.8,
  },
  rift_boss: {
    bg: new THREE.Color('#100508'),
    fog: new THREE.Color('#19070c'),
    fogDensity: 0.0098,
    hemiSky: new THREE.Color('#a46a74'),
    hemiGround: new THREE.Color('#240e10'),
    hemiIntensity: 0.68,
    dirColor: new THREE.Color('#ff8e6e'),
    dirIntensity: 2.3,
    heroLightColor: new THREE.Color('#ff944c'),
    heroLightIntensity: 12.4,
  },
  rift_clear: {
    bg: new THREE.Color('#050e0b'),
    fog: new THREE.Color('#091812'),
    fogDensity: 0.0086,
    hemiSky: new THREE.Color('#7cc8a8'),
    hemiGround: new THREE.Color('#16241c'),
    hemiIntensity: 0.74,
    dirColor: new THREE.Color('#b8f5d8'),
    dirIntensity: 2.25,
    heroLightColor: new THREE.Color('#8effc0'),
    heroLightIntensity: 11.6,
  },
};

interface AnimatedTorchRef {
  x: number;
  z: number;
  outerFlame: THREE.Mesh;
  innerFlame: THREE.Mesh;
  phase: number;
  isNecro: boolean;
  baseScale?: number;
}

interface AnimatedLavaVentRef {
  x: number;
  z: number;
  poolMesh: THREE.Mesh;
  phase: number;
}

interface WaypointRig {
  id: ZoneId;
  x: number;
  z: number;
  crystal: THREE.Mesh;
  haloRing: THREE.Mesh;
  floorSigil: THREE.Mesh;
  beam: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  sigilMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial;
  unlocked: boolean;
}

interface RiftMonolithCrystal {
  mesh: THREE.Mesh;
  baseY: number;
  phase: number;
}

interface LightCandidate {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
  distSq: number;
}

interface DistanceCulledLandmark {
  obj: THREE.Object3D;
  x: number;
  z: number;
  cullRadiusSq: number;
}

interface LandmarkGlowLight {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
  phase: number;
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h / 4294967296;
}

function cloneWithRepeat(tex: THREE.Texture, rx: number, ry: number): THREE.Texture {
  const c = tex.clone();
  c.repeat.set(rx, ry);
  c.wrapS = THREE.RepeatWrapping;
  c.wrapT = THREE.RepeatWrapping;
  c.anisotropy = 8;
  c.colorSpace = tex.colorSpace;
  c.needsUpdate = true;
  return c;
}

/**
 * Builds a 3-plane crossed volumetric flame BufferGeometry (60 deg apart)
 * so fires look organic and dimensional from every isometric camera angle
 * instead of rigid low-poly pyramid cones.
 */
function createVolumetricFlameGeo(width: number, height: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < 3; p++) {
    const ang = (p / 3) * Math.PI;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const hw = width * 0.5;
    const hh = height * 0.5;
    const base = p * 4;

    const corners: Array<[number, number, number, number]> = [
      [-hw, -hh, 0, 0],
      [hw, -hh, 1, 0],
      [hw, hh, 1, 1],
      [-hw, hh, 0, 1],
    ];
    for (const [lx, ly, u, v] of corners) {
      positions.push(lx * c, ly, lx * s);
      normals.push(-s, 0, c);
      uvs.push(u, v);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Paints an organic soft-feathered volumetric flame tongue + rising ember sparks
 * onto a 256x256 alpha texture for realistic Diablo-style cast-iron braziers.
 */
function createVolumetricFlameTexture(isNecro: boolean, isInner: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const cx = size * 0.5;

  // Soft rising wispy flame tongues
  const drawTongue = (
    ox: number,
    baseY: number,
    tipY: number,
    halfW: number,
    c0: string,
    c1: string,
    c2: string,
  ) => {
    const grad = ctx.createLinearGradient(ox, baseY, ox, tipY);
    grad.addColorStop(0, c0);
    grad.addColorStop(0.45, c1);
    grad.addColorStop(0.82, c2);
    grad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ox, baseY);
    ctx.bezierCurveTo(ox - halfW * 1.15, baseY - 26, ox - halfW * 0.72, (baseY + tipY) * 0.48, ox, tipY);
    ctx.bezierCurveTo(ox + halfW * 0.72, (baseY + tipY) * 0.48, ox + halfW * 1.15, baseY - 26, ox, baseY);
    ctx.closePath();
    ctx.fill();
  };

  if (isNecro) {
    if (isInner) {
      drawTongue(cx, 232, 72, 42, 'rgba(235,248,255,0.95)', 'rgba(130,210,255,0.82)', 'rgba(65,120,255,0.22)');
    } else {
      drawTongue(cx - 24, 236, 62, 46, 'rgba(80,140,255,0.75)', 'rgba(65,105,255,0.48)', 'rgba(40,60,220,0.12)');
      drawTongue(cx + 22, 236, 70, 44, 'rgba(80,140,255,0.72)', 'rgba(75,115,255,0.44)', 'rgba(40,60,220,0.10)');
      drawTongue(cx, 240, 26, 62, 'rgba(110,175,255,0.88)', 'rgba(75,130,255,0.62)', 'rgba(45,80,240,0.16)');
    }
  } else if (isInner) {
    drawTongue(cx, 234, 78, 40, 'rgba(255,252,220,0.96)', 'rgba(255,212,92,0.85)', 'rgba(255,118,24,0.22)');
  } else {
    drawTongue(cx - 26, 238, 66, 48, 'rgba(255,120,24,0.78)', 'rgba(238,72,14,0.52)', 'rgba(165,24,6,0.14)');
    drawTongue(cx + 24, 238, 74, 46, 'rgba(255,132,28,0.74)', 'rgba(235,68,14,0.48)', 'rgba(165,24,6,0.12)');
    drawTongue(cx, 242, 22, 66, 'rgba(255,172,44,0.92)', 'rgba(250,96,18,0.68)', 'rgba(190,32,8,0.16)');
  }

  // Rising glowing ember sparks above the flame tips
  const sparks = [
    [cx - 32, 48, 3.2],
    [cx + 28, 38, 2.8],
    [cx - 10, 18, 2.5],
    [cx + 42, 74, 2.4],
    [cx - 44, 86, 2.6],
  ];
  for (const [sx, sy, sr] of sparks) {
    const sg = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, sr * 2.8);
    sg.addColorStop(0, isNecro ? 'rgba(210,240,255,0.95)' : 'rgba(255,235,140,0.95)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sx, sy, sr * 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural transparent high-contrast sacred/arcane ritual sigil texture */
function createSigilTexture(
  primaryHex: string,
  secondaryHex: string,
  spokes: number,
  style: 'holy' | 'druidic' | 'necrotic' | 'infernal' | 'arcane',
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft radial ambient glow
  const rad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 245);
  rad.addColorStop(0, `${primaryHex}28`);
  rad.addColorStop(0.58, `${primaryHex}12`);
  rad.addColorStop(0.86, `${secondaryHex}1a`);
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);

  // Outer crisp double ring
  const strokeCircle = (r: number, color: string, width: number, dash?: number[]) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  strokeCircle(234, primaryHex, 4.5);
  strokeCircle(222, secondaryHex, 2.0);
  strokeCircle(188, primaryHex, 2.4, [14, 9]);
  strokeCircle(146, secondaryHex, 2.2);
  strokeCircle(82, primaryHex, 2.6);

  // Geometric inscribed star / polygon based on archetype
  ctx.strokeStyle = primaryHex;
  ctx.lineWidth = 2.6;
  const polyCount = style === 'infernal' ? 5 : style === 'necrotic' ? 6 : 8;
  const step = style === 'infernal' ? 2 : style === 'necrotic' ? 2 : 3;
  ctx.beginPath();
  for (let i = 0; i <= polyCount; i++) {
    const a = ((i * step) / polyCount) * Math.PI * 2 - Math.PI * 0.5;
    const x = Math.cos(a) * 186;
    const y = Math.sin(a) * 186;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  if (style === 'necrotic' || style === 'arcane') {
    // Second counter-rotated star
    ctx.strokeStyle = secondaryHex;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= polyCount; i++) {
      const a = ((i * step) / polyCount) * Math.PI * 2 - Math.PI * 0.5 + Math.PI / polyCount;
      const x = Math.cos(a) * 186;
      const y = Math.sin(a) * 186;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Radial architectural spokes & runic notches between outer rings
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);

    ctx.strokeStyle = i % 2 === 0 ? primaryHex : secondaryHex;
    ctx.lineWidth = i % 2 === 0 ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(cos * 148, sin * 148);
    ctx.lineTo(cos * 222, sin * 222);
    ctx.stroke();

    // Small diamond rune glyph along outer band
    ctx.save();
    ctx.rotate(a + Math.PI / spokes);
    ctx.fillStyle = primaryHex;
    ctx.beginPath();
    ctx.moveTo(0, -214);
    ctx.lineTo(5, -205);
    ctx.lineTo(0, -196);
    ctx.lineTo(-5, -205);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Center compass emblem
  ctx.fillStyle = secondaryHex;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 === 0 ? 46 : 16;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sleek, minimalist Rift arcane ring texture: razor-thin concentric engraved
 * filigree borders with delicate runic ticks, leaving the arena floor dark and
 * completely clear for high-contrast combat, Boss telegraphs, and loot beams.
 */
function createRiftRingTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  const cx = size * 0.5;
  const cy = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle outer hairline filigree ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(0, 0, 240, 0, Math.PI * 2);
  ctx.stroke();

  // Inner paired whisper-thin ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 224, 0, Math.PI * 2);
  ctx.stroke();

  // 24 Refined minimal runic tick marks tucked strictly between the two outer rims
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    ctx.strokeStyle = isMajor ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = isMajor ? 2.0 : 1.1;
    ctx.beginPath();
    ctx.moveTo(cos * 224, sin * 224);
    ctx.lineTo(cos * 240, sin * 240);
    ctx.stroke();
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export class Environment3D {
  private readonly scene: THREE.Scene;
  private readonly textures: ZoneTextureMap;

  private readonly overworldGroup = new THREE.Group();
  private readonly obstaclesGroup = new THREE.Group();
  private readonly waypointsGroup = new THREE.Group();
  private readonly riftGroup = new THREE.Group();

  // Dynamic atmospheric lights
  private readonly fog: THREE.FogExp2;
  private readonly bgColor = new THREE.Color('#130f0f');
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly heroTorchLight: THREE.PointLight;
  private readonly pooledLights: THREE.PointLight[] = [];

  // Biome-aware 3D GPU atmospheric particles (golden dust / forest fireflies / spectral wisps / volcanic cinders)
  private ambientMotes: THREE.Points | null = null;
  private ambientMotesMat: THREE.PointsMaterial | null = null;
  private ambientMoteSeeds: Float32Array | null = null;
  private readonly curMoteColor = new THREE.Color('#ffd688');
  private readonly tgtMoteColor = new THREE.Color('#ffd688');

  // Shared obstacle geometries & materials cache
  private readonly sharedGeos: Record<string, THREE.BufferGeometry> = {};
  private readonly sharedMats: Record<string, THREE.Material> = {};

  // Animated environment elements
  private lavaFloorMat: THREE.MeshStandardMaterial | null = null;
  private magmaCascadeMat: THREE.MeshStandardMaterial | null = null;
  private sanctuarySigilMesh: THREE.Mesh | null = null;
  private bossSigils: Array<{ mesh: THREE.Mesh; speed: number; baseOpacity: number }> = [];
  private animatedTorches: AnimatedTorchRef[] = [];
  private readonly landmarkTorches: AnimatedTorchRef[] = [];
  private animatedLavaVents: AnimatedLavaVentRef[] = [];
  private waypointRigs: WaypointRig[] = [];
  private readonly distanceCulledLandmarks: DistanceCulledLandmark[] = [];
  private readonly landmarkGlowLights: LandmarkGlowLight[] = [];

  // Rift dynamic parts
  private riftFloorMat: THREE.MeshStandardMaterial | null = null;
  private riftRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; speed: number }> = [];
  private riftMonolithCrystals: RiftMonolithCrystal[] = [];
  private riftCrystalMat: THREE.MeshStandardMaterial | null = null;
  private riftAccentMat: THREE.MeshStandardMaterial | null = null;
  private riftProgressSegments: THREE.MeshStandardMaterial[] = [];
  private riftFloatingRocks: Array<{
    mesh: THREE.Mesh;
    angle: number;
    radius: number;
    baseY: number;
    orbitSpeed: number;
    bobPhase: number;
  }> = [];

  // Current lerped Rift colors
  private readonly curRiftPrimary = new THREE.Color('#9b5cff');
  private readonly curRiftAccent = new THREE.Color('#e8be66');
  private readonly tgtRiftPrimary = new THREE.Color('#9b5cff');
  private readonly tgtRiftAccent = new THREE.Color('#e8be66');

  // Tracking state to avoid redundant rebuilds & big light jumps
  private obstacleSignature = '';
  private waypointSignature = '';
  private lastHeroX = -9999;
  private lastHeroZ = -9999;
  private initializedAtmosphere = false;

  // Reusable scratch objects for zero-GC per-frame updates
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene, textures: ZoneTextureMap) {
    this.scene = scene;
    this.textures = textures;

    // 1. Setup atmospheric fog, background & core lighting rig
    this.fog = new THREE.FogExp2(BIOME_ATMOSPHERE.sanctuary.fog.getHex(), BIOME_ATMOSPHERE.sanctuary.fogDensity);
    this.scene.fog = this.fog;
    this.bgColor.copy(BIOME_ATMOSPHERE.sanctuary.bg);
    this.scene.background = this.bgColor;

    this.hemiLight = new THREE.HemisphereLight(
      BIOME_ATMOSPHERE.sanctuary.hemiSky.getHex(),
      BIOME_ATMOSPHERE.sanctuary.hemiGround.getHex(),
      BIOME_ATMOSPHERE.sanctuary.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(
      BIOME_ATMOSPHERE.sanctuary.dirColor.getHex(),
      BIOME_ATMOSPHERE.sanctuary.dirIntensity,
    );
    this.dirLight.position.set(18, 34, 14);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 4;
    this.dirLight.shadow.camera.far = 95;
    const shadowBound = 28;
    this.dirLight.shadow.camera.left = -shadowBound;
    this.dirLight.shadow.camera.right = shadowBound;
    this.dirLight.shadow.camera.top = shadowBound;
    this.dirLight.shadow.camera.bottom = -shadowBound;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.038;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Cinematic 3-point back-rim DirectionalLight (no shadow map overhead, carves crisp metallic armor & boss silhouettes!)
    this.rimLight = new THREE.DirectionalLight('#6e9eff', 0.92);
    this.rimLight.position.set(-20, 18, -18);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);

    // Diablo-signature warm hero torch pool with generous reach across dark zones
    this.heroTorchLight = new THREE.PointLight('#ffb058', 11.5, 22, 1.26);
    this.heroTorchLight.position.set(38, 3.4, 37);
    this.scene.add(this.heroTorchLight);

    // 2 Pooled dynamic environmental PointLights (balanced PBR shader cost + torch highlights)
    for (let i = 0; i < 2; i++) {
      const pl = new THREE.PointLight('#ff8a30', 0, 16, 1.42);
      pl.position.set(0, -20, 0);
      this.scene.add(pl);
      this.pooledLights.push(pl);
    }

    // 2. Build shared reusable obstacle & architecture geometries/materials
    this.initSharedAssets();

    // 3. Assemble Overworld & Abyssal Rift hierarchies
    this.overworldGroup.name = 'overworldGroup';
    this.overworldGroup.add(this.obstaclesGroup);
    this.overworldGroup.add(this.waypointsGroup);
    this.scene.add(this.overworldGroup);

    this.riftGroup.name = 'riftGroup';
    this.riftGroup.visible = false;
    this.scene.add(this.riftGroup);

    this.buildOverworldGround();
    this.buildSanctuaryPlaza();
    this.buildRoads();
    this.buildBossArenas();
    this.buildSanctuaryTownArchitecture();
    this.buildDarkwoodGoblinCamps();
    this.buildBonegraveMineCave();
    this.buildLavaCavernCanyon();
    this.buildRiftArena();
    this.buildAmbientMotes();
  }

  private buildAmbientMotes(): void {
    const count = 140;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const rx = (hashString(`mote_x_${i}`) - 0.5) * 32;
      const ry = hashString(`mote_y_${i}`) * 7.2 + 0.35;
      const rz = (hashString(`mote_z_${i}`) - 0.5) * 28;
      positions[i * 3] = rx;
      positions[i * 3 + 1] = ry;
      positions[i * 3 + 2] = rz;
      seeds[i * 4] = rx;
      seeds[i * 4 + 1] = ry;
      seeds[i * 4 + 2] = rz;
      seeds[i * 4 + 3] = hashString(`mote_p_${i}`) * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    // Soft radial glow sprite texture for crisp dust/firefly/cinder motes
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.72)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.PointsMaterial({
      map: tex,
      color: this.curMoteColor,
      size: 0.38,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.ambientMotes = pts;
    this.ambientMotesMat = mat;
    this.ambientMoteSeeds = seeds;
  }

  private initSharedAssets(): void {
    // --- Geometries ---
    // Pillar parts
    this.sharedGeos.pillarPlinth = new THREE.BoxGeometry(1.75, 0.38, 1.75);
    this.sharedGeos.pillarBase = new THREE.CylinderGeometry(0.68, 0.82, 0.42, 8);
    this.sharedGeos.pillarShaft = new THREE.CylinderGeometry(0.52, 0.58, 3.6, 8);
    this.sharedGeos.pillarRing = new THREE.TorusGeometry(0.59, 0.075, 6, 12);
    this.sharedGeos.pillarCapital = new THREE.CylinderGeometry(0.84, 0.54, 0.52, 8);
    this.sharedGeos.pillarAbacus = new THREE.BoxGeometry(1.68, 0.24, 1.68);

    // Tree parts
    this.sharedGeos.treeRoot = new THREE.ConeGeometry(0.28, 1.45, 5);
    this.sharedGeos.treeTrunkLower = new THREE.CylinderGeometry(0.32, 0.52, 2.35, 7);
    this.sharedGeos.treeTrunkUpper = new THREE.CylinderGeometry(0.18, 0.34, 1.85, 6);
    this.sharedGeos.treeBranch = new THREE.CylinderGeometry(0.08, 0.17, 1.45, 5);
    this.sharedGeos.treeCrownA = new THREE.DodecahedronGeometry(1.45, 0);
    this.sharedGeos.treeCrownB = new THREE.IcosahedronGeometry(1.18, 0);

    // Rock parts
    this.sharedGeos.rockMain = new THREE.DodecahedronGeometry(1.0, 0);
    this.sharedGeos.rockSub = new THREE.IcosahedronGeometry(0.65, 0);
    this.sharedGeos.rockShard = new THREE.OctahedronGeometry(0.42, 0);

    // Ruin parts
    this.sharedGeos.ruinSlab = new THREE.BoxGeometry(1.9, 0.28, 1.25);
    this.sharedGeos.ruinGravestone = new THREE.BoxGeometry(0.95, 2.15, 0.32);
    this.sharedGeos.ruinCrossBar = new THREE.BoxGeometry(0.68, 0.14, 0.36);
    this.sharedGeos.ruinCrossVert = new THREE.BoxGeometry(0.14, 1.05, 0.36);
    this.sharedGeos.ruinPier = new THREE.BoxGeometry(0.55, 2.75, 0.55);
    this.sharedGeos.ruinLintel = new THREE.BoxGeometry(2.35, 0.44, 0.64);
    this.sharedGeos.ruinObelisk = new THREE.CylinderGeometry(0.18, 0.52, 3.2, 4);
    this.sharedGeos.ruinObeliskTip = new THREE.ConeGeometry(0.26, 0.58, 4);

    // Torch brazier parts
    this.sharedGeos.torchFoot = new THREE.CylinderGeometry(0.34, 0.48, 0.28, 8);
    this.sharedGeos.torchStem = new THREE.CylinderGeometry(0.11, 0.18, 1.68, 6);
    this.sharedGeos.torchCollar = new THREE.TorusGeometry(0.2, 0.055, 6, 10);
    this.sharedGeos.torchBowl = new THREE.CylinderGeometry(0.46, 0.22, 0.42, 8);
    this.sharedGeos.torchCoals = new THREE.SphereGeometry(0.34, 8, 6);
    this.sharedGeos.flameOuter = createVolumetricFlameGeo(0.78, 1.12);
    this.sharedGeos.flameInner = createVolumetricFlameGeo(0.46, 0.74);

    // Lava vent parts
    this.sharedGeos.ventMound = new THREE.CylinderGeometry(0.74, 1.32, 0.58, 9);
    this.sharedGeos.ventRim = new THREE.TorusGeometry(0.76, 0.14, 6, 12);
    this.sharedGeos.ventPool = new THREE.CircleGeometry(0.72, 12);

    // --- Shared Materials (Real Poly Haven CC0 Photogrammetry PBR Masonry & Timber) ---
    const photoStoneWall = loadPolyHavenPbrSet('stone_wall', 2, 2);
    const photoWoodPlanks = loadPolyHavenPbrSet('wood_planks', 2, 2);
    const photoLavaRock = loadPolyHavenPbrSet('lavacavern', 2, 2);
    const photoDarkwoodGround = loadPolyHavenPbrSet('darkwood', 2, 2);
    const photoBoneRockEarly = loadPolyHavenPbrSet('bonegrave', 2, 2);

    this.sharedMats.stoneSanctuary = new THREE.MeshStandardMaterial({
      color: '#9c9488',
      map: photoStoneWall.map,
      normalMap: photoStoneWall.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughnessMap: photoStoneWall.roughnessMap,
      roughness: 0.88,
      metalness: 0.14,
      envMapIntensity: 1.05,
    });

    this.sharedMats.stoneBonegrave = new THREE.MeshStandardMaterial({
      color: '#7e869c',
      map: photoStoneWall.map,
      normalMap: photoStoneWall.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: photoStoneWall.roughnessMap,
      roughness: 0.84,
      metalness: 0.18,
      envMapIntensity: 1.05,
    });

    this.sharedMats.stoneObsidian = new THREE.MeshStandardMaterial({
      color: '#5a433f',
      map: photoLavaRock.map,
      normalMap: photoLavaRock.normalMap,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: photoLavaRock.roughnessMap,
      roughness: 0.62,
      metalness: 0.30,
      emissive: new THREE.Color('#4f1506'),
      emissiveIntensity: 0.28,
      envMapIntensity: 1.12,
    });

    this.sharedMats.stoneMossRock = new THREE.MeshStandardMaterial({
      color: '#6e7664',
      map: photoDarkwoodGround.map,
      normalMap: photoDarkwoodGround.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: photoDarkwoodGround.roughnessMap,
      roughness: 0.90,
      metalness: 0.08,
      envMapIntensity: 0.95,
    });

    this.sharedMats.stoneCryptRock = new THREE.MeshStandardMaterial({
      color: '#697086',
      map: photoBoneRockEarly.map,
      normalMap: photoBoneRockEarly.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: photoBoneRockEarly.roughnessMap,
      roughness: 0.84,
      metalness: 0.16,
      envMapIntensity: 1.0,
    });

    const surf = getSharedSurfaceMaps();

    this.sharedMats.brassTrim = new THREE.MeshStandardMaterial({
      color: '#d4a64e',
      bumpMap: surf.metal,
      bumpScale: 0.025,
      roughness: 0.30,
      metalness: 0.88,
      envMapIntensity: 1.4,
      emissive: new THREE.Color('#3a2708'),
      emissiveIntensity: 0.20,
    });

    this.sharedMats.forgedIron = new THREE.MeshStandardMaterial({
      color: '#464e5c',
      bumpMap: surf.metal,
      bumpScale: 0.028,
      roughness: 0.36,
      metalness: 0.86,
      envMapIntensity: 1.35,
    });

    this.sharedMats.emberRing = new THREE.MeshStandardMaterial({
      color: '#ff6420',
      roughness: 0.4,
      metalness: 0.2,
      emissive: new THREE.Color('#ff4e12'),
      emissiveIntensity: 1.65,
    });

    this.sharedMats.barkDark = new THREE.MeshStandardMaterial({
      color: '#584434',
      map: photoWoodPlanks.map,
      normalMap: photoWoodPlanks.normalMap,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughnessMap: photoWoodPlanks.roughnessMap,
      roughness: 0.94,
      metalness: 0.04,
      envMapIntensity: 0.85,
    });

    this.sharedMats.foliageDeep = new THREE.MeshStandardMaterial({
      color: '#1b3526',
      bumpMap: this.textures.darkwood.bumpMap,
      bumpScale: 0.14,
      roughness: 0.88,
      metalness: 0.04,
    });

    this.sharedMats.foliageTeal = new THREE.MeshStandardMaterial({
      color: '#162d28',
      bumpMap: this.textures.darkwood.bumpMap,
      bumpScale: 0.14,
      roughness: 0.86,
      metalness: 0.05,
    });

    this.sharedMats.foliageMoss = new THREE.MeshStandardMaterial({
      color: '#263e22',
      bumpMap: this.textures.darkwood.bumpMap,
      bumpScale: 0.14,
      roughness: 0.90,
      metalness: 0.04,
    });

    this.sharedMats.runeStoneGlow = new THREE.MeshStandardMaterial({
      color: '#88a8ff',
      roughness: 0.35,
      metalness: 0.3,
      emissive: new THREE.Color('#5a7dff'),
      emissiveIntensity: 1.1,
    });

    this.sharedMats.coalsHot = new THREE.MeshStandardMaterial({
      color: '#6e1c0a',
      roughness: 0.7,
      metalness: 0.1,
      emissive: new THREE.Color('#ff480a'),
      emissiveIntensity: 1.8,
    });

    this.sharedMats.coalsNecro = new THREE.MeshStandardMaterial({
      color: '#242e5c',
      roughness: 0.6,
      metalness: 0.15,
      emissive: new THREE.Color('#5c7eff'),
      emissiveIntensity: 1.7,
    });

    const texFlameOuterWarm = createVolumetricFlameTexture(false, false);
    const texFlameInnerWarm = createVolumetricFlameTexture(false, true);
    const texFlameOuterNecro = createVolumetricFlameTexture(true, false);
    const texFlameInnerNecro = createVolumetricFlameTexture(true, true);

    this.sharedMats.flameOuterWarm = new THREE.MeshBasicMaterial({
      map: texFlameOuterWarm,
      color: '#ff9642',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sharedMats.flameInnerWarm = new THREE.MeshBasicMaterial({
      map: texFlameInnerWarm,
      color: '#fff4c4',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sharedMats.flameOuterNecro = new THREE.MeshBasicMaterial({
      map: texFlameOuterNecro,
      color: '#789eff',
      transparent: true,
      opacity: 0.90,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sharedMats.flameInnerNecro = new THREE.MeshBasicMaterial({
      map: texFlameInnerNecro,
      color: '#e0f0ff',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.sharedMats.lavaPool = new THREE.MeshStandardMaterial({
      color: '#ff9628',
      roughness: 0.28,
      metalness: 0.08,
      emissive: new THREE.Color('#ff540c'),
      emissiveIntensity: 2.35,
    });

    // --- MU / Legend Architectural Landmark Shared Materials (Poly Haven Photogrammetry PBR) ---
    this.sharedMats.townPlaster = new THREE.MeshStandardMaterial({
      color: '#a89a86',
      map: photoStoneWall.map,
      normalMap: photoStoneWall.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: photoStoneWall.roughnessMap,
      roughness: 0.90,
      metalness: 0.04,
    });

    this.sharedMats.timberDark = new THREE.MeshStandardMaterial({
      color: '#634a38',
      map: photoWoodPlanks.map,
      normalMap: photoWoodPlanks.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: photoWoodPlanks.roughnessMap,
      roughness: 0.90,
      metalness: 0.06,
      envMapIntensity: 0.85,
    });

    this.sharedMats.roofSlate = new THREE.MeshStandardMaterial({
      color: '#3c4558',
      map: photoStoneWall.map,
      normalMap: photoStoneWall.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: photoStoneWall.roughnessMap,
      roughness: 0.72,
      metalness: 0.22,
    });

    this.sharedMats.roofSapphire = new THREE.MeshStandardMaterial({
      color: '#294c82',
      map: photoStoneWall.map,
      normalMap: photoStoneWall.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: photoStoneWall.roughnessMap,
      roughness: 0.56,
      metalness: 0.28,
    });

    this.sharedMats.bannerCrimson = new THREE.MeshStandardMaterial({
      color: '#821c22',
      bumpMap: surf.cloth,
      bumpScale: 0.05,
      roughness: 0.84,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });

    this.sharedMats.windowWarmGlow = new THREE.MeshStandardMaterial({
      color: '#ffd98a',
      roughness: 0.25,
      metalness: 0.1,
      emissive: new THREE.Color('#ff9628'),
      emissiveIntensity: 1.85,
    });

    this.sharedMats.windowCyanGlow = new THREE.MeshStandardMaterial({
      color: '#aef4ff',
      roughness: 0.2,
      metalness: 0.15,
      emissive: new THREE.Color('#38d9ff'),
      emissiveIntensity: 1.75,
    });

    this.sharedMats.goblinLeather = new THREE.MeshStandardMaterial({
      color: '#523824',
      bumpMap: surf.cloth,
      bumpScale: 0.08,
      roughness: 0.90,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });

    const photoBoneRock = loadPolyHavenPbrSet('bonegrave', 2, 2);
    this.sharedMats.caveCliff = new THREE.MeshStandardMaterial({
      color: '#666e85',
      map: photoBoneRock.map,
      normalMap: photoBoneRock.normalMap,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughnessMap: photoBoneRock.roughnessMap,
      roughness: 0.86,
      metalness: 0.16,
      envMapIntensity: 1.0,
    });

    this.sharedMats.crystalAmethyst = new THREE.MeshStandardMaterial({
      color: '#1b0936',
      roughness: 0.08,
      metalness: 0.54,
      envMapIntensity: 1.55,
      emissive: new THREE.Color('#3d1486'),
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 0.80,
      flatShading: true,
    });

    this.sharedMats.crystalCyan = new THREE.MeshStandardMaterial({
      color: '#092438',
      roughness: 0.08,
      metalness: 0.54,
      envMapIntensity: 1.55,
      emissive: new THREE.Color('#0c5e8e'),
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.80,
      flatShading: true,
    });

    this.sharedMats.mineLanternGlow = new THREE.MeshStandardMaterial({
      color: '#ffaa48',
      roughness: 0.25,
      metalness: 0.08,
      emissive: new THREE.Color('#d96618'),
      emissiveIntensity: 0.72,
    });

    this.magmaCascadeMat = new THREE.MeshStandardMaterial({
      color: '#ff9a2e',
      roughness: 0.24,
      metalness: 0.08,
      emissive: new THREE.Color('#ff4e12'),
      emissiveIntensity: 2.3,
    });

    // Shared landmark geometries (true faceted hexagonal quartz crystal prism + sharpened palisade)
    this.sharedGeos.crystalSpire = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, -1.1),
        new THREE.Vector2(0.36, -1.0),
        new THREE.Vector2(0.32, 0.42),
        new THREE.Vector2(0.02, 1.15),
      ],
      6,
    );
    this.sharedGeos.palisadeStake = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, -1.18),
        new THREE.Vector2(0.19, -1.15),
        new THREE.Vector2(0.15, 0.72),
        new THREE.Vector2(0.01, 1.22),
      ],
      6,
    );
    this.sharedGeos.merlon = new THREE.BoxGeometry(0.92, 0.72, 1.38);
    this.sharedGeos.cliffCrag = new THREE.DodecahedronGeometry(2.4, 0);
    this.sharedGeos.volcanicSpire = new THREE.ConeGeometry(1.65, 6.2, 6);
  }

  private buildOverworldGround(): void {
    // Deep void foundation skirt below world edges so camera never shows empty holes
    const skirtGeo = new THREE.PlaneGeometry(WORLD_WIDTH * WORLD_SCALE + 140, WORLD_HEIGHT * WORLD_SCALE + 140);
    const skirtMat = new THREE.MeshStandardMaterial({
      color: '#0b0a0d',
      roughness: 0.98,
      metalness: 0.02,
    });
    const skirt = new THREE.Mesh(skirtGeo, skirtMat);
    skirt.rotation.x = -Math.PI * 0.5;
    skirt.position.set(WORLD_WIDTH * WORLD_SCALE * 0.5, -0.18, WORLD_HEIGHT * WORLD_SCALE * 0.5);
    this.overworldGroup.add(skirt);

    // Slight Y stagger prevents any Z-fighting in the [1500..2100, 1500..2000] overlap
    // and keeps Darkwood above Bonegrave exactly matching getZoneAt()!
    const zoneElevation: Record<ZoneId, number> = {
      sanctuary: 0.008,
      darkwood: 0.005,
      bonegrave: 0.002,
      lavacavern: 0.0,
    };

    const zoneMaterialTuning: Record<
      ZoneId,
      {
        color: string;
        tileMeters: number;
        normalScale: number;
        metalness: number;
        roughness: number;
        emissiveHex?: number;
        emissiveInt?: number;
      }
    > = {
      sanctuary: {
        color: '#8f877b',
        tileMeters: 5.4,
        normalScale: 1.45,
        metalness: 0.12,
        roughness: 0.90,
      },
      darkwood: {
        color: '#6b7260',
        tileMeters: 6.2,
        normalScale: 1.55,
        metalness: 0.04,
        roughness: 0.96,
      },
      bonegrave: {
        color: '#788096',
        tileMeters: 6.4,
        normalScale: 1.5,
        metalness: 0.16,
        roughness: 0.88,
        emissiveHex: 0x4666cc,
        emissiveInt: 0.22,
      },
      lavacavern: {
        color: '#664a42',
        tileMeters: 6.4,
        normalScale: 1.65,
        metalness: 0.22,
        roughness: 0.86,
        emissiveHex: 0xff5a14,
        emissiveInt: 1.35,
      },
    };

    for (const zoneId of ZONE_ORDER) {
      const cfg = ZONES[zoneId];
      const wM = cfg.bounds.w * WORLD_SCALE;
      const hM = cfg.bounds.h * WORLD_SCALE;
      const cxM = (cfg.bounds.x + cfg.bounds.w * 0.5) * WORLD_SCALE;
      const czM = (cfg.bounds.y + cfg.bounds.h * 0.5) * WORLD_SCALE;

      const tune = zoneMaterialTuning[zoneId];
      const repX = Math.max(4, Math.round(wM / tune.tileMeters));
      const repY = Math.max(4, Math.round(hM / tune.tileMeters));
      const src = this.textures[zoneId];
      const photo = loadPolyHavenPbrSet(zoneId, repX, repY);

      const mat = new THREE.MeshStandardMaterial({
        color: tune.color,
        map: photo.map,
        normalMap: photo.normalMap,
        normalScale: new THREE.Vector2(tune.normalScale, tune.normalScale),
        roughnessMap: photo.roughnessMap,
        roughness: tune.roughness,
        metalness: tune.metalness,
        envMapIntensity: 0.92,
      });

      if (src.emissiveMap && tune.emissiveHex !== undefined) {
        mat.emissiveMap = cloneWithRepeat(src.emissiveMap, repX, repY);
        mat.emissive = new THREE.Color(tune.emissiveHex);
        mat.emissiveIntensity = tune.emissiveInt ?? 1.0;
      }

      if (zoneId === 'lavacavern') {
        this.lavaFloorMat = mat;
      }

      const geo = new THREE.PlaneGeometry(wM, hM);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.position.set(cxM, zoneElevation[zoneId], czM);
      mesh.receiveShadow = true;
      this.overworldGroup.add(mesh);
    }

    // World perimeter dark stone border walls framing the 220m x 220m open world
    const worldM = WORLD_WIDTH * WORLD_SCALE;
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#1b1a1f',
      roughness: 0.9,
      metalness: 0.15,
    });
    const wallSpecs: Array<[number, number, number, number]> = [
      [worldM * 0.5, -1.2, worldM + 4, 2.4],
      [worldM * 0.5, worldM + 1.2, worldM + 4, 2.4],
      [-1.2, worldM * 0.5, 2.4, worldM + 4],
      [worldM + 1.2, worldM * 0.5, 2.4, worldM + 4],
    ];
    for (const [wx, wz, ww, wd] of wallSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 2.8, wd), wallMat);
      m.position.set(wx, 1.2, wz);
      this.overworldGroup.add(m);
    }
  }

  private buildSanctuaryPlaza(): void {
    const px = 760 * WORLD_SCALE; // 38m
    const pz = 740 * WORLD_SCALE; // 37m
    const plaza = new THREE.Group();
    plaza.position.set(px, 0, pz);

    const plazaPhoto = loadPolyHavenPbrSet('sanctuary', 4, 4);
    const daisStoneMat = new THREE.MeshStandardMaterial({
      color: '#9b9182',
      map: plazaPhoto.map,
      normalMap: plazaPhoto.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: plazaPhoto.roughnessMap,
      roughness: 0.82,
      metalness: 0.16,
      envMapIntensity: 1.0,
    });

    // Tier 1: Outer grand octagonal carved basalt dais
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(14.8, 15.6, 0.11, 8), daisStoneMat);
    tier1.position.y = 0.055;
    tier1.rotation.y = Math.PI / 8;
    tier1.receiveShadow = true;
    plaza.add(tier1);

    // Tier 1 gilded brass trim ring
    const trim1 = new THREE.Mesh(
      new THREE.TorusGeometry(14.85, 0.09, 6, 8),
      this.sharedMats.brassTrim,
    );
    trim1.rotation.x = Math.PI * 0.5;
    trim1.rotation.z = Math.PI / 8;
    trim1.position.y = 0.11;
    plaza.add(trim1);

    // Tier 2: Inner raised octagonal sanctuary court
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(10.2, 10.8, 0.11, 8), daisStoneMat);
    tier2.position.y = 0.125;
    tier2.rotation.y = Math.PI / 8;
    tier2.receiveShadow = true;
    plaza.add(tier2);

    const trim2 = new THREE.Mesh(
      new THREE.TorusGeometry(10.25, 0.08, 6, 8),
      this.sharedMats.brassTrim,
    );
    trim2.rotation.x = Math.PI * 0.5;
    trim2.rotation.z = Math.PI / 8;
    trim2.position.y = 0.18;
    plaza.add(trim2);

    // Engraved glowing holy golden sigil circle in the plaza center
    const holyTex = createSigilTexture('#f5c962', '#ffe9a8', 16, 'holy');
    const sigilMat = new THREE.MeshBasicMaterial({
      map: holyTex,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sigilMesh = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 17.5), sigilMat);
    sigilMesh.rotation.x = -Math.PI * 0.5;
    sigilMesh.position.y = 0.195;
    plaza.add(sigilMesh);
    this.sanctuarySigilMesh = sigilMesh;

    // 8 Golden safe-zone ward bollards around the Sanctuary perimeter (clear of roads & NPCs)
    const wardCrystalMat = new THREE.MeshStandardMaterial({
      color: '#ffe49e',
      roughness: 0.2,
      metalness: 0.35,
      emissive: new THREE.Color('#ffbe42'),
      emissiveIntensity: 1.55,
    });
    const wardBaseGeo = new THREE.CylinderGeometry(0.32, 0.44, 1.35, 6);
    const wardCapGeo = new THREE.OctahedronGeometry(0.28, 0);
    const wardAngles = [
      Math.PI * 0.18,
      Math.PI * 0.34,
      Math.PI * 0.68,
      Math.PI * 0.84,
      Math.PI * 1.16,
      Math.PI * 1.34,
      Math.PI * 1.66,
      Math.PI * 1.84,
    ];
    const wardDist = 15.8;
    for (const a of wardAngles) {
      const wg = new THREE.Group();
      wg.position.set(Math.cos(a) * wardDist, 0, Math.sin(a) * wardDist);

      const post = new THREE.Mesh(wardBaseGeo, this.sharedMats.stoneSanctuary);
      post.position.y = 0.68;
      post.castShadow = true;
      post.receiveShadow = true;
      wg.add(post);

      const ring = new THREE.Mesh(this.sharedGeos.torchCollar, this.sharedMats.brassTrim);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 1.32;
      ring.scale.setScalar(1.65);
      wg.add(ring);

      const crystal = new THREE.Mesh(wardCapGeo, wardCrystalMat);
      crystal.position.y = 1.68;
      crystal.scale.set(0.85, 1.45, 0.85);
      wg.add(crystal);

      plaza.add(wg);
    }

    // 4 Towering 8-Head Photoreal Carved Granite Hero Statues guarding Sanctuary Plaza (V8 AAA)
    const statueStonePbr = loadPolyHavenPbrSet('stone_wall', 2, 2);
    const plinthBaseGeo = new THREE.CylinderGeometry(1.18, 1.38, 0.42, 8);
    const plinthTopGeo = new THREE.CylinderGeometry(0.96, 1.12, 0.46, 8);
    const plinthTrimGeo = new THREE.TorusGeometry(1.04, 0.045, 6, 8);

    const plazaStatues: Array<{ key: 'statue_paladin' | 'hero_mage'; idleClip: string; x: number; z: number; yaw: number }> = [
      { key: 'statue_paladin', idleClip: 'great_sword_idle', x: -11.4, z: -10.8, yaw: 0.65 },
      { key: 'statue_paladin', idleClip: 'breathing_idle', x: 11.4, z: -10.8, yaw: -0.65 },
      { key: 'statue_paladin', idleClip: 'great_sword_idle', x: -11.8, z: 9.8, yaw: 2.35 },
      { key: 'statue_paladin', idleClip: 'breathing_idle', x: 11.8, z: 9.8, yaw: -2.35 },
    ];
    for (const st of plazaStatues) {
      const sg = new THREE.Group();
      sg.position.set(st.x, 0.12, st.z);
      sg.rotation.y = st.yaw;

      const pBase = new THREE.Mesh(plinthBaseGeo, this.sharedMats.stoneSanctuary);
      pBase.position.y = 0.21;
      pBase.castShadow = true;
      pBase.receiveShadow = true;
      sg.add(pBase);

      const pTop = new THREE.Mesh(plinthTopGeo, this.sharedMats.stoneSanctuary);
      pTop.position.y = 0.65;
      pTop.castShadow = true;
      pTop.receiveShadow = true;
      sg.add(pTop);

      const pTrim = new THREE.Mesh(plinthTrimGeo, this.sharedMats.brassTrim);
      pTrim.rotation.x = Math.PI * 0.5;
      pTrim.position.y = 0.88;
      sg.add(pTrim);

      const statueHolder = new THREE.Group();
      statueHolder.position.y = 0.88;
      mountGltfIntoGroup(st.key, statueHolder, {
        targetHeight: 3.45,
        preferredIdleClip: st.idleClip,
        replaceAlbedoMap: statueStonePbr.map,
        overrideNormalMap: statueStonePbr.normalMap,
        overrideRoughnessMap: statueStonePbr.roughnessMap,
        albedoScale: 0.78,
        tintColor: 0x9b9588,
        tintStrength: 0.42,
        roughnessFloor: 0.78,
        envMapIntensity: 1.08,
        freezePose: true,
        cloneMaterials: true,
      });
      sg.add(statueHolder);
      plaza.add(sg);
    }

    this.overworldGroup.add(plaza);

    // Grand Gothic Stone Archways crowning Sanctuary's East Gate (Darkwood) & South Gate (Bonegrave)
    this.buildSanctuaryGateArch(1440 * WORLD_SCALE, 750 * WORLD_SCALE, 19.0, true);
    this.buildSanctuaryGateArch(790 * WORLD_SCALE, 1440 * WORLD_SCALE, 19.0, false);
  }

  private buildSanctuaryGateArch(cx: number, cz: number, span: number, alignAlongZ: boolean): void {
    const arch = new THREE.Group();
    arch.position.set(cx, 0, cz);
    if (alignAlongZ) {
      arch.rotation.y = Math.PI * 0.5;
    }

    // Overhead carved Gothic stone beam connecting the exact gate pillars at y = 4.9m
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(span + 2.2, 0.95, 1.55),
      this.sharedMats.stoneSanctuary,
    );
    lintel.position.y = 5.1;
    lintel.castShadow = true;
    lintel.receiveShadow = true;
    arch.add(lintel);

    // Upper stepped battlement crest
    const crest = new THREE.Mesh(
      new THREE.BoxGeometry(span * 0.55, 0.68, 1.15),
      this.sharedMats.stoneSanctuary,
    );
    crest.position.y = 5.88;
    crest.castShadow = true;
    arch.add(crest);

    // Sculpted corbel brackets seating the arch cleanly atop both gate pillars
    const corbelGeo = new THREE.BoxGeometry(1.7, 1.3, 1.7);
    for (const side of [-span * 0.5, span * 0.5]) {
      const corbel = new THREE.Mesh(corbelGeo, this.sharedMats.stoneSanctuary);
      corbel.position.set(side, 4.35, 0);
      corbel.castShadow = true;
      arch.add(corbel);
    }

    // Twin hanging sanctuary gate lanterns flanking the roadway
    const lanternGeo = new THREE.OctahedronGeometry(0.32, 0);
    const lanternMat = new THREE.MeshStandardMaterial({
      color: '#ffe299',
      emissive: new THREE.Color('#ffaa38'),
      emissiveIntensity: 1.85,
      roughness: 0.25,
    });
    for (const lx of [-span * 0.24, span * 0.24]) {
      const chain = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.75, 5),
        this.sharedMats.forgedIron,
      );
      chain.position.set(lx, 4.3, 0);
      arch.add(chain);

      const lantern = new THREE.Mesh(lanternGeo, lanternMat);
      lantern.position.set(lx, 3.85, 0);
      lantern.scale.set(0.85, 1.35, 0.85);
      arch.add(lantern);
    }

    // Gilded keystone emblem at center of gate
    const keystone = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.65, 0),
      this.sharedMats.brassTrim,
    );
    keystone.position.set(0, 5.2, 0);
    keystone.scale.set(1.1, 1.3, 1.35);
    arch.add(keystone);

    this.overworldGroup.add(arch);
  }

  private buildRoads(): void {
    const baseRoadTex = createRoadTexture();
    const roadY = 0.032;

    for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
      const [ax, ay, bx, by, widthLogic] = ROAD_SEGMENTS[i];
      const x1 = ax * WORLD_SCALE;
      const z1 = ay * WORLD_SCALE;
      const x2 = bx * WORLD_SCALE;
      const z2 = by * WORLD_SCALE;

      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const widthM = widthLogic * WORLD_SCALE * 0.95;

      const segTex = cloneWithRepeat(baseRoadTex, 1, Math.max(1, len / 6.2));
      const mat = new THREE.MeshStandardMaterial({
        map: segTex,
        roughness: 0.94,
        metalness: 0.04,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1 - i * 0.05,
        polygonOffsetUnits: -1,
      });

      const geo = new THREE.PlaneGeometry(widthM, len + widthM * 0.35);
      geo.rotateX(-Math.PI * 0.5);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.y = Math.atan2(dx, dz);
      mesh.position.set((x1 + x2) * 0.5, roadY + i * 0.0005, (z1 + z2) * 0.5);
      mesh.receiveShadow = true;
      this.overworldGroup.add(mesh);
    }
  }

  private buildBossArenas(): void {
    const arenas: Array<{
      x: number;
      y: number;
      radius: number;
      style: 'druidic' | 'necrotic' | 'infernal';
      primary: string;
      secondary: string;
      stoneMat: THREE.Material;
      trimMat: THREE.Material;
      pillarCount: number;
    }> = [
      {
        x: 3720,
        y: 620,
        radius: 12.2,
        style: 'druidic',
        primary: '#4eff8a',
        secondary: '#b8ffcf',
        stoneMat: this.sharedMats.stoneMossRock,
        trimMat: this.sharedMats.barkDark,
        pillarCount: 8,
      },
      {
        x: 640,
        y: 3860,
        radius: 13.0,
        style: 'necrotic',
        primary: '#7c70ff',
        secondary: '#c8d4ff',
        stoneMat: this.sharedMats.stoneBonegrave,
        trimMat: this.sharedMats.forgedIron,
        pillarCount: 8,
      },
      {
        x: 3840,
        y: 3860,
        radius: 14.0,
        style: 'infernal',
        primary: '#ff521c',
        secondary: '#ffd25c',
        stoneMat: this.sharedMats.stoneObsidian,
        trimMat: this.sharedMats.emberRing,
        pillarCount: 10,
      },
    ];

    for (const arena of arenas) {
      const grp = new THREE.Group();
      grp.position.set(arena.x * WORLD_SCALE, 0, arena.y * WORLD_SCALE);

      // Stepped carved stone ritual dais
      const dais = new THREE.Mesh(
        new THREE.CylinderGeometry(arena.radius, arena.radius + 0.85, 0.14, 16),
        arena.stoneMat,
      );
      dais.position.y = 0.07;
      dais.receiveShadow = true;
      grp.add(dais);

      const trim = new THREE.Mesh(
        new THREE.TorusGeometry(arena.radius + 0.05, 0.12, 6, 24),
        arena.trimMat,
      );
      trim.rotation.x = Math.PI * 0.5;
      trim.position.y = 0.14;
      grp.add(trim);

      // Glowing ritual circle on arena floor
      const tex = createSigilTexture(arena.primary, arena.secondary, 12, arena.style);
      const sigilMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sigil = new THREE.Mesh(
        new THREE.PlaneGeometry(arena.radius * 1.82, arena.radius * 1.82),
        sigilMat,
      );
      sigil.rotation.x = -Math.PI * 0.5;
      sigil.position.y = 0.16;
      grp.add(sigil);

      this.bossSigils.push({
        mesh: sigil,
        speed: arena.style === 'infernal' ? -0.18 : 0.14,
        baseOpacity: 0.62,
      });

      // V7 AAA High-Poly Gothic Shackle Pillars & Alternating Roaring Cast-Iron Braziers
      const isNecroArena = arena.style === 'necrotic';
      for (let i = 0; i < arena.pillarCount; i++) {
        const a = (i / arena.pillarCount) * Math.PI * 2;
        const px = Math.cos(a) * (arena.radius + 0.65);
        const pz = Math.sin(a) * (arena.radius + 0.65);
        const monolith = new THREE.Group();
        monolith.position.set(px, 0, pz);
        monolith.rotation.y = -a + Math.PI * 0.5;

        const isTallBrazier = i % 2 === 0;
        if (isTallBrazier) {
          mountGltfIntoGroup('env_brazier', monolith, {
            targetHeight: 2.25,
            albedoScale: 0.88,
            envMapIntensity: 1.18,
            cloneMaterials: false,
          });

          const bowlY = 1.98;
          const coals = new THREE.Mesh(
            this.sharedGeos.torchCoals,
            isNecroArena ? this.sharedMats.coalsNecro : this.sharedMats.coalsHot,
          );
          coals.position.y = bowlY + 0.12;
          coals.scale.set(1.45, 0.55, 1.45);
          monolith.add(coals);

          const outerFlame = new THREE.Mesh(
            this.sharedGeos.flameOuter,
            isNecroArena ? this.sharedMats.flameOuterNecro : this.sharedMats.flameOuterWarm,
          );
          outerFlame.position.y = bowlY + 0.72;
          outerFlame.scale.set(1.45, 1.55, 1.45);
          monolith.add(outerFlame);

          const innerFlame = new THREE.Mesh(
            this.sharedGeos.flameInner,
            isNecroArena ? this.sharedMats.flameInnerNecro : this.sharedMats.flameInnerWarm,
          );
          innerFlame.position.y = bowlY + 0.58;
          innerFlame.scale.set(1.3, 1.38, 1.3);
          monolith.add(innerFlame);

          this.landmarkTorches.push({
            x: arena.x * WORLD_SCALE + px,
            z: arena.y * WORLD_SCALE + pz,
            outerFlame,
            innerFlame,
            phase: i * 1.15,
            isNecro: isNecroArena,
            baseScale: 1.4,
          });
        } else {
          mountGltfIntoGroup('env_pillar', monolith, {
            targetHeight: 4.85,
            albedoScale: 0.86,
            tintColor: isNecroArena ? 0x5c688a : arena.style === 'infernal' ? 0x6b3a30 : 0x586854,
            tintStrength: 0.22,
            envMapIntensity: 1.12,
            cloneMaterials: false,
          });
        }
        grp.add(monolith);
      }

      this.overworldGroup.add(grp);
    }
  }

  private registerLandmark(obj: THREE.Object3D, wx: number, wz: number, cullRadius = 58): void {
    this.overworldGroup.add(obj);
    this.distanceCulledLandmarks.push({
      obj,
      x: wx,
      z: wz,
      cullRadiusSq: cullRadius * cullRadius,
    });
  }

  // ============================================================================
  // MU / LEGEND ZONE 1: 勇者庇护城 — Walled Medieval Town, Towers & 3 Buildings
  // ============================================================================
  private buildSanctuaryTownArchitecture(): void {
    // 1. Perimeter Castle Curtain Walls with Battlement Crenellations (x=220..1280, y=220..1280)
    // Wide open East Gate (y=560..940 at x=1280) and South Gate (x=600..980 at y=1280)
    const wallSegments: Array<{
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      height: number;
    }> = [
      // North castle wall (split into 2 culled spans)
      { x1: 220, y1: 220, x2: 750, y2: 220, height: 3.4 },
      { x1: 750, y1: 220, x2: 1280, y2: 220, height: 3.4 },
      // West castle wall (split into 2 culled spans)
      { x1: 220, y1: 220, x2: 220, y2: 750, height: 3.2 },
      { x1: 220, y1: 750, x2: 220, y2: 1280, height: 3.0 },
      // East castle wall flanking wide East Gate (y=560..940)
      { x1: 1280, y1: 220, x2: 1280, y2: 560, height: 3.2 },
      { x1: 1280, y1: 940, x2: 1280, y2: 1280, height: 3.0 },
      // South castle wall flanking wide South Gate (x=600..980) — lower foreground height for clean camera sightlines
      { x1: 220, y1: 1280, x2: 600, y2: 1280, height: 2.5 },
      { x1: 980, y1: 1280, x2: 1280, y2: 1280, height: 2.5 },
    ];

    for (const seg of wallSegments) {
      const mx = ((seg.x1 + seg.x2) * 0.5) * WORLD_SCALE;
      const mz = ((seg.y1 + seg.y2) * 0.5) * WORLD_SCALE;
      const dx = (seg.x2 - seg.x1) * WORLD_SCALE;
      const dz = (seg.y2 - seg.y1) * WORLD_SCALE;
      const len = Math.hypot(dx, dz);

      const wallGrp = new THREE.Group();
      wallGrp.position.set(mx, 0, mz);
      wallGrp.rotation.y = Math.atan2(dx, dz) - Math.PI * 0.5;

      // Stepped stone plinth
      const plinth = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.55, 1.85),
        this.sharedMats.stoneSanctuary,
      );
      plinth.position.y = 0.275;
      plinth.receiveShadow = true;
      wallGrp.add(plinth);

      // Curtain masonry wall body
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(len, seg.height, 1.35),
        this.sharedMats.stoneSanctuary,
      );
      body.position.y = seg.height * 0.5 + 0.25;
      body.castShadow = true;
      body.receiveShadow = true;
      wallGrp.add(body);

      // Projecting parapet walkway cornice
      const parapet = new THREE.Mesh(
        new THREE.BoxGeometry(len + 0.1, 0.34, 1.65),
        this.sharedMats.stoneSanctuary,
      );
      parapet.position.y = seg.height + 0.35;
      parapet.castShadow = true;
      wallGrp.add(parapet);

      // Rhythmic crenellated merlons along top
      const merlonCount = Math.max(3, Math.floor(len / 2.2));
      for (let i = 0; i < merlonCount; i++) {
        const u = (i + 0.5) / merlonCount - 0.5;
        const merlon = new THREE.Mesh(this.sharedGeos.merlon, this.sharedMats.stoneSanctuary);
        merlon.position.set(u * (len - 1.2), seg.height + 0.86, 0);
        merlon.castShadow = true;
        wallGrp.add(merlon);
      }

      this.registerLandmark(wallGrp, mx, mz, 64);
    }

    // 2. Four Corner Gothic Watchtowers with Braziers & Crimson Banners
    const cornerTowers: Array<[number, number, number]> = [
      [220, 220, 0.8],
      [1280, 220, -0.8],
      [220, 1280, 2.35],
      [1280, 1280, -2.35],
    ];
    for (let i = 0; i < cornerTowers.length; i++) {
      const [tx, ty, bannerYaw] = cornerTowers[i];
      const wx = tx * WORLD_SCALE;
      const wz = ty * WORLD_SCALE;
      const tower = this.createGothicWatchtower(wx, wz, 6.2, bannerYaw, i * 2.1, true);
      this.registerLandmark(tower, wx, wz, 64);
    }

    // 3. Grand Double-Towered Stone Gatehouses at East Gate (x=1280, y=750) & South Gate (x=790, y=1280)
    this.buildTownGatehouse(1280, 750, 19.0, true);
    this.buildTownGatehouse(790, 1280, 19.0, false);

    // 4. Five Iconic Medieval Town Landmarks framing Sanctuary Plaza (V10 Gothic Timber-Framed Architecture!)
    this.buildBlacksmithForgeHouse(395, 470);
    this.buildApothecaryTower(1125, 470);
    this.buildSanctuaryChapel(760, 315);
    this.buildAdventurerTavern(410, 1065);
    this.buildSanctuaryFishingPier(1115, 1075);
  }

  /** Build a genuine pitched medieval gable roof with overhanging eaves, timber bargeboards & ridge beam. */
  private createGableRoof(
    width: number,
    length: number,
    ridgeH: number,
    roofMat: THREE.Material,
  ): THREE.Group {
    const roofGrp = new THREE.Group();
    const halfW = width * 0.5;
    const shape = new THREE.Shape();
    shape.moveTo(-halfW, 0);
    shape.lineTo(0, ridgeH);
    shape.lineTo(halfW, 0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: length,
      bevelEnabled: false,
      steps: 1,
    });
    geo.translate(0, 0, -length * 0.5);
    const prism = new THREE.Mesh(geo, roofMat);
    prism.castShadow = true;
    prism.receiveShadow = true;
    roofGrp.add(prism);

    // Dark timber ridge cap beam running along peak
    const ridgeBeam = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.28, length + 0.36),
      this.sharedMats.timberDark,
    );
    ridgeBeam.position.set(0, ridgeH + 0.04, 0);
    roofGrp.add(ridgeBeam);

    // Front & back slanted timber bargeboard trim rafters
    const slopeLen = Math.hypot(halfW, ridgeH) + 0.25;
    const slopeAngle = Math.atan2(ridgeH, halfW);
    for (const endZ of [-length * 0.5 - 0.06, length * 0.5 + 0.06]) {
      for (const side of [-1, 1]) {
        const rafter = new THREE.Mesh(
          new THREE.BoxGeometry(slopeLen, 0.18, 0.22),
          this.sharedMats.timberDark,
        );
        rafter.position.set(side * halfW * 0.5, ridgeH * 0.5 + 0.04, endZ);
        rafter.rotation.z = -side * slopeAngle;
        roofGrp.add(rafter);
      }
    }

    return roofGrp;
  }

  /** Recessed medieval mullioned leaded-glass window with stone sill & dark timber surround. */
  private createGothicWindow(
    w: number,
    h: number,
    glowMat: THREE.Material,
  ): THREE.Group {
    const winGrp = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.24, h + 0.24, 0.16),
      this.sharedMats.timberDark,
    );
    winGrp.add(frame);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.20), glowMat);
    winGrp.add(glass);

    // Cross mullions (+ lattice)
    const vBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, h + 0.04, 0.24),
      this.sharedMats.timberDark,
    );
    const hBar = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.04, 0.08, 0.24),
      this.sharedMats.timberDark,
    );
    winGrp.add(vBar, hBar);

    // Protruding carved stone sill
    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.36, 0.16, 0.32),
      this.sharedMats.stoneSanctuary,
    );
    sill.position.set(0, -h * 0.5 - 0.12, 0.08);
    winGrp.add(sill);

    return winGrp;
  }

  /** Hanging wrought-iron medieval wall lantern with warm glowing glass lantern core. */
  private createWallLantern(glowMat: THREE.Material): THREE.Group {
    const grp = new THREE.Group();
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.09, 0.95),
      this.sharedMats.forgedIron,
    );
    arm.position.set(0, 0.32, 0.45);
    grp.add(arm);

    const chain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.32, 5),
      this.sharedMats.forgedIron,
    );
    chain.position.set(0, 0.16, 0.85);
    grp.add(chain);

    const hood = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.18, 6),
      this.sharedMats.forgedIron,
    );
    hood.position.set(0, 0.02, 0.85);
    grp.add(hood);

    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.30, 6), glowMat);
    core.position.set(0, -0.20, 0.85);
    grp.add(core);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.12, 0.08, 6),
      this.sharedMats.forgedIron,
    );
    base.position.set(0, -0.37, 0.85);
    grp.add(base);
    return grp;
  }

  private createGothicWatchtower(
    wx: number,
    wz: number,
    height: number,
    bannerYaw: number,
    phase: number,
    withBrazier: boolean,
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    // Heavy octagonal stone bastion base
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(2.15, 2.55, 1.2, 8),
      this.sharedMats.stoneSanctuary,
    );
    plinth.position.y = 0.6;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(1.75, 2.05, height, 8),
      this.sharedMats.stoneSanctuary,
    );
    shaft.position.y = 1.0 + height * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    g.add(shaft);

    // Overhanging battlement gallery crown
    const crownY = 1.0 + height;
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 1.85, 0.72, 8),
      this.sharedMats.stoneSanctuary,
    );
    crown.position.y = crownY + 0.2;
    crown.castShadow = true;
    g.add(crown);

    const brassBand = new THREE.Mesh(
      new THREE.TorusGeometry(2.02, 0.09, 6, 8),
      this.sharedMats.brassTrim,
    );
    brassBand.rotation.x = Math.PI * 0.5;
    brassBand.position.y = crownY - 0.1;
    g.add(brassBand);

    // 4 Crown battlements
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      const m = new THREE.Mesh(this.sharedGeos.merlon, this.sharedMats.stoneSanctuary);
      m.position.set(Math.cos(a) * 1.85, crownY + 0.85, Math.sin(a) * 1.85);
      m.rotation.y = -a;
      m.scale.set(0.85, 1.0, 0.55);
      g.add(m);
    }

    // Hanging crimson-gold guild banner
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 2.45),
      this.sharedMats.bannerCrimson,
    );
    banner.position.set(Math.sin(bannerYaw) * 2.05, crownY - 1.35, Math.cos(bannerYaw) * 2.05);
    banner.rotation.y = bannerYaw;
    g.add(banner);

    const bannerTrim = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.14, 0.12),
      this.sharedMats.brassTrim,
    );
    bannerTrim.position.set(Math.sin(bannerYaw) * 2.05, crownY - 0.12, Math.cos(bannerYaw) * 2.05);
    bannerTrim.rotation.y = bannerYaw;
    g.add(bannerTrim);

    // Roof spire or flickering brazier beacon
    if (withBrazier) {
      const bowl = new THREE.Mesh(this.sharedGeos.torchBowl, this.sharedMats.forgedIron);
      bowl.position.y = crownY + 0.9;
      bowl.scale.setScalar(1.65);
      g.add(bowl);

      const coals = new THREE.Mesh(this.sharedGeos.torchCoals, this.sharedMats.coalsHot);
      coals.position.y = crownY + 1.05;
      coals.scale.set(1.5, 0.75, 1.5);
      g.add(coals);

      const outerFlame = new THREE.Mesh(this.sharedGeos.flameOuter, this.sharedMats.flameOuterWarm);
      outerFlame.position.y = crownY + 1.82;
      outerFlame.scale.setScalar(1.65);
      g.add(outerFlame);

      const innerFlame = new THREE.Mesh(this.sharedGeos.flameInner, this.sharedMats.flameInnerWarm);
      innerFlame.position.y = crownY + 1.66;
      innerFlame.scale.setScalar(1.6);
      g.add(innerFlame);

      this.landmarkTorches.push({
        x: wx,
        z: wz,
        outerFlame,
        innerFlame,
        phase,
        isNecro: false,
        baseScale: 1.65,
      });
    } else {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(2.35, 3.2, 8),
        this.sharedMats.roofSlate,
      );
      spire.position.y = crownY + 2.1;
      spire.castShadow = true;
      g.add(spire);
    }

    return g;
  }

  private buildTownGatehouse(cxLogic: number, cyLogic: number, spanM: number, alignAlongZ: boolean): void {
    const cx = cxLogic * WORLD_SCALE;
    const cz = cyLogic * WORLD_SCALE;
    const gate = new THREE.Group();
    gate.position.set(cx, 0, cz);
    if (alignAlongZ) {
      gate.rotation.y = Math.PI * 0.5;
    }

    const halfSpan = spanM * 0.5;
    for (const side of [-1, 1]) {
      const tx = side * halfSpan;
      const tower = this.createGothicWatchtower(0, 0, 5.4, 0, side > 0 ? 1.5 : 4.2, false);
      tower.position.set(tx, 0, 0);
      gate.add(tower);

      // Warm glowing gatehouse watch window
      const win = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 1.1, 0.18),
        this.sharedMats.windowWarmGlow,
      );
      win.position.set(tx, 3.6, 1.86);
      gate.add(win);
    }

    // Overhead crenellated stone gatehouse bridge connecting both flanking towers (high clearance y=5.3m)
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(spanM + 0.8, 1.15, 2.2),
      this.sharedMats.stoneSanctuary,
    );
    bridge.position.y = 5.45;
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    gate.add(bridge);

    const merlonCount = 7;
    for (let i = 0; i < merlonCount; i++) {
      const u = (i + 0.5) / merlonCount - 0.5;
      const m = new THREE.Mesh(this.sharedGeos.merlon, this.sharedMats.stoneSanctuary);
      m.position.set(u * (spanM - 3.6), 6.32, 0.72);
      m.scale.set(0.9, 0.9, 0.45);
      gate.add(m);
    }

    // Central gilded Sanctuary shield crest
    const crest = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.72, 0),
      this.sharedMats.brassTrim,
    );
    crest.position.set(0, 5.5, 1.18);
    crest.scale.set(1.15, 1.4, 0.45);
    gate.add(crest);

    this.registerLandmark(gate, cx, cz, 62);
  }

  private buildBlacksmithForgeHouse(xLogic: number, yLogic: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = 0.62; // Angled welcomingly toward Blacksmith NPC at (560, 620)

    // 1. Heavy ashlar stone ground story (6.2m x 4.6m)
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(6.2, 2.05, 4.6),
      this.sharedMats.stoneSanctuary,
    );
    base.position.y = 1.025;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // 2. Protruding medieval half-timbered 2nd-story jetty overhang
    const upper = new THREE.Mesh(
      new THREE.BoxGeometry(6.65, 2.15, 5.05),
      this.sharedMats.townPlaster,
    );
    upper.position.y = 3.12;
    upper.castShadow = true;
    upper.receiveShadow = true;
    g.add(upper);

    // Exposed Tudor timber posts, horizontal sill/eave beams & diagonal X-braces
    const postGeo = new THREE.BoxGeometry(0.24, 2.25, 0.24);
    for (const sx of [-3.3, -1.1, 1.1, 3.3]) {
      for (const sz of [-2.52, 2.52]) {
        const post = new THREE.Mesh(postGeo, this.sharedMats.timberDark);
        post.position.set(sx, 3.12, sz);
        g.add(post);
      }
    }
    for (const by of [2.08, 4.18]) {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(6.88, 0.24, 5.26),
        this.sharedMats.timberDark,
      );
      beam.position.y = by;
      g.add(beam);
    }
    for (const sx of [-2.2, 2.2]) {
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(2.35, 0.16, 0.18),
        this.sharedMats.timberDark,
      );
      brace.position.set(sx, 3.12, 2.54);
      brace.rotation.z = sx < 0 ? 0.72 : -0.72;
      g.add(brace);
    }

    // 3. Genuine steep pitched medieval slate gable roof + front dormer gable!
    const roof = this.createGableRoof(6.1, 7.6, 2.85, this.sharedMats.roofSlate);
    roof.position.set(0, 4.22, 0);
    roof.rotation.y = Math.PI * 0.5;
    g.add(roof);

    const dormerRoof = this.createGableRoof(2.05, 1.9, 1.15, this.sharedMats.roofSlate);
    dormerRoof.position.set(1.15, 5.15, 1.95);
    g.add(dormerRoof);

    const dormerBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.65, 1.15, 1.45),
      this.sharedMats.townPlaster,
    );
    dormerBox.position.set(1.15, 4.65, 1.9);
    g.add(dormerBox);

    const dormerWin = this.createGothicWindow(0.85, 0.78, this.sharedMats.windowWarmGlow);
    dormerWin.position.set(1.15, 4.68, 2.66);
    g.add(dormerWin);

    // 4. Tapered stone forge chimney stack with iron flue & glowing embers
    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(1.38, 7.4, 1.38),
      this.sharedMats.stoneSanctuary,
    );
    chimney.position.set(-2.95, 3.7, -0.65);
    chimney.castShadow = true;
    g.add(chimney);

    const chimneyCap = new THREE.Mesh(
      new THREE.BoxGeometry(1.68, 0.28, 1.68),
      this.sharedMats.stoneSanctuary,
    );
    chimneyCap.position.set(-2.95, 7.45, -0.65);
    g.add(chimneyCap);

    const chimneyGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.25, 0.95),
      this.sharedMats.coalsHot,
    );
    chimneyGlow.position.set(-2.95, 7.56, -0.65);
    g.add(chimneyGlow);

    // 5. Recessed forge furnace arch + mullioned glowing upper windows + iron wall lantern
    const furnaceFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 2.15, 0.48),
      this.sharedMats.stoneSanctuary,
    );
    furnaceFrame.position.set(-1.25, 1.08, 2.38);
    g.add(furnaceFrame);

    const furnaceGlow = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 1.48, 0.56),
      this.sharedMats.coalsHot,
    );
    furnaceGlow.position.set(-1.25, 0.92, 2.40);
    g.add(furnaceGlow);

    const frontWin = this.createGothicWindow(1.15, 1.05, this.sharedMats.windowWarmGlow);
    frontWin.position.set(1.45, 3.12, 2.58);
    g.add(frontWin);

    const sideWin = this.createGothicWindow(1.05, 0.95, this.sharedMats.windowWarmGlow);
    sideWin.position.set(3.36, 3.12, 0.1);
    sideWin.rotation.y = Math.PI * 0.5;
    g.add(sideWin);

    const wallLantern = this.createWallLantern(this.sharedMats.mineLanternGlow);
    wallLantern.position.set(2.45, 2.55, 2.48);
    g.add(wallLantern);

    // 6. Open Timber Smithy Porch with Anvil, Quench Barrel & Real 3D Forged Weapons Rack!
    const porchRoof = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.18, 2.45),
      this.sharedMats.roofSlate,
    );
    porchRoof.position.set(-0.75, 2.65, 3.45);
    porchRoof.rotation.x = 0.24;
    porchRoof.castShadow = true;
    g.add(porchRoof);

    for (const px of [-2.7, 1.2]) {
      const porchPost = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 2.55, 0.24),
        this.sharedMats.timberDark,
      );
      porchPost.position.set(px, 1.25, 4.45);
      porchPost.castShadow = true;
      g.add(porchPost);
    }

    // Oak stump + horned iron anvil
    const stump = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.52, 0.65, 8),
      this.sharedMats.barkDark,
    );
    stump.position.set(-0.95, 0.32, 3.65);
    g.add(stump);

    const anvil = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.42, 0.48),
      this.sharedMats.forgedIron,
    );
    anvil.position.set(-0.95, 0.84, 3.65);
    anvil.castShadow = true;
    g.add(anvil);

    // Quench water barrel
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.38, 0.88, 10),
      this.sharedMats.timberDark,
    );
    barrel.position.set(0.55, 0.44, 3.65);
    barrel.castShadow = true;
    g.add(barrel);

    // Authentic 3D weapon & armor display stand beside the forge!
    const displayHolder = new THREE.Group();
    displayHolder.position.set(2.35, 0, 3.25);
    mountGltfIntoGroup('item_armor', displayHolder, {
      targetHeight: 1.55,
      albedoScale: 0.65,
      metalnessFloor: 0.72,
      cloneMaterials: false,
    });
    g.add(displayHolder);

    const swordSignHolder = new THREE.Group();
    swordSignHolder.position.set(1.55, 1.15, 4.35);
    swordSignHolder.rotation.z = -0.35;
    mountGltfIntoGroup('item_weapon_sword', swordSignHolder, {
      targetHeight: 1.45,
      albedoScale: 0.75,
      metalnessFloor: 0.82,
      cloneMaterials: false,
    });
    g.add(swordSignHolder);

    this.landmarkGlowLights.push({
      x: wx + 1.2,
      y: 2.6,
      z: wz + 1.8,
      color: 0xff8c2a,
      intensity: 12.5,
      distance: 18,
      phase: 1.2,
    });
    this.registerLandmark(g, wx, wz, 64);
  }

  private buildApothecaryTower(xLogic: number, yLogic: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = -0.62; // Facing Merchant/Apothecary NPC at (960, 620)

    // 1. Octagonal carved stone alchemy tower with projecting timber balcony gallery
    const towerBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.25, 2.6, 1.65, 8),
      this.sharedMats.stoneSanctuary,
    );
    towerBase.position.y = 0.82;
    towerBase.castShadow = true;
    towerBase.receiveShadow = true;
    g.add(towerBase);

    const towerShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(2.05, 2.22, 4.85, 8),
      this.sharedMats.townPlaster,
    );
    towerShaft.position.y = 3.95;
    towerShaft.castShadow = true;
    towerShaft.receiveShadow = true;
    g.add(towerShaft);

    // 8 vertical timber corner pilasters + decorative ring cornices
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pilaster = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 4.95, 0.18),
        this.sharedMats.timberDark,
      );
      pilaster.position.set(Math.cos(a) * 2.12, 3.95, Math.sin(a) * 2.12);
      pilaster.rotation.y = -a;
      g.add(pilaster);
    }
    for (const ry of [1.65, 4.0, 6.25]) {
      const ringBand = new THREE.Mesh(
        new THREE.TorusGeometry(2.18, 0.14, 6, 8),
        this.sharedMats.timberDark,
      );
      ringBand.rotation.x = Math.PI * 0.5;
      ringBand.position.y = ry;
      g.add(ringBand);
    }

    // Steep conical deep-sapphire shingled spire + twin Gothic dormer gables + brass astrolabe finial
    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(2.85, 4.35, 8),
      this.sharedMats.roofSapphire,
    );
    spire.position.y = 8.45;
    spire.castShadow = true;
    g.add(spire);

    const towerDormer = this.createGableRoof(1.35, 1.5, 0.88, this.sharedMats.roofSapphire);
    towerDormer.position.set(0, 7.65, 1.65);
    g.add(towerDormer);

    const astrolabe = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.06, 6, 16),
      this.sharedMats.brassTrim,
    );
    astrolabe.position.y = 10.95;
    g.add(astrolabe);

    const finial = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      this.sharedMats.brassTrim,
    );
    finial.position.y = 10.95;
    finial.scale.set(0.85, 1.4, 0.85);
    g.add(finial);

    // 2. Attached Half-Timbered Apothecary Shop Wing with Genuine Pitched Gable Roof!
    const wingStone = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 1.35, 3.4),
      this.sharedMats.stoneSanctuary,
    );
    wingStone.position.set(2.85, 0.68, -0.25);
    wingStone.castShadow = true;
    wingStone.receiveShadow = true;
    g.add(wingStone);

    const wingWalls = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 2.05, 3.6),
      this.sharedMats.townPlaster,
    );
    wingWalls.position.set(2.85, 2.35, -0.25);
    wingWalls.castShadow = true;
    wingWalls.receiveShadow = true;
    g.add(wingWalls);

    const wingRoof = this.createGableRoof(4.2, 5.1, 2.15, this.sharedMats.roofSapphire);
    wingRoof.position.set(2.85, 3.38, -0.25);
    wingRoof.rotation.y = Math.PI * 0.5;
    g.add(wingRoof);

    // 3. Recessed mullioned cyan alchemy windows + hanging lantern
    for (const wy of [2.55, 4.95]) {
      const win = this.createGothicWindow(0.85, 1.15, this.sharedMats.windowCyanGlow);
      win.position.set(0, wy, 2.14);
      g.add(win);
    }
    const wingWin = this.createGothicWindow(1.15, 0.95, this.sharedMats.windowCyanGlow);
    wingWin.position.set(2.95, 2.35, 1.58);
    g.add(wingWin);

    const lantern = this.createWallLantern(this.sharedMats.windowCyanGlow);
    lantern.position.set(-1.35, 3.15, 1.95);
    g.add(lantern);

    // 4. Outdoor Herb Drying & Potion Table with Real 3D Potions!
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.82, 0.95),
      this.sharedMats.timberDark,
    );
    table.position.set(2.75, 0.41, 2.45);
    table.castShadow = true;
    g.add(table);

    for (const px of [2.2, 2.75, 3.3]) {
      const pHolder = new THREE.Group();
      pHolder.position.set(px, 0.82, 2.45);
      mountGltfIntoGroup('item_potion', pHolder, {
        targetHeight: 0.52,
        emissiveColor: px > 2.7 ? 0x1e88ff : 0x32d880,
        emissiveIntensity: 0.35,
        cloneMaterials: false,
      });
      g.add(pHolder);
    }

    this.landmarkGlowLights.push({
      x: wx - 1.2,
      y: 2.8,
      z: wz + 1.8,
      color: 0x45dcff,
      intensity: 12.0,
      distance: 18,
      phase: 3.1,
    });
    this.registerLandmark(g, wx, wz, 64);
  }

  private buildSanctuaryChapel(xLogic: number, yLogic: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    // 1. Stepped stone cathedral terrace
    const terrace = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 0.62, 6.4),
      this.sharedMats.stoneSanctuary,
    );
    terrace.position.y = 0.31;
    terrace.receiveShadow = true;
    g.add(terrace);

    // 2. Grand Gothic cathedral nave body with flying buttresses
    const nave = new THREE.Mesh(
      new THREE.BoxGeometry(9.4, 5.8, 5.0),
      this.sharedMats.stoneSanctuary,
    );
    nave.position.y = 3.45;
    nave.castShadow = true;
    nave.receiveShadow = true;
    g.add(nave);

    // Genuine steep pitched Gothic cathedral nave gable roof + front portico gable!
    const naveRoof = this.createGableRoof(6.2, 10.4, 3.25, this.sharedMats.roofSlate);
    naveRoof.position.set(0, 6.32, 0);
    naveRoof.rotation.y = Math.PI * 0.5;
    g.add(naveRoof);

    const porticoGable = this.createGableRoof(4.8, 3.4, 2.75, this.sharedMats.roofSlate);
    porticoGable.position.set(0, 6.1, 1.55);
    g.add(porticoGable);

    // Tall central belfry tower + arched louvers + slender Gothic spire + gilded cross
    const bellTower = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 4.2, 2.6),
      this.sharedMats.stoneSanctuary,
    );
    bellTower.position.set(0, 8.6, 0.25);
    bellTower.castShadow = true;
    g.add(bellTower);

    const belfryWin = this.createGothicWindow(1.15, 1.55, this.sharedMats.windowWarmGlow);
    belfryWin.position.set(0, 9.2, 1.58);
    g.add(belfryWin);

    const bellSpire = new THREE.Mesh(
      new THREE.ConeGeometry(1.95, 4.2, 4),
      this.sharedMats.roofSlate,
    );
    bellSpire.position.set(0, 12.7, 0.25);
    bellSpire.rotation.y = Math.PI * 0.25;
    bellSpire.castShadow = true;
    g.add(bellSpire);

    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.35, 0.16), this.sharedMats.brassTrim);
    crossV.position.set(0, 15.2, 0.25);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.16), this.sharedMats.brassTrim);
    crossH.position.set(0, 15.45, 0.25);
    g.add(crossV, crossH);

    // 4 Stepped stone buttresses + flanking sculpted Gothic `env_pillar` colonnade
    for (const bx of [-4.45, -2.25, 2.25, 4.45]) {
      const buttress = new THREE.Mesh(
        new THREE.BoxGeometry(0.82, 6.2, 1.1),
        this.sharedMats.stoneSanctuary,
      );
      buttress.position.set(bx, 3.45, 2.62);
      buttress.castShadow = true;
      g.add(buttress);
    }
    for (const px of [-2.25, 2.25]) {
      const colHolder = new THREE.Group();
      colHolder.position.set(px, 0.55, 3.35);
      mountGltfIntoGroup('env_pillar', colHolder, {
        targetHeight: 4.4,
        albedoScale: 0.72,
        envMapIntensity: 1.05,
        cloneMaterials: false,
      });
      g.add(colHolder);
    }

    // Recessed double oak cathedral doors with forged iron strap hinges
    const portal = new THREE.Mesh(
      new THREE.BoxGeometry(2.45, 3.1, 0.42),
      this.sharedMats.timberDark,
    );
    portal.position.set(0, 2.05, 2.48);
    g.add(portal);

    for (const hy of [1.25, 2.65]) {
      const hinge = new THREE.Mesh(
        new THREE.BoxGeometry(2.38, 0.12, 0.48),
        this.sharedMats.forgedIron,
      );
      hinge.position.set(0, hy, 2.50);
      g.add(hinge);
    }

    // Traceried Golden Gothic Rose Window (outer brass ring + 8 radial stone spokes + warm stained glass)
    const roseRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.08, 0.13, 8, 24),
      this.sharedMats.brassTrim,
    );
    roseRing.position.set(0, 4.95, 2.58);
    g.add(roseRing);

    const roseGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.98, 20),
      this.sharedMats.windowWarmGlow,
    );
    roseGlass.position.set(0, 4.95, 2.55);
    g.add(roseGlass);

    for (let s = 0; s < 4; s++) {
      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(1.96, 0.08, 0.12),
        this.sharedMats.brassTrim,
      );
      spoke.position.set(0, 4.95, 2.59);
      spoke.rotation.z = (s / 4) * Math.PI;
      g.add(spoke);
    }

    // Flanking Gothic lancet stained-glass windows + crimson-gold heraldic banners
    for (const tx of [-3.35, 3.35]) {
      const lancet = this.createGothicWindow(0.88, 1.95, this.sharedMats.windowWarmGlow);
      lancet.position.set(tx, 3.65, 2.56);
      g.add(lancet);
    }
    for (const tx of [-2.25, 2.25]) {
      const tap = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 3.15),
        this.sharedMats.bannerCrimson,
      );
      tap.position.set(tx, 3.15, 3.18);
      g.add(tap);

      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(1.12, 0.14, 0.14),
        this.sharedMats.brassTrim,
      );
      bar.position.set(tx, 4.74, 3.20);
      g.add(bar);
    }

    this.landmarkGlowLights.push({
      x: wx,
      y: 3.8,
      z: wz + 3.0,
      color: 0xffc862,
      intensity: 13.0,
      distance: 20,
      phase: 5.4,
    });
    this.registerLandmark(g, wx, wz, 66);
  }

  /** V10 NEW: 暗月旅店 (Medieval Half-Timbered Adventurer's Tavern in Sanctuary SW Quarter) */
  private buildAdventurerTavern(xLogic: number, yLogic: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = 2.42; // Angled toward Sanctuary central plaza

    const stoneBase = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 2.15, 4.8),
      this.sharedMats.stoneSanctuary,
    );
    stoneBase.position.y = 1.08;
    stoneBase.castShadow = true;
    stoneBase.receiveShadow = true;
    g.add(stoneBase);

    const upperJetty = new THREE.Mesh(
      new THREE.BoxGeometry(7.25, 2.35, 5.25),
      this.sharedMats.townPlaster,
    );
    upperJetty.position.y = 3.28;
    upperJetty.castShadow = true;
    upperJetty.receiveShadow = true;
    g.add(upperJetty);

    // Timber framing & cross beams
    for (const sx of [-3.6, -1.2, 1.2, 3.6]) {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 2.45, 0.24),
        this.sharedMats.timberDark,
      );
      post.position.set(sx, 3.28, 2.62);
      g.add(post);
    }
    const jettyBeam = new THREE.Mesh(
      new THREE.BoxGeometry(7.45, 0.26, 5.45),
      this.sharedMats.timberDark,
    );
    jettyBeam.position.y = 2.18;
    g.add(jettyBeam);

    const roof = this.createGableRoof(6.4, 8.2, 2.95, this.sharedMats.roofSlate);
    roof.position.set(0, 4.46, 0);
    roof.rotation.y = Math.PI * 0.5;
    g.add(roof);

    // Warm tavern hearth chimney
    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 7.6, 1.25),
      this.sharedMats.stoneSanctuary,
    );
    chimney.position.set(2.85, 3.8, -1.2);
    chimney.castShadow = true;
    g.add(chimney);

    // Warm mullioned tavern windows + oak entry door + ale barrels
    for (const wxPos of [-2.2, 0, 2.2]) {
      const win = this.createGothicWindow(1.15, 1.05, this.sharedMats.windowWarmGlow);
      win.position.set(wxPos, 3.32, 2.68);
      g.add(win);
    }
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 2.05, 0.26),
      this.sharedMats.timberDark,
    );
    door.position.set(0, 1.02, 2.44);
    g.add(door);

    const lantern = this.createWallLantern(this.sharedMats.mineLanternGlow);
    lantern.position.set(-1.35, 2.35, 2.45);
    g.add(lantern);

    for (const [bx, bz] of [[-2.1, 2.85], [-1.35, 2.95], [2.15, 2.85]]) {
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.38, 0.92, 10),
        this.sharedMats.timberDark,
      );
      barrel.position.set(bx, 0.46, bz);
      barrel.castShadow = true;
      g.add(barrel);
    }

    this.landmarkGlowLights.push({
      x: wx,
      y: 2.8,
      z: wz,
      color: 0xffa642,
      intensity: 11.5,
      distance: 18,
      phase: 2.7,
    });
    this.registerLandmark(g, wx, wz, 64);
  }

  /** V10 NEW: 圣域翡翠池与钓鱼码头 (Sanctuary Stone-Basin Reflecting Pool & Wooden Fishing Pier in SE Quarter) */
  private buildSanctuaryFishingPier(xLogic: number, yLogic: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    // Procedural rippling emerald-sapphire water texture (depth vignette + organic caustics + concentric ripples)
    const waterTex = (() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 126);
      grad.addColorStop(0, '#071f2e');
      grad.addColorStop(0.55, '#0e3b4e');
      grad.addColorStop(0.86, '#1b5a6b');
      grad.addColorStop(1, '#265c58');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);

      // Soft caustic ripples
      ctx.strokeStyle = 'rgba(130, 232, 255, 0.14)';
      ctx.lineWidth = 1.6;
      for (const r of [24, 46, 70, 94, 114]) {
        ctx.beginPath();
        ctx.arc(128, 128, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 42; i++) {
        const a = i * 2.39996;
        const dist = 16 + ((i * 29) % 92);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(165, 245, 255, 0.16)' : 'rgba(65, 195, 210, 0.12)';
        ctx.beginPath();
        ctx.ellipse(
          128 + Math.cos(a) * dist,
          128 + Math.sin(a) * dist,
          8 + (i % 6),
          2.2,
          a,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();

    const poolRadius = 5.45;
    const waterMat = new THREE.MeshStandardMaterial({
      map: waterTex,
      emissive: new THREE.Color('#092838'),
      emissiveIntensity: 0.25,
      roughness: 0.14,
      metalness: 0.45,
      envMapIntensity: 1.45,
    });
    const pond = new THREE.Mesh(new THREE.CircleGeometry(poolRadius, 24), waterMat);
    pond.rotation.x = -Math.PI * 0.5;
    pond.position.y = 0.08;
    pond.receiveShadow = true;
    g.add(pond);

    // Carved 16-sided Gothic Stone Basin Curb framing the reflecting pool cleanly (zero cobble clipping!)
    const basinCurb = new THREE.Mesh(
      new THREE.TorusGeometry(poolRadius + 0.25, 0.36, 8, 16),
      this.sharedMats.stoneSanctuary,
    );
    basinCurb.rotation.x = Math.PI * 0.5;
    basinCurb.scale.set(1, 1, 0.65);
    basinCurb.position.y = 0.22;
    basinCurb.castShadow = true;
    basinCurb.receiveShadow = true;
    g.add(basinCurb);

    // Accent mossy boulders along outer SE bank
    for (let i = 0; i < 6; i++) {
      const a = -0.35 + i * 0.62;
      const r = poolRadius + 0.82;
      const rock = new THREE.Mesh(this.sharedGeos.rockMain, this.sharedMats.stoneMossRock);
      rock.position.set(Math.cos(a) * r, 0.32, Math.sin(a) * r);
      rock.scale.set(0.85 + (i % 2) * 0.3, 0.48 + (i % 3) * 0.16, 0.8 + (i % 2) * 0.25);
      rock.rotation.y = a * 1.9;
      rock.castShadow = true;
      rock.receiveShadow = true;
      g.add(rock);
    }

    // Weathered wooden fishing pier jutting cleanly from NW bank over the water
    const pier = new THREE.Group();
    pier.rotation.y = -0.68;
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.22, 4.9),
      this.sharedMats.timberDark,
    );
    deck.position.set(0, 0.52, -3.25);
    deck.castShadow = true;
    deck.receiveShadow = true;
    pier.add(deck);

    for (const px of [-0.98, 0.98]) {
      for (const pz of [-5.4, -3.2, -1.0]) {
        const piling = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.17, 1.25, 7),
          this.sharedMats.barkDark,
        );
        piling.position.set(px, 0.52, pz);
        piling.castShadow = true;
        pier.add(piling);
      }
    }

    const lanternPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.10, 2.55, 6),
      this.sharedMats.timberDark,
    );
    lanternPost.position.set(0.98, 1.68, -1.0);
    pier.add(lanternPost);

    const pierLantern = this.createWallLantern(this.sharedMats.mineLanternGlow);
    pierLantern.position.set(0.98, 2.65, -1.0);
    pierLantern.rotation.y = Math.PI;
    pier.add(pierLantern);

    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.70, 0.56, 0.70),
      this.sharedMats.timberDark,
    );
    crate.position.set(-0.62, 0.88, -2.1);
    crate.castShadow = true;
    pier.add(crate);

    g.add(pier);

    this.landmarkGlowLights.push({
      x: wx,
      y: 2.5,
      z: wz,
      color: 0x3ec8e8,
      intensity: 8.5,
      distance: 15,
      phase: 4.3,
    });
    this.registerLandmark(g, wx, wz, 64);
  }

  // ============================================================================
  // MU / LEGEND ZONE 2: 翡翠古林 — Goblin Palisade Camps, Tents & Campfires
  // ============================================================================
  private buildDarkwoodGoblinCamps(): void {
    // Positioned cleanly along the non-road outer edges of the 3 goblin camps
    const campOutposts: Array<{ x: number; y: number; yaw: number; phase: number }> = [
      { x: 1840, y: 310, yaw: 0.25, phase: 0.5 },
      { x: 1690, y: 420, yaw: 1.15, phase: 2.1 },
      { x: 2250, y: 425, yaw: -0.2, phase: 3.7 },
      { x: 2410, y: 420, yaw: -0.65, phase: 5.2 },
      { x: 1895, y: 1240, yaw: 1.45, phase: 6.8 },
      { x: 1935, y: 1455, yaw: 1.95, phase: 8.4 },
    ];

    for (const outpost of campOutposts) {
      const wx = outpost.x * WORLD_SCALE;
      const wz = outpost.y * WORLD_SCALE;
      const g = new THREE.Group();
      g.position.set(wx, 0, wz);
      g.rotation.y = outpost.yaw;

      // 1. Curved sharpened wooden palisade fence arc (8 stakes + crossbar)
      const stakeCount = 8;
      for (let i = 0; i < stakeCount; i++) {
        const a = ((i / (stakeCount - 1)) - 0.5) * 1.45;
        const r = 3.2;
        const hMod = 0.85 + ((i * 37) % 10) * 0.038;
        const stake = new THREE.Mesh(this.sharedGeos.palisadeStake, this.sharedMats.timberDark);
        stake.position.set(Math.sin(a) * r, 1.15 * hMod, -Math.cos(a) * r + 1.2);
        stake.scale.set(1, hMod, 1);
        stake.rotation.z = Math.sin(a) * 0.08;
        stake.castShadow = true;
        stake.receiveShadow = true;
        g.add(stake);
      }
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 0.16, 0.16),
        this.sharedMats.barkDark,
      );
      rail.position.set(0, 1.35, -1.75);
      g.add(rail);

      // 2. Sculpted Timber-Framed Goblin War-Tent (A-frame hide roof, lashed cross-poles, open dark entry & raid barrels!)
      const tentGrp = new THREE.Group();
      tentGrp.position.set(-1.15, 0, -0.30);
      tentGrp.rotation.y = 0.35;

      // Crossed wooden ridge poles protruding cleanly above tent roof
      const poleLen = 2.85;
      const tPoleGeo = new THREE.CylinderGeometry(0.06, 0.08, poleLen, 6);
      for (const zOff of [-1.05, 1.05]) {
        const pL = new THREE.Mesh(tPoleGeo, this.sharedMats.timberDark);
        pL.position.set(-0.56, 1.18, zOff);
        pL.rotation.z = -0.48;
        pL.castShadow = true;
        tentGrp.add(pL);

        const pR = new THREE.Mesh(tPoleGeo, this.sharedMats.timberDark);
        pR.position.set(0.56, 1.18, zOff);
        pR.rotation.z = 0.48;
        pR.castShadow = true;
        tentGrp.add(pR);
      }
      // Horizontal timber ridge beam
      const ridgeBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, 2.55, 6),
        this.sharedMats.timberDark,
      );
      ridgeBeam.position.set(0, 2.02, 0);
      ridgeBeam.rotation.x = Math.PI * 0.5;
      ridgeBeam.castShadow = true;
      tentGrp.add(ridgeBeam);

      // Sloped stretched hide tent roof panels (left & right flaps) + rear wall + dark interior shadow
      const roofFlapGeo = new THREE.BoxGeometry(1.75, 0.08, 2.35);
      const flapL = new THREE.Mesh(roofFlapGeo, this.sharedMats.goblinLeather);
      flapL.position.set(-0.68, 1.18, 0);
      flapL.rotation.z = 0.96;
      flapL.castShadow = true;
      flapL.receiveShadow = true;
      tentGrp.add(flapL);

      const flapR = new THREE.Mesh(roofFlapGeo, this.sharedMats.goblinLeather);
      flapR.position.set(0.68, 1.18, 0);
      flapR.rotation.z = -0.96;
      flapR.castShadow = true;
      flapR.receiveShadow = true;
      tentGrp.add(flapR);

      // Decorative crimson war-cloth stripe along the tent ridge
      const ridgeCloth = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.12, 2.28),
        this.sharedMats.bannerCrimson,
      );
      ridgeCloth.position.set(0, 2.04, 0);
      tentGrp.add(ridgeCloth);

      // Dark triangular tent interior entrance depth
      const darkEntry = new THREE.Mesh(
        new THREE.ConeGeometry(1.05, 1.78, 3),
        this.sharedMats.forgedIron,
      );
      darkEntry.position.set(0, 0.90, 0.08);
      darkEntry.scale.set(1.05, 1.0, 0.88);
      tentGrp.add(darkEntry);

      // Stacked raid supply barrel & wooden crate beside tent
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.34, 0.72, 10),
        this.sharedMats.timberDark,
      );
      barrel.position.set(1.52, 0.36, 0.55);
      barrel.castShadow = true;
      tentGrp.add(barrel);
      const barrelHoop = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.025, 6, 14),
        this.sharedMats.forgedIron,
      );
      barrelHoop.rotation.x = Math.PI * 0.5;
      barrelHoop.position.set(1.52, 0.52, 0.55);
      tentGrp.add(barrelHoop);

      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.54, 0.58),
        this.sharedMats.timberDark,
      );
      crate.position.set(1.42, 0.27, -0.18);
      crate.rotation.y = 0.28;
      crate.castShadow = true;
      tentGrp.add(crate);

      g.add(tentGrp);

      // Wooden ridge totem pole beside tent with bone cross-bar & tattered war banner
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.11, 3.25, 7),
        this.sharedMats.timberDark,
      );
      pole.position.set(1.65, 1.62, -0.65);
      pole.rotation.z = -0.08;
      pole.castShadow = true;
      g.add(pole);

      const crossTotem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 1.12, 6),
        this.sharedMats.timberDark,
      );
      crossTotem.position.set(1.76, 2.86, -0.65);
      crossTotem.rotation.z = Math.PI * 0.5;
      g.add(crossTotem);

      const pennant = new THREE.Mesh(
        new THREE.PlaneGeometry(0.84, 1.24),
        this.sharedMats.bannerCrimson,
      );
      pennant.position.set(1.98, 2.38, -0.65);
      g.add(pennant);

      // 3. Crackling goblin campfire (stone ring + crossed charred timber logs + flickering 3D flames)
      const fireX = 0.85;
      const fireZ = 0.95;
      for (let s = 0; s < 8; s++) {
        const sa = (s / 8) * Math.PI * 2;
        const pebble = new THREE.Mesh(this.sharedGeos.rockShard, this.sharedMats.stoneMossRock);
        pebble.position.set(fireX + Math.cos(sa) * 0.62, 0.14, fireZ + Math.sin(sa) * 0.62);
        pebble.scale.set(0.55, 0.42, 0.55);
        g.add(pebble);
      }
      // Crossed charred campfire logs
      const logGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.98, 6);
      for (let l = 0; l < 3; l++) {
        const log = new THREE.Mesh(logGeo, this.sharedMats.barkDark);
        log.position.set(fireX, 0.16, fireZ);
        log.rotation.set(0, (l / 3) * Math.PI, Math.PI * 0.44);
        g.add(log);
      }
      const embers = new THREE.Mesh(this.sharedGeos.torchCoals, this.sharedMats.coalsHot);
      embers.position.set(fireX, 0.16, fireZ);
      embers.scale.set(1.2, 0.45, 1.2);
      g.add(embers);

      const outerFlame = new THREE.Mesh(this.sharedGeos.flameOuter, this.sharedMats.flameOuterWarm);
      outerFlame.position.set(fireX, 0.65, fireZ);
      outerFlame.scale.set(1.25, 1.25, 1.25);
      g.add(outerFlame);

      const innerFlame = new THREE.Mesh(this.sharedGeos.flameInner, this.sharedMats.flameInnerWarm);
      innerFlame.position.set(fireX, 0.52, fireZ);
      innerFlame.scale.set(1.2, 1.2, 1.2);
      g.add(innerFlame);

      const cosY = Math.cos(outpost.yaw);
      const sinY = Math.sin(outpost.yaw);
      const worldFireX = wx + fireX * cosY + fireZ * sinY;
      const worldFireZ = wz - fireX * sinY + fireZ * cosY;
      this.landmarkTorches.push({
        x: worldFireX,
        z: worldFireZ,
        outerFlame,
        innerFlame,
        phase: outpost.phase,
        isNecro: false,
        baseScale: 1.25,
      });

      this.registerLandmark(g, wx, wz, 58);
    }
  }

  // ============================================================================
  // MU / LEGEND ZONE 3: 幽冥矿洞 — Cave Mouth, Timber Arches, Crystals & Carts
  // ============================================================================
  private buildBonegraveMineCave(): void {
    // 1. Grand Cave Mouth Entrance framing the South Gate road transition (790, 1520)
    this.buildCaveMouthArch(790, 1520);

    // 2. Underground Timber Mine Support Arches (矿道木质支撑门架) straddling main corridors
    const timberArches: Array<{ x: number; y: number; yaw: number }> = [
      { x: 800, y: 1700, yaw: 0.04 },
      { x: 814, y: 2000, yaw: 0.04 },
      { x: 855, y: 2400, yaw: 0.13 },
      { x: 910, y: 2800, yaw: 0.13 },
      { x: 955, y: 3180, yaw: -0.35 },
      // East mine tunnel connecting Bonegrave Waypoint -> Lava Cavern
      { x: 1360, y: 2270, yaw: Math.PI * 0.5 + 0.22 },
      { x: 1760, y: 2360, yaw: Math.PI * 0.5 + 0.22 },
    ];
    for (const arch of timberArches) {
      this.buildMineTimberArch(arch.x, arch.y, arch.yaw);
    }

    // 3. Glowing Amethyst & Cyan Crystal Clusters (发光紫晶/幽蓝矿簇)
    const crystalSpots: Array<{ x: number; y: number; cyan: boolean; scale: number; phase: number }> = [
      { x: 635, y: 1615, cyan: false, scale: 1.25, phase: 0.4 },
      { x: 965, y: 1620, cyan: true, scale: 1.15, phase: 1.7 },
      { x: 665, y: 2055, cyan: true, scale: 1.35, phase: 2.9 },
      { x: 985, y: 2070, cyan: false, scale: 1.3, phase: 4.1 },
      { x: 970, y: 2265, cyan: true, scale: 1.2, phase: 5.3 },
      { x: 1060, y: 2560, cyan: false, scale: 1.45, phase: 6.5 },
      { x: 725, y: 2600, cyan: true, scale: 1.3, phase: 7.7 },
      { x: 695, y: 3020, cyan: false, scale: 1.35, phase: 8.9 },
      { x: 1120, y: 3250, cyan: true, scale: 1.25, phase: 10.1 },
      { x: 1500, y: 2445, cyan: false, scale: 1.3, phase: 11.3 },
      { x: 1840, y: 2215, cyan: true, scale: 1.25, phase: 12.5 },
      { x: 470, y: 3650, cyan: false, scale: 1.4, phase: 13.7 },
      { x: 850, y: 3680, cyan: true, scale: 1.35, phase: 14.9 },
    ];
    for (const spot of crystalSpots) {
      this.buildCrystalCluster(spot.x, spot.y, spot.cyan, spot.scale, spot.phase);
    }

    // 4. Rusty Mine Track Rails & Tipped Wooden Mine Carts filled with glowing ore
    const mineCarts: Array<{ x: number; y: number; yaw: number; cyan: boolean }> = [
      { x: 675, y: 1845, yaw: 0.18, cyan: false },
      { x: 1045, y: 2480, yaw: -0.35, cyan: true },
      { x: 1095, y: 2945, yaw: 0.42, cyan: false },
      { x: 1560, y: 2130, yaw: 1.75, cyan: true },
    ];
    for (const cart of mineCarts) {
      this.buildMineCartProp(cart.x, cart.y, cart.yaw, cart.cyan);
    }

    // 5. Jagged Underground Cave Cliff Walls lining Bonegrave perimeter (leaving entrances wide open)
    const cliffWallCoords: Array<[number, number, number]> = [
      // North cavern cliff line west & east of Cave Mouth (790, 1520)
      [180, 1530, 1.45],
      [340, 1525, 1.55],
      [500, 1535, 1.5],
      [1080, 1535, 1.55],
      [1260, 1530, 1.6],
      [1460, 1535, 1.45],
      [1680, 1535, 1.5],
      [1900, 1545, 1.55],
      // West cavern perimeter wall
      [85, 1780, 1.65],
      [85, 2120, 1.7],
      [85, 2480, 1.65],
      [85, 2860, 1.75],
      [85, 3240, 1.7],
      [85, 3620, 1.75],
      [95, 4000, 1.65],
      // South cavern perimeter wall
      [280, 4310, 1.6],
      [640, 4320, 1.75],
      [1040, 4310, 1.65],
      [1440, 4315, 1.7],
      [1820, 4310, 1.6],
      // East cavern divider ribs (wide open around y=2200..2600 tunnel)
      [2045, 1780, 1.55],
      [2045, 2060, 1.45],
      [2045, 2760, 1.55],
      [2045, 3140, 1.65],
      [2045, 3540, 1.7],
      [2045, 3940, 1.65],
    ];
    for (let i = 0; i < cliffWallCoords.length; i++) {
      const [cx, cy, s] = cliffWallCoords[i];
      this.buildCaveCliffWallCluster(cx, cy, s, i * 1.37);
    }
  }

  private buildCaveMouthArch(xLogic: number, yLogic: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    // Towering flanking dark-slate cliff piers (11.2m clear road span!)
    for (const side of [-1, 1]) {
      const px = side * 6.4;
      const lowerRock = new THREE.Mesh(this.sharedGeos.cliffCrag, this.sharedMats.caveCliff);
      lowerRock.position.set(px, 2.2, 0);
      lowerRock.scale.set(1.25, 1.45, 1.15);
      lowerRock.rotation.set(0.2, side * 0.7, side * 0.15);
      lowerRock.castShadow = true;
      lowerRock.receiveShadow = true;
      g.add(lowerRock);

      const upperRock = new THREE.Mesh(this.sharedGeos.cliffCrag, this.sharedMats.caveCliff);
      upperRock.position.set(px * 0.86, 4.9, -0.2);
      upperRock.scale.set(1.05, 1.1, 0.95);
      upperRock.rotation.set(-0.2, side * 1.1, -side * 0.28);
      upperRock.castShadow = true;
      g.add(upperRock);
    }

    // Overhead jagged rocky cavern bridge arch (high clearance y=6.0m)
    const crownRock = new THREE.Mesh(this.sharedGeos.cliffCrag, this.sharedMats.caveCliff);
    crownRock.position.set(0, 6.4, 0);
    crownRock.scale.set(3.2, 0.85, 1.25);
    crownRock.castShadow = true;
    g.add(crownRock);

    // Hanging cavern stalactites along underside of mouth arch
    const stalGeo = new THREE.ConeGeometry(0.32, 1.35, 5);
    for (const sx of [-3.2, -1.3, 1.4, 3.1]) {
      const stal = new THREE.Mesh(stalGeo, this.sharedMats.caveCliff);
      stal.position.set(sx, 5.15, 0.45);
      stal.rotation.x = Math.PI;
      g.add(stal);
    }

    // Heavy mine entrance timber beam & twin hanging cyan-blue mine lanterns
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(10.8, 0.48, 0.52),
      this.sharedMats.timberDark,
    );
    header.position.set(0, 5.2, 0.95);
    g.add(header);

    const lanternGeo = new THREE.OctahedronGeometry(0.34, 0);
    for (const lx of [-3.6, 3.6]) {
      const chain = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.85, 5),
        this.sharedMats.forgedIron,
      );
      chain.position.set(lx, 4.6, 0.95);
      g.add(chain);

      const lantern = new THREE.Mesh(lanternGeo, this.sharedMats.mineLanternGlow);
      lantern.position.set(lx, 4.05, 0.95);
      lantern.scale.set(0.9, 1.35, 0.9);
      g.add(lantern);
    }

    this.landmarkGlowLights.push({
      x: wx,
      y: 4.1,
      z: wz + 0.8,
      color: 0x5cc8ff,
      intensity: 12.5,
      distance: 18,
      phase: 2.2,
    });
    this.registerLandmark(g, wx, wz, 64);
  }

  private buildMineTimberArch(xLogic: number, yLogic: number, yaw: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = yaw;

    // V9 High-Poly Sculpted Timber Mine Shoring (`mine_shoring.glb`) flanking a wide 8.2m clear corridor!
    const halfSpan = 4.1;
    const postH = 5.2;
    for (const side of [-1, 1]) {
      const shoringHolder = new THREE.Group();
      shoringHolder.position.set(side * (halfSpan + 0.45), 0, 0);
      shoringHolder.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
      mountGltfIntoGroup('env_mine_shoring', shoringHolder, {
        targetHeight: 5.1,
        albedoScale: 0.72,
        envMapIntensity: 0.95,
        cloneMaterials: false,
      });
      g.add(shoringHolder);

      // Forged iron hanging lantern on inner bracket (chain + iron hood + warm amber glass core)
      const lx = side * (halfSpan - 0.65);
      const lz = 0.35;
      const chain = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.75, 5),
        this.sharedMats.forgedIron,
      );
      chain.position.set(lx, 4.35, lz);
      g.add(chain);

      const hood = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.20, 6),
        this.sharedMats.forgedIron,
      );
      hood.position.set(lx, 3.96, lz);
      g.add(hood);

      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.12, 0.34, 6),
        this.sharedMats.mineLanternGlow,
      );
      lantern.position.set(lx, 3.70, lz);
      g.add(lantern);

      const baseCap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.14, 0.09, 6),
        this.sharedMats.forgedIron,
      );
      baseCap.position.set(lx, 3.50, lz);
      g.add(baseCap);
    }

    // Massive notched cross-header timber beam uniting both mine shoring frames
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(halfSpan * 2 + 1.8, 0.58, 0.62),
      this.sharedMats.timberDark,
    );
    beam.position.set(0, postH + 0.25, 0);
    beam.castShadow = true;
    g.add(beam);

    for (const ix of [-halfSpan, 0, halfSpan]) {
      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.68, 0.72),
        this.sharedMats.forgedIron,
      );
      strap.position.set(ix, postH + 0.25, 0);
      g.add(strap);
    }

    this.registerLandmark(g, wx, wz, 58);
  }

  private buildCrystalCluster(
    xLogic: number,
    yLogic: number,
    cyan: boolean,
    scale: number,
    phase: number,
  ): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    // Jagged dark cavern slate rock bed
    const bed = new THREE.Mesh(this.sharedGeos.rockMain, this.sharedMats.caveCliff);
    bed.position.y = 0.45 * scale;
    bed.scale.set(1.45 * scale, 0.62 * scale, 1.35 * scale);
    bed.rotation.y = phase;
    bed.castShadow = true;
    bed.receiveShadow = true;
    g.add(bed);

    const crystalMat = cyan ? this.sharedMats.crystalCyan : this.sharedMats.crystalAmethyst;
    const spireSpecs: Array<[number, number, number, number, number, number]> = [
      [0, 1.45, 0, 1.15, 1.55, 0.08],
      [0.58, 1.1, 0.35, 0.85, 1.15, 0.36],
      [-0.55, 1.05, 0.25, 0.82, 1.1, -0.34],
      [0.25, 0.9, -0.58, 0.72, 0.95, 0.28],
      [-0.38, 0.82, -0.45, 0.68, 0.85, -0.42],
      [0.75, 0.68, -0.22, 0.55, 0.72, 0.52],
    ];
    for (let i = 0; i < spireSpecs.length; i++) {
      const [sx, sy, sz, radS, hS, tilt] = spireSpecs[i];
      const spire = new THREE.Mesh(this.sharedGeos.crystalSpire, crystalMat);
      spire.position.set(sx * scale, sy * scale, sz * scale);
      spire.scale.set(radS * scale, hS * scale, radS * scale);
      spire.rotation.set((i % 2 === 0 ? 1 : -1) * tilt * 0.7, phase + i * 1.1, tilt);
      g.add(spire);
    }

    this.landmarkGlowLights.push({
      x: wx,
      y: 2.1 * scale,
      z: wz,
      color: cyan ? 0x38d9ff : 0x8662ff,
      intensity: 11.5,
      distance: 16,
      phase,
    });
    this.registerLandmark(g, wx, wz, 58);
  }

  private buildMineCartProp(xLogic: number, yLogic: number, yaw: number, cyan: boolean): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = yaw;

    // Short weathered iron mine track rails & wooden sleepers
    const sleeperGeo = new THREE.BoxGeometry(1.55, 0.09, 0.22);
    for (let i = -3; i <= 3; i++) {
      const sleeper = new THREE.Mesh(sleeperGeo, this.sharedMats.timberDark);
      sleeper.position.set(0, 0.05, i * 0.72);
      g.add(sleeper);
    }
    const railGeo = new THREE.BoxGeometry(0.09, 0.11, 5.2);
    for (const rx of [-0.52, 0.52]) {
      const rail = new THREE.Mesh(railGeo, this.sharedMats.forgedIron);
      rail.position.set(rx, 0.13, 0);
      g.add(rail);
    }

    // Tipped iron-bound wooden mine cart filled with glowing ore
    const cart = new THREE.Group();
    cart.position.set(0.15, 0.72, 0);
    cart.rotation.z = 0.24; // Dramatically derailed & tilted!

    const tub = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.85, 1.85),
      this.sharedMats.timberDark,
    );
    tub.castShadow = true;
    tub.receiveShadow = true;
    cart.add(tub);

    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(1.34, 0.14, 1.94),
      this.sharedMats.forgedIron,
    );
    rim.position.y = 0.42;
    cart.add(rim);

    const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.12, 8);
    wheelGeo.rotateZ(Math.PI * 0.5);
    for (const wxOff of [-0.62, 0.62]) {
      for (const wzOff of [-0.58, 0.58]) {
        const wheel = new THREE.Mesh(wheelGeo, this.sharedMats.forgedIron);
        wheel.position.set(wxOff, -0.45, wzOff);
        cart.add(wheel);
      }
    }

    // Glowing crystal ore chunks piled inside cart
    const oreMat = cyan ? this.sharedMats.crystalCyan : this.sharedMats.crystalAmethyst;
    for (let o = 0; o < 4; o++) {
      const ore = new THREE.Mesh(this.sharedGeos.rockShard, oreMat);
      ore.position.set((o % 2 - 0.5) * 0.42, 0.55 + (o % 2) * 0.12, (o - 1.5) * 0.36);
      ore.scale.setScalar(0.85);
      ore.rotation.set(o, o * 1.4, 0.4);
      cart.add(ore);
    }

    g.add(cart);
    this.registerLandmark(g, wx, wz, 56);
  }

  private buildCaveCliffWallCluster(xLogic: number, yLogic: number, scale: number, seed: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    // Sculpted multi-tiered subterranean cliff mass
    const main = new THREE.Mesh(this.sharedGeos.cliffCrag, this.sharedMats.caveCliff);
    main.position.set(0, 2.8 * scale, 0);
    main.scale.set(1.55 * scale, 1.75 * scale, 1.25 * scale);
    main.rotation.set(0.25, seed, 0.18);
    main.castShadow = true;
    main.receiveShadow = true;
    g.add(main);

    const flank = new THREE.Mesh(this.sharedGeos.cliffCrag, this.sharedMats.caveCliff);
    flank.position.set(2.4 * scale, 1.9 * scale, 0.6 * scale);
    flank.scale.set(1.1 * scale, 1.25 * scale, 1.05 * scale);
    flank.rotation.set(-0.2, seed + 1.3, -0.2);
    flank.castShadow = true;
    g.add(flank);

    this.registerLandmark(g, wx, wz, 66);
  }

  // ============================================================================
  // MU / LEGEND ZONE 4: 赤月熔岩魔窟 — Obsidian Gates, Magma Waterfalls & Crags
  // ============================================================================
  private buildLavaCavernCanyon(): void {
    // 1. Horned Volcanic Obsidian Canyon Gates framing roads into Lava Cavern & Abyss Lord
    this.buildObsidianCanyonGate(2360, 2495, Math.PI * 0.5 + 0.22, 1.0);
    this.buildObsidianCanyonGate(2500, 2210, 0.36, 1.0);
    this.buildObsidianCanyonGate(3480, 3190, 0.5, 1.18);

    // 2. Glowing Magma Waterfall Pillars flanking the volcanic canyon
    const waterfallSpots: Array<{ x: number; y: number; yaw: number; phase: number }> = [
      { x: 2240, y: 2320, yaw: 0.75, phase: 0.6 },
      { x: 2820, y: 2400, yaw: -0.45, phase: 2.3 },
      { x: 3080, y: 2940, yaw: 0.4, phase: 4.1 },
      { x: 3380, y: 3560, yaw: 0.95, phase: 5.8 },
      { x: 3760, y: 3240, yaw: -0.8, phase: 7.4 },
    ];
    for (const wf of waterfallSpots) {
      this.buildMagmaWaterfallPillar(wf.x, wf.y, wf.yaw, wf.phase);
    }

    // 3. Jagged Volcanic Obsidian Rim Crags enclosing outer East & South canyon edges
    const cragCoords: Array<[number, number, number]> = [
      // North canyon cliff edge along y=2030 (east of Darkwood entry road)
      [2840, 2040, 1.35],
      [3220, 2035, 1.5],
      [3620, 2040, 1.45],
      [4020, 2045, 1.55],
      // East volcanic rim wall
      [4315, 2260, 1.65],
      [4315, 2660, 1.75],
      [4315, 3060, 1.65],
      [4315, 3460, 1.75],
      [4315, 3860, 1.8],
      [4310, 4220, 1.65],
      // South volcanic rim wall
      [2340, 4315, 1.55],
      [2740, 4315, 1.65],
      [3140, 4315, 1.7],
      [3540, 4315, 1.75],
      [3940, 4315, 1.8],
    ];
    for (let i = 0; i < cragCoords.length; i++) {
      const [cx, cy, s] = cragCoords[i];
      this.buildVolcanicCragCluster(cx, cy, s, i * 1.61);
    }
  }

  private buildObsidianCanyonGate(xLogic: number, yLogic: number, yaw: number, scale: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = yaw;

    const halfSpan = 4.6 * scale;
    for (const side of [-1, 1]) {
      const px = side * halfSpan;
      // Massive volcanic basalt monolith base
      const base = new THREE.Mesh(this.sharedGeos.cliffCrag, this.sharedMats.stoneObsidian);
      base.position.set(px, 1.6 * scale, 0);
      base.scale.set(0.85 * scale, 1.05 * scale, 0.85 * scale);
      base.castShadow = true;
      g.add(base);

      // Sweeping horned obsidian spire curving inward
      const horn = new THREE.Mesh(this.sharedGeos.volcanicSpire, this.sharedMats.stoneObsidian);
      horn.position.set(px - side * 0.35 * scale, 4.4 * scale, 0);
      horn.scale.set(0.85 * scale, 1.15 * scale, 0.85 * scale);
      horn.rotation.z = side * 0.24;
      horn.castShadow = true;
      g.add(horn);

      // Glowing molten rune band circling each horn
      const emberRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.15 * scale, 0.13 * scale, 6, 8),
        this.sharedMats.emberRing,
      );
      emberRing.rotation.x = Math.PI * 0.5;
      emberRing.position.set(px - side * 0.1 * scale, 3.3 * scale, 0);
      g.add(emberRing);
    }

    // Cracked volcanic bridge arch spanning overhead (high clearance y=5.8m)
    const arch = new THREE.Mesh(
      new THREE.BoxGeometry(halfSpan * 2 + 1.2, 0.95 * scale, 1.45 * scale),
      this.sharedMats.stoneObsidian,
    );
    arch.position.set(0, 5.85 * scale, 0);
    arch.castShadow = true;
    g.add(arch);

    const fissure = new THREE.Mesh(
      new THREE.BoxGeometry(halfSpan * 1.5, 0.22 * scale, 1.52 * scale),
      this.sharedMats.emberRing,
    );
    fissure.position.set(0, 5.85 * scale, 0);
    g.add(fissure);

    this.landmarkGlowLights.push({
      x: wx,
      y: 4.5,
      z: wz,
      color: 0xff5216,
      intensity: 13.0,
      distance: 19,
      phase: xLogic * 0.01,
    });
    this.registerLandmark(g, wx, wz, 62);
  }

  private buildMagmaWaterfallPillar(xLogic: number, yLogic: number, yaw: number, phase: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);
    g.rotation.y = yaw;

    // Towering split obsidian cliff spire
    const spire = new THREE.Mesh(this.sharedGeos.volcanicSpire, this.sharedMats.stoneObsidian);
    spire.position.set(0, 3.6, -0.45);
    spire.scale.set(1.45, 1.25, 1.2);
    spire.castShadow = true;
    spire.receiveShadow = true;
    g.add(spire);

    // Blazing vertical molten magma cascade pouring down front face
    const cascadeMat = this.magmaCascadeMat ?? this.sharedMats.lavaPool;
    const stream = new THREE.Mesh(new THREE.BoxGeometry(0.88, 5.4, 0.42), cascadeMat);
    stream.position.set(0, 2.75, 0.65);
    stream.rotation.x = 0.14;
    g.add(stream);

    // Glowing molten catch basin at base
    const basinRim = new THREE.Mesh(
      new THREE.TorusGeometry(1.55, 0.24, 6, 12),
      this.sharedMats.stoneObsidian,
    );
    basinRim.rotation.x = Math.PI * 0.5;
    basinRim.position.set(0, 0.24, 1.1);
    g.add(basinRim);

    const basinPool = new THREE.Mesh(new THREE.CircleGeometry(1.45, 12), cascadeMat);
    basinPool.rotation.x = -Math.PI * 0.5;
    basinPool.position.set(0, 0.28, 1.1);
    g.add(basinPool);

    this.landmarkGlowLights.push({
      x: wx,
      y: 2.8,
      z: wz,
      color: 0xff5a14,
      intensity: 13.5,
      distance: 18,
      phase,
    });
    this.registerLandmark(g, wx, wz, 60);
  }

  private buildVolcanicCragCluster(xLogic: number, yLogic: number, scale: number, seed: number): void {
    const wx = xLogic * WORLD_SCALE;
    const wz = yLogic * WORLD_SCALE;
    const g = new THREE.Group();
    g.position.set(wx, 0, wz);

    const spire = new THREE.Mesh(this.sharedGeos.volcanicSpire, this.sharedMats.stoneObsidian);
    spire.position.set(0, 2.9 * scale, 0);
    spire.scale.set(1.25 * scale, 1.15 * scale, 1.15 * scale);
    spire.rotation.set(0.12, seed, (seed % 1 - 0.5) * 0.28);
    spire.castShadow = true;
    g.add(spire);

    const sub = new THREE.Mesh(this.sharedGeos.volcanicSpire, this.sharedMats.stoneObsidian);
    sub.position.set(1.8 * scale, 1.95 * scale, 0.8 * scale);
    sub.scale.set(0.85 * scale, 0.8 * scale, 0.85 * scale);
    sub.rotation.set(-0.18, seed + 1.4, 0.24);
    g.add(sub);

    this.registerLandmark(g, wx, wz, 66);
  }

  // ============================================================================
  // OBSTACLES (Shared geometries & materials, rich dark-fantasy silhouettes)
  // ============================================================================
  public syncObstacles(obstacles: WorldObstacle[]): void {
    const sig = `${obstacles.length}_${obstacles[0]?.id ?? ''}_${obstacles[obstacles.length - 1]?.id ?? ''}`;
    if (sig === this.obstacleSignature) return;
    this.obstacleSignature = sig;

    // Clear previous meshes if rebuilding
    this.obstaclesGroup.clear();
    this.animatedTorches = [];
    this.animatedLavaVents = [];

    for (const obs of obstacles) {
      const wx = obs.x * WORLD_SCALE;
      const wz = obs.y * WORLD_SCALE;
      const seed = hashString(obs.id);
      const scaleRadius = Math.max(0.65, (obs.radius * WORLD_SCALE) / 1.45);

      let meshGroup: THREE.Group;
      switch (obs.kind) {
        case 'pillar':
          meshGroup = this.createPillarMesh(obs.zone, seed, scaleRadius);
          break;
        case 'tree':
          meshGroup = this.createTreeMesh(seed, scaleRadius);
          break;
        case 'rock':
          meshGroup = this.createRockClusterMesh(obs.zone, seed, scaleRadius);
          break;
        case 'ruin':
          meshGroup = this.createRuinMesh(obs.zone, seed, scaleRadius);
          break;
        case 'torch':
          meshGroup = this.createTorchBrazierMesh(obs.zone, wx, wz, seed);
          break;
        case 'lava_vent':
          meshGroup = this.createLavaVentMesh(wx, wz, seed, scaleRadius);
          break;
      }

      meshGroup.position.set(wx, 0, wz);
      this.obstaclesGroup.add(meshGroup);
    }
  }

  private createPillarMesh(zone: ZoneId, seed: number, scaleR: number): THREE.Group {
    const g = new THREE.Group();
    const hScale = 0.88 + seed * 0.28;
    const rScale = Math.min(1.25, Math.max(0.85, scaleR));
    mountGltfIntoGroup('env_pillar', g, {
      targetHeight: 4.55 * hScale,
      albedoScale: 0.88,
      tintColor:
        zone === 'lavacavern'
          ? 0x6b3a30
          : zone === 'bonegrave'
            ? 0x627092
            : 0x9c9284,
      tintStrength: 0.22,
      envMapIntensity: 1.12,
      cloneMaterials: false,
    });
    g.scale.set(rScale, 1, rScale);
    g.rotation.y = Math.floor(seed * 4) * (Math.PI * 0.5);
    return g;
  }

  private createTreeMesh(seed: number, scaleR: number): THREE.Group {
    const g = new THREE.Group();
    const s = Math.min(1.42, Math.max(0.84, scaleR * (0.9 + seed * 0.25)));
    const yaw = seed * Math.PI * 2;
    const leanX = (seed - 0.5) * 0.16;
    const leanZ = (((seed * 7.3) % 1) - 0.5) * 0.16;

    // 4 Flared gnarled root buttresses gripping the forest earth
    for (let i = 0; i < 4; i++) {
      const a = yaw + (i / 4) * Math.PI * 2 + (seed - 0.5) * 0.4;
      const root = new THREE.Mesh(this.sharedGeos.treeRoot, this.sharedMats.barkDark);
      root.position.set(Math.cos(a) * 0.54 * s, 0.36 * s, Math.sin(a) * 0.54 * s);
      root.rotation.z = -Math.cos(a) * 0.72;
      root.rotation.x = Math.sin(a) * 0.72;
      root.scale.set(s, s * 0.9, s);
      root.castShadow = true;
      root.receiveShadow = true;
      g.add(root);
    }

    // Lower leaning trunk
    const trunkLower = new THREE.Mesh(this.sharedGeos.treeTrunkLower, this.sharedMats.barkDark);
    trunkLower.position.set(leanX * 0.6, 1.15 * s, leanZ * 0.6);
    trunkLower.rotation.set(leanZ, yaw, -leanX);
    trunkLower.scale.setScalar(s);
    trunkLower.castShadow = true;
    trunkLower.receiveShadow = true;
    g.add(trunkLower);

    // Upper twisted trunk segment
    const trunkUpper = new THREE.Mesh(this.sharedGeos.treeTrunkUpper, this.sharedMats.barkDark);
    trunkUpper.position.set(leanX * 1.4, 2.95 * s, leanZ * 1.4);
    trunkUpper.rotation.set(-leanZ * 0.7, yaw + 0.6, leanX * 0.8);
    trunkUpper.scale.setScalar(s);
    trunkUpper.castShadow = true;
    g.add(trunkUpper);

    // 2 Gnarled dead/mossy limbs
    for (let b = 0; b < 2; b++) {
      const ba = yaw + b * 2.5 + 0.8;
      const branch = new THREE.Mesh(this.sharedGeos.treeBranch, this.sharedMats.barkDark);
      branch.position.set(
        leanX + Math.cos(ba) * 0.58 * s,
        (2.4 + b * 0.55) * s,
        leanZ + Math.sin(ba) * 0.58 * s,
      );
      branch.rotation.z = -Math.cos(ba) * 0.95;
      branch.rotation.x = Math.sin(ba) * 0.95;
      branch.scale.setScalar(s);
      branch.castShadow = true;
      g.add(branch);
    }

    // 4 Layered jagged dark-fantasy foliage crowns
    const crownMats = [
      this.sharedMats.foliageDeep,
      this.sharedMats.foliageTeal,
      this.sharedMats.foliageMoss,
    ];
    const crownSpecs: Array<[number, number, number, number, number, number]> = [
      [leanX * 1.3, 4.15, leanZ * 1.3, 1.28, 0.88, 1.24],
      [leanX * 1.1 + 0.85, 3.55, leanZ * 1.1 - 0.55, 0.96, 0.72, 0.94],
      [leanX * 1.1 - 0.82, 3.45, leanZ * 1.1 + 0.68, 0.92, 0.68, 0.96],
      [leanX * 1.4, 5.15, leanZ * 1.4, 0.78, 0.75, 0.78],
    ];

    for (let c = 0; c < crownSpecs.length; c++) {
      const [cx, cy, cz, sx, sy, sz] = crownSpecs[c];
      const geo = c % 2 === 0 ? this.sharedGeos.treeCrownA : this.sharedGeos.treeCrownB;
      const mat = crownMats[(Math.floor(seed * 9) + c) % crownMats.length];
      const crown = new THREE.Mesh(geo, mat);
      crown.position.set(cx * s, cy * s, cz * s);
      crown.scale.set(sx * s, sy * s, sz * s);
      crown.rotation.set(seed * 1.4 + c, yaw + c * 1.3, seed * 0.8);
      crown.castShadow = true;
      crown.receiveShadow = true;
      g.add(crown);
    }

    return g;
  }

  private createRockClusterMesh(zone: ZoneId, seed: number, scaleR: number): THREE.Group {
    const g = new THREE.Group();
    const rockMat =
      zone === 'lavacavern'
        ? this.sharedMats.stoneObsidian
        : zone === 'bonegrave'
          ? this.sharedMats.stoneCryptRock
          : this.sharedMats.stoneMossRock;

    const s = Math.min(1.45, Math.max(0.75, scaleR));
    const yaw = seed * Math.PI * 2;

    // Central hero jagged boulder
    const main = new THREE.Mesh(this.sharedGeos.rockMain, rockMat);
    main.position.set(0, 0.68 * s, 0);
    main.scale.set(1.18 * s, (0.85 + seed * 0.5) * s, 1.04 * s);
    main.rotation.set(seed * 1.2, yaw, seed * 0.9);
    main.castShadow = true;
    main.receiveShadow = true;
    g.add(main);

    // 2 Flanking angular sub-boulders
    for (let i = 0; i < 2; i++) {
      const a = yaw + i * 2.35 + 0.5;
      const sub = new THREE.Mesh(this.sharedGeos.rockSub, rockMat);
      sub.position.set(Math.cos(a) * 0.82 * s, 0.42 * s, Math.sin(a) * 0.82 * s);
      sub.scale.set(1.15 * s, (0.72 + i * 0.25) * s, 0.92 * s);
      sub.rotation.set(i + seed, a, seed * 1.4);
      sub.castShadow = true;
      sub.receiveShadow = true;
      g.add(sub);
    }

    // 2 Small rubble shards nestled at base
    for (let i = 0; i < 2; i++) {
      const a = yaw + i * 3.1 + 1.8;
      const shard = new THREE.Mesh(this.sharedGeos.rockShard, rockMat);
      shard.position.set(Math.cos(a) * 1.05 * s, 0.2 * s, Math.sin(a) * 1.05 * s);
      shard.scale.set(s, s * 0.65, s);
      shard.rotation.set(seed * 2, a, i);
      shard.castShadow = true;
      g.add(shard);
    }

    return g;
  }

  private createRuinMesh(zone: ZoneId, seed: number, scaleR: number): THREE.Group {
    const g = new THREE.Group();
    const s = Math.min(1.25, Math.max(0.85, scaleR));
    const archetype = Math.floor(seed * 3);
    const ruinStonePbr = loadPolyHavenPbrSet('stone_wall', 2, 2);
    const tint = zone === 'bonegrave' ? 0x5c6888 : zone === 'lavacavern' ? 0x6b3a30 : 0x857c70;

    if (archetype === 0) {
      // Archetype A (V9 AAA): High-poly sunken gothic stone altar (`sunken_altar.glb`)
      mountGltfIntoGroup('env_sunken_altar', g, {
        targetHeight: 1.95 * s,
        replaceAlbedoMap: ruinStonePbr.map,
        overrideNormalMap: ruinStonePbr.normalMap,
        overrideRoughnessMap: ruinStonePbr.roughnessMap,
        albedoScale: 0.68,
        tintColor: tint,
        tintStrength: 0.32,
        roughnessFloor: 0.84,
        envMapIntensity: 1.05,
        cloneMaterials: false,
      });
    } else if (archetype === 1) {
      // Archetype B (V9 AAA): Twin tilted broken Gothic shackle pillars
      for (const side of [-1, 1]) {
        const pHolder = new THREE.Group();
        pHolder.position.set(side * 1.1 * s, 0, 0);
        pHolder.rotation.z = side * (0.06 + seed * 0.08);
        mountGltfIntoGroup('env_pillar', pHolder, {
          targetHeight: (side < 0 ? 3.25 : 2.65) * s,
          albedoScale: 0.78,
          tintColor: tint,
          tintStrength: 0.25,
          envMapIntensity: 1.08,
          cloneMaterials: false,
        });
        g.add(pHolder);
      }
    } else {
      // Archetype C (V9 AAA): Leaning Gothic crypt monolith crowned with glowing rune crystal
      const mHolder = new THREE.Group();
      mHolder.rotation.z = (seed - 0.5) * 0.12;
      mountGltfIntoGroup('env_pillar', mHolder, {
        targetHeight: 3.4 * s,
        albedoScale: 0.78,
        tintColor: tint,
        tintStrength: 0.28,
        envMapIntensity: 1.08,
        cloneMaterials: false,
      });
      g.add(mHolder);

      const tip = new THREE.Mesh(
        this.sharedGeos.ruinObeliskTip,
        zone === 'bonegrave' ? this.sharedMats.runeStoneGlow : this.sharedMats.brassTrim,
      );
      tip.position.set(0, 3.62 * s, 0);
      tip.rotation.y = Math.PI * 0.25;
      tip.scale.setScalar(s * 0.9);
      g.add(tip);
    }

    g.rotation.y = seed * Math.PI * 2;
    return g;
  }

  private createTorchBrazierMesh(zone: ZoneId, wx: number, wz: number, seed: number): THREE.Group {
    const g = new THREE.Group();
    const isNecro = zone === 'bonegrave';

    // V7 AAA High-Poly Sculpted Forged-Iron Brazier (`brazier.glb`)
    mountGltfIntoGroup('env_brazier', g, {
      targetHeight: 1.92,
      albedoScale: 0.88,
      envMapIntensity: 1.18,
      cloneMaterials: false,
    });

    const coals = new THREE.Mesh(
      this.sharedGeos.torchCoals,
      isNecro ? this.sharedMats.coalsNecro : this.sharedMats.coalsHot,
    );
    coals.position.y = 1.76;
    coals.scale.set(1.22, 0.52, 1.22);
    g.add(coals);

    // Layered animated 3D flame meshes (outer + bright inner core)
    const outerFlame = new THREE.Mesh(
      this.sharedGeos.flameOuter,
      isNecro ? this.sharedMats.flameOuterNecro : this.sharedMats.flameOuterWarm,
    );
    outerFlame.position.y = 2.26;
    g.add(outerFlame);

    const innerFlame = new THREE.Mesh(
      this.sharedGeos.flameInner,
      isNecro ? this.sharedMats.flameInnerNecro : this.sharedMats.flameInnerWarm,
    );
    innerFlame.position.y = 2.16;
    g.add(innerFlame);

    this.animatedTorches.push({
      x: wx,
      z: wz,
      outerFlame,
      innerFlame,
      phase: seed * Math.PI * 20,
      isNecro,
    });

    return g;
  }

  private createLavaVentMesh(wx: number, wz: number, seed: number, scaleR: number): THREE.Group {
    const g = new THREE.Group();
    const s = Math.min(1.4, Math.max(0.8, scaleR));

    const mound = new THREE.Mesh(this.sharedGeos.ventMound, this.sharedMats.stoneObsidian);
    mound.position.y = 0.28 * s;
    mound.scale.set(s, s, s);
    mound.castShadow = true;
    mound.receiveShadow = true;
    g.add(mound);

    const rim = new THREE.Mesh(this.sharedGeos.ventRim, this.sharedMats.emberRing);
    rim.rotation.x = Math.PI * 0.5;
    rim.position.y = 0.54 * s;
    rim.scale.setScalar(s);
    g.add(rim);

    const pool = new THREE.Mesh(this.sharedGeos.ventPool, this.sharedMats.lavaPool);
    pool.rotation.x = -Math.PI * 0.5;
    pool.position.y = 0.56 * s;
    pool.scale.setScalar(s);
    g.add(pool);

    // 3 Jagged volcanic obsidian shards ringing the crater
    for (let i = 0; i < 3; i++) {
      const a = seed * Math.PI * 2 + (i / 3) * Math.PI * 2;
      const shard = new THREE.Mesh(this.sharedGeos.rockShard, this.sharedMats.stoneObsidian);
      shard.position.set(Math.cos(a) * 1.15 * s, 0.25 * s, Math.sin(a) * 1.15 * s);
      shard.scale.set(0.85 * s, 1.1 * s, 0.85 * s);
      shard.rotation.set(0.25, a, 0.2);
      g.add(shard);
    }

    this.animatedLavaVents.push({
      x: wx,
      z: wz,
      poolMesh: pool,
      phase: seed * Math.PI * 16,
    });

    return g;
  }

  // ============================================================================
  // ANCIENT 3D WAYPOINTS
  // ============================================================================
  public syncWaypoints(waypoints: WaypointEntity[]): void {
    const sig = waypoints.map((w) => `${w.id}:${w.x},${w.y}`).join('|');
    if (sig === this.waypointSignature) return;
    this.waypointSignature = sig;

    this.waypointsGroup.clear();
    this.waypointRigs = [];

    const sigilTex = createSigilTexture('#68ecff', '#ffd97a', 12, 'arcane');
    const platformGeo = new THREE.CylinderGeometry(2.35, 2.75, 0.26, 8);
    const padGeo = new THREE.CylinderGeometry(1.75, 1.95, 0.14, 8);
    const crystalGeo = new THREE.OctahedronGeometry(0.42, 0);
    const haloGeo = new THREE.TorusGeometry(0.86, 0.042, 10, 28);
    const sigilGeo = new THREE.PlaneGeometry(4.4, 4.4);
    const beamGeo = new THREE.CylinderGeometry(0.42, 0.92, 6.2, 14, 1, true);

    for (const wp of waypoints) {
      const wx = wp.x * WORLD_SCALE;
      const wz = wp.y * WORLD_SCALE;
      const grp = new THREE.Group();
      grp.position.set(wx, 0, wz);

      // Tiered octagonal carved stone altar platform
      const plat = new THREE.Mesh(platformGeo, this.sharedMats.stoneSanctuary);
      plat.position.y = 0.13;
      plat.receiveShadow = true;
      plat.castShadow = true;
      grp.add(plat);

      const pad = new THREE.Mesh(padGeo, this.sharedMats.stoneBonegrave);
      pad.position.y = 0.3;
      pad.receiveShadow = true;
      grp.add(pad);

      // 4 Sculpted High-Poly Gothic Stone Rune Monoliths (V8 replaces blocky boxes!)
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const obeliskHolder = new THREE.Group();
        obeliskHolder.position.set(Math.cos(a) * 2.08, 0.16, Math.sin(a) * 2.08);
        obeliskHolder.rotation.y = -a + Math.PI * 0.5;
        mountGltfIntoGroup('env_pillar', obeliskHolder, {
          targetHeight: 2.35,
          albedoScale: 0.78,
          tintColor: 0x7b7880,
          tintStrength: 0.26,
          envMapIntensity: 1.12,
          cloneMaterials: false,
        });
        grp.add(obeliskHolder);
      }

      // Deep Translucent Sapphire Arcane Core + Twin Etched Bronze Astrolabe Rings (zero white blowout!)
      const crystalMat = new THREE.MeshStandardMaterial({
        color: '#2c4a6e',
        roughness: 0.16,
        metalness: 0.42,
        envMapIntensity: 1.65,
        emissive: new THREE.Color('#18385c'),
        emissiveIntensity: 0.32,
        transparent: true,
        opacity: 0.88,
      });
      const crystal = new THREE.Mesh(crystalGeo, crystalMat);
      crystal.position.y = 2.45;
      crystal.scale.set(0.85, 1.52, 0.85);
      crystal.castShadow = true;
      grp.add(crystal);

      // Tilted orbiting gilded/arcane astrolabe ring
      const haloMat = new THREE.MeshBasicMaterial({
        color: '#6e7e94',
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const haloRing = new THREE.Mesh(haloGeo, haloMat);
      haloRing.position.y = 2.45;
      haloRing.rotation.x = Math.PI * 0.38;
      const innerGimbal = new THREE.Mesh(
        new THREE.TorusGeometry(0.64, 0.028, 8, 24),
        this.sharedMats.brassTrim,
      );
      innerGimbal.rotation.y = Math.PI * 0.42;
      haloRing.add(innerGimbal);
      grp.add(haloRing);

      // Concentric glowing ground rune ring
      const sigilMat = new THREE.MeshBasicMaterial({
        map: sigilTex,
        color: '#4e5d75',
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const floorSigil = new THREE.Mesh(sigilGeo, sigilMat);
      floorSigil.rotation.x = -Math.PI * 0.5;
      floorSigil.position.y = 0.39;
      grp.add(floorSigil);

      // Subtle vertical spirit beacon column (visible when unlocked)
      const beamMat = new THREE.MeshBasicMaterial({
        color: '#68ecff',
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = 4.1;
      grp.add(beam);

      this.waypointsGroup.add(grp);
      this.waypointRigs.push({
        id: wp.id,
        x: wx,
        z: wz,
        crystal,
        haloRing,
        floorSigil,
        beam,
        crystalMat,
        haloMat,
        sigilMat,
        beamMat,
        unlocked: false,
      });
    }
  }

  // ============================================================================
  // ABYSSAL RIFT COSMIC TEMPLE ARENA
  // ============================================================================
  private buildRiftArena(): void {
    const cx = RIFT_ARENA.centerX * WORLD_SCALE; // 110m
    const cz = RIFT_ARENA.centerY * WORLD_SCALE; // 110m
    const r = RIFT_ARENA.radius * WORLD_SCALE; // 37m

    const arena = new THREE.Group();
    arena.position.set(cx, 0, cz);

    // Main circular dark carved obsidian temple stone floor (restrained subtle inlays)
    const riftTex = this.textures.rift;
    this.riftFloorMat = new THREE.MeshStandardMaterial({
      map: cloneWithRepeat(riftTex.map, 10, 10),
      bumpMap: cloneWithRepeat(riftTex.bumpMap, 10, 10),
      bumpScale: 0.16,
      roughnessMap: cloneWithRepeat(riftTex.roughnessMap, 10, 10),
      roughness: 0.86,
      metalness: 0.22,
      emissiveMap: riftTex.emissiveMap ? cloneWithRepeat(riftTex.emissiveMap, 10, 10) : undefined,
      emissive: new THREE.Color('#9c8266'),
      emissiveIntensity: 0.28,
    });
    const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(r, 64), this.riftFloorMat);
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.receiveShadow = true;
    arena.add(floorMesh);

    // Deep bevelled obsidian floating temple foundation descending into the void
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: '#181226',
      roughness: 0.58,
      metalness: 0.42,
      flatShading: true,
    });
    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(r + 0.4, 0.75, 8, 48), obsidianMat);
    rimRing.rotation.x = Math.PI * 0.5;
    rimRing.position.y = 0.1;
    rimRing.receiveShadow = true;
    arena.add(rimRing);

    const underPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 0.9, r * 0.72, 4.6, 24),
      obsidianMat,
    );
    underPlinth.position.y = -2.35;
    arena.add(underPlinth);

    // Dynamic accent gilded-arcane trim material (shifts violet -> crimson-gold -> emerald-gold)
    this.riftAccentMat = new THREE.MeshStandardMaterial({
      color: '#e8be66',
      roughness: 0.28,
      metalness: 0.78,
      emissive: new THREE.Color('#9b5cff'),
      emissiveIntensity: 0.85,
    });

    const outerGoldTrim = new THREE.Mesh(
      new THREE.TorusGeometry(r - 0.35, 0.18, 6, 64),
      this.riftAccentMat,
    );
    outerGoldTrim.rotation.x = Math.PI * 0.5;
    outerGoldTrim.position.y = 0.22;
    arena.add(outerGoldTrim);

    // Shared glowing crystal material for monolith crowns
    this.riftCrystalMat = new THREE.MeshStandardMaterial({
      color: '#d8beff',
      roughness: 0.16,
      metalness: 0.22,
      emissive: new THREE.Color('#9b5cff'),
      emissiveIntensity: 2.1,
    });

    // 12 Towering Gothic Obsidian Monoliths ringing the perimeter
    const monoBaseGeo = new THREE.BoxGeometry(2.6, 0.9, 2.6);
    const monoShaftGeo = new THREE.CylinderGeometry(0.75, 1.18, 8.6, 6);
    const monoProngGeo = new THREE.BoxGeometry(0.32, 2.1, 0.42);
    const monoCrystalGeo = new THREE.OctahedronGeometry(0.78, 0);
    const monoBandGeo = new THREE.TorusGeometry(1.06, 0.12, 6, 6);

    const monolithCount = 12;
    for (let i = 0; i < monolithCount; i++) {
      const a = (i / monolithCount) * Math.PI * 2;
      const mg = new THREE.Group();
      const dist = r - 0.85;
      mg.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
      mg.rotation.y = -a + Math.PI * 0.5;

      const base = new THREE.Mesh(monoBaseGeo, obsidianMat);
      base.position.y = 0.45;
      base.castShadow = true;
      base.receiveShadow = true;
      mg.add(base);

      const shaft = new THREE.Mesh(monoShaftGeo, obsidianMat);
      shaft.position.y = 4.9;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      mg.add(shaft);

      // Two gilded arcane binding collars
      for (const bandY of [3.2, 6.8]) {
        const band = new THREE.Mesh(monoBandGeo, this.riftAccentMat);
        band.rotation.x = Math.PI * 0.5;
        band.position.y = bandY;
        mg.add(band);
      }

      // Twin obsidian crown prongs cradling floating crystal
      for (const side of [-0.62, 0.62]) {
        const prong = new THREE.Mesh(monoProngGeo, obsidianMat);
        prong.position.set(side, 9.75, 0);
        prong.rotation.z = side > 0 ? -0.18 : 0.18;
        mg.add(prong);
      }

      const crystal = new THREE.Mesh(monoCrystalGeo, this.riftCrystalMat);
      crystal.position.y = 10.2;
      crystal.scale.set(0.85, 1.55, 0.85);
      mg.add(crystal);

      this.riftMonolithCrystals.push({
        mesh: crystal,
        baseY: 10.2,
        phase: i * 0.55,
      });

      arena.add(mg);
    }

    // 2 Sleek, translucent minimalist arcane filigree rings (keeps arena center dark & crisp!)
    const ringSpecs: Array<{ radius: number; y: number; speed: number; opacity: number }> = [
      { radius: r * 0.92, y: 0.05, speed: 0.055, opacity: 0.34 },
      { radius: r * 0.62, y: 0.06, speed: -0.09, opacity: 0.28 },
    ];
    const sleekRingTex = createRiftRingTexture();

    for (const spec of ringSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        map: sleekRingTex,
        color: new THREE.Color('#c8a258'),
        transparent: true,
        opacity: spec.opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(spec.radius * 2, spec.radius * 2), mat);
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.position.y = spec.y;
      arena.add(mesh);
      this.riftRings.push({ mesh, mat, speed: spec.speed });
    }

    // Sleek 36-segment diegetic progress arc nestled cleanly near the outer rim (r * 0.88)
    const segCount = 36;
    const segGeo = new THREE.BoxGeometry(1.55, 0.05, 0.22);
    const progRadius = r * 0.88;
    for (let i = 0; i < segCount; i++) {
      const a = (i / segCount) * Math.PI * 2 - Math.PI * 0.5;
      const mat = new THREE.MeshStandardMaterial({
        color: '#221c30',
        roughness: 0.45,
        metalness: 0.45,
        emissive: new THREE.Color('#181226'),
        emissiveIntensity: 0.12,
        transparent: true,
        opacity: 0.55,
      });
      const seg = new THREE.Mesh(segGeo, mat);
      seg.position.set(Math.cos(a) * progRadius, 0.06, Math.sin(a) * progRadius);
      seg.rotation.y = -a + Math.PI * 0.5;
      arena.add(seg);
      this.riftProgressSegments.push(mat);
    }

    // Floating abyssal obsidian monolith shards orbiting outside the floating temple
    const shardGeo = new THREE.DodecahedronGeometry(1.6, 0);
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2;
      const dist = r + 7.5 + (i % 4) * 5.2;
      const baseY = -2.2 + (i % 5) * 2.4;
      const rock = new THREE.Mesh(shardGeo, obsidianMat);
      const sx = 0.7 + ((i * 37) % 10) * 0.14;
      const sy = 1.2 + ((i * 19) % 10) * 0.18;
      rock.scale.set(sx, sy, sx * 0.85);
      rock.position.set(Math.cos(angle) * dist, baseY, Math.sin(angle) * dist);
      arena.add(rock);

      this.riftFloatingRocks.push({
        mesh: rock,
        angle,
        radius: dist,
        baseY,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.025 + (i % 3) * 0.012),
        bobPhase: i * 1.1,
      });
    }

    this.riftGroup.add(arena);
  }

  // ============================================================================
  // PER-FRAME UPDATE (Atmosphere, Shadows, Pooled Lights, Animated Props & Rift)
  // ============================================================================
  public update(state: WorldState, time: number): void {
    const inRift = state.rift.active;
    this.overworldGroup.visible = !inRift;
    this.riftGroup.visible = inRift;

    const heroX = state.player.x * WORLD_SCALE;
    const heroZ = state.player.y * WORLD_SCALE;
    const teleported = Math.hypot(heroX - this.lastHeroX, heroZ - this.lastHeroZ) > 16;
    this.lastHeroX = heroX;
    this.lastHeroZ = heroZ;

    // 1. Dynamic Atmosphere & Lighting Tint
    const atmosKey: keyof typeof BIOME_ATMOSPHERE = inRift
      ? state.rift.cleared
        ? 'rift_clear'
        : state.rift.guardianSpawned
          ? 'rift_boss'
          : 'rift'
      : state.currentZone;
    const targetAtmos = BIOME_ATMOSPHERE[atmosKey];
    const blend = !this.initializedAtmosphere || teleported ? 1.0 : 0.045;
    this.initializedAtmosphere = true;

    this.bgColor.lerp(targetAtmos.bg, blend);
    this.fog.color.lerp(targetAtmos.fog, blend);
    this.fog.density += (targetAtmos.fogDensity - this.fog.density) * blend;

    this.hemiLight.color.lerp(targetAtmos.hemiSky, blend);
    this.hemiLight.groundColor.lerp(targetAtmos.hemiGround, blend);
    this.hemiLight.intensity += (targetAtmos.hemiIntensity - this.hemiLight.intensity) * blend;

    this.dirLight.color.lerp(targetAtmos.dirColor, blend);
    this.dirLight.intensity += (targetAtmos.dirIntensity - this.dirLight.intensity) * blend;

    // Snap directional shadow camera frustum around hero in 0.5m increments to eliminate shadow crawl
    const snapX = Math.round(heroX * 2) * 0.5;
    const snapZ = Math.round(heroZ * 2) * 0.5;
    this.dirLight.position.set(snapX + 18, 34, snapZ + 14);
    this.dirLight.target.position.set(snapX, 0, snapZ);
    this.dirLight.target.updateMatrixWorld();

    // Update 3-point back-rim DirectionalLight opposite key sun/torch for crisp dark-fantasy silhouettes
    const rimHex = inRift
      ? 0xb484ff
      : state.currentZone === 'lavacavern'
        ? 0xff5a22
        : state.currentZone === 'darkwood'
          ? 0x62cca4
          : 0x7aa8ff;
    this.rimLight.color.lerp(this.tmpColor.setHex(rimHex), blend);
    this.rimLight.position.set(snapX - 20, 18, snapZ - 18);
    this.rimLight.target.position.set(snapX, 1.2, snapZ);
    this.rimLight.target.updateMatrixWorld();

    // Animate biome-aware 3D GPU atmospheric motes drifting around hero
    this.updateAmbientMotes(state, time, heroX, heroZ, blend);

    // Warm Diablo hero torch light with organic flame flicker
    const heroFlicker =
      1.0 + Math.sin(time * 9.5) * 0.055 + Math.sin(time * 21.3) * 0.035;
    this.heroTorchLight.color.lerp(targetAtmos.heroLightColor, blend);
    this.heroTorchLight.intensity = targetAtmos.heroLightIntensity * heroFlicker;
    this.heroTorchLight.position.set(heroX, 3.35, heroZ + 0.45);

    // 2. Branch: Overworld vs Abyssal Rift animations & pooled lighting
    if (inRift) {
      this.updateRift(state, time);
      this.updateRiftPooledLights(state, time, heroX, heroZ);
    } else {
      this.updateOverworldAnimations(state, time, heroX, heroZ);
      this.updateOverworldPooledLights(state, time, heroX, heroZ, teleported);
    }
  }

  private updateAmbientMotes(
    state: WorldState,
    time: number,
    heroX: number,
    heroZ: number,
    blend: number,
  ): void {
    if (!this.ambientMotes || !this.ambientMotesMat || !this.ambientMoteSeeds) return;

    const inRift = state.rift.active;
    const moteHex = inRift
      ? 0xc488ff
      : state.currentZone === 'lavacavern'
        ? 0xff7426
        : state.currentZone === 'darkwood'
          ? 0x7affb8
          : state.currentZone === 'bonegrave'
            ? 0x88b8ff
            : 0xffd688;
    const riseSpeed = state.currentZone === 'lavacavern' ? 1.45 : inRift ? 0.85 : 0.42;

    this.tgtMoteColor.setHex(moteHex);
    this.curMoteColor.lerp(this.tgtMoteColor, blend);
    this.ambientMotesMat.color.copy(this.curMoteColor);
    this.ambientMotesMat.opacity =
      state.currentZone === 'lavacavern' ? 0.78 : state.currentZone === 'sanctuary' ? 0.52 : 0.65;

    const posAttr = this.ambientMotes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const seeds = this.ambientMoteSeeds;
    const count = seeds.length / 4;

    for (let i = 0; i < count; i++) {
      const sx = seeds[i * 4];
      const sy = seeds[i * 4 + 1];
      const sz = seeds[i * 4 + 2];
      const ph = seeds[i * 4 + 3];

      const y = ((sy + time * riseSpeed) % 7.2) + 0.35;
      const swayX = Math.sin(time * 0.85 + ph) * 0.85;
      const swayZ = Math.cos(time * 0.72 + ph * 1.3) * 0.85;

      arr[i * 3] = heroX + sx + swayX;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = heroZ + sz + swayZ;
    }
    posAttr.needsUpdate = true;
  }

  private updateOverworldAnimations(
    state: WorldState,
    time: number,
    heroX: number,
    heroZ: number,
  ): void {
    // Subtle magma river & waterfall breathing in Lava Cavern
    if (this.lavaFloorMat) {
      this.lavaFloorMat.emissiveIntensity = 1.42 + Math.sin(time * 2.3) * 0.24;
    }
    if (this.magmaCascadeMat) {
      this.magmaCascadeMat.emissiveIntensity = 2.15 + Math.sin(time * 4.2) * 0.35;
    }

    // Distance-cull MU / Legend architectural landmarks beyond their cull radius (~58-66m) for peak FPS
    for (let i = 0; i < this.distanceCulledLandmarks.length; i++) {
      const lm = this.distanceCulledLandmarks[i];
      const dx = lm.x - heroX;
      const dz = lm.z - heroZ;
      lm.obj.visible = dx * dx + dz * dz <= lm.cullRadiusSq;
    }

    // Sanctuary Grand Plaza sacred sigil rotation & golden breath
    if (this.sanctuarySigilMesh) {
      this.sanctuarySigilMesh.rotation.z = time * 0.055;
      const mat = this.sanctuarySigilMesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.48 + Math.sin(time * 1.9) * 0.1;
    }

    // Boss ritual arena sigils
    for (const bs of this.bossSigils) {
      bs.mesh.rotation.z = time * bs.speed;
      const mat = bs.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = bs.baseOpacity + Math.sin(time * 2.6) * 0.12;
    }

    // Distance-cull far overworld obstacle meshes (>46m from hero) to slash GPU/shadow cost
    const obsCullSq = 46 * 46;
    const obsChildren = this.obstaclesGroup.children;
    for (let i = 0; i < obsChildren.length; i++) {
      const child = obsChildren[i];
      const dx = child.position.x - heroX;
      const dz = child.position.z - heroZ;
      child.visible = dx * dx + dz * dz <= obsCullSq;
    }

    // Animated flickering 3D torch flames & landmark campfires/watchtower braziers (cull beyond 46m)
    const cullSq = 46 * 46;
    const animateTorchList = (list: AnimatedTorchRef[]) => {
      for (const t of list) {
        const dx = t.x - heroX;
        const dz = t.z - heroZ;
        if (dx * dx + dz * dz > cullSq) continue;

        const bs = t.baseScale ?? 1.0;
        const f1 = Math.sin(time * 13.5 + t.phase);
        const f2 = Math.sin(time * 23.0 + t.phase * 1.7);
        const scaleY = (0.88 + f1 * 0.16 + f2 * 0.08) * bs;
        const scaleXZ = (0.94 - f1 * 0.08) * bs;

        t.outerFlame.scale.set(scaleXZ, scaleY, scaleXZ);
        t.outerFlame.rotation.y = time * 2.6 + t.phase;
        t.outerFlame.rotation.z = f2 * 0.12;

        t.innerFlame.scale.set(scaleXZ * 0.95, (0.85 + f2 * 0.2) * bs, scaleXZ * 0.95);
        t.innerFlame.rotation.y = -time * 3.4 + t.phase;
      }
    };
    animateTorchList(this.animatedTorches);
    animateTorchList(this.landmarkTorches);

    // Pulsing lava vent craters
    for (const v of this.animatedLavaVents) {
      const dx = v.x - heroX;
      const dz = v.z - heroZ;
      if (dx * dx + dz * dz > cullSq) continue;
      const pulse = 0.94 + Math.sin(time * 3.1 + v.phase) * 0.08;
      v.poolMesh.scale.setScalar(pulse);
    }

    // Waypoint unlocked/locked animations
    const unlockedSet = state.player.unlockedWaypoints;
    for (const wp of this.waypointRigs) {
      const isUnlocked = unlockedSet.includes(wp.id);
      if (isUnlocked !== wp.unlocked) {
        wp.unlocked = isUnlocked;
        if (isUnlocked) {
          wp.crystalMat.color.set('#38a8e8');
          wp.crystalMat.emissive.set('#1c88e0');
          wp.crystalMat.emissiveIntensity = 0.78;
          wp.haloMat.color.set('#e8be66');
          wp.haloMat.opacity = 0.62;
          wp.sigilMat.color.set('#64dcff');
          wp.sigilMat.opacity = 0.62;
          wp.beamMat.opacity = 0.09;
        } else {
          wp.crystalMat.color.set('#2c4a6e');
          wp.crystalMat.emissive.set('#18385c');
          wp.crystalMat.emissiveIntensity = 0.28;
          wp.haloMat.color.set('#5a6a80');
          wp.haloMat.opacity = 0.24;
          wp.sigilMat.color.set('#4e5d75');
          wp.sigilMat.opacity = 0.22;
          wp.beamMat.opacity = 0.0;
        }
      }

      if (isUnlocked) {
        wp.crystal.position.y = 2.52 + Math.sin(time * 2.4) * 0.22;
        wp.crystal.rotation.y = time * 1.45;
        wp.haloRing.position.y = wp.crystal.position.y;
        wp.haloRing.rotation.z = time * 1.8;
        wp.floorSigil.rotation.z = -time * 0.38;
        wp.beamMat.opacity = 0.12 + Math.sin(time * 3.0) * 0.04;
      } else {
        wp.crystal.position.y = 2.38;
        wp.crystal.rotation.y = time * 0.2;
      }
    }
  }

  private updateOverworldPooledLights(
    state: WorldState,
    time: number,
    heroX: number,
    heroZ: number,
    instantSnap: boolean,
  ): void {
    const candidates: LightCandidate[] = [];
    const maxDistSq = 34 * 34;

    // Nearby Torches & Landmark Campfires/Watchtower Braziers
    const collectTorches = (list: AnimatedTorchRef[]) => {
      for (const t of list) {
        const dx = t.x - heroX;
        const dz = t.z - heroZ;
        const distSq = dx * dx + dz * dz;
        if (distSq > maxDistSq) continue;
        const flick = 1.0 + Math.sin(time * 14 + t.phase) * 0.14;
        candidates.push({
          x: t.x,
          y: 2.85,
          z: t.z,
          color: t.isNecro ? 0x6c8cff : 0xff8c30,
          intensity: (t.isNecro ? 9.5 : 11.5) * flick,
          distance: 15,
          distSq,
        });
      }
    };
    collectTorches(this.animatedTorches);
    collectTorches(this.landmarkTorches);

    // Nearby Lava Vents
    for (const v of this.animatedLavaVents) {
      const dx = v.x - heroX;
      const dz = v.z - heroZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > maxDistSq) continue;
      const pulse = 1.0 + Math.sin(time * 3.4 + v.phase) * 0.16;
      candidates.push({
        x: v.x,
        y: 1.45,
        z: v.z,
        color: 0xff4e14,
        intensity: 13.0 * pulse,
        distance: 17,
        distSq,
      });
    }

    // Landmark Atmospheric Lights (Town buildings, Cave crystals, Magma waterfalls)
    for (let i = 0; i < this.landmarkGlowLights.length; i++) {
      const gl = this.landmarkGlowLights[i];
      const dx = gl.x - heroX;
      const dz = gl.z - heroZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > maxDistSq) continue;
      const pulse = 1.0 + Math.sin(time * 3.1 + gl.phase) * 0.14;
      candidates.push({
        x: gl.x,
        y: gl.y,
        z: gl.z,
        color: gl.color,
        intensity: gl.intensity * pulse,
        distance: gl.distance,
        distSq: distSq * 0.82,
      });
    }

    // Unlocked Waypoints
    for (const wp of this.waypointRigs) {
      if (!wp.unlocked) continue;
      const dx = wp.x - heroX;
      const dz = wp.z - heroZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > maxDistSq) continue;
      candidates.push({
        x: wp.x,
        y: 2.9,
        z: wp.z,
        color: 0x62e8ff,
        intensity: 11.0,
        distance: 16,
        distSq: distSq * 0.75, // Slight priority boost for landmarks
      });
    }

    // Active Shrines
    for (const inter of state.interactables) {
      if (inter.opened || inter.kind !== 'shrine' || !inter.shrineKind) continue;
      const ix = inter.x * WORLD_SCALE;
      const iz = inter.y * WORLD_SCALE;
      const dx = ix - heroX;
      const dz = iz - heroZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > maxDistSq) continue;
      const shrineColor = this.tmpColor.set(SHRINE_META[inter.shrineKind].color).getHex();
      candidates.push({
        x: ix,
        y: 2.4,
        z: iz,
        color: shrineColor,
        intensity: 12.0,
        distance: 15,
        distSq: distSq * 0.65,
      });
    }

    // Active Bosses (dramatic boss spotlight aura!)
    for (const enemy of state.enemies) {
      if (enemy.tier !== 'boss' || enemy.hp <= 0) continue;
      const ex = enemy.x * WORLD_SCALE;
      const ez = enemy.y * WORLD_SCALE;
      const dx = ex - heroX;
      const dz = ez - heroZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > maxDistSq) continue;
      const bossColor = this.tmpColor.set(enemy.accentColor).getHex();
      candidates.push({
        x: ex,
        y: 3.4,
        z: ez,
        color: bossColor,
        intensity: 15.5,
        distance: 20,
        distSq: distSq * 0.4, // High priority for Boss presence
      });
    }

    candidates.sort((a, b) => a.distSq - b.distSq);

    for (let i = 0; i < this.pooledLights.length; i++) {
      const pl = this.pooledLights[i];
      const cand = candidates[i];
      if (!cand) {
        pl.intensity += (0 - pl.intensity) * 0.15;
        continue;
      }

      const jumpDist = Math.hypot(pl.position.x - cand.x, pl.position.z - cand.z);
      const snap = instantSnap || jumpDist > 9 || pl.intensity < 0.25;
      if (snap) {
        pl.position.set(cand.x, cand.y, cand.z);
        pl.color.setHex(cand.color);
        pl.distance = cand.distance;
        pl.intensity = cand.intensity;
      } else {
        this.tmpVec.set(cand.x, cand.y, cand.z);
        this.tmpColor.setHex(cand.color);
        pl.position.lerp(this.tmpVec, 0.18);
        pl.color.lerp(this.tmpColor, 0.16);
        pl.distance = cand.distance;
        pl.intensity += (cand.intensity - pl.intensity) * 0.18;
      }
    }
  }

  private updateRift(state: WorldState, time: number): void {
    const rift = state.rift;

    // Dynamic phase color shifting (restrained dark-fantasy palette):
    // Warm burnished gold & muted violet -> deep crimson-gold (Guardian) -> serene emerald-gold (Cleared)
    if (rift.cleared) {
      this.tgtRiftPrimary.set('#38d98c');
      this.tgtRiftAccent.set('#d9bc62');
    } else if (rift.guardianSpawned) {
      this.tgtRiftPrimary.set('#b82830');
      this.tgtRiftAccent.set('#d4893b');
    } else {
      this.tgtRiftPrimary.set('#7a58b8');
      this.tgtRiftAccent.set('#c9a255');
    }

    this.curRiftPrimary.lerp(this.tgtRiftPrimary, 0.06);
    this.curRiftAccent.lerp(this.tgtRiftAccent, 0.06);

    const speedMult = rift.guardianSpawned && !rift.cleared ? 1.55 : rift.cleared ? 0.65 : 1.0;
    const pulse = 1.0 + Math.sin(time * (rift.guardianSpawned && !rift.cleared ? 4.2 : 2.1)) * 0.12;

    if (this.riftFloorMat) {
      this.riftFloorMat.emissive.copy(this.curRiftAccent);
      this.riftFloorMat.emissiveIntensity = 0.26 * pulse;
    }

    if (this.riftCrystalMat) {
      this.riftCrystalMat.emissive.copy(this.curRiftPrimary);
      this.riftCrystalMat.emissiveIntensity = 1.55 * pulse;
    }

    if (this.riftAccentMat) {
      this.riftAccentMat.color.copy(this.curRiftAccent);
      this.riftAccentMat.emissive.copy(this.curRiftPrimary);
      this.riftAccentMat.emissiveIntensity = 0.52 * pulse;
    }

    // Rotate sleek outer arcane filigree rings (warm gold normally, deep crimson on Guardian)
    const ringColor = rift.guardianSpawned && !rift.cleared ? this.curRiftPrimary : this.curRiftAccent;
    for (const ring of this.riftRings) {
      ring.mesh.rotation.z = time * ring.speed * speedMult;
      ring.mat.color.copy(ringColor);
    }

    // Levitate monolith crystal crowns
    for (const mc of this.riftMonolithCrystals) {
      mc.mesh.position.y = mc.baseY + Math.sin(time * 2.2 + mc.phase) * 0.35;
      mc.mesh.rotation.y = time * 1.25 * speedMult + mc.phase;
    }

    // Update 36-segment sleek outer progress arc
    const ratio = rift.cleared ? 1 : Math.max(0, Math.min(1, rift.progress / 100));
    const litCount = Math.round(ratio * this.riftProgressSegments.length);
    for (let i = 0; i < this.riftProgressSegments.length; i++) {
      const mat = this.riftProgressSegments[i];
      if (i < litCount) {
        mat.color.copy(this.curRiftAccent);
        mat.emissive.copy(ringColor);
        mat.emissiveIntensity = 0.68 * pulse;
        mat.opacity = 0.58;
      } else {
        mat.color.set('#1e182c');
        mat.emissive.set('#120c1f');
        mat.emissiveIntensity = 0.1;
        mat.opacity = 0.38;
      }
    }

    // Slowly orbit outer floating abyssal rock shards
    for (const rock of this.riftFloatingRocks) {
      const a = rock.angle + time * rock.orbitSpeed;
      rock.mesh.position.set(
        Math.cos(a) * rock.radius,
        rock.baseY + Math.sin(time * 1.1 + rock.bobPhase) * 0.65,
        Math.sin(a) * rock.radius,
      );
      rock.mesh.rotation.y = a * 1.4;
      rock.mesh.rotation.x = Math.sin(time * 0.4 + rock.bobPhase) * 0.25;
    }
  }

  private updateRiftPooledLights(
    state: WorldState,
    time: number,
    heroX: number,
    heroZ: number,
  ): void {
    const cx = RIFT_ARENA.centerX * WORLD_SCALE;
    const cz = RIFT_ARENA.centerY * WORLD_SCALE;

    // 4 Dynamic orbital arcane lights framing the player & Rift center
    const primaryHex = this.curRiftPrimary.getHex();
    const accentHex = this.curRiftAccent.getHex();
    const pulse = 1.0 + Math.sin(time * 3.5) * 0.14;

    const slots: Array<[number, number, number, number, number]> = [
      [cx, 5.5, cz, primaryHex, 18 * pulse],
      [heroX + Math.cos(time * 0.6) * 10, 4.2, heroZ + Math.sin(time * 0.6) * 10, accentHex, 12.5 * pulse],
      [heroX + Math.cos(time * 0.6 + 2.1) * 10, 4.2, heroZ + Math.sin(time * 0.6 + 2.1) * 10, primaryHex, 12.5 * pulse],
      [heroX + Math.cos(time * 0.6 + 4.2) * 10, 4.2, heroZ + Math.sin(time * 0.6 + 4.2) * 10, accentHex, 12.5 * pulse],
    ];

    // If Rift Guardian is alive, dedicate light #1 directly to spotlighting the Boss!
    const guardian = state.enemies.find((e) => e.tier === 'boss' && e.hp > 0);
    if (guardian) {
      slots[0] = [
        guardian.x * WORLD_SCALE,
        4.4,
        guardian.y * WORLD_SCALE,
        0xff3c28,
        20 * pulse,
      ];
    }

    for (let i = 0; i < this.pooledLights.length; i++) {
      const pl = this.pooledLights[i];
      const [lx, ly, lz, colorHex, intensity] = slots[i];
      pl.position.set(lx, ly, lz);
      pl.color.setHex(colorHex);
      pl.intensity = intensity;
      pl.distance = 24;
    }
  }
}
