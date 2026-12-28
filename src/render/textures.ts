import type { ZoneId } from '../shared/types.ts';

const TILE_SIZE = 256;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawWrapped(
  size: number,
  x: number,
  y: number,
  radius: number,
  drawFn: (ox: number, oy: number) => void,
): void {
  const offsetsX = [0];
  const offsetsY = [0];
  if (x - radius < 0) offsetsX.push(size);
  if (x + radius > size) offsetsX.push(-size);
  if (y - radius < 0) offsetsY.push(size);
  if (y + radius > size) offsetsY.push(-size);

  for (const dx of offsetsX) {
    for (const dy of offsetsY) {
      drawFn(x + dx, y + dy);
    }
  }
}

function makeOffscreenCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = TILE_SIZE;
  canvas.height = TILE_SIZE;
  return canvas;
}

function addSurfaceSpeckle(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  count: number,
  lightColor: string,
  darkColor: string,
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * TILE_SIZE;
    const y = rng() * TILE_SIZE;
    const w = 1 + rng() * 2.5;
    const h = 1 + rng() * 2.2;
    ctx.fillStyle = rng() > 0.48 ? darkColor : lightColor;
    ctx.fillRect(x, y, w, h);
  }
}

function bakeSanctuaryTile(): HTMLCanvasElement | null {
  const canvas = makeOffscreenCanvas();
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rng = createRng(104729);

  // Dark mortar base
  ctx.fillStyle = '#1b1815';
  ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);

  // 4 periodic rows of weathered medieval flagstones
  const rows = 4;
  const rowH = TILE_SIZE / rows;
  const cols = 4;
  const colW = TILE_SIZE / cols;

  for (let r = 0; r < rows; r++) {
    const rowOffset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const jitterW = (rng() - 0.5) * 4;
      const sx = c * colW + rowOffset + 2;
      const sy = r * rowH + 2;
      const sw = colW - 4 + jitterW * 0.35;
      const sh = rowH - 4;

      const shade = 38 + Math.floor(rng() * 14);
      const warm = Math.floor(rng() * 8);
      ctx.fillStyle = `rgb(${shade + warm}, ${shade + Math.floor(warm * 0.6)}, ${shade - 3})`;

      // Slightly beveled stone polygon
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 4);
      ctx.fill();

      // Top-left warm torchlight rim highlight
      ctx.strokeStyle = 'rgba(215, 185, 145, 0.12)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx + 3, sy + sh - 4);
      ctx.lineTo(sx + 3, sy + 3);
      ctx.lineTo(sx + sw - 4, sy + 3);
      ctx.stroke();

      // Bottom-right shadowed edge
      ctx.strokeStyle = 'rgba(8, 7, 6, 0.42)';
      ctx.beginPath();
      ctx.moveTo(sx + sw - 2, sy + 4);
      ctx.lineTo(sx + sw - 2, sy + sh - 2);
      ctx.lineTo(sx + 4, sy + sh - 2);
      ctx.stroke();

      // Occasional stone fracture crack
      if (rng() > 0.42) {
        const cx = sx + 8 + rng() * (sw - 16);
        const cy = sy + 8 + rng() * (sh - 16);
        ctx.strokeStyle = 'rgba(12, 10, 9, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + (rng() - 0.5) * 18, cy + (rng() - 0.5) * 16);
        ctx.lineTo(cx + (rng() - 0.5) * 28, cy + (rng() - 0.5) * 24);
        ctx.stroke();
      }
    }
  }

  // Warm moss specks nestled along mortar seams
  for (let i = 0; i < 42; i++) {
    const mx = rng() * TILE_SIZE;
    const my = Math.floor(rng() * rows) * rowH + (rng() - 0.5) * 8;
    const mr = 2.5 + rng() * 5.5;
    drawWrapped(TILE_SIZE, mx, my, mr, (ox, oy) => {
      const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, mr);
      grad.addColorStop(0, 'rgba(72, 92, 52, 0.48)');
      grad.addColorStop(1, 'rgba(54, 70, 38, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ox, oy, mr, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  addSurfaceSpeckle(ctx, rng, 280, 'rgba(210, 185, 150, 0.06)', 'rgba(10, 8, 7, 0.14)');
  return canvas;
}

function bakeDarkwoodTile(): HTMLCanvasElement | null {
  const canvas = makeOffscreenCanvas();
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rng = createRng(209317);

  // Rich forest loam base
  ctx.fillStyle = '#172118';
  ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);

  // Organic damp soil & moss patches (seamlessly wrapped)
  for (let i = 0; i < 34; i++) {
    const x = rng() * TILE_SIZE;
    const y = rng() * TILE_SIZE;
    const r = 16 + rng() * 34;
    const isMoss = rng() > 0.42;
    drawWrapped(TILE_SIZE, x, y, r, (ox, oy) => {
      const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, r);
      if (isMoss) {
        grad.addColorStop(0, 'rgba(42, 74, 44, 0.34)');
        grad.addColorStop(1, 'rgba(30, 54, 34, 0)');
      } else {
        grad.addColorStop(0, 'rgba(32, 24, 18, 0.45)');
        grad.addColorStop(1, 'rgba(24, 18, 14, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Gnarled buried root hints
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const sx = rng() * TILE_SIZE;
    const sy = rng() * TILE_SIZE;
    const angle = rng() * Math.PI * 2;
    const len = 24 + rng() * 44;
    const bend = (rng() - 0.5) * 18;
    const ex = sx + Math.cos(angle) * len;
    const ey = sy + Math.sin(angle) * len;
    const mx = (sx + ex) * 0.5 + Math.cos(angle + Math.PI / 2) * bend;
    const my = (sy + ey) * 0.5 + Math.sin(angle + Math.PI / 2) * bend;

    drawWrapped(TILE_SIZE, sx, sy, len + 8, (ox, oy) => {
      const dx = ox - sx;
      const dy = oy - sy;
      ctx.strokeStyle = 'rgba(14, 11, 8, 0.55)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(sx + dx, sy + dy + 1.5);
      ctx.quadraticCurveTo(mx + dx, my + dy + 1.5, ex + dx, ey + dy + 1.5);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(66, 52, 36, 0.52)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx + dx, sy + dy);
      ctx.quadraticCurveTo(mx + dx, my + dy, ex + dx, ey + dy);
      ctx.stroke();
    });
  }

  // Fallen autumn/forest leaves & tiny fern tufts
  for (let i = 0; i < 56; i++) {
    const lx = rng() * TILE_SIZE;
    const ly = rng() * TILE_SIZE;
    const ang = rng() * Math.PI * 2;
    const lw = 3.2 + rng() * 3.2;
    const lh = 1.6 + rng() * 1.6;
    const leafType = rng();
    const color =
      leafType < 0.35
        ? 'rgba(116, 76, 36, 0.55)'
        : leafType < 0.7
          ? 'rgba(72, 102, 48, 0.5)'
          : 'rgba(138, 92, 44, 0.45)';

    drawWrapped(TILE_SIZE, lx, ly, lw + 2, (ox, oy) => {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  addSurfaceSpeckle(ctx, rng, 320, 'rgba(110, 148, 96, 0.08)', 'rgba(8, 12, 8, 0.2)');
  return canvas;
}

function bakeBonegraveTile(): HTMLCanvasElement | null {
  const canvas = makeOffscreenCanvas();
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rng = createRng(314159);

  // Cold crypt slate mortar base
  ctx.fillStyle = '#14151c';
  ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);

  // Irregular cracked slate tiles (4x4 periodic grid)
  const cells = 4;
  const step = TILE_SIZE / cells;

  for (let r = 0; r < cells; r++) {
    const stagger = (r % 2) * (step * 0.5);
    for (let c = -1; c <= cells; c++) {
      const x = c * step + stagger + 2;
      const y = r * step + 2;
      const w = step - 4;
      const h = step - 4;
      const base = 30 + Math.floor(rng() * 13);
      ctx.fillStyle = `rgb(${base}, ${base + 2}, ${base + 11})`;

      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 3);
      ctx.fill();

      // Cool moonlight edge highlight
      ctx.strokeStyle = 'rgba(160, 174, 224, 0.1)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Deep slate crack
      if (rng() > 0.3) {
        const cx = x + 6 + rng() * (w - 12);
        const cy = y + 6 + rng() * (h - 12);
        ctx.strokeStyle = 'rgba(9, 10, 16, 0.65)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + (rng() - 0.5) * 26, cy + (rng() - 0.5) * 24);
        ctx.lineTo(cx + (rng() - 0.5) * 38, cy + (rng() - 0.5) * 34);
        ctx.stroke();
      }
    }
  }

  // Pale ash dust drifts
  for (let i = 0; i < 24; i++) {
    const ax = rng() * TILE_SIZE;
    const ay = rng() * TILE_SIZE;
    const ar = 16 + rng() * 30;
    drawWrapped(TILE_SIZE, ax, ay, ar, (ox, oy) => {
      const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, ar);
      grad.addColorStop(0, 'rgba(176, 182, 206, 0.11)');
      grad.addColorStop(1, 'rgba(140, 148, 176, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ox, oy, ar, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Cryptic etched runes & faint bone shards
  ctx.strokeStyle = 'rgba(138, 148, 212, 0.14)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    const rx = 20 + rng() * (TILE_SIZE - 40);
    const ry = 20 + rng() * (TILE_SIZE - 40);
    const s = 6 + rng() * 5;
    ctx.beginPath();
    ctx.moveTo(rx, ry - s);
    ctx.lineTo(rx, ry + s);
    ctx.moveTo(rx - s * 0.6, ry - s * 0.35);
    ctx.lineTo(rx + s * 0.6, ry + s * 0.2);
    ctx.moveTo(rx, ry - s * 0.6);
    ctx.lineTo(rx + s * 0.55, ry - s * 0.95);
    ctx.stroke();
  }

  addSurfaceSpeckle(ctx, rng, 280, 'rgba(186, 192, 218, 0.08)', 'rgba(8, 8, 14, 0.18)');
  return canvas;
}

function bakeLavacavernTile(): HTMLCanvasElement | null {
  const canvas = makeOffscreenCanvas();
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const rng = createRng(6661337);

  // Dark volcanic obsidian crust
  ctx.fillStyle = '#1a1110';
  ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);

  // Basalt plates / rocky dark patches
  for (let i = 0; i < 36; i++) {
    const x = rng() * TILE_SIZE;
    const y = rng() * TILE_SIZE;
    const r = 14 + rng() * 32;
    drawWrapped(TILE_SIZE, x, y, r, (ox, oy) => {
      const shade = 26 + Math.floor(rng() * 16);
      ctx.fillStyle = `rgba(${shade + 8}, ${shade}, ${shade - 2}, 0.52)`;
      ctx.beginPath();
      const sides = 5 + Math.floor(rng() * 3);
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const rr = r * (0.7 + (s % 2) * 0.28);
        const px = ox + Math.cos(a) * rr;
        const py = oy + Math.sin(a) * rr;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    });
  }

  // Seamless glowing magma veins snaking across tile edges
  const veinPaths: Array<Array<[number, number]>> = [
    [
      [0, 64],
      [48, 84],
      [108, 56],
      [164, 98],
      [216, 72],
      [256, 64],
    ],
    [
      [112, 0],
      [134, 58],
      [106, 128],
      [148, 192],
      [112, 256],
    ],
    [
      [0, 196],
      [62, 174],
      [132, 208],
      [198, 176],
      [256, 196],
    ],
  ];

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const pts of veinPaths) {
    // Deep crimson outer heat glow
    ctx.strokeStyle = 'rgba(210, 42, 12, 0.24)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();

    // Molten orange magma bed
    ctx.strokeStyle = 'rgba(255, 92, 24, 0.52)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();

    // Bright incandescent amber core
    ctx.strokeStyle = 'rgba(255, 205, 92, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();
  }

  // Scattered glowing ember pockets
  for (let i = 0; i < 18; i++) {
    const ex = rng() * TILE_SIZE;
    const ey = rng() * TILE_SIZE;
    const er = 3 + rng() * 6;
    drawWrapped(TILE_SIZE, ex, ey, er, (ox, oy) => {
      const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, er);
      grad.addColorStop(0, 'rgba(255, 168, 60, 0.55)');
      grad.addColorStop(0.5, 'rgba(220, 56, 18, 0.25)');
      grad.addColorStop(1, 'rgba(220, 40, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ox, oy, er, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  addSurfaceSpeckle(ctx, rng, 280, 'rgba(255, 120, 64, 0.06)', 'rgba(8, 5, 5, 0.28)');
  return canvas;
}

export function createZonePatterns(
  ctx: CanvasRenderingContext2D,
): Record<ZoneId, CanvasPattern | null> {
  const sanctuaryCanvas = bakeSanctuaryTile();
  const darkwoodCanvas = bakeDarkwoodTile();
  const bonegraveCanvas = bakeBonegraveTile();
  const lavacavernCanvas = bakeLavacavernTile();

  return {
    sanctuary: sanctuaryCanvas ? ctx.createPattern(sanctuaryCanvas, 'repeat') : null,
    darkwood: darkwoodCanvas ? ctx.createPattern(darkwoodCanvas, 'repeat') : null,
    bonegrave: bonegraveCanvas ? ctx.createPattern(bonegraveCanvas, 'repeat') : null,
    lavacavern: lavacavernCanvas ? ctx.createPattern(lavacavernCanvas, 'repeat') : null,
  };
}
