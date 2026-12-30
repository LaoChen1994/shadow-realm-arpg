import * as THREE from 'three';
import type {
  CombatDecal,
  EnemyEntity,
  GroundEffect,
  GroundLoot,
  ItemRarity,
  ProjectileEntity,
  WorldState,
} from '../shared/types.ts';
import { WORLD_SCALE, toWorld3D } from './types3d.ts';

const MAX_PARTICLES = 512;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000;
}

// ============================================================================
// PROCEDURAL CANVAS TEXTURE FACTORIES (CREATED ONCE, DISPOSED ON CLEANUP)
// ============================================================================

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for VFX texture');
  }
  return [canvas, ctx];
}

/** Soft volumetric vertical beam texture: sharp jewel-like falloff without white blowout */
function createBeamTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);

  const vGrad = ctx.createLinearGradient(0, 256, 0, 0);
  vGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  vGrad.addColorStop(0.14, 'rgba(255, 255, 255, 0.78)');
  vGrad.addColorStop(0.46, 'rgba(255, 255, 255, 0.34)');
  vGrad.addColorStop(0.78, 'rgba(255, 255, 255, 0.09)');
  vGrad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 256);

  // Subtle vertical light filaments for volumetric shimmer
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 6; i++) {
    const x = 14 + i * 20;
    const streak = ctx.createLinearGradient(x - 10, 0, x + 10, 0);
    streak.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
    streak.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    streak.addColorStop(1, 'rgba(255, 255, 255, 0.65)');
    ctx.fillStyle = streak;
    ctx.fillRect(x - 10, 0, 20, 256);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Smooth feathered projectile comet-tail texture with soft front lip and tapered tail */
function createProjectileTrailTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 128);
  const grad = ctx.createLinearGradient(0, 128, 0, 0);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(0.14, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(0.76, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial glow sprite texture for sparks, glints, and aura floors */
function createRadialGlowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.78)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.24)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Ornate Diablo-style ground rune sigil ring for Legendary/Set loot, Level Up & Portals */
function createRuneRingTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  // Soft outer aura
  const halo = ctx.createRadialGradient(cx, cy, 70, cx, cy, 126);
  halo.addColorStop(0, 'rgba(255,255,255,0)');
  halo.addColorStop(0.62, 'rgba(255,255,255,0.22)');
  halo.addColorStop(0.84, 'rgba(255,255,255,0.45)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.setLineDash([16, 10]);
  ctx.beginPath();
  ctx.arc(cx, cy, 94, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 76, 0, Math.PI * 2);
  ctx.stroke();

  // 8 geometric arcane rune glyphs between inner and outer rings
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * 92, cy + Math.sin(a) * 92);
    ctx.rotate(a + Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(-6, -8);
    ctx.lineTo(0, 8);
    ctx.lineTo(6, -8);
    ctx.moveTo(-4, 0);
    ctx.lineTo(4, 0);
    ctx.stroke();
    ctx.restore();
  }

  // Inscribed double star diamond
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2;
  for (let s = 0; s < 2; s++) {
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + s * (Math.PI / 4);
      const px = cx + Math.cos(a) * 74;
      const py = cy + Math.sin(a) * 74;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Silky continuous tapered flame crescent texture: hot amber-gold edge fading to deep crimson tail */
function createSlashCrescentTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const startA = -1.28; // trailing tail
  const endA = 1.18; // razor leading tip
  const steps = 64;
  const outerR = 116;

  // Build ONE smooth continuous crescent polygon (zero discrete ribbed stripes!)
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startA + (endA - startA) * t;
    const r = outerR - (1 - t) * 4;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const a = startA + (endA - startA) * t;
    // Asymmetric blade profile: sleek tapered tip, wide fiery belly, feathered trailing tail
    const belly = Math.pow(Math.sin(t * Math.PI), 0.78) * (0.26 + 0.74 * t);
    const r = outerR - 4 - 52 * belly;
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.closePath();

  // Smooth directional flame gradient from trailing tail (top-right / -Y) to hot leading tip (+Y)
  const tailX = cx + Math.cos(startA) * outerR;
  const tailY = cy + Math.sin(startA) * outerR;
  const tipX = cx + Math.cos(endA) * outerR;
  const tipY = cy + Math.sin(endA) * outerR;
  const flameGrad = ctx.createLinearGradient(tailX, tailY, tipX, tipY);
  flameGrad.addColorStop(0.0, 'rgba(130, 12, 8, 0.0)');
  flameGrad.addColorStop(0.2, 'rgba(182, 24, 10, 0.42)');
  flameGrad.addColorStop(0.52, 'rgba(255, 86, 20, 0.82)');
  flameGrad.addColorStop(0.82, 'rgba(255, 168, 48, 0.96)');
  flameGrad.addColorStop(1.0, 'rgba(255, 232, 132, 0.98)');
  ctx.fillStyle = flameGrad;
  ctx.fill();

  // Inner radial feathering mask so inner edge dissolves organically into fire glow
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const radGrad = ctx.createRadialGradient(cx, cy, 46, cx, cy, outerR);
  radGrad.addColorStop(0.0, 'rgba(150, 18, 6, 0.0)');
  radGrad.addColorStop(0.55, 'rgba(255, 92, 22, 0.35)');
  radGrad.addColorStop(0.86, 'rgba(255, 212, 106, 0.72)');
  radGrad.addColorStop(1.0, 'rgba(255, 246, 198, 0.95)');
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.restore();

  // Razor-sharp incandescent amber-gold leading edge
  const edgeGrad = ctx.createLinearGradient(tailX, tailY, tipX, tipY);
  edgeGrad.addColorStop(0.0, 'rgba(255, 72, 24, 0.0)');
  edgeGrad.addColorStop(0.35, 'rgba(255, 132, 38, 0.48)');
  edgeGrad.addColorStop(0.75, 'rgba(255, 222, 118, 0.95)');
  edgeGrad.addColorStop(1.0, 'rgba(255, 250, 216, 1.0)');
  ctx.strokeStyle = edgeGrad;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, outerR - 3, startA + 0.16, endA - 0.02);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Boss crimson telegraph warning ring texture */
function createTelegraphRingTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  // Translucent red edge vignette inside ring
  const grad = ctx.createRadialGradient(cx, cy, 52, cx, cy, 124);
  grad.addColorStop(0, 'rgba(255, 42, 24, 0.06)');
  grad.addColorStop(0.75, 'rgba(255, 48, 24, 0.28)');
  grad.addColorStop(0.93, 'rgba(255, 96, 52, 0.92)');
  grad.addColorStop(1, 'rgba(255, 64, 32, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Dashed outer caution rim
  ctx.strokeStyle = 'rgba(255, 198, 128, 0.95)';
  ctx.lineWidth = 5;
  ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(cx, cy, 116, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 8 inward hazard chevrons
  ctx.strokeStyle = 'rgba(255, 118, 72, 0.85)';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * 96, cy + Math.sin(a) * 96);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(8, -7);
    ctx.lineTo(-4, 0);
    ctx.lineTo(8, 7);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Persistent 3D combat decal textures: scorch, blood, frost */
function createDecalTexture(kind: CombatDecal['kind']): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  if (kind === 'scorch') {
    const soot = ctx.createRadialGradient(cx, cy, 10, cx, cy, 122);
    soot.addColorStop(0, 'rgba(8, 4, 3, 0.92)');
    soot.addColorStop(0.5, 'rgba(18, 10, 8, 0.72)');
    soot.addColorStop(0.82, 'rgba(28, 15, 10, 0.28)');
    soot.addColorStop(1, 'rgba(12, 8, 6, 0)');
    ctx.fillStyle = soot;
    ctx.fillRect(0, 0, 256, 256);

    // Jagged scorch rays
    ctx.strokeStyle = 'rgba(10, 6, 5, 0.72)';
    ctx.lineWidth = 5;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.14;
      const len = 78 + (i % 3) * 16;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18);
      ctx.lineTo(cx + Math.cos(a + 0.08) * len * 0.56, cy + Math.sin(a + 0.08) * len * 0.56);
      ctx.lineTo(cx + Math.cos(a - 0.04) * len, cy + Math.sin(a - 0.04) * len);
      ctx.stroke();
    }

    // Glowing dying magma fissures
    ctx.strokeStyle = 'rgba(255, 114, 32, 0.62)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 42, cy + Math.sin(a) * 42);
      ctx.lineTo(cx + Math.cos(a + 0.18) * 68, cy + Math.sin(a + 0.18) * 68);
      ctx.stroke();
    }
  } else if (kind === 'blood') {
    const pool = ctx.createRadialGradient(cx, cy, 8, cx, cy, 106);
    pool.addColorStop(0, 'rgba(72, 6, 12, 0.88)');
    pool.addColorStop(0.55, 'rgba(118, 14, 22, 0.66)');
    pool.addColorStop(0.86, 'rgba(92, 10, 16, 0.22)');
    pool.addColorStop(1, 'rgba(92, 10, 16, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 104, 84, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(110, 12, 18, 0.78)';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + (i % 2) * 0.21;
      const dist = 48 + (i % 4) * 18;
      const dr = 7 + (i % 3) * 5;
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(a) * dist,
        cy + Math.sin(a) * dist * 0.85,
        dr * 1.35,
        dr * 0.85,
        a,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else {
    // Organic feathered icy radial frost patch (soft glacial mist + fractal crystalline crust, zero stick spokes!)
    const baseFrost = ctx.createRadialGradient(cx, cy, 6, cx, cy, 118);
    baseFrost.addColorStop(0.0, 'rgba(176, 238, 255, 0.54)');
    baseFrost.addColorStop(0.38, 'rgba(102, 206, 255, 0.36)');
    baseFrost.addColorStop(0.72, 'rgba(54, 154, 224, 0.16)');
    baseFrost.addColorStop(1.0, 'rgba(38, 122, 198, 0.0)');
    ctx.fillStyle = baseFrost;
    ctx.fillRect(0, 0, 256, 256);

    // Layered irregular hoarfrost mist clouds for organic frozen ground texture
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.28;
      const dist = 26 + ((i * 23) % 38);
      const lx = cx + Math.cos(a) * dist;
      const ly = cy + Math.sin(a) * dist;
      const lr = 36 + ((i * 17) % 28);
      const mist = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr);
      mist.addColorStop(0, 'rgba(210, 246, 255, 0.28)');
      mist.addColorStop(0.55, 'rgba(116, 212, 255, 0.14)');
      mist.addColorStop(1, 'rgba(72, 174, 245, 0)');
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Jagged crystalline fractal ice-crust rim (perturbed closed contour with soft alpha)
    const rimPts = 44;
    ctx.beginPath();
    for (let i = 0; i <= rimPts; i++) {
      const a = (i / rimPts) * Math.PI * 2;
      const jag =
        Math.sin(a * 5 + 0.4) * 11 +
        Math.cos(a * 11 - 0.8) * 6.5 +
        Math.sin(a * 17 + 1.2) * 4;
      const r = 74 + jag;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const crustGrad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 98);
    crustGrad.addColorStop(0, 'rgba(195, 242, 255, 0.24)');
    crustGrad.addColorStop(0.7, 'rgba(138, 224, 255, 0.22)');
    crustGrad.addColorStop(1, 'rgba(186, 244, 255, 0.05)');
    ctx.fillStyle = crustGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(214, 248, 255, 0.34)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Subtle organic crooked ice-surface fractures (short, irregular, faded)
    ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const a = i * 0.91 + 0.2;
      const r0 = 14 + (i % 3) * 10;
      const r1 = r0 + 24 + (i % 2) * 14;
      const r2 = r1 + 18 + (i % 3) * 8;
      const crackGrad = ctx.createLinearGradient(
        cx + Math.cos(a) * r0,
        cy + Math.sin(a) * r0,
        cx + Math.cos(a + 0.14) * r2,
        cy + Math.sin(a + 0.14) * r2,
      );
      crackGrad.addColorStop(0, 'rgba(224, 250, 255, 0.44)');
      crackGrad.addColorStop(1, 'rgba(156, 232, 255, 0.0)');
      ctx.strokeStyle = crackGrad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a + 0.12) * r1, cy + Math.sin(a + 0.12) * r1);
      ctx.lineTo(cx + Math.cos(a - 0.06) * r2, cy + Math.sin(a - 0.06) * r2);
      ctx.stroke();
    }

    // Scattered translucent hoarfrost crystal flecks
    for (let i = 0; i < 18; i++) {
      const a = i * 2.39996;
      const dist = 16 + ((i * 31) % 76);
      const fx = cx + Math.cos(a) * dist;
      const fy = cy + Math.sin(a) * dist;
      const s = 2.2 + (i % 3) * 1.4;
      ctx.fillStyle = `rgba(226, 252, 255, ${0.22 + (i % 4) * 0.09})`;
      ctx.beginPath();
      ctx.moveTo(fx, fy - s);
      ctx.lineTo(fx + s * 0.7, fy);
      ctx.lineTo(fx, fy + s);
      ctx.lineTo(fx - s * 0.7, fy);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Swirling toxic poison cloud disc texture */
function createPoisonMistTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const base = ctx.createRadialGradient(cx, cy, 8, cx, cy, 124);
  base.addColorStop(0, 'rgba(116, 255, 104, 0.58)');
  base.addColorStop(0.6, 'rgba(46, 178, 58, 0.42)');
  base.addColorStop(1, 'rgba(28, 110, 38, 0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const lx = cx + Math.cos(a) * 52;
    const ly = cy + Math.sin(a) * 52;
    const lobe = ctx.createRadialGradient(lx, ly, 4, lx, ly, 58);
    lobe.addColorStop(0, 'rgba(164, 255, 124, 0.36)');
    lobe.addColorStop(1, 'rgba(42, 168, 52, 0)');
    ctx.fillStyle = lobe;
    ctx.beginPath();
    ctx.arc(lx, ly, 58, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/** Swirling molten crater fissure texture for meteor impacts */
function createMoltenCraterTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const cx = 128;
  const cy = 128;

  const crater = ctx.createRadialGradient(cx, cy, 10, cx, cy, 124);
  crater.addColorStop(0, 'rgba(255, 194, 72, 0.85)');
  crater.addColorStop(0.45, 'rgba(255, 76, 22, 0.56)');
  crater.addColorStop(0.84, 'rgba(48, 12, 8, 0.58)');
  crater.addColorStop(1, 'rgba(32, 8, 6, 0)');
  ctx.fillStyle = crater;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(255, 228, 122, 0.92)';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
    ctx.lineTo(cx + Math.cos(a + 0.14) * 62, cy + Math.sin(a + 0.14) * 62);
    ctx.lineTo(cx + Math.cos(a - 0.06) * 104, cy + Math.sin(a - 0.06) * 104);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 108, 36, 0.92)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// INTERNAL POOLED VISUAL STRUCTS
// ============================================================================

type LootVisualKind = 'gold' | 'hp_potion' | 'mp_potion' | 'common' | 'magic' | 'rare' | 'epic' | 'legendary' | 'set';
type LootPropShape = 'gold' | 'hp_potion' | 'mp_potion' | 'gem' | 'weapon' | 'helmet' | 'armor' | 'gloves' | 'boots' | 'ring' | 'amulet';

interface LootVisual {
  kind: LootVisualKind;
  shape: LootPropShape;
  poolKey: string;
  root: THREE.Group;
  propGroup: THREE.Group;
  pillarGroup?: THREE.Group;
  outerPillar?: THREE.Mesh;
  runeRingA?: THREE.Mesh;
  runeRingB?: THREE.Mesh;
  orbitMotes?: THREE.Group;
  seed: number;
}

interface EffectVisual {
  kind: GroundEffect['kind'];
  root: THREE.Group;
  materials: THREE.Material[];
  // Kind-specific animated handles
  primaryMesh?: THREE.Object3D;
  secondaryMesh?: THREE.Object3D;
  tertiaryMesh?: THREE.Object3D;
  segments?: THREE.Mesh[];
  outerSegments?: THREE.Mesh[];
  branchSegments?: THREE.Mesh[];
  branchOuterSegments?: THREE.Mesh[];
  subObjects?: THREE.Object3D[];
  subRings?: THREE.Mesh[];
}

interface TelegraphVisual {
  root: THREE.Group;
  outerRing: THREE.Mesh;
  innerFill: THREE.Mesh;
  leadingEdge: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  fillMat: THREE.MeshBasicMaterial;
  edgeMat: THREE.MeshBasicMaterial;
}

interface ProjectileVisual {
  root: THREE.Group;
  core: THREE.Mesh;
  glow: THREE.Mesh;
  trail: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  trailMat: THREE.MeshBasicMaterial;
}

interface DecalVisual {
  kind: CombatDecal['kind'];
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

// ============================================================================
// MAIN VFX 3D SYSTEM
// ============================================================================

export class Vfx3DSystem {
  private readonly root: THREE.Group;

  // Shared procedural textures
  private readonly texBeam: THREE.CanvasTexture;
  private readonly texProjTrail: THREE.CanvasTexture;
  private readonly texGlow: THREE.CanvasTexture;
  private readonly texRune: THREE.CanvasTexture;
  private readonly texSlash: THREE.CanvasTexture;
  private readonly texTelegraph: THREE.CanvasTexture;
  private readonly texPoison: THREE.CanvasTexture;
  private readonly texCrater: THREE.CanvasTexture;
  private readonly texDecals: Record<CombatDecal['kind'], THREE.CanvasTexture>;

  // Shared reusable geometries (disposed on dispose())
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly geoUnitPlane: THREE.PlaneGeometry;
  private readonly geoUnitDisc: THREE.CircleGeometry;
  private readonly geoBeamCyl: THREE.CylinderGeometry;
  private readonly geoBeamCone: THREE.CylinderGeometry;
  private readonly geoPillarFlare: THREE.CylinderGeometry;
  private readonly geoUnitRing: THREE.RingGeometry;
  private readonly geoCoin: THREE.CylinderGeometry;
  private readonly geoFlaskBulb: THREE.SphereGeometry;
  private readonly geoFlaskCore: THREE.SphereGeometry;
  private readonly geoFlaskNeck: THREE.CylinderGeometry;
  private readonly geoFlaskCork: THREE.CylinderGeometry;
  private readonly geoRelicCrystal: THREE.OctahedronGeometry;
  private readonly geoRelicRing: THREE.TorusGeometry;
  private readonly geoTorusThin: THREE.TorusGeometry;
  private readonly geoTorusThick: THREE.TorusGeometry;
  private readonly geoDome: THREE.SphereGeometry;
  private readonly geoUnitSphere: THREE.SphereGeometry;
  private readonly geoTrailCone: THREE.ConeGeometry;
  private readonly geoUnitCyl: THREE.CylinderGeometry;
  private readonly geoSpike: THREE.ConeGeometry;

  // Shared materials for pooled loot & static parts (disposed on dispose())
  private readonly sharedMats: THREE.Material[] = [];
  private readonly matGoldCoin: THREE.MeshStandardMaterial;
  private readonly matGoldGlint: THREE.MeshBasicMaterial;
  private readonly matGlass: THREE.MeshStandardMaterial;
  private readonly matCork: THREE.MeshStandardMaterial;
  private readonly matHpLiquid: THREE.MeshBasicMaterial;
  private readonly matMpLiquid: THREE.MeshBasicMaterial;
  private readonly matHpGlow: THREE.MeshBasicMaterial;
  private readonly matMpGlow: THREE.MeshBasicMaterial;
  private readonly matChestDark: THREE.MeshStandardMaterial;
  private readonly matChestTrimGold: THREE.MeshStandardMaterial;
  private readonly matChestTrimSet: THREE.MeshStandardMaterial;

  // Rarity preset materials for loot pillars & crystals (zero per-item material allocation)
  private readonly lootRarityMats: Record<
    'common' | 'magic' | 'rare' | 'epic' | 'legendary' | 'set',
    {
      crystal: THREE.MeshStandardMaterial;
      coreBeam: THREE.MeshBasicMaterial;
      midBeam: THREE.MeshBasicMaterial;
      outerBeam: THREE.MeshBasicMaterial;
      flareBeam: THREE.MeshBasicMaterial;
      floorGlow: THREE.MeshBasicMaterial;
      runeA: THREE.MeshBasicMaterial;
      runeB: THREE.MeshBasicMaterial;
    }
  >;

  // Synced live maps + object pools
  private readonly activeLoots = new Map<string, LootVisual>();
  private readonly lootPools = new Map<string, LootVisual[]>();

  private readonly activeEffects = new Map<string, EffectVisual>();
  private readonly effectPools = new Map<GroundEffect['kind'], EffectVisual[]>();

  private readonly activeTelegraphs = new Map<string, TelegraphVisual>();
  private readonly telegraphPool: TelegraphVisual[] = [];

  private readonly activeProjectiles = new Map<string, ProjectileVisual>();
  private readonly projectilePool: ProjectileVisual[] = [];

  private readonly activeDecals = new Map<string, DecalVisual>();
  private readonly decalPools: Record<CombatDecal['kind'], DecalVisual[]> = {
    scorch: [],
    blood: [],
    frost: [],
  };

  // Whirlwind 3D blade vortex attached to hero when whirlwindTimer > 0
  private readonly whirlwindGroup: THREE.Group;
  private readonly whirlwindRings: THREE.Mesh[] = [];
  private readonly whirlwindFunnel: THREE.Mesh;
  private readonly whirlwindMats: THREE.MeshBasicMaterial[] = [];

  // Move target pulsing golden 3D ring + chevrons
  private readonly moveTargetGroup: THREE.Group;
  private readonly moveTargetRing: THREE.Mesh;
  private readonly moveTargetOuter: THREE.Mesh;
  private readonly moveTargetMats: THREE.MeshBasicMaterial[] = [];

  // High-performance GPU Points particle system
  private readonly particlePoints: THREE.Points;
  private readonly particlePositions: Float32Array;
  private readonly particleColors: Float32Array;
  private readonly particleSizes: Float32Array;
  private readonly particleAlphas: Float32Array;
  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMat: THREE.ShaderMaterial;

  // Reusable scratch objects (zero per-frame GC)
  private readonly seenIds = new Set<string>();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.root = new THREE.Group();
    this.root.name = 'vfx3d-root';
    scene.add(this.root);

    // 1. Procedural textures
    this.texBeam = createBeamTexture();
    this.texProjTrail = createProjectileTrailTexture();
    this.texGlow = createRadialGlowTexture();
    this.texRune = createRuneRingTexture();
    this.texSlash = createSlashCrescentTexture();
    this.texTelegraph = createTelegraphRingTexture();
    this.texPoison = createPoisonMistTexture();
    this.texCrater = createMoltenCraterTexture();
    this.texDecals = {
      scorch: createDecalTexture('scorch'),
      blood: createDecalTexture('blood'),
      frost: createDecalTexture('frost'),
    };

    // 2. Shared geometries (anchored so transforms stay intuitive)
    this.geoUnitPlane = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    this.geoUnitPlane.rotateX(-Math.PI * 0.5);

    this.geoUnitDisc = this.trackGeo(new THREE.CircleGeometry(1, 32));
    this.geoUnitDisc.rotateX(-Math.PI * 0.5);

    this.geoBeamCyl = this.trackGeo(new THREE.CylinderGeometry(0.45, 0.62, 1, 18, 1, true));
    this.geoBeamCyl.translate(0, 0.5, 0);

    this.geoBeamCone = this.trackGeo(new THREE.CylinderGeometry(1.15, 0.38, 1, 20, 1, true));
    this.geoBeamCone.translate(0, 0.5, 0);

    this.geoPillarFlare = this.trackGeo(new THREE.CylinderGeometry(0.58, 1.08, 1, 20, 1, true));
    this.geoPillarFlare.translate(0, 0.5, 0);

    this.geoUnitRing = this.trackGeo(new THREE.RingGeometry(0.86, 1.0, 36));
    this.geoUnitRing.rotateX(-Math.PI * 0.5);

    this.geoCoin = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.042, 14));
    this.geoFlaskBulb = this.trackGeo(new THREE.SphereGeometry(0.22, 14, 12));
    this.geoFlaskCore = this.trackGeo(new THREE.SphereGeometry(0.165, 12, 10));
    this.geoFlaskNeck = this.trackGeo(new THREE.CylinderGeometry(0.075, 0.095, 0.16, 12));
    this.geoFlaskCork = this.trackGeo(new THREE.CylinderGeometry(0.068, 0.056, 0.09, 10));

    this.geoRelicCrystal = this.trackGeo(new THREE.OctahedronGeometry(0.28, 0));
    this.geoRelicRing = this.trackGeo(new THREE.TorusGeometry(0.38, 0.032, 8, 24));

    this.geoTorusThin = this.trackGeo(new THREE.TorusGeometry(1, 0.055, 10, 40));
    this.geoTorusThin.rotateX(-Math.PI * 0.5);

    this.geoTorusThick = this.trackGeo(new THREE.TorusGeometry(1, 0.11, 12, 40));
    this.geoTorusThick.rotateX(-Math.PI * 0.5);

    this.geoDome = this.trackGeo(
      new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
    );
    this.geoUnitSphere = this.trackGeo(new THREE.SphereGeometry(1, 14, 12));

    // Cone pointing along -Z (tail trailing behind +Z forward axis)
    this.geoTrailCone = this.trackGeo(new THREE.ConeGeometry(0.36, 1.0, 12, 1, true));
    this.geoTrailCone.translate(0, -0.5, 0);
    this.geoTrailCone.rotateX(Math.PI * 0.5);

    // Cylinder from y=0..1 for lightning bolt segments
    this.geoUnitCyl = this.trackGeo(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true));
    this.geoUnitCyl.translate(0, 0.5, 0);

    this.geoSpike = this.trackGeo(new THREE.ConeGeometry(0.14, 0.95, 6));
    this.geoSpike.translate(0, 0.475, 0);

    // 3. Shared materials
    this.matGoldCoin = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd54f,
        emissive: 0xc27b10,
        emissiveIntensity: 0.45,
        metalness: 0.85,
        roughness: 0.22,
      }),
    );
    this.matGoldGlint = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.texGlow,
        color: 0xffdf78,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.matGlass = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe6f6ff,
        transparent: true,
        opacity: 0.36,
        roughness: 0.1,
        metalness: 0.15,
        depthWrite: false,
      }),
    );
    this.matCork = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8c5a34,
        roughness: 0.85,
        metalness: 0.05,
      }),
    );
    this.matHpLiquid = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff2b44,
      }),
    );
    this.matMpLiquid = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x2d9cff,
      }),
    );
    this.matHpGlow = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.texGlow,
        color: 0xff4258,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.matMpGlow = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.texGlow,
        color: 0x45a8ff,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.matChestDark = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2a1f1c,
        roughness: 0.6,
        metalness: 0.35,
      }),
    );
    this.matChestTrimGold = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffbe4a,
        emissive: 0x995a0a,
        emissiveIntensity: 0.45,
        metalness: 0.82,
        roughness: 0.25,
      }),
    );
    this.matChestTrimSet = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x45ff9f,
        emissive: 0x16a85c,
        emissiveIntensity: 0.55,
        metalness: 0.78,
        roughness: 0.22,
      }),
    );

    // 4. Rarity preset materials for equipment drops & volumetric pillars (rich jewel tones, never white blowout!)
    this.lootRarityMats = {
      common: this.createRarityMaterialSet('#aeb8c8', '#dbe2ec', '#7f8a9c', 0.32),
      magic: this.createRarityMaterialSet('#2d82ff', '#7cc4ff', '#1a5ce6', 0.65),
      rare: this.createRarityMaterialSet('#e8b824', '#ffe070', '#c4820c', 0.74),
      epic: this.createRarityMaterialSet('#a84dff', '#d499ff', '#731ee8', 0.84),
      legendary: this.createRarityMaterialSet('#ff6e14', '#ffb852', '#d93808', 0.94),
      set: this.createRarityMaterialSet('#18d97c', '#5effaa', '#e6a81c', 0.94),
    };

    // 5. Whirlwind 3D blade vortex
    this.whirlwindGroup = new THREE.Group();
    this.whirlwindGroup.visible = false;
    this.root.add(this.whirlwindGroup);

    const wwHeights = [0.65, 1.15, 1.65];
    const wwScales = [1.0, 1.16, 0.88];
    const wwColors = [0xff7722, 0xffd25c, 0xfff0b3];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.texSlash,
        color: wwColors[i],
        transparent: true,
        opacity: 0.78 - i * 0.1,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.whirlwindMats.push(mat);
      const mesh = new THREE.Mesh(this.geoUnitPlane, mat);
      mesh.position.y = wwHeights[i];
      mesh.scale.setScalar(wwScales[i]);
      mesh.rotation.x = i === 1 ? 0.14 : -0.14;
      this.whirlwindGroup.add(mesh);
      this.whirlwindRings.push(mesh);
    }

    const funnelMat = new THREE.MeshBasicMaterial({
      map: this.texBeam,
      color: 0xffb042,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.whirlwindMats.push(funnelMat);
    this.whirlwindFunnel = new THREE.Mesh(this.geoBeamCone, funnelMat);
    this.whirlwindFunnel.position.y = 0.08;
    this.whirlwindGroup.add(this.whirlwindFunnel);

    // 6. Move Target Indicator
    this.moveTargetGroup = new THREE.Group();
    this.moveTargetGroup.visible = false;
    this.root.add(this.moveTargetGroup);

    const mtInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffe48c,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mtOuterMat = new THREE.MeshBasicMaterial({
      map: this.texRune,
      color: 0xffc852,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.moveTargetMats.push(mtInnerMat, mtOuterMat);

    this.moveTargetRing = new THREE.Mesh(this.geoUnitRing, mtInnerMat);
    this.moveTargetRing.position.y = 0.09;
    this.moveTargetOuter = new THREE.Mesh(this.geoUnitPlane, mtOuterMat);
    this.moveTargetOuter.position.y = 0.08;
    this.moveTargetGroup.add(this.moveTargetRing, this.moveTargetOuter);

    // 7. Single GPU Points Particle System
    this.particlePositions = new Float32Array(MAX_PARTICLES * 3);
    this.particleColors = new Float32Array(MAX_PARTICLES * 3);
    this.particleSizes = new Float32Array(MAX_PARTICLES);
    this.particleAlphas = new Float32Array(MAX_PARTICLES);

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.particlePositions, 3),
    );
    this.particleGeo.setAttribute('aColor', new THREE.BufferAttribute(this.particleColors, 3));
    this.particleGeo.setAttribute('aSize', new THREE.BufferAttribute(this.particleSizes, 1));
    this.particleGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.particleAlphas, 1));
    this.particleGeo.setDrawRange(0, 0);

    this.particleMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.texGlow },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float dist = max(1.0, -mvPosition.z);
          gl_PointSize = clamp(aSize * (320.0 / dist), 2.5, 44.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor * tex.rgb, a);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.particlePoints = new THREE.Points(this.particleGeo, this.particleMat);
    this.particlePoints.frustumCulled = false;
    this.root.add(this.particlePoints);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.sharedGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.sharedMats.push(mat);
    return mat;
  }

  private createRarityMaterialSet(
    primaryHex: string,
    coreHex: string,
    outerHex: string,
    intensity: number,
  ) {
    const primary = new THREE.Color(primaryHex);
    const core = new THREE.Color(coreHex);
    const outer = new THREE.Color(outerHex);

    return {
      crystal: this.trackMat(
        new THREE.MeshStandardMaterial({
          color: primary,
          emissive: primary,
          emissiveIntensity: 0.7 + intensity * 0.75,
          roughness: 0.16,
          metalness: 0.55,
        }),
      ),
      coreBeam: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: core,
          transparent: true,
          opacity: 0.56 * intensity,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
      midBeam: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: primary,
          transparent: true,
          opacity: 0.3 * intensity,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
      outerBeam: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: outer,
          transparent: true,
          opacity: 0.17 * intensity,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
      flareBeam: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: primary,
          transparent: true,
          opacity: 0.14 * intensity,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
      floorGlow: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texGlow,
          color: primary,
          transparent: true,
          opacity: 0.44 * intensity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
      runeA: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texRune,
          color: primary,
          transparent: true,
          opacity: 0.72 * intensity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
      runeB: this.trackMat(
        new THREE.MeshBasicMaterial({
          map: this.texRune,
          color: outer,
          transparent: true,
          opacity: 0.54 * intensity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    };
  }

  // ==========================================================================
  // PUBLIC UPDATE ENTRY POINT
  // ==========================================================================

  public update(state: WorldState, time: number): void {
    this.syncLoots(state.loots, time);
    this.syncEffects(state.effects, time);
    this.syncTelegraphs(state.enemies, time);
    this.syncProjectiles(state.projectiles);
    this.syncDecals(state.decals);
    this.syncParticles(state.particles, time);
    this.syncWhirlwind(state, time);
    this.syncMoveTarget(state, time);
  }

  // ==========================================================================
  // 1. 3D GROUND LOOT & DIABLO III/IV VOLUMETRIC LOOT PILLARS
  // ==========================================================================

  private getLootVisualKind(loot: GroundLoot): LootVisualKind {
    if (loot.kind === 'gold') return 'gold';
    if (loot.kind === 'hp_potion') return 'hp_potion';
    if (loot.kind === 'mp_potion') return 'mp_potion';
    if (loot.kind === 'gem') {
      if (loot.gemKind === 'shadow_rune') return 'epic';
      if (loot.gemKind === 'emerald') return 'set';
      if (loot.gemKind === 'sapphire') return 'magic';
      return 'legendary';
    }
    if (loot.item?.setId) return 'set';
    const rarity: ItemRarity = loot.item?.rarity ?? 'common';
    return rarity;
  }

  private getLootPropShape(loot: GroundLoot): LootPropShape {
    if (loot.kind === 'gold') return 'gold';
    if (loot.kind === 'hp_potion') return 'hp_potion';
    if (loot.kind === 'mp_potion') return 'mp_potion';
    if (loot.kind === 'gem') return 'gem';
    const slot = loot.item?.slot;
    if (
      slot === 'weapon' ||
      slot === 'helmet' ||
      slot === 'armor' ||
      slot === 'gloves' ||
      slot === 'boots' ||
      slot === 'ring' ||
      slot === 'amulet'
    ) {
      return slot;
    }
    return 'weapon';
  }

  private buildSculptedEquipmentProp(
    shape: LootPropShape,
    kind: 'common' | 'magic' | 'rare' | 'epic' | 'legendary' | 'set',
    gemMat: THREE.MeshStandardMaterial,
  ): THREE.Group {
    const g = new THREE.Group();
    const metalMat = kind === 'set' ? this.matChestTrimSet : kind === 'legendary' || kind === 'rare' ? this.matChestTrimGold : this.matChestDark;
    const trimMat = kind === 'set' ? this.matChestTrimSet : this.matChestTrimGold;

    if (shape === 'weapon') {
      // Sculpted 3D Beveled Runeblade Greatsword tilted heroically at 36 deg
      const sword = new THREE.Group();
      sword.position.y = 0.62;
      sword.rotation.set(0.18, 0, -0.58);
      const blade = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.15, 0.92, 0.045)), gemMat);
      blade.position.y = 0.24;
      const tip = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.11, 0.26, 4)), gemMat);
      tip.position.y = 0.83;
      tip.rotation.y = Math.PI * 0.25;
      const guard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.085, 0.095)), trimMat);
      guard.position.y = -0.22;
      const grip = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.28, 8)), this.matChestDark);
      grip.position.y = -0.38;
      const pommel = new THREE.Mesh(this.geoRelicCrystal, trimMat);
      pommel.position.y = -0.55;
      pommel.scale.setScalar(0.32);
      sword.add(blade, tip, guard, grip, pommel);
      g.add(sword);
    } else if (shape === 'helmet') {
      // Sculpted Crested Knight Greathelm / Crown
      const helm = new THREE.Group();
      helm.position.y = 0.48;
      const dome = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.26, 0.30, 0.34, 12)), metalMat);
      const cap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.265, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)), metalMat);
      cap.position.y = 0.16;
      const crest = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.07, 0.24, 0.52)), trimMat);
      crest.position.set(0, 0.32, -0.02);
      const visor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 0.09, 0.14)), gemMat);
      visor.position.set(0, 0.04, 0.25);
      const hornL = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.065, 0.32, 6)), trimMat);
      hornL.position.set(0.28, 0.26, 0);
      hornL.rotation.z = -0.62;
      const hornR = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.065, 0.32, 6)), trimMat);
      hornR.position.set(-0.28, 0.26, 0);
      hornR.rotation.z = 0.62;
      helm.add(dome, cap, crest, visor, hornL, hornR);
      g.add(helm);
    } else if (shape === 'armor') {
      // Sculpted Gothic Plate Cuirass + Pauldrons + Glowing Chest Gem
      const armor = new THREE.Group();
      armor.position.y = 0.54;
      const torso = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.34, 0.23, 0.58, 12)), metalMat);
      torso.scale.set(1.15, 1, 0.72);
      const shL = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8)), trimMat);
      shL.position.set(0.38, 0.22, 0);
      const shR = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8)), trimMat);
      shR.position.set(-0.38, 0.22, 0);
      const belt = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.10, 0.38)), trimMat);
      belt.position.y = -0.22;
      const core = new THREE.Mesh(this.geoRelicCrystal, gemMat);
      core.position.set(0, 0.08, 0.25);
      core.scale.set(0.45, 0.62, 0.32);
      armor.add(torso, shL, shR, belt, core);
      g.add(armor);
    } else if (shape === 'boots') {
      // Pair of Sculpted Armored Greave Boots
      const pair = new THREE.Group();
      pair.position.y = 0.36;
      for (const side of [-1, 1]) {
        const boot = new THREE.Group();
        boot.position.set(side * 0.18, 0, side * 0.05);
        boot.rotation.y = side * 0.22;
        const shin = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.095, 0.42, 10)), metalMat);
        shin.position.y = 0.12;
        const cuff = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.115, 0.028, 6, 12)), trimMat);
        cuff.rotation.x = Math.PI * 0.5;
        cuff.position.y = 0.30;
        const foot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.17, 0.13, 0.34)), gemMat);
        foot.position.set(0, -0.10, 0.09);
        boot.add(shin, cuff, foot);
        pair.add(boot);
      }
      g.add(pair);
    } else if (shape === 'gloves') {
      // Sculpted Armored War Gauntlets
      const pair = new THREE.Group();
      pair.position.y = 0.48;
      for (const side of [-1, 1]) {
        const ga = new THREE.Group();
        ga.position.set(side * 0.18, 0, 0);
        ga.rotation.set(0.32, side * 0.24, side * -0.18);
        const cuff = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.13, 0.10, 0.32, 10)), metalMat);
        const fist = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.13, 0)), trimMat);
        fist.position.y = 0.20;
        const knuckle = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.20, 0.07, 0.08)), gemMat);
        knuckle.position.set(0, 0.22, 0.10);
        ga.add(cuff, fist, knuckle);
        pair.add(ga);
      }
      g.add(pair);
    } else if (shape === 'ring') {
      // Gleaming Gilded Signet Ring with Faceted Gemstone Setting
      const ring = new THREE.Group();
      ring.position.y = 0.52;
      ring.rotation.set(0.32, 0, 0.22);
      const band = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.24, 0.052, 10, 22)), trimMat);
      const bezel = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.09, 0.08, 6)), trimMat);
      bezel.position.y = 0.26;
      const stone = new THREE.Mesh(this.geoRelicCrystal, gemMat);
      stone.position.y = 0.36;
      stone.scale.set(0.55, 0.65, 0.55);
      ring.add(band, bezel, stone);
      g.add(ring);
    } else if (shape === 'amulet') {
      // Ornate Medallion Pendant on Gold Chain Loop
      const am = new THREE.Group();
      am.position.y = 0.54;
      const chain = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.25, 0.022, 8, 22)), trimMat);
      chain.position.y = 0.14;
      const frame = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.20, 0.20, 0.06, 8)), trimMat);
      frame.rotation.x = Math.PI * 0.5;
      frame.position.y = -0.14;
      const stone = new THREE.Mesh(this.geoRelicCrystal, gemMat);
      stone.position.y = -0.14;
      stone.scale.set(0.56, 0.72, 0.36);
      am.add(chain, frame, stone);
      g.add(am);
    } else {
      // Multi-Faceted Hexagonal Rune Crystal Cluster + Orbiting Metallic Ring (gem)
      const mainCrystal = new THREE.Mesh(
        this.trackGeo(
          new THREE.LatheGeometry(
            [
              new THREE.Vector2(0.01, -0.34),
              new THREE.Vector2(0.20, -0.16),
              new THREE.Vector2(0.20, 0.18),
              new THREE.Vector2(0.01, 0.42),
            ],
            6,
          ),
        ),
        gemMat,
      );
      mainCrystal.position.y = 0.56;
      const shardL = new THREE.Mesh(this.geoRelicCrystal, gemMat);
      shardL.position.set(0.22, 0.42, 0.06);
      shardL.rotation.z = -0.45;
      shardL.scale.set(0.45, 0.88, 0.45);
      const shardR = new THREE.Mesh(this.geoRelicCrystal, gemMat);
      shardR.position.set(-0.20, 0.40, -0.05);
      shardR.rotation.z = 0.42;
      shardR.scale.set(0.42, 0.78, 0.42);
      const ring = new THREE.Mesh(this.geoRelicRing, trimMat);
      ring.position.y = 0.56;
      ring.rotation.x = Math.PI * 0.34;
      g.add(mainCrystal, shardL, shardR, ring);
    }

    // Add ornate base aura ring for Epic / Legendary / Set items
    if (kind === 'epic' || kind === 'legendary' || kind === 'set') {
      const halo = new THREE.Mesh(this.geoRelicRing, trimMat);
      halo.position.y = 0.52;
      halo.rotation.x = Math.PI * 0.42;
      halo.scale.setScalar(1.18);
      g.add(halo);
    }

    return g;
  }

  private acquireLootVisual(kind: LootVisualKind, shape: LootPropShape): LootVisual {
    const poolKey = `${kind}:${shape}`;
    const pool = this.lootPools.get(poolKey);
    if (pool && pool.length > 0) {
      const reused = pool.pop()!;
      reused.root.visible = true;
      return reused;
    }

    const root = new THREE.Group();
    const propGroup = new THREE.Group();
    root.add(propGroup);

    if (kind === 'gold') {
      // Rich 9-coin stepped 3D gleaming gold coin pile + warm floor glint
      const offsets: Array<[number, number, number, number]> = [
        [-0.17, 0.025, 0.08, 0.1],
        [0.16, 0.025, 0.10, -0.2],
        [0.02, 0.025, -0.14, 0.05],
        [-0.12, 0.025, -0.12, 0.2],
        [0.14, 0.025, -0.08, -0.1],
        [-0.08, 0.068, 0.03, 0.3],
        [0.09, 0.068, -0.02, -0.15],
        [0.0, 0.112, 0.02, 0.25],
        [0.02, 0.154, 0.0, -0.12],
      ];
      for (const [cx, cy, cz, rz] of offsets) {
        const coin = new THREE.Mesh(this.geoCoin, this.matGoldCoin);
        coin.position.set(cx, cy, cz);
        coin.rotation.z = rz * 0.25;
        propGroup.add(coin);
      }
      const glint = new THREE.Mesh(this.geoUnitPlane, this.matGoldGlint);
      glint.position.y = 0.035;
      glint.scale.setScalar(1.45);
      root.add(glint);

      this.root.add(root);
      return { kind, shape, poolKey, root, propGroup, seed: 0 };
    }

    if (kind === 'hp_potion' || kind === 'mp_potion') {
      const isHp = kind === 'hp_potion';
      const liquidMat = isHp ? this.matHpLiquid : this.matMpLiquid;
      const glowMat = isHp ? this.matHpGlow : this.matMpGlow;

      const core = new THREE.Mesh(this.geoFlaskCore, liquidMat);
      core.position.y = 0.25;
      core.scale.set(1.06, 0.94, 1.06);

      const glass = new THREE.Mesh(this.geoFlaskBulb, this.matGlass);
      glass.position.y = 0.26;
      glass.scale.set(1.08, 0.98, 1.08);

      const neck = new THREE.Mesh(this.geoFlaskNeck, this.matGlass);
      neck.position.y = 0.49;

      const collar = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.10, 0.022, 6, 12)), this.matChestTrimGold);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.y = 0.44;

      const cork = new THREE.Mesh(this.geoFlaskCork, this.matCork);
      cork.position.y = 0.60;

      propGroup.add(core, glass, neck, collar, cork);

      const floorGlow = new THREE.Mesh(this.geoUnitPlane, glowMat);
      floorGlow.position.y = 0.035;
      floorGlow.scale.setScalar(1.55);
      root.add(floorGlow);

      this.root.add(root);
      return { kind, shape, poolKey, root, propGroup, seed: 0 };
    }

    // Equipment / Rune Gem: true sculpted 3D item prop + layered Diablo volumetric pillar
    const mats = this.lootRarityMats[kind];
    const isTop = kind === 'legendary' || kind === 'set';

    propGroup.add(this.buildSculptedEquipmentProp(shape, kind, mats.crystal));

    // Ground floor aura glow (compact so neighboring drops stay distinct)
    const floorGlow = new THREE.Mesh(this.geoUnitPlane, mats.floorGlow);
    floorGlow.position.y = 0.04;
    floorGlow.scale.setScalar(isTop ? 2.8 : kind === 'epic' ? 2.2 : kind === 'rare' ? 1.7 : 1.35);
    root.add(floorGlow);

    // Height & sleek sword-like width preset by rarity (~35-42% slimmer to prevent white blowout)
    const pillarConfig: Record<
      'common' | 'magic' | 'rare' | 'epic' | 'legendary' | 'set',
      { h: number; coreR: number; midR: number; outerR: number; outerH: number }
    > = {
      common: { h: 0, coreR: 0, midR: 0, outerR: 0, outerH: 0 },
      magic: { h: 4.8, coreR: 0.09, midR: 0.24, outerR: 0.44, outerH: 3.4 },
      rare: { h: 7.4, coreR: 0.11, midR: 0.31, outerR: 0.56, outerH: 5.2 },
      epic: { h: 11.0, coreR: 0.13, midR: 0.38, outerR: 0.72, outerH: 8.0 },
      legendary: { h: 16.5, coreR: 0.16, midR: 0.48, outerR: 0.96, outerH: 11.5 },
      set: { h: 18.0, coreR: 0.17, midR: 0.5, outerR: 0.92, outerH: 13.5 },
    };

    const cfg = pillarConfig[kind];
    let pillarGroup: THREE.Group | undefined;
    let outerPillar: THREE.Mesh | undefined;
    let runeRingA: THREE.Mesh | undefined;
    let runeRingB: THREE.Mesh | undefined;
    let orbitMotes: THREE.Group | undefined;

    if (cfg.h > 0) {
      pillarGroup = new THREE.Group();
      pillarGroup.position.y = 0.05;

      // 1. Sharp incandescent inner sword-like core shaft
      const coreMesh = new THREE.Mesh(this.geoBeamCyl, mats.coreBeam);
      coreMesh.scale.set(cfg.coreR, cfg.h, cfg.coreR);
      pillarGroup.add(coreMesh);

      // 2. Primary jewel-saturated volumetric mid shaft
      const midMesh = new THREE.Mesh(this.geoBeamCyl, mats.midBeam);
      midMesh.scale.set(cfg.midR, cfg.h * 0.92, cfg.midR);
      pillarGroup.add(midMesh);

      // 3. Soft outer aura cone (for Set items, sleek coaxial GOLDEN sheath around emerald core!)
      outerPillar = new THREE.Mesh(
        kind === 'set' ? this.geoBeamCyl : this.geoPillarFlare,
        mats.outerBeam,
      );
      outerPillar.scale.set(cfg.outerR, cfg.outerH, cfg.outerR);
      pillarGroup.add(outerPillar);

      // For Set items, add a delicate grounded emerald rim flare (low opacity so overlaps stay emerald!)
      if (kind === 'set') {
        const setFlare = new THREE.Mesh(this.geoPillarFlare, mats.flareBeam);
        setFlare.scale.set(0.98, 9.5, 0.98);
        pillarGroup.add(setFlare);
      }

      root.add(pillarGroup);

      // Rotating ground rune sigils for Rare / Epic / Legendary / Set
      if (kind !== 'magic') {
        runeRingA = new THREE.Mesh(this.geoUnitPlane, mats.runeA);
        runeRingA.position.y = 0.06;
        const runeScale = isTop ? 3.2 : kind === 'epic' ? 2.3 : 1.75;
        runeRingA.scale.setScalar(runeScale);
        root.add(runeRingA);
      }

      // Secondary counter-rotating outer rune sigil & ascending light motes for Legendary & Set
      if (isTop) {
        runeRingB = new THREE.Mesh(this.geoUnitPlane, mats.runeB);
        runeRingB.position.y = 0.075;
        runeRingB.scale.setScalar(kind === 'set' ? 4.35 : 4.1);
        root.add(runeRingB);

        orbitMotes = new THREE.Group();
        const moteCount = 6;
        for (let i = 0; i < moteCount; i++) {
          const mote = new THREE.Mesh(
            this.geoUnitSphere,
            i % 2 === 0 ? mats.coreBeam : mats.outerBeam,
          );
          mote.scale.setScalar(0.095);
          orbitMotes.add(mote);
        }
        root.add(orbitMotes);
      }
    }

    this.root.add(root);
    return {
      kind,
      shape,
      poolKey,
      root,
      propGroup,
      pillarGroup,
      outerPillar,
      runeRingA,
      runeRingB,
      orbitMotes,
      seed: 0,
    };
  }

  private releaseLootVisual(vis: LootVisual): void {
    vis.root.visible = false;
    let pool = this.lootPools.get(vis.poolKey);
    if (!pool) {
      pool = [];
      this.lootPools.set(vis.poolKey, pool);
    }
    pool.push(vis);
  }

  private syncLoots(loots: GroundLoot[], time: number): void {
    this.seenIds.clear();

    for (const loot of loots) {
      this.seenIds.add(loot.id);
      const wantKind = this.getLootVisualKind(loot);
      const wantShape = this.getLootPropShape(loot);
      const wantPoolKey = `${wantKind}:${wantShape}`;
      let vis = this.activeLoots.get(loot.id);

      if (!vis || vis.poolKey !== wantPoolKey) {
        if (vis) this.releaseLootVisual(vis);
        vis = this.acquireLootVisual(wantKind, wantShape);
        vis.seed = hashString(loot.id) * 0.017;
        this.activeLoots.set(loot.id, vis);
      }

      const pos = toWorld3D(loot.x, loot.y, 0);
      const hop = loot.age < 0.3 ? Math.sin((loot.age / 0.3) * Math.PI) * 1.15 : 0;
      vis.root.position.set(pos.x, 0, pos.z);

      if (vis.kind === 'gold') {
        vis.propGroup.position.y = hop;
        vis.propGroup.rotation.y = time * 1.4 + vis.seed;
      } else if (vis.kind === 'hp_potion' || vis.kind === 'mp_potion') {
        vis.propGroup.position.y = hop + Math.sin(time * 3.4 + vis.seed) * 0.08;
        vis.propGroup.rotation.y = time * 1.8 + vis.seed;
      } else {
        // Equipment floating relic & volumetric Diablo pillar
        const floatY = hop + 0.08 + Math.sin(time * 2.8 + vis.seed) * 0.14;
        vis.propGroup.position.y = floatY;
        vis.propGroup.rotation.y = time * 1.65 + vis.seed;

        if (vis.pillarGroup) {
          const pulse = 0.92 + 0.12 * Math.sin(time * 4.4 + vis.seed);
          const heightPulse = 0.96 + 0.06 * Math.sin(time * 3.1 + vis.seed * 1.3);
          vis.pillarGroup.scale.set(pulse, heightPulse, pulse);
          vis.pillarGroup.rotation.y = time * 0.7 + vis.seed;
          if (vis.outerPillar) {
            vis.outerPillar.rotation.y = -time * 1.1;
          }
        }

        if (vis.runeRingA) {
          vis.runeRingA.rotation.y = time * 0.95 + vis.seed;
        }
        if (vis.runeRingB) {
          vis.runeRingB.rotation.y = -time * 0.65 + vis.seed;
        }
        if (vis.orbitMotes) {
          const children = vis.orbitMotes.children;
          for (let i = 0; i < children.length; i++) {
            const cycle = (time * 0.65 + i / children.length + vis.seed * 0.1) % 1;
            const angle = time * 2.6 + (i * Math.PI * 2) / children.length;
            const r = 0.55 + (1 - cycle) * 0.65;
            children[i].position.set(
              Math.cos(angle) * r,
              0.35 + cycle * 6.5,
              Math.sin(angle) * r,
            );
            const s = Math.sin(cycle * Math.PI) * 0.13;
            children[i].scale.setScalar(Math.max(0.01, s));
          }
        }
      }
    }

    for (const [id, vis] of this.activeLoots) {
      if (!this.seenIds.has(id)) {
        this.releaseLootVisual(vis);
        this.activeLoots.delete(id);
      }
    }
  }

  // ==========================================================================
  // 2. 3D COMBAT EFFECTS (ALL 8 GROUND EFFECT KINDS)
  // ==========================================================================

  private acquireEffectVisual(kind: GroundEffect['kind']): EffectVisual {
    const pool = this.effectPools.get(kind);
    if (pool && pool.length > 0) {
      const reused = pool.pop()!;
      reused.root.visible = true;
      return reused;
    }

    const root = new THREE.Group();
    const materials: THREE.Material[] = [];
    const vis: EffectVisual = { kind, root, materials };

    switch (kind) {
      case 'slash_arc': {
        // Primary smooth fiery crescent gradient (amber-gold leading edge -> deep crimson tail)
        const mainMat = new THREE.MeshBasicMaterial({
          map: this.texSlash,
          color: 0xffffff,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        // Soft crimson flame afterimage trailing slightly behind
        const trailMat = new THREE.MeshBasicMaterial({
          map: this.texSlash,
          color: 0xd92814,
          transparent: true,
          opacity: 0.38,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        materials.push(mainMat, trailMat);

        const pivot = new THREE.Group();
        pivot.rotation.order = 'YXZ';
        const mainMesh = new THREE.Mesh(this.geoUnitPlane, mainMat);
        mainMesh.scale.setScalar(2.05);

        const trailMesh = new THREE.Mesh(this.geoUnitPlane, trailMat);
        trailMesh.position.y = -0.07;
        trailMesh.rotation.y = 0.22;
        trailMesh.scale.setScalar(1.78);

        pivot.add(mainMesh, trailMesh);
        root.add(pivot);
        vis.primaryMesh = pivot;
        break;
      }

      case 'nova': {
        const torusMat = new THREE.MeshBasicMaterial({
          color: 0x5ed3ff,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const domeMat = new THREE.MeshBasicMaterial({
          color: 0x5ed3ff,
          transparent: true,
          opacity: 0.28,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xe6fbff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const spikeMat = new THREE.MeshBasicMaterial({
          color: 0xc2f6ff,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        materials.push(torusMat, domeMat, ringMat, spikeMat);

        const torus = new THREE.Mesh(this.geoTorusThick, torusMat);
        torus.position.y = 0.38;

        const dome = new THREE.Mesh(this.geoDome, domeMat);
        dome.position.y = 0.04;

        const leadRing = new THREE.Mesh(this.geoUnitRing, ringMat);
        leadRing.position.y = 0.14;

        // 12 radial frost crystals / flame spikes bursting outward
        const spikesGroup = new THREE.Group();
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const spike = new THREE.Mesh(this.geoSpike, spikeMat);
          spike.position.set(Math.cos(a) * 0.88, 0.12, Math.sin(a) * 0.88);
          spike.rotation.y = -a;
          spike.rotation.z = -0.58;
          spikesGroup.add(spike);
        }

        root.add(torus, dome, leadRing, spikesGroup);
        vis.primaryMesh = torus;
        vis.secondaryMesh = dome;
        vis.tertiaryMesh = spikesGroup;
        vis.subRings = [leadRing];
        break;
      }

      case 'lightning_bolt': {
        const coreMat = new THREE.MeshBasicMaterial({
          color: 0xeaf7ff,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const outerMat = new THREE.MeshBasicMaterial({
          color: 0x4db8ff,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const impactMat = new THREE.MeshBasicMaterial({
          map: this.texGlow,
          color: 0x5cc4ff,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x92dcff,
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        materials.push(coreMat, outerMat, impactMat, ringMat);

        const segCount = 10;
        const segments: THREE.Mesh[] = [];
        const outerSegments: THREE.Mesh[] = [];
        for (let i = 0; i < segCount; i++) {
          const inner = new THREE.Mesh(this.geoUnitCyl, coreMat);
          const outer = new THREE.Mesh(this.geoUnitCyl, outerMat);
          root.add(inner, outer);
          segments.push(inner);
          outerSegments.push(outer);
        }

        // 3 jagged branch arcs (3 segments each = 9 branch segments)
        const branchCount = 9;
        const branchSegments: THREE.Mesh[] = [];
        const branchOuterSegments: THREE.Mesh[] = [];
        for (let i = 0; i < branchCount; i++) {
          const bInner = new THREE.Mesh(this.geoUnitCyl, coreMat);
          const bOuter = new THREE.Mesh(this.geoUnitCyl, outerMat);
          root.add(bInner, bOuter);
          branchSegments.push(bInner);
          branchOuterSegments.push(bOuter);
        }

        const impactGlow = new THREE.Mesh(this.geoUnitPlane, impactMat);
        impactGlow.position.y = 0.1;
        const scorchRing = new THREE.Mesh(this.geoUnitRing, ringMat);
        scorchRing.position.y = 0.12;
        root.add(impactGlow, scorchRing);

        vis.segments = segments;
        vis.outerSegments = outerSegments;
        vis.branchSegments = branchSegments;
        vis.branchOuterSegments = branchOuterSegments;
        vis.primaryMesh = impactGlow;
        vis.secondaryMesh = scorchRing;
        break;
      }

      case 'meteor': {
        const craterMat = new THREE.MeshBasicMaterial({
          map: this.texCrater,
          color: 0xff9a44,
          transparent: true,
          opacity: 0.88,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xff5a1f,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const rockMat = new THREE.MeshBasicMaterial({
          color: 0xfff0b2,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const tailMat = new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: 0xff5418,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const splashMat = new THREE.MeshBasicMaterial({
          color: 0xffbb52,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        materials.push(craterMat, ringMat, rockMat, tailMat, splashMat);

        const crater = new THREE.Mesh(this.geoUnitPlane, craterMat);
        crater.position.y = 0.08;
        const rim = new THREE.Mesh(this.geoUnitRing, ringMat);
        rim.position.y = 0.1;
        root.add(crater, rim);

        const meteors: THREE.Object3D[] = [];
        const splashes: THREE.Mesh[] = [];
        for (let i = 0; i < 4; i++) {
          const mGroup = new THREE.Group();
          const sphere = new THREE.Mesh(this.geoUnitSphere, rockMat);
          sphere.scale.setScalar(0.42);
          const tail = new THREE.Mesh(this.geoBeamCone, tailMat);
          tail.scale.set(0.62, 4.8, 0.62);
          tail.rotation.set(-0.15, 0, -0.36);
          mGroup.add(sphere, tail);
          root.add(mGroup);
          meteors.push(mGroup);

          const splash = new THREE.Mesh(this.geoUnitRing, splashMat);
          splash.position.y = 0.14;
          root.add(splash);
          splashes.push(splash);
        }

        vis.primaryMesh = crater;
        vis.secondaryMesh = rim;
        vis.subObjects = meteors;
        vis.subRings = splashes;
        break;
      }

      case 'poison_cloud': {
        const mistMatA = new THREE.MeshBasicMaterial({
          map: this.texPoison,
          color: 0x52eb5e,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mistMatB = new THREE.MeshBasicMaterial({
          map: this.texPoison,
          color: 0x9cff6e,
          transparent: true,
          opacity: 0.48,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const orbMat = new THREE.MeshBasicMaterial({
          color: 0x8dff72,
          transparent: true,
          opacity: 0.56,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        materials.push(mistMatA, mistMatB, orbMat);

        const discA = new THREE.Mesh(this.geoUnitPlane, mistMatA);
        discA.position.y = 0.12;
        const discB = new THREE.Mesh(this.geoUnitPlane, mistMatB);
        discB.position.y = 0.34;
        root.add(discA, discB);

        const orbs: THREE.Object3D[] = [];
        for (let i = 0; i < 8; i++) {
          const orb = new THREE.Mesh(this.geoUnitSphere, orbMat);
          root.add(orb);
          orbs.push(orb);
        }

        vis.primaryMesh = discA;
        vis.secondaryMesh = discB;
        vis.subObjects = orbs;
        break;
      }

      case 'level_up': {
        const coreMat = new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: 0xfff8d6,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const outerMat = new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: 0xffc842,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0xffe478,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const runeMat = new THREE.MeshBasicMaterial({
          map: this.texRune,
          color: 0xffda66,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        materials.push(coreMat, outerMat, haloMat, runeMat);

        const coreBeam = new THREE.Mesh(this.geoBeamCyl, coreMat);
        coreBeam.scale.set(0.65, 20.0, 0.65);
        const outerBeam = new THREE.Mesh(this.geoBeamCone, outerMat);
        outerBeam.scale.set(2.2, 20.0, 2.2);
        const groundRune = new THREE.Mesh(this.geoUnitPlane, runeMat);
        groundRune.position.y = 0.1;

        root.add(coreBeam, outerBeam, groundRune);

        const halos: THREE.Mesh[] = [];
        for (let i = 0; i < 3; i++) {
          const halo = new THREE.Mesh(this.geoTorusThin, haloMat);
          root.add(halo);
          halos.push(halo);
        }

        vis.primaryMesh = coreBeam;
        vis.secondaryMesh = outerBeam;
        vis.tertiaryMesh = groundRune;
        vis.subRings = halos;
        break;
      }

      case 'teleport': {
        const vortexMat = new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: 0x62d8ff,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const runeA = new THREE.MeshBasicMaterial({
          map: this.texRune,
          color: 0x7ce8ff,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const runeB = new THREE.MeshBasicMaterial({
          map: this.texRune,
          color: 0xffd86b,
          transparent: true,
          opacity: 0.8,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        materials.push(vortexMat, runeA, runeB);

        const vortex = new THREE.Mesh(this.geoBeamCone, vortexMat);
        vortex.position.y = 0.08;
        const groundRune = new THREE.Mesh(this.geoUnitPlane, runeA);
        groundRune.position.y = 0.1;
        const upperRune = new THREE.Mesh(this.geoUnitPlane, runeB);
        upperRune.position.y = 1.4;

        root.add(vortex, groundRune, upperRune);
        vis.primaryMesh = vortex;
        vis.secondaryMesh = groundRune;
        vis.tertiaryMesh = upperRune;
        break;
      }

      case 'boss_slam': {
        const torusMat = new THREE.MeshBasicMaterial({
          color: 0xff4c1a,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const coneMat = new THREE.MeshBasicMaterial({
          map: this.texBeam,
          color: 0xff9832,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const craterMat = new THREE.MeshBasicMaterial({
          map: this.texCrater,
          color: 0xff7024,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        materials.push(torusMat, coneMat, craterMat);

        const torus = new THREE.Mesh(this.geoTorusThick, torusMat);
        torus.position.y = 0.42;
        const shockCone = new THREE.Mesh(this.geoBeamCone, coneMat);
        shockCone.position.y = 0.08;
        const floorCrater = new THREE.Mesh(this.geoUnitPlane, craterMat);
        floorCrater.position.y = 0.1;

        root.add(torus, shockCone, floorCrater);
        vis.primaryMesh = torus;
        vis.secondaryMesh = shockCone;
        vis.tertiaryMesh = floorCrater;
        break;
      }
    }

    this.root.add(root);
    return vis;
  }

  private releaseEffectVisual(vis: EffectVisual): void {
    vis.root.visible = false;
    let pool = this.effectPools.get(vis.kind);
    if (!pool) {
      pool = [];
      this.effectPools.set(vis.kind, pool);
    }
    pool.push(vis);
  }

  private syncEffects(effects: GroundEffect[], time: number): void {
    this.seenIds.clear();

    for (const ef of effects) {
      this.seenIds.add(ef.id);
      let vis = this.activeEffects.get(ef.id);
      if (!vis || vis.kind !== ef.kind) {
        if (vis) this.releaseEffectVisual(vis);
        vis = this.acquireEffectVisual(ef.kind);
        this.activeEffects.set(ef.id, vis);
      }

      const ratio = clamp(ef.timer / Math.max(0.001, ef.maxTimer), 0, 1);
      const progress = 1 - ratio;
      const radiusM = Math.max(0.6, ef.radius * WORLD_SCALE);
      const seed = hashString(ef.id);

      const basePos = toWorld3D(ef.x, ef.y, 0);
      vis.root.position.set(basePos.x, 0, basePos.z);

      switch (ef.kind) {
        case 'slash_arc': {
          const angle = ef.angle ?? 0;
          const pivot = vis.primaryMesh!;
          pivot.position.y = 1.2;
          // 2D angle `angle` (+X = 0, +Y/+Z = +PI/2) -> Three.js Y rotation = -angle
          const sweepYaw = -(angle - 0.34 + progress * 0.72);
          pivot.rotation.set(0.22, sweepYaw, -0.14);
          const scale = radiusM * (0.84 + progress * 0.26);
          pivot.scale.set(scale, 1, scale);

          const [mainMat, trailMat] = vis.materials as THREE.MeshBasicMaterial[];
          mainMat.opacity = clamp(ratio * 1.05, 0, 0.94);
          trailMat.opacity = ratio * 0.38;
          break;
        }

        case 'nova': {
          const isIce =
            ef.color.toLowerCase().includes('5e') ||
            ef.color.toLowerCase().includes('7a') ||
            ef.color.toLowerCase().includes('4d') ||
            ef.color.toLowerCase().includes('cyan');
          const curR = Math.max(0.5, radiusM * (0.18 + progress * 0.88));

          const torus = vis.primaryMesh!;
          torus.scale.set(curR, curR * 0.55, curR);
          torus.position.y = 0.25 + progress * 0.45;

          const dome = vis.secondaryMesh!;
          dome.scale.set(curR, curR * 0.44 * (0.7 + ratio * 0.4), curR);

          const spikes = vis.tertiaryMesh!;
          spikes.scale.set(curR, 0.75 + ratio * 0.8, curR);
          spikes.rotation.y = progress * 0.65;

          const leadRing = vis.subRings![0];
          leadRing.scale.setScalar(curR * 1.03);

          const [torusMat, domeMat, ringMat, spikeMat] =
            vis.materials as THREE.MeshBasicMaterial[];
          torusMat.color.set(isIce ? '#5ed3ff' : ef.color || '#ff4a1c');
          torusMat.opacity = ratio * 0.92;
          domeMat.color.set(isIce ? '#4ecbff' : '#ff6426');
          domeMat.opacity = ratio * 0.3;
          ringMat.color.set(isIce ? '#e4fbff' : '#fff0b3');
          ringMat.opacity = ratio * 0.9;
          spikeMat.color.set(isIce ? '#bdf4ff' : '#ffd26a');
          spikeMat.opacity = ratio * 0.85;
          break;
        }

        case 'lightning_bolt': {
          // Razor-thin jagged sky-to-ground bolt (y = 18m -> 0m) + 3 thinner fork branches
          const tx = ef.targetX ?? ef.x;
          const ty = ef.targetY ?? ef.y;
          const tPos = toWorld3D(tx, ty, 0);
          vis.root.position.set(tPos.x, 0, tPos.z);

          const segs = vis.segments!;
          const outers = vis.outerSegments!;
          const bSegs = vis.branchSegments!;
          const bOuters = vis.branchOuterSegments!;
          const segCount = segs.length;
          const jitterTick = Math.floor(time * 28) + seed;

          const mainCoreR = 0.055 * (0.72 + ratio * 0.32);
          const mainOuterR = 0.155 * (0.72 + ratio * 0.32);
          const branchNodes = [2, 5, 7];
          const branchOriginsX = [0, 0, 0];
          const branchOriginsY = [12, 8, 4];
          const branchOriginsZ = [0, 0, 0];

          // Build jagged sky-to-ground path (y: 18 -> 0.08)
          let prevX = Math.sin(jitterTick * 1.3) * 0.85;
          let prevY = 18.0;
          let prevZ = Math.cos(jitterTick * 1.7) * 0.85;

          for (let i = 0; i < segCount; i++) {
            const fNext = (i + 1) / segCount;
            const envelope = 1 - Math.abs(fNext - 0.5) * 1.35;
            const nextY = 18.0 * (1 - fNext) + 0.08;
            const nextX =
              i === segCount - 1
                ? 0
                : Math.sin(jitterTick * 2.1 + i * 7.3) * 1.15 * Math.max(0.22, envelope);
            const nextZ =
              i === segCount - 1
                ? 0
                : Math.cos(jitterTick * 1.9 + i * 5.1) * 1.15 * Math.max(0.22, envelope);

            this.tmpVecA.set(prevX, prevY, prevZ);
            this.tmpVecB.set(nextX, nextY, nextZ);
            this.tmpDir.subVectors(this.tmpVecB, this.tmpVecA);
            const segLen = Math.max(0.05, this.tmpDir.length());
            this.tmpDir.divideScalar(segLen);
            this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir);

            const inner = segs[i];
            inner.position.copy(this.tmpVecA);
            inner.quaternion.copy(this.tmpQuat);
            inner.scale.set(mainCoreR, segLen, mainCoreR);

            const outer = outers[i];
            outer.position.copy(this.tmpVecA);
            outer.quaternion.copy(this.tmpQuat);
            outer.scale.set(mainOuterR, segLen, mainOuterR);

            // Capture fork anchor nodes along main bolt
            for (let b = 0; b < branchNodes.length; b++) {
              if (i === branchNodes[b]) {
                branchOriginsX[b] = nextX;
                branchOriginsY[b] = nextY;
                branchOriginsZ[b] = nextZ;
              }
            }

            prevX = nextX;
            prevY = nextY;
            prevZ = nextZ;
          }

          // Position 3 jagged thinner fork branches (3 segments per branch)
          for (let b = 0; b < 3; b++) {
            let bx = branchOriginsX[b];
            let by = branchOriginsY[b];
            let bz = branchOriginsZ[b];
            const dirAngle = seed * 0.7 + b * 2.18 + Math.sin(jitterTick * 0.9 + b) * 0.4;
            const bCoreR = 0.026 * (0.7 + ratio * 0.35);
            const bOuterR = 0.08 * (0.7 + ratio * 0.35);

            for (let s = 0; s < 3; s++) {
              const idx = b * 3 + s;
              const stepOut = 0.95 + s * 0.35;
              const jitterA = dirAngle + Math.sin(jitterTick * 3.1 + idx * 4.3) * 0.55;
              const nbx = bx + Math.cos(jitterA) * stepOut;
              const nby = Math.max(0.2, by - (1.45 + s * 0.25));
              const nbz = bz + Math.sin(jitterA) * stepOut;

              this.tmpVecA.set(bx, by, bz);
              this.tmpVecB.set(nbx, nby, nbz);
              this.tmpDir.subVectors(this.tmpVecB, this.tmpVecA);
              const bLen = Math.max(0.05, this.tmpDir.length());
              this.tmpDir.divideScalar(bLen);
              this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir);

              const taper = 1 - s * 0.24;
              bSegs[idx].position.copy(this.tmpVecA);
              bSegs[idx].quaternion.copy(this.tmpQuat);
              bSegs[idx].scale.set(bCoreR * taper, bLen, bCoreR * taper);

              bOuters[idx].position.copy(this.tmpVecA);
              bOuters[idx].quaternion.copy(this.tmpQuat);
              bOuters[idx].scale.set(bOuterR * taper, bLen, bOuterR * taper);

              bx = nbx;
              by = nby;
              bz = nbz;
            }
          }

          const impactGlow = vis.primaryMesh!;
          impactGlow.scale.setScalar(2.8 + progress * 2.0);
          const scorchRing = vis.secondaryMesh!;
          scorchRing.scale.setScalar(0.65 + progress * 2.2);

          const [coreMat, outerMat, impactMat, ringMat] =
            vis.materials as THREE.MeshBasicMaterial[];
          outerMat.color.set('#4db8ff');
          coreMat.opacity = clamp(ratio * 1.2, 0, 0.96);
          outerMat.opacity = ratio * 0.45;
          impactMat.opacity = ratio * 0.72;
          ringMat.opacity = ratio * 0.78;
          break;
        }

        case 'meteor': {
          const fade = Math.min(1, ratio * 3.8);
          const pulse = 0.92 + 0.08 * Math.sin(time * 9.5);

          const crater = vis.primaryMesh!;
          crater.scale.setScalar(radiusM * 2.0 * pulse);
          crater.rotation.y = time * 0.25;

          const rim = vis.secondaryMesh!;
          rim.scale.setScalar(radiusM);

          const meteors = vis.subObjects!;
          const splashes = vis.subRings!;

          for (let i = 0; i < meteors.length; i++) {
            const cycle = (time * 2.1 + i * 0.27 + (seed % 100) * 0.01) % 1;
            const angle = (seed + i * 2.399) % (Math.PI * 2);
            const dist = radiusM * (0.18 + ((i * 37 + seed) % 58) * 0.01);
            const landX = Math.cos(angle) * dist;
            const landZ = Math.sin(angle) * dist;

            const m = meteors[i];
            const sp = splashes[i];

            if (cycle < 0.65) {
              const fallT = cycle / 0.65;
              m.visible = true;
              sp.visible = false;
              m.position.set(
                landX + (1 - fallT) * 5.8,
                0.35 + (1 - fallT) * 15.5,
                landZ - (1 - fallT) * 2.4,
              );
              const coreRock = m.children[0];
              if (coreRock) coreRock.rotation.y = time * 8 + i;
            } else {
              const impT = (cycle - 0.65) / 0.35;
              m.visible = false;
              sp.visible = true;
              sp.position.set(landX, 0.14, landZ);
              sp.scale.setScalar(0.6 + impT * 2.4);
            }
          }

          const [craterMat, ringMat, rockMat, tailMat, splashMat] =
            vis.materials as THREE.MeshBasicMaterial[];
          craterMat.opacity = 0.86 * fade;
          ringMat.opacity = 0.82 * fade;
          rockMat.opacity = 0.96 * fade;
          tailMat.opacity = 0.78 * fade;
          splashMat.opacity = 0.82 * fade;
          break;
        }

        case 'poison_cloud': {
          const fade = Math.min(1, ratio * 3.5);
          const discA = vis.primaryMesh!;
          const discB = vis.secondaryMesh!;
          discA.scale.setScalar(radiusM * 2.05);
          discA.rotation.y = time * 0.42 + seed;
          discB.scale.setScalar(radiusM * 1.72);
          discB.rotation.y = -time * 0.58 + seed;

          const orbs = vis.subObjects!;
          for (let i = 0; i < orbs.length; i++) {
            const cycle = (time * 1.25 + i * 0.17 + (seed % 50) * 0.02) % 1;
            const a = seed + i * 1.9 + time * 0.35;
            const d = radiusM * (0.16 + ((i * 29) % 68) * 0.01);
            const orb = orbs[i];
            orb.position.set(Math.cos(a) * d, 0.18 + cycle * 1.45, Math.sin(a) * d);
            const r = 0.14 + Math.sin(cycle * Math.PI) * 0.24;
            orb.scale.setScalar(Math.max(0.02, r));
          }

          const [mistMatA, mistMatB, orbMat] = vis.materials as THREE.MeshBasicMaterial[];
          mistMatA.opacity = 0.72 * fade;
          mistMatB.opacity = 0.48 * fade;
          orbMat.opacity = 0.54 * fade;
          break;
        }

        case 'level_up': {
          const coreBeam = vis.primaryMesh!;
          const outerBeam = vis.secondaryMesh!;
          const groundRune = vis.tertiaryMesh!;
          const beamWidth = 0.65 + ratio * 0.55;

          coreBeam.scale.set(0.55 * beamWidth, 20.0, 0.55 * beamWidth);
          outerBeam.scale.set(1.9 * beamWidth, 20.0, 1.9 * beamWidth);
          outerBeam.rotation.y = time * 1.4;

          groundRune.scale.setScalar((1.6 + progress * radiusM) * 1.4);
          groundRune.rotation.y = time * 1.8;

          const halos = vis.subRings!;
          for (let i = 0; i < halos.length; i++) {
            const hCycle = (progress * 1.8 + i * 0.33) % 1;
            const halo = halos[i];
            halo.position.y = 0.25 + hCycle * 7.8;
            const hr = 1.2 + hCycle * (radiusM * 0.72);
            halo.scale.set(hr, 1.0, hr);
            halo.rotation.y = time * 3.2 * (i % 2 === 0 ? 1 : -1);
          }

          const [coreMat, outerMat, haloMat, runeMat] =
            vis.materials as THREE.MeshBasicMaterial[];
          coreMat.opacity = 0.96 * ratio;
          outerMat.opacity = 0.72 * ratio;
          haloMat.opacity = 0.9 * ratio;
          runeMat.opacity = 0.88 * ratio;
          break;
        }

        case 'teleport': {
          const vortex = vis.primaryMesh!;
          const groundRune = vis.secondaryMesh!;
          const upperRune = vis.tertiaryMesh!;
          const curR = radiusM * (0.68 + progress * 0.42);

          vortex.scale.set(curR * 0.85, 5.8, curR * 0.85);
          vortex.rotation.y = time * 4.5;

          groundRune.scale.setScalar(curR * 2.1);
          groundRune.rotation.y = time * 3.8;

          upperRune.position.y = 0.6 + progress * 3.2;
          upperRune.scale.setScalar(curR * 1.45);
          upperRune.rotation.y = -time * 5.2;

          const [vortexMat, runeA, runeB] = vis.materials as THREE.MeshBasicMaterial[];
          vortexMat.opacity = 0.72 * ratio;
          runeA.opacity = 0.92 * ratio;
          runeB.opacity = 0.82 * ratio;
          break;
        }

        case 'boss_slam': {
          const curR = Math.max(0.9, radiusM * (0.28 + progress * 0.82));
          const torus = vis.primaryMesh!;
          const shockCone = vis.secondaryMesh!;
          const floorCrater = vis.tertiaryMesh!;

          torus.scale.set(curR, curR * 0.45, curR);
          torus.position.y = 0.25 + progress * 0.5;

          shockCone.scale.set(curR * 0.92, 1.8 + progress * 4.2, curR * 0.92);
          shockCone.rotation.y = time * 2.2;

          floorCrater.scale.setScalar(radiusM * 2.05);

          const [torusMat, coneMat, craterMat] = vis.materials as THREE.MeshBasicMaterial[];
          torusMat.opacity = 0.95 * ratio;
          coneMat.opacity = 0.68 * ratio;
          craterMat.opacity = 0.88 * ratio;
          break;
        }
      }
    }

    for (const [id, vis] of this.activeEffects) {
      if (!this.seenIds.has(id)) {
        this.releaseEffectVisual(vis);
        this.activeEffects.delete(id);
      }
    }
  }

  // ==========================================================================
  // 3. 3D BOSS TELEGRAPH DANGER CIRCLES (enemy.telegraph)
  // ==========================================================================

  private acquireTelegraphVisual(): TelegraphVisual {
    if (this.telegraphPool.length > 0) {
      const reused = this.telegraphPool.pop()!;
      reused.root.visible = true;
      return reused;
    }

    const root = new THREE.Group();

    const outerMat = new THREE.MeshBasicMaterial({
      map: this.texTelegraph,
      color: 0xff3b26,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xff2c1a,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const edgeMat = new THREE.MeshBasicMaterial({
      color: 0xffe49c,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const outerRing = new THREE.Mesh(this.geoUnitPlane, outerMat);
    outerRing.position.y = 0.08;

    const innerFill = new THREE.Mesh(this.geoUnitDisc, fillMat);
    innerFill.position.y = 0.085;

    const leadingEdge = new THREE.Mesh(this.geoUnitRing, edgeMat);
    leadingEdge.position.y = 0.095;

    root.add(outerRing, innerFill, leadingEdge);
    this.root.add(root);

    return { root, outerRing, innerFill, leadingEdge, outerMat, fillMat, edgeMat };
  }

  private syncTelegraphs(enemies: EnemyEntity[], time: number): void {
    this.seenIds.clear();

    for (const enemy of enemies) {
      const tg = enemy.telegraph;
      if (!tg || enemy.hp <= 0) continue;

      this.seenIds.add(enemy.id);
      let vis = this.activeTelegraphs.get(enemy.id);
      if (!vis) {
        vis = this.acquireTelegraphVisual();
        this.activeTelegraphs.set(enemy.id, vis);
      }

      const progress = clamp(1 - tg.timer / Math.max(0.001, tg.maxTimer), 0, 1);
      const radiusM = Math.max(0.8, tg.radius * WORLD_SCALE);
      const pos = toWorld3D(tg.x, tg.y, 0);

      vis.root.position.set(pos.x, 0, pos.z);
      vis.outerRing.scale.setScalar(radiusM * 2.02);
      vis.outerRing.rotation.y = -time * 1.4;

      const innerR = Math.max(0.08, radiusM * progress);
      vis.innerFill.scale.setScalar(innerR);
      vis.leadingEdge.scale.setScalar(innerR);

      const pulse = 0.78 + 0.22 * Math.sin(time * 18);
      vis.outerMat.opacity = 0.82 * pulse + 0.15 * progress;
      vis.fillMat.opacity = 0.22 + progress * 0.36;
      vis.edgeMat.opacity = 0.75 + progress * 0.25;
    }

    for (const [id, vis] of this.activeTelegraphs) {
      if (!this.seenIds.has(id)) {
        vis.root.visible = false;
        this.telegraphPool.push(vis);
        this.activeTelegraphs.delete(id);
      }
    }
  }

  // ==========================================================================
  // 4. 3D PROJECTILES (CORE SPHERE + VELOCITY-ORIENTED ADDITIVE TRAIL CONE)
  // ==========================================================================

  private acquireProjectileVisual(): ProjectileVisual {
    if (this.projectilePool.length > 0) {
      const reused = this.projectilePool.pop()!;
      reused.root.visible = true;
      return reused;
    }

    const root = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xff5a14,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xff7722,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const trailMat = new THREE.MeshBasicMaterial({
      map: this.texProjTrail,
      color: 0xff9a2e,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const core = new THREE.Mesh(this.geoUnitSphere, coreMat);
    const glow = new THREE.Mesh(this.geoUnitSphere, glowMat);
    const trail = new THREE.Mesh(this.geoTrailCone, trailMat);

    root.add(trail, glow, core);
    this.root.add(root);
    return { root, core, glow, trail, coreMat, glowMat, trailMat };
  }

  private syncProjectiles(projectiles: ProjectileEntity[]): void {
    this.seenIds.clear();

    for (const p of projectiles) {
      this.seenIds.add(p.id);
      let vis = this.activeProjectiles.get(p.id);
      if (!vis) {
        vis = this.acquireProjectileVisual();
        this.activeProjectiles.set(p.id, vis);
      }

      const pos = toWorld3D(p.x, p.y, 1.15);
      vis.root.position.copy(pos);

      // Orient +Z forward along velocity (p.vx, 0, p.vy) so tapered trail points backward
      const yaw = Math.atan2(p.vx, p.vy);
      vis.root.rotation.y = yaw;

      const rM = clamp(p.radius * WORLD_SCALE, 0.18, 0.68);
      const speed = Math.hypot(p.vx, p.vy);
      const trailLen = clamp(speed * WORLD_SCALE * 0.085, 0.9, 2.7);

      vis.core.scale.setScalar(rM * 0.72);
      vis.glow.scale.setScalar(rM * 1.62);
      vis.trail.position.z = rM * 0.16;
      vis.trail.scale.set(rM * 1.65, rM * 1.65, trailLen);

      // Rich saturated glowing core (molten orange-red for fireballs, vibrant colored core for others — never flat white!)
      const rawHex = (p.color || '#ff6a26').toLowerCase();
      const isWarmFire =
        rawHex.startsWith('#ff') || rawHex.startsWith('#f2') || rawHex.startsWith('#e8');
      if (isWarmFire) {
        vis.coreMat.color.set('#ff5a14');
        vis.glowMat.color.set('#ff7b1c');
        vis.trailMat.color.set('#ff9e32');
      } else {
        vis.coreMat.color.set(p.color || '#52e69c');
        vis.glowMat.color.set(p.color || '#52e69c');
        vis.trailMat.color.set(p.glowColor || p.color || '#52e69c');
      }
      vis.glowMat.opacity = 0.44;
      vis.trailMat.opacity = 0.42;
    }

    for (const [id, vis] of this.activeProjectiles) {
      if (!this.seenIds.has(id)) {
        vis.root.visible = false;
        this.projectilePool.push(vis);
        this.activeProjectiles.delete(id);
      }
    }
  }

  // ==========================================================================
  // 5. PERSISTENT 3D COMBAT DECALS (SCORCH / BLOOD / FROST)
  // ==========================================================================

  private acquireDecalVisual(kind: CombatDecal['kind']): DecalVisual {
    const pool = this.decalPools[kind];
    if (pool.length > 0) {
      const reused = pool.pop()!;
      reused.mesh.visible = true;
      return reused;
    }

    const material = new THREE.MeshBasicMaterial({
      map: this.texDecals[kind],
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(this.geoUnitPlane, material);
    this.root.add(mesh);
    return { kind, mesh, material };
  }

  private syncDecals(decals: CombatDecal[]): void {
    this.seenIds.clear();

    for (const decal of decals) {
      this.seenIds.add(decal.id);
      let vis = this.activeDecals.get(decal.id);
      if (!vis || vis.kind !== decal.kind) {
        if (vis) {
          vis.mesh.visible = false;
          this.decalPools[vis.kind].push(vis);
        }
        vis = this.acquireDecalVisual(decal.kind);
        this.activeDecals.set(decal.id, vis);
      }

      const fade = clamp(decal.life / 2.2, 0, 1);
      const pos = toWorld3D(decal.x, decal.y, 0.038 + (hashString(decal.id) % 10) * 0.0008);
      vis.mesh.position.copy(pos);
      vis.mesh.rotation.y = -decal.angle;
      vis.mesh.scale.setScalar(Math.max(0.5, decal.radius * WORLD_SCALE * 2.0));
      vis.material.opacity = fade * (decal.kind === 'frost' ? 0.82 : 0.92);
    }

    for (const [id, vis] of this.activeDecals) {
      if (!this.seenIds.has(id)) {
        vis.mesh.visible = false;
        this.decalPools[vis.kind].push(vis);
        this.activeDecals.delete(id);
      }
    }
  }

  // ==========================================================================
  // 6. HIGH-PERFORMANCE 3D SPARK & EMBER PARTICLES
  // ==========================================================================

  private syncParticles(particles: WorldState['particles'], time: number): void {
    const count = Math.min(particles.length, MAX_PARTICLES);
    const posArr = this.particlePositions;
    const colArr = this.particleColors;
    const sizeArr = this.particleSizes;
    const alphaArr = this.particleAlphas;

    for (let i = 0; i < count; i++) {
      const p = particles[i];
      const ratio = clamp(p.life / Math.max(0.001, p.maxLife), 0, 1);
      const ageFrac = 1 - ratio;
      // Sparks soar smoothly upward in 3D space as they age
      const liftY = 0.55 + ageFrac * 1.85 + Math.sin(time * 9 + i * 1.7) * 0.08;

      const i3 = i * 3;
      posArr[i3] = p.x * WORLD_SCALE;
      posArr[i3 + 1] = liftY;
      posArr[i3 + 2] = p.y * WORLD_SCALE;

      this.tmpColor.set(p.color || '#ffbe55');
      colArr[i3] = this.tmpColor.r;
      colArr[i3 + 1] = this.tmpColor.g;
      colArr[i3 + 2] = this.tmpColor.b;

      sizeArr[i] = Math.max(0.25, p.size * 0.42 * (0.45 + ratio * 0.65));
      alphaArr[i] = clamp(p.alpha * ratio, 0, 1);
    }

    this.particleGeo.setDrawRange(0, count);
    if (count > 0) {
      (this.particleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      (this.particleGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  // ==========================================================================
  // 7. SPINNING 3D WHIRLWIND BLADE VORTEX AROUND HERO
  // ==========================================================================

  private syncWhirlwind(state: WorldState, time: number): void {
    const timer = state.player.whirlwindTimer;
    if (timer <= 0) {
      this.whirlwindGroup.visible = false;
      return;
    }

    this.whirlwindGroup.visible = true;
    const pos = toWorld3D(state.player.x, state.player.y, 0);
    this.whirlwindGroup.position.set(pos.x, 0, pos.z);

    const fade = clamp(timer * 2.5, 0, 1);
    const radiusM = 135 * WORLD_SCALE; // Matches warrior whirlwind skill radius (6.75m)

    for (let i = 0; i < this.whirlwindRings.length; i++) {
      const ring = this.whirlwindRings[i];
      ring.rotation.y = time * (16 + i * 3.5) + i * 2.1;
      const s = radiusM * (1.75 + i * 0.14);
      ring.scale.set(s, 1, s);
      this.whirlwindMats[i].opacity = (0.76 - i * 0.1) * fade;
    }

    this.whirlwindFunnel.scale.set(radiusM * 0.58, 2.6, radiusM * 0.58);
    this.whirlwindFunnel.rotation.y = -time * 12;
    this.whirlwindMats[this.whirlwindMats.length - 1].opacity = 0.34 * fade;
  }

  // ==========================================================================
  // 8. MOVE TARGET PULSING GOLDEN 3D GROUND RING
  // ==========================================================================

  private syncMoveTarget(state: WorldState, time: number): void {
    const mt = state.moveTarget;
    if (!mt) {
      this.moveTargetGroup.visible = false;
      return;
    }

    this.moveTargetGroup.visible = true;
    const pos = toWorld3D(mt.x, mt.y, 0);
    this.moveTargetGroup.position.set(pos.x, 0, pos.z);

    const cycle = (time * 2.4) % 1;
    const innerR = 0.95 * (1 - cycle * 0.68);
    this.moveTargetRing.scale.setScalar(Math.max(0.18, innerR));
    this.moveTargetOuter.scale.setScalar(1.35 + Math.sin(time * 5.2) * 0.12);
    this.moveTargetOuter.rotation.y = time * 2.1;

    this.moveTargetMats[0].opacity = 0.9 * (1 - cycle * 0.55);
    this.moveTargetMats[1].opacity = 0.65 + 0.2 * Math.sin(time * 5.2);
  }

  // ==========================================================================
  // CLEANUP & GPU MEMORY DISPOSAL
  // ==========================================================================

  public dispose(): void {
    // Dispose per-effect dynamic materials (both active & pooled)
    for (const vis of this.activeEffects.values()) {
      for (const m of vis.materials) m.dispose();
    }
    this.activeEffects.clear();
    for (const pool of this.effectPools.values()) {
      for (const vis of pool) {
        for (const m of vis.materials) m.dispose();
      }
    }
    this.effectPools.clear();

    // Dispose telegraph materials
    for (const vis of this.activeTelegraphs.values()) {
      vis.outerMat.dispose();
      vis.fillMat.dispose();
      vis.edgeMat.dispose();
    }
    this.activeTelegraphs.clear();
    for (const vis of this.telegraphPool) {
      vis.outerMat.dispose();
      vis.fillMat.dispose();
      vis.edgeMat.dispose();
    }
    this.telegraphPool.length = 0;

    // Dispose projectile materials
    for (const vis of this.activeProjectiles.values()) {
      vis.coreMat.dispose();
      vis.glowMat.dispose();
      vis.trailMat.dispose();
    }
    this.activeProjectiles.clear();
    for (const vis of this.projectilePool) {
      vis.coreMat.dispose();
      vis.glowMat.dispose();
      vis.trailMat.dispose();
    }
    this.projectilePool.length = 0;

    // Dispose decal materials
    for (const vis of this.activeDecals.values()) {
      vis.material.dispose();
    }
    this.activeDecals.clear();
    for (const pool of Object.values(this.decalPools)) {
      for (const vis of pool) vis.material.dispose();
      pool.length = 0;
    }

    // Clear loot maps/pools (they use sharedMats & sharedGeos)
    this.activeLoots.clear();
    this.lootPools.clear();

    // Dispose whirlwind & move target materials
    for (const m of this.whirlwindMats) m.dispose();
    for (const m of this.moveTargetMats) m.dispose();

    // Dispose particle system
    this.particleGeo.dispose();
    this.particleMat.dispose();

    // Dispose shared geometries & materials
    for (const geo of this.sharedGeos) geo.dispose();
    for (const mat of this.sharedMats) mat.dispose();

    // Dispose procedural textures
    this.texBeam.dispose();
    this.texProjTrail.dispose();
    this.texGlow.dispose();
    this.texRune.dispose();
    this.texSlash.dispose();
    this.texTelegraph.dispose();
    this.texPoison.dispose();
    this.texCrater.dispose();
    this.texDecals.scorch.dispose();
    this.texDecals.blood.dispose();
    this.texDecals.frost.dispose();

    this.root.parent?.remove(this.root);
  }
}
