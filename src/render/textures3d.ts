import * as THREE from 'three';
import { trackAssetPromise } from './gltfAssets.ts';
import type { ZonePbrTextures, ZoneTextureMap } from './types3d.ts';

const TEX_SIZE = 512;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fast tileable value noise sampled over a periodic grid */
function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicFbm(u: number, v: number, basePeriod: number, seed: number): number {
  return (
    periodicNoise(u, v, basePeriod, seed) * 0.55 +
    periodicNoise(u, v, basePeriod * 2, seed + 17) * 0.30 +
    periodicNoise(u, v, basePeriod * 4, seed + 37) * 0.15
  );
}

interface CanvasBundle {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function createCanvas(size = TEX_SIZE): CanvasBundle {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D canvas context for procedural PBR textures');
  }
  return { canvas, ctx };
}

function finalizeTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawWrapped(
  size: number,
  x: number,
  y: number,
  margin: number,
  drawFn: (ox: number, oy: number) => void,
): void {
  const oxList = [0];
  const oyList = [0];
  if (x - margin < 0) oxList.push(size);
  if (x + margin > size) oxList.push(-size);
  if (y - margin < 0) oyList.push(size);
  if (y + margin > size) oyList.push(-size);

  for (const dx of oxList) {
    for (const dy of oyList) {
      drawFn(x + dx, y + dy);
    }
  }
}

/** Paint a tileable low-res organic noise field upscaled cleanly into a 512px target */
function paintPeriodicNoiseField(
  targetCtx: CanvasRenderingContext2D,
  gridSize: number,
  basePeriod: number,
  seed: number,
  colorFn: (n: number, n2: number) => [number, number, number, number],
): void {
  const tmp = createCanvas(gridSize);
  const img = tmp.ctx.createImageData(gridSize, gridSize);
  const data = img.data;
  for (let y = 0; y < gridSize; y++) {
    const v = y / gridSize;
    for (let x = 0; x < gridSize; x++) {
      const u = x / gridSize;
      const n = periodicFbm(u, v, basePeriod, seed);
      const n2 = periodicNoise(u, v, basePeriod * 3, seed + 91);
      const [r, g, b, a] = colorFn(n, n2);
      const idx = (y * gridSize + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
  tmp.ctx.putImageData(img, 0, 0);
  targetCtx.save();
  targetCtx.imageSmoothingEnabled = true;
  targetCtx.drawImage(tmp.canvas, 0, 0, TEX_SIZE, TEX_SIZE);
  targetCtx.restore();
}

function scatterMicroGrain(
  ctx: CanvasRenderingContext2D,
  rng: () => number,
  count: number,
  lightStyle: string,
  darkStyle: string,
  maxSize = 2.6,
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * TEX_SIZE;
    const y = rng() * TEX_SIZE;
    const w = 1 + rng() * maxSize;
    const h = 1 + rng() * maxSize;
    ctx.fillStyle = rng() > 0.5 ? lightStyle : darkStyle;
    ctx.fillRect(x, y, w, h);
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const cr = Math.min(r, w * 0.45, h * 0.45);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}

function drawFractureCrack(
  albedoCtx: CanvasRenderingContext2D,
  bumpCtx: CanvasRenderingContext2D,
  roughCtx: CanvasRenderingContext2D,
  rng: () => number,
  startX: number,
  startY: number,
  segments: number,
  stepLen: number,
  crackColor: string,
): void {
  let cx = startX;
  let cy = startY;
  let angle = rng() * Math.PI * 2;

  const pts: Array<[number, number]> = [[cx, cy]];
  for (let i = 0; i < segments; i++) {
    angle += (rng() - 0.5) * 1.15;
    cx += Math.cos(angle) * (stepLen * (0.65 + rng() * 0.7));
    cy += Math.sin(angle) * (stepLen * (0.65 + rng() * 0.7));
    pts.push([cx, cy]);
  }

  const trace = (ctx: CanvasRenderingContext2D, stroke: string, width: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();
  };

  trace(albedoCtx, crackColor, 1.6);
  trace(bumpCtx, 'rgb(28, 28, 28)', 2.4);
  trace(roughCtx, 'rgb(235, 235, 235)', 2.2);
}

// ============================================================================
// 1. SANCTUARY: Carved medieval dark-basalt flagstones, moss grout & gold flecks
// ============================================================================
function buildSanctuaryTextures(): ZonePbrTextures {
  const albedo = createCanvas();
  const bump = createCanvas();
  const rough = createCanvas();
  const rng = createRng(104729);

  // Recessed mortar / damp moss-filled grout base
  albedo.ctx.fillStyle = '#171612';
  albedo.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bump.ctx.fillStyle = 'rgb(24, 24, 24)';
  bump.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rough.ctx.fillStyle = 'rgb(238, 238, 238)';
  rough.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle damp moss tint inside mortar joints
  paintPeriodicNoiseField(albedo.ctx, 96, 6, 401, (n) => {
    const m = Math.max(0, n - 0.42) * 1.8;
    return [
      Math.round(22 + m * 14),
      Math.round(25 + m * 32),
      Math.round(18 + m * 10),
      255,
    ];
  });

  // 8 periodic staggered rows of carved dark-basalt flagstones
  const rows = 8;
  const rowH = TEX_SIZE / rows;
  const patternWidths = [
    [128, 96, 160, 128],
    [96, 160, 128, 128],
    [160, 128, 96, 128],
    [128, 128, 128, 128],
  ];

  const gap = 5;

  for (let r = 0; r < rows; r++) {
    const widths = patternWidths[r % patternWidths.length];
    const rowShift = ((r % 2) * 64) % TEX_SIZE;
    let cursorX = -rowShift;

    for (let pass = 0; pass < 2; pass++) {
      for (const w of widths) {
        const sx = cursorX + gap * 0.5;
        const sy = r * rowH + gap * 0.5;
        const sw = w - gap;
        const sh = rowH - gap;

        if (sx + sw >= 0 && sx <= TEX_SIZE) {
          const baseShade = 44 + Math.floor(rng() * 20);
          const warm = Math.floor(rng() * 10);
          const dampness = rng(); // Lower roughness for torchlight glints on wet stone edges
          const stoneRough = Math.round(92 + dampness * 82);
          const stoneHeight = Math.round(158 + rng() * 44);

          // Albedo flagstone body with subtle diagonal lighting variation
          const grad = albedo.ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
          grad.addColorStop(
            0,
            `rgb(${baseShade + warm + 10}, ${baseShade + Math.floor(warm * 0.7) + 8}, ${baseShade + 5})`,
          );
          grad.addColorStop(
            1,
            `rgb(${baseShade + warm - 6}, ${baseShade + Math.floor(warm * 0.5) - 7}, ${baseShade - 8})`,
          );
          drawRoundedRectPath(albedo.ctx, sx, sy, sw, sh, 5);
          albedo.ctx.fillStyle = grad;
          albedo.ctx.fill();

          // Weathered beveled outer rim (crisp catchlight edge)
          albedo.ctx.strokeStyle = 'rgba(218, 194, 152, 0.16)';
          albedo.ctx.lineWidth = 2;
          drawRoundedRectPath(albedo.ctx, sx + 1.5, sy + 1.5, sw - 3, sh - 3, 4);
          albedo.ctx.stroke();

          // Dark recessed inner bevel shadow
          albedo.ctx.strokeStyle = 'rgba(8, 7, 6, 0.45)';
          albedo.ctx.lineWidth = 1.6;
          drawRoundedRectPath(albedo.ctx, sx + 0.5, sy + 0.5, sw - 1, sh - 1, 5);
          albedo.ctx.stroke();

          // Bump stone bevel: sloped outer lip -> elevated flat top
          drawRoundedRectPath(bump.ctx, sx, sy, sw, sh, 5);
          bump.ctx.fillStyle = `rgb(${Math.max(70, stoneHeight - 55)}, ${Math.max(70, stoneHeight - 55)}, ${Math.max(70, stoneHeight - 55)})`;
          bump.ctx.fill();

          drawRoundedRectPath(bump.ctx, sx + 4, sy + 4, sw - 8, sh - 8, 3);
          bump.ctx.fillStyle = `rgb(${stoneHeight}, ${stoneHeight}, ${stoneHeight})`;
          bump.ctx.fill();

          // Roughness: glossy worn bevel rim (catches warm firelight!) + rougher textured center
          drawRoundedRectPath(rough.ctx, sx, sy, sw, sh, 5);
          rough.ctx.fillStyle = `rgb(${Math.max(58, stoneRough - 36)}, ${Math.max(58, stoneRough - 36)}, ${Math.max(58, stoneRough - 36)})`;
          rough.ctx.fill();

          drawRoundedRectPath(rough.ctx, sx + 5, sy + 5, sw - 10, sh - 10, 3);
          rough.ctx.fillStyle = `rgb(${stoneRough}, ${stoneRough}, ${stoneRough})`;
          rough.ctx.fill();

          // Occasional subtle carved cathedral border & golden inlay flecks
          if (rng() > 0.62) {
            albedo.ctx.strokeStyle = 'rgba(186, 152, 82, 0.22)';
            albedo.ctx.lineWidth = 1.2;
            drawRoundedRectPath(albedo.ctx, sx + 8, sy + 8, sw - 16, sh - 16, 2);
            albedo.ctx.stroke();

            rough.ctx.strokeStyle = 'rgb(64, 64, 64)';
            rough.ctx.lineWidth = 1.5;
            drawRoundedRectPath(rough.ctx, sx + 8, sy + 8, sw - 16, sh - 16, 2);
            rough.ctx.stroke();
          }

          // Subtle weathered chisel pits & stone fracture cracks
          if (rng() > 0.45) {
            drawFractureCrack(
              albedo.ctx,
              bump.ctx,
              rough.ctx,
              rng,
              sx + 12 + rng() * (sw - 24),
              sy + 10 + rng() * (sh - 20),
              3 + Math.floor(rng() * 3),
              11,
              'rgba(10, 9, 8, 0.55)',
            );
          }

          // Tiny golden mineral / brass inlay flecks catching light
          const flecks = 2 + Math.floor(rng() * 4);
          for (let f = 0; f < flecks; f++) {
            const fx = sx + 8 + rng() * (sw - 16);
            const fy = sy + 8 + rng() * (sh - 16);
            albedo.ctx.fillStyle = 'rgba(214, 174, 88, 0.36)';
            albedo.ctx.fillRect(fx, fy, 2.2, 2.2);
            rough.ctx.fillStyle = 'rgb(52, 52, 52)';
            rough.ctx.fillRect(fx, fy, 2.5, 2.5);
          }
        }
        cursorX += w;
      }
      if (cursorX >= TEX_SIZE) break;
    }
  }

  // Soft mossy patches creeping out of mortar seams
  for (let i = 0; i < 42; i++) {
    const mx = rng() * TEX_SIZE;
    const my = Math.floor(rng() * rows) * rowH + (rng() - 0.5) * 8;
    const mr = 5 + rng() * 14;
    drawWrapped(TEX_SIZE, mx, my, mr, (ox, oy) => {
      const grad = albedo.ctx.createRadialGradient(ox, oy, 1, ox, oy, mr);
      grad.addColorStop(0, 'rgba(54, 74, 40, 0.55)');
      grad.addColorStop(1, 'rgba(34, 48, 24, 0)');
      albedo.ctx.fillStyle = grad;
      albedo.ctx.beginPath();
      albedo.ctx.arc(ox, oy, mr, 0, Math.PI * 2);
      albedo.ctx.fill();

      rough.ctx.fillStyle = 'rgba(242, 242, 242, 0.55)';
      rough.ctx.beginPath();
      rough.ctx.arc(ox, oy, mr * 0.8, 0, Math.PI * 2);
      rough.ctx.fill();
    });
  }

  // Fine mineral grain across all three PBR maps
  scatterMicroGrain(albedo.ctx, rng, 1800, 'rgba(220, 206, 184, 0.06)', 'rgba(8, 7, 6, 0.14)', 2.4);
  scatterMicroGrain(bump.ctx, rng, 2000, 'rgba(255, 255, 255, 0.10)', 'rgba(0, 0, 0, 0.16)', 2.4);
  scatterMicroGrain(rough.ctx, rng, 1200, 'rgba(255, 255, 255, 0.08)', 'rgba(40, 40, 40, 0.10)', 3.0);

  return {
    map: finalizeTexture(albedo.canvas, true),
    bumpMap: finalizeTexture(bump.canvas, false),
    roughnessMap: finalizeTexture(rough.canvas, false),
  };
}

// ============================================================================
// 2. DARKWOOD: Rich dark forest earth, mossy patches, knotted roots & needles
// ============================================================================
function buildDarkwoodTextures(): ZonePbrTextures {
  const albedo = createCanvas();
  const bump = createCanvas();
  const rough = createCanvas();
  const rng = createRng(339151);

  // Seamless organic loamy soil + mossy carpets + damp mud patches
  paintPeriodicNoiseField(albedo.ctx, 128, 5, 811, (n, n2) => {
    // Mossy elevated swells vs dark loamy soil
    if (n > 0.54) {
      const t = Math.min(1, (n - 0.54) / 0.32);
      return [
        Math.round(24 + t * 18 + n2 * 8),
        Math.round(44 + t * 34 + n2 * 10),
        Math.round(25 + t * 14 + n2 * 6),
        255,
      ];
    }
    const soil = n / 0.54;
    return [
      Math.round(20 + soil * 24 + n2 * 6),
      Math.round(22 + soil * 18 + n2 * 5),
      Math.round(16 + soil * 12 + n2 * 4),
      255,
    ];
  });

  paintPeriodicNoiseField(bump.ctx, 128, 5, 811, (n, n2) => {
    const h = Math.round(72 + n * 125 + (n2 - 0.5) * 32);
    const c = Math.max(20, Math.min(240, h));
    return [c, c, c, 255];
  });

  paintPeriodicNoiseField(rough.ctx, 128, 5, 811, (n, n2) => {
    // Low troughs are damp slick mud (low roughness), moss swells are matte velvety
    const r = n < 0.34 ? 85 + n * 160 : 175 + n * 65 + (n2 - 0.5) * 20;
    const c = Math.max(70, Math.min(248, Math.round(r)));
    return [c, c, c, 255];
  });

  // Knotted dark forest roots snaking seamlessly across tile boundaries
  for (let i = 0; i < 16; i++) {
    let rx = rng() * TEX_SIZE;
    let ry = rng() * TEX_SIZE;
    let ang = rng() * Math.PI * 2;
    const segs = 7 + Math.floor(rng() * 7);
    const baseThick = 4.5 + rng() * 5.5;

    for (let s = 0; s < segs; s++) {
      const len = 18 + rng() * 20;
      const nx = rx + Math.cos(ang) * len;
      const ny = ry + Math.sin(ang) * len;
      const thick = baseThick * (1 - (s / segs) * 0.55);

      drawWrapped(TEX_SIZE, rx, ry, len + thick + 8, (ox, oy) => {
        const dx = nx - rx;
        const dy = ny - ry;
        // Shadow under root
        albedo.ctx.strokeStyle = 'rgba(7, 9, 6, 0.58)';
        albedo.ctx.lineWidth = thick + 3.5;
        albedo.ctx.lineCap = 'round';
        albedo.ctx.beginPath();
        albedo.ctx.moveTo(ox + 2, oy + 2);
        albedo.ctx.lineTo(ox + dx + 2, oy + dy + 2);
        albedo.ctx.stroke();

        // Bark body
        albedo.ctx.strokeStyle = 'rgba(54, 40, 28, 0.92)';
        albedo.ctx.lineWidth = thick;
        albedo.ctx.beginPath();
        albedo.ctx.moveTo(ox, oy);
        albedo.ctx.lineTo(ox + dx, oy + dy);
        albedo.ctx.stroke();

        // Pale bark ridge catchlight
        albedo.ctx.strokeStyle = 'rgba(98, 82, 58, 0.42)';
        albedo.ctx.lineWidth = Math.max(1.2, thick * 0.34);
        albedo.ctx.beginPath();
        albedo.ctx.moveTo(ox - 1, oy - 1);
        albedo.ctx.lineTo(ox + dx - 1, oy + dy - 1);
        albedo.ctx.stroke();

        // Bump raised root ridge
        bump.ctx.strokeStyle = 'rgb(225, 225, 225)';
        bump.ctx.lineWidth = thick + 1.2;
        bump.ctx.lineCap = 'round';
        bump.ctx.beginPath();
        bump.ctx.moveTo(ox, oy);
        bump.ctx.lineTo(ox + dx, oy + dy);
        bump.ctx.stroke();

        rough.ctx.strokeStyle = 'rgb(212, 212, 212)';
        rough.ctx.lineWidth = thick + 1;
        rough.ctx.lineCap = 'round';
        rough.ctx.beginPath();
        rough.ctx.moveTo(ox, oy);
        rough.ctx.lineTo(ox + dx, oy + dy);
        rough.ctx.stroke();
      });

      rx = ((nx % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      ry = ((ny % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      ang += (rng() - 0.5) * 0.85;
    }
  }

  // Scattered fallen pine needles, twigs & autumn leaves
  for (let i = 0; i < 480; i++) {
    const x = rng() * TEX_SIZE;
    const y = rng() * TEX_SIZE;
    const ang = rng() * Math.PI * 2;
    const len = 4 + rng() * 8;
    const isLeaf = rng() > 0.72;

    drawWrapped(TEX_SIZE, x, y, len + 2, (ox, oy) => {
      if (isLeaf) {
        const huePick = rng();
        albedo.ctx.fillStyle =
          huePick > 0.65
            ? 'rgba(116, 68, 30, 0.62)'
            : huePick > 0.3
              ? 'rgba(72, 92, 42, 0.56)'
              : 'rgba(138, 92, 38, 0.52)';
        albedo.ctx.save();
        albedo.ctx.translate(ox, oy);
        albedo.ctx.rotate(ang);
        albedo.ctx.beginPath();
        albedo.ctx.ellipse(0, 0, len * 0.45, len * 0.22, 0, 0, Math.PI * 2);
        albedo.ctx.fill();
        albedo.ctx.restore();
      } else {
        albedo.ctx.strokeStyle =
          rng() > 0.5 ? 'rgba(62, 86, 44, 0.52)' : 'rgba(84, 62, 36, 0.5)';
        albedo.ctx.lineWidth = 1.2;
        albedo.ctx.beginPath();
        albedo.ctx.moveTo(ox, oy);
        albedo.ctx.lineTo(ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
        albedo.ctx.stroke();
      }
    });
  }

  // Embedded small forest pebbles catching subtle moonlight
  for (let i = 0; i < 65; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const pr = 2 + rng() * 4.5;
    drawWrapped(TEX_SIZE, px, py, pr + 2, (ox, oy) => {
      albedo.ctx.fillStyle = 'rgba(76, 82, 74, 0.72)';
      albedo.ctx.beginPath();
      albedo.ctx.ellipse(ox, oy, pr, pr * 0.72, rng() * Math.PI, 0, Math.PI * 2);
      albedo.ctx.fill();

      bump.ctx.fillStyle = 'rgb(210, 210, 210)';
      bump.ctx.beginPath();
      bump.ctx.arc(ox, oy, pr, 0, Math.PI * 2);
      bump.ctx.fill();

      rough.ctx.fillStyle = 'rgb(115, 115, 115)';
      rough.ctx.beginPath();
      rough.ctx.arc(ox, oy, pr, 0, Math.PI * 2);
      rough.ctx.fill();
    });
  }

  scatterMicroGrain(albedo.ctx, rng, 1700, 'rgba(128, 168, 108, 0.06)', 'rgba(6, 10, 6, 0.14)', 2.4);
  scatterMicroGrain(bump.ctx, rng, 1900, 'rgba(255, 255, 255, 0.11)', 'rgba(0, 0, 0, 0.14)', 2.6);

  return {
    map: finalizeTexture(albedo.canvas, true),
    bumpMap: finalizeTexture(bump.canvas, false),
    roughnessMap: finalizeTexture(rough.canvas, false),
  };
}

// ============================================================================
// 3. BONEGRAVE (幽冥矿洞): Wet underground cavern slate, mined rock & mineral veins
// ============================================================================
function buildBonegraveTextures(): ZonePbrTextures {
  const albedo = createCanvas();
  const bump = createCanvas();
  const rough = createCanvas();
  const emissive = createCanvas();
  const rng = createRng(552103);

  emissive.ctx.fillStyle = '#000000';
  emissive.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 1. Seamless wet subterranean slate & mined cavern rock strata
  paintPeriodicNoiseField(albedo.ctx, 128, 6, 557, (n, n2) => {
    const strata = Math.sin((n * 4.5 + n2 * 1.4) * Math.PI) * 0.5 + 0.5;
    const base = 24 + n * 24 + strata * 11;
    // Cool deep mine slate with subtle damp indigo-charcoal cast
    return [
      Math.round(base * 0.88),
      Math.round(base * 0.94 + 3),
      Math.round(base * 1.16 + 10),
      255,
    ];
  });

  paintPeriodicNoiseField(bump.ctx, 128, 6, 557, (n, n2) => {
    const h = Math.round(78 + n * 118 + (n2 - 0.5) * 44);
    const c = Math.max(24, Math.min(242, h));
    return [c, c, c, 255];
  });

  paintPeriodicNoiseField(rough.ctx, 128, 6, 557, (n, n2) => {
    // Low damp cavern pockets have slick wet specular sheen (low roughness 62-95);
    // raised dry mined rock is rougher matte slate (145-210)
    const wet = n < 0.42 ? 62 + (n / 0.42) * 52 : 138 + ((n - 0.42) / 0.58) * 76;
    const c = Math.max(54, Math.min(235, Math.round(wet + (n2 - 0.5) * 18)));
    return [c, c, c, 255];
  });

  // 2. Hewn irregular underground mine-floor slate slabs & chisel shelves
  const slabs = 14;
  for (let i = 0; i < slabs; i++) {
    const cx = rng() * TEX_SIZE;
    const cy = rng() * TEX_SIZE;
    const rx = 34 + rng() * 44;
    const ry = 24 + rng() * 34;
    const rot = (rng() - 0.5) * 0.55;
    const shade = 34 + Math.floor(rng() * 18);
    const slabH = 162 + Math.floor(rng() * 42);
    const slabRough = 82 + Math.floor(rng() * 68);

    const sides = 6;
    const pts: Array<[number, number]> = [];
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2 + rot;
      const radMod = 0.78 + rng() * 0.34;
      pts.push([Math.cos(a) * rx * radMod, Math.sin(a) * ry * radMod]);
    }

    drawWrapped(TEX_SIZE, cx, cy, Math.max(rx, ry) + 12, (ox, oy) => {
      const trace = (ctx: CanvasRenderingContext2D, dx = 0, dy = 0) => {
        ctx.beginPath();
        ctx.moveTo(ox + pts[0][0] + dx, oy + pts[0][1] + dy);
        for (let s = 1; s < pts.length; s++) {
          ctx.lineTo(ox + pts[s][0] + dx, oy + pts[s][1] + dy);
        }
        ctx.closePath();
      };

      // Recessed dark crevice border
      albedo.ctx.fillStyle = 'rgba(8, 10, 18, 0.55)';
      trace(albedo.ctx, 2.5, 2.5);
      albedo.ctx.fill();

      // Damp slate shelf body
      albedo.ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 14}, 0.72)`;
      trace(albedo.ctx);
      albedo.ctx.fill();

      // Cool wet specular chisel edge
      albedo.ctx.strokeStyle = 'rgba(138, 168, 224, 0.16)';
      albedo.ctx.lineWidth = 1.6;
      trace(albedo.ctx, -0.8, -0.8);
      albedo.ctx.stroke();

      bump.ctx.fillStyle = `rgba(${slabH}, ${slabH}, ${slabH}, 0.78)`;
      trace(bump.ctx);
      bump.ctx.fill();

      rough.ctx.fillStyle = `rgba(${slabRough}, ${slabRough}, ${slabRough}, 0.72)`;
      trace(rough.ctx);
      rough.ctx.fill();
    });
  }

  // 3. Deep dark cavern fractures & subterranean crevices
  for (let i = 0; i < 24; i++) {
    const sx = rng() * TEX_SIZE;
    const sy = rng() * TEX_SIZE;
    drawFractureCrack(
      albedo.ctx,
      bump.ctx,
      rough.ctx,
      rng,
      sx,
      sy,
      4 + Math.floor(rng() * 4),
      18,
      'rgba(6, 7, 14, 0.78)',
    );
  }

  // 4. Faint blue-violet amethyst & cyan mineral veins glinting inside rock fissures
  for (let i = 0; i < 12; i++) {
    let vx = rng() * TEX_SIZE;
    let vy = rng() * TEX_SIZE;
    let ang = rng() * Math.PI * 2;
    const segs = 4 + Math.floor(rng() * 4);
    const isCyan = rng() > 0.5;
    const albedoCol = isCyan ? 'rgba(66, 178, 228, 0.34)' : 'rgba(132, 98, 232, 0.36)';
    const emissiveCol = isCyan ? 'rgba(56, 205, 255, 0.42)' : 'rgba(130, 88, 255, 0.44)';

    for (let s = 0; s < segs; s++) {
      const len = 14 + rng() * 18;
      const nx = vx + Math.cos(ang) * len;
      const ny = vy + Math.sin(ang) * len;
      const dx = nx - vx;
      const dy = ny - vy;

      drawWrapped(TEX_SIZE, vx, vy, len + 8, (ox, oy) => {
        albedo.ctx.strokeStyle = albedoCol;
        albedo.ctx.lineWidth = 2.0;
        albedo.ctx.lineCap = 'round';
        albedo.ctx.beginPath();
        albedo.ctx.moveTo(ox, oy);
        albedo.ctx.lineTo(ox + dx, oy + dy);
        albedo.ctx.stroke();

        emissive.ctx.strokeStyle = emissiveCol;
        emissive.ctx.lineWidth = 2.2;
        emissive.ctx.lineCap = 'round';
        emissive.ctx.beginPath();
        emissive.ctx.moveTo(ox, oy);
        emissive.ctx.lineTo(ox + dx, oy + dy);
        emissive.ctx.stroke();

        // Mineral veins are glossy crystal embedded in crevices
        rough.ctx.strokeStyle = 'rgb(48, 48, 48)';
        rough.ctx.lineWidth = 2.6;
        rough.ctx.beginPath();
        rough.ctx.moveTo(ox, oy);
        rough.ctx.lineTo(ox + dx, oy + dy);
        rough.ctx.stroke();

        bump.ctx.strokeStyle = 'rgb(44, 44, 44)';
        bump.ctx.lineWidth = 2.8;
        bump.ctx.beginPath();
        bump.ctx.moveTo(ox, oy);
        bump.ctx.lineTo(ox + dx, oy + dy);
        bump.ctx.stroke();
      });

      vx = ((nx % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      vy = ((ny % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      ang += (rng() - 0.5) * 1.1;
    }
  }

  // 5. Scattered loose mine gravel, pale cave dust & small crystalline mineral specks
  for (let i = 0; i < 72; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const pr = 1.8 + rng() * 4.2;
    drawWrapped(TEX_SIZE, px, py, pr + 2, (ox, oy) => {
      albedo.ctx.fillStyle =
        rng() > 0.35 ? 'rgba(62, 70, 92, 0.72)' : 'rgba(136, 146, 174, 0.38)';
      albedo.ctx.beginPath();
      albedo.ctx.ellipse(ox, oy, pr, pr * 0.7, rng() * Math.PI, 0, Math.PI * 2);
      albedo.ctx.fill();

      bump.ctx.fillStyle = 'rgb(212, 212, 212)';
      bump.ctx.beginPath();
      bump.ctx.arc(ox, oy, pr, 0, Math.PI * 2);
      bump.ctx.fill();
    });
  }

  scatterMicroGrain(albedo.ctx, rng, 1900, 'rgba(165, 186, 232, 0.065)', 'rgba(6, 7, 13, 0.18)', 2.4);
  scatterMicroGrain(bump.ctx, rng, 2000, 'rgba(255, 255, 255, 0.13)', 'rgba(0, 0, 0, 0.19)', 2.5);

  return {
    map: finalizeTexture(albedo.canvas, true),
    bumpMap: finalizeTexture(bump.canvas, false),
    roughnessMap: finalizeTexture(rough.canvas, false),
    emissiveMap: finalizeTexture(emissive.canvas, true),
  };
}

// ============================================================================
// 4. LAVACAVERN: Jagged volcanic obsidian slabs + vivid glowing magma rivers
// ============================================================================
function buildLavaCavernTextures(): ZonePbrTextures {
  const albedo = createCanvas();
  const bump = createCanvas();
  const rough = createCanvas();
  const emissive = createCanvas();
  const rng = createRng(884217);

  // Tileable Voronoi-based shattered obsidian crust with magma rivers along cell edges!
  const cellCount = 18;
  const sites: Array<{ x: number; y: number; shade: number; roughVal: number }> = [];
  for (let i = 0; i < cellCount; i++) {
    sites.push({
      x: rng(),
      y: rng(),
      shade: 24 + rng() * 20,
      roughVal: 68 + rng() * 58,
    });
  }

  const grid = 160;
  const aTmp = createCanvas(grid);
  const bTmp = createCanvas(grid);
  const rTmp = createCanvas(grid);
  const eTmp = createCanvas(grid);

  const aImg = aTmp.ctx.createImageData(grid, grid);
  const bImg = bTmp.ctx.createImageData(grid, grid);
  const rImg = rTmp.ctx.createImageData(grid, grid);
  const eImg = eTmp.ctx.createImageData(grid, grid);

  for (let y = 0; y < grid; y++) {
    const v = y / grid;
    for (let x = 0; x < grid; x++) {
      const u = x / grid;
      // Domain warp for jagged natural volcanic fissures
      const warpX = (periodicFbm(u, v, 4, 901) - 0.5) * 0.085;
      const warpY = (periodicFbm(u, v, 4, 947) - 0.5) * 0.085;
      const wu = (u + warpX + 1) % 1;
      const wv = (v + warpY + 1) % 1;

      let d1 = 999;
      let d2 = 999;
      let nearest = sites[0];

      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        let dx = Math.abs(wu - s.x);
        let dy = Math.abs(wv - s.y);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          nearest = s;
        } else if (d < d2) {
          d2 = d;
        }
      }

      const edgeDist = d2 - d1;
      const surfaceNoise = periodicNoise(u, v, 12, 991);
      const ridgeNoise = periodicNoise(u, v, 6, 977);
      const idx = (y * grid + x) * 4;

      // Magma river fissure width
      const fissureThreshold = 0.028 + ridgeNoise * 0.012;

      if (edgeDist < fissureThreshold) {
        // Inside blazing molten magma river
        const heat = 1 - edgeDist / fissureThreshold; // 1 = incandescent center, 0 = cooled crust edge
        const core = Math.pow(heat, 1.35);

        const ar = Math.min(255, Math.round(135 + core * 120));
        const ag = Math.min(255, Math.round(28 + Math.pow(core, 1.5) * 195));
        const ab = Math.min(255, Math.round(6 + Math.pow(core, 2.8) * 120));

        aImg.data[idx] = ar;
        aImg.data[idx + 1] = ag;
        aImg.data[idx + 2] = ab;
        aImg.data[idx + 3] = 255;

        // Emissive map blazes hot orange-gold
        eImg.data[idx] = Math.min(255, Math.round(180 + core * 75));
        eImg.data[idx + 1] = Math.min(255, Math.round(45 + Math.pow(core, 1.3) * 190));
        eImg.data[idx + 2] = Math.min(255, Math.round(8 + Math.pow(core, 2.4) * 130));
        eImg.data[idx + 3] = 255;

        // Recessed molten channel in bump
        const bh = Math.round(20 + (1 - heat) * 48);
        bImg.data[idx] = bh;
        bImg.data[idx + 1] = bh;
        bImg.data[idx + 2] = bh;
        bImg.data[idx + 3] = 255;

        // Glossy liquid lava roughness
        rImg.data[idx] = 48;
        rImg.data[idx + 1] = 48;
        rImg.data[idx + 2] = 48;
        rImg.data[idx + 3] = 255;
      } else {
        // Jagged dark obsidian / scorched volcanic basalt plate
        const rimGlow = Math.max(0, 1 - (edgeDist - fissureThreshold) / 0.025);
        const shade = nearest.shade + (surfaceNoise - 0.5) * 18 + ridgeNoise * 12;

        aImg.data[idx] = Math.min(255, Math.round(shade + 8 + rimGlow * 48));
        aImg.data[idx + 1] = Math.min(255, Math.round(shade * 0.78 + rimGlow * 14));
        aImg.data[idx + 2] = Math.min(255, Math.round(shade * 0.82 + 4));
        aImg.data[idx + 3] = 255;

        // Warm radiated heat rim on obsidian edges
        eImg.data[idx] = Math.round(rimGlow * rimGlow * 110);
        eImg.data[idx + 1] = Math.round(rimGlow * rimGlow * 22);
        eImg.data[idx + 2] = 0;
        eImg.data[idx + 3] = 255;

        // High fractured volcanic plate relief
        const plateHeight = Math.min(
          245,
          Math.round(145 + Math.min(1, (edgeDist - fissureThreshold) * 16) * 58 + (surfaceNoise - 0.5) * 38),
        );
        bImg.data[idx] = plateHeight;
        bImg.data[idx + 1] = plateHeight;
        bImg.data[idx + 2] = plateHeight;
        bImg.data[idx + 3] = 255;

        // Glassy obsidian sheen contrasted with matte volcanic ash
        const rVal = Math.max(55, Math.min(225, Math.round(nearest.roughVal + surfaceNoise * 65)));
        rImg.data[idx] = rVal;
        rImg.data[idx + 1] = rVal;
        rImg.data[idx + 2] = rVal;
        rImg.data[idx + 3] = 255;
      }
    }
  }

  aTmp.ctx.putImageData(aImg, 0, 0);
  bTmp.ctx.putImageData(bImg, 0, 0);
  rTmp.ctx.putImageData(rImg, 0, 0);
  eTmp.ctx.putImageData(eImg, 0, 0);

  albedo.ctx.drawImage(aTmp.canvas, 0, 0, TEX_SIZE, TEX_SIZE);
  bump.ctx.drawImage(bTmp.canvas, 0, 0, TEX_SIZE, TEX_SIZE);
  rough.ctx.drawImage(rTmp.canvas, 0, 0, TEX_SIZE, TEX_SIZE);
  emissive.ctx.drawImage(eTmp.canvas, 0, 0, TEX_SIZE, TEX_SIZE);

  // Crisp secondary cooling fractures & glowing cinder sparks
  for (let i = 0; i < 22; i++) {
    const fx = rng() * TEX_SIZE;
    const fy = rng() * TEX_SIZE;
    drawFractureCrack(
      albedo.ctx,
      bump.ctx,
      rough.ctx,
      rng,
      fx,
      fy,
      3 + Math.floor(rng() * 3),
      15,
      'rgba(10, 4, 3, 0.72)',
    );
  }

  // Hot ember flecks in obsidian pores
  for (let i = 0; i < 55; i++) {
    const ex = rng() * TEX_SIZE;
    const ey = rng() * TEX_SIZE;
    const er = 1.2 + rng() * 2.4;
    emissive.ctx.fillStyle = rng() > 0.4 ? 'rgba(255, 118, 28, 0.65)' : 'rgba(255, 200, 70, 0.7)';
    emissive.ctx.beginPath();
    emissive.ctx.arc(ex, ey, er, 0, Math.PI * 2);
    emissive.ctx.fill();
  }

  scatterMicroGrain(albedo.ctx, rng, 1500, 'rgba(130, 88, 76, 0.08)', 'rgba(5, 2, 2, 0.18)', 2.4);
  scatterMicroGrain(bump.ctx, rng, 1800, 'rgba(255, 255, 255, 0.14)', 'rgba(0, 0, 0, 0.20)', 2.6);

  return {
    map: finalizeTexture(albedo.canvas, true),
    bumpMap: finalizeTexture(bump.canvas, false),
    roughnessMap: finalizeTexture(rough.canvas, false),
    emissiveMap: finalizeTexture(emissive.canvas, true),
  };
}

// ============================================================================
// 5. RIFT: Deep dark carved obsidian temple stone + restrained dark-gold inlay
// ============================================================================
function buildRiftTextures(): ZonePbrTextures {
  const albedo = createCanvas();
  const bump = createCanvas();
  const rough = createCanvas();
  const emissive = createCanvas();
  const rng = createRng(771937);

  // Deep obsidian-charcoal recessed mortar base (#0c0914)
  albedo.ctx.fillStyle = '#0c0914';
  albedo.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bump.ctx.fillStyle = 'rgb(28, 28, 28)';
  bump.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rough.ctx.fillStyle = 'rgb(225, 225, 225)';
  rough.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  emissive.ctx.fillStyle = '#000000';
  emissive.ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle dark slate organic variation across base
  paintPeriodicNoiseField(albedo.ctx, 96, 4, 733, (n) => {
    return [
      Math.round(14 + n * 10),
      Math.round(11 + n * 8),
      Math.round(22 + n * 14),
      255,
    ];
  });

  // 4x4 monumental matte carved obsidian temple slabs (#120e1c - #1a1428)
  const grid = 4;
  const cell = TEX_SIZE / grid;
  const gap = 5;

  for (let r = 0; r < grid; r++) {
    const rowShift = (r % 2) * (cell * 0.5);
    for (let c = -1; c <= grid; c++) {
      const sx = c * cell + rowShift + gap * 0.5;
      const sy = r * cell + gap * 0.5;
      const sw = cell - gap;
      const sh = cell - gap;

      if (sx + sw < 0 || sx > TEX_SIZE) continue;

      const v = Math.floor(rng() * 10);
      const rCol = 18 + v;
      const gCol = 14 + Math.floor(v * 0.8);
      const bCol = 28 + Math.floor(v * 1.25);

      const grad = albedo.ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
      grad.addColorStop(0, `rgb(${rCol + 5}, ${gCol + 4}, ${bCol + 7})`);
      grad.addColorStop(1, `rgb(${Math.max(12, rCol - 3)}, ${Math.max(9, gCol - 3)}, ${Math.max(18, bCol - 4)})`);

      drawRoundedRectPath(albedo.ctx, sx, sy, sw, sh, 3);
      albedo.ctx.fillStyle = grad;
      albedo.ctx.fill();

      // Subtle weathered chisel bevel highlight
      albedo.ctx.strokeStyle = 'rgba(130, 114, 165, 0.12)';
      albedo.ctx.lineWidth = 1.4;
      drawRoundedRectPath(albedo.ctx, sx + 1.5, sy + 1.5, sw - 3, sh - 3, 2);
      albedo.ctx.stroke();

      // Bump beveled obsidian slab
      drawRoundedRectPath(bump.ctx, sx, sy, sw, sh, 3);
      bump.ctx.fillStyle = 'rgb(138, 138, 138)';
      bump.ctx.fill();
      drawRoundedRectPath(bump.ctx, sx + 4, sy + 4, sw - 8, sh - 8, 2);
      bump.ctx.fillStyle = `rgb(${182 + Math.floor(rng() * 24)}, ${182 + Math.floor(rng() * 24)}, ${182 + Math.floor(rng() * 24)})`;
      bump.ctx.fill();

      // Matte dark carved stone roughness (subtle worn rim sheen, non-distracting floor)
      const tileRough = 142 + Math.floor(rng() * 52);
      drawRoundedRectPath(rough.ctx, sx, sy, sw, sh, 3);
      rough.ctx.fillStyle = `rgb(${tileRough - 26}, ${tileRough - 26}, ${tileRough - 26})`;
      rough.ctx.fill();
      drawRoundedRectPath(rough.ctx, sx + 5, sy + 5, sw - 10, sh - 10, 2);
      rough.ctx.fillStyle = `rgb(${tileRough}, ${tileRough}, ${tileRough})`;
      rough.ctx.fill();

      // Delicate, restrained dark-gold / muted-violet inlaid border trim on alternate slabs
      if ((r + c) % 2 === 0) {
        albedo.ctx.strokeStyle = 'rgba(168, 136, 78, 0.24)';
        albedo.ctx.lineWidth = 1.1;
        drawRoundedRectPath(albedo.ctx, sx + 10, sy + 10, sw - 20, sh - 20, 2);
        albedo.ctx.stroke();

        bump.ctx.strokeStyle = 'rgb(76, 76, 76)';
        bump.ctx.lineWidth = 1.6;
        drawRoundedRectPath(bump.ctx, sx + 10, sy + 10, sw - 20, sh - 20, 2);
        bump.ctx.stroke();

        rough.ctx.strokeStyle = 'rgb(78, 78, 78)';
        rough.ctx.lineWidth = 1.4;
        drawRoundedRectPath(rough.ctx, sx + 10, sy + 10, sw - 20, sh - 20, 2);
        rough.ctx.stroke();

        // Very subtle restrained emissive filigree line (never loud neon!)
        emissive.ctx.strokeStyle = 'rgba(155, 122, 74, 0.28)';
        emissive.ctx.lineWidth = 1.1;
        drawRoundedRectPath(emissive.ctx, sx + 10, sy + 10, sw - 20, sh - 20, 2);
        emissive.ctx.stroke();
      } else if (rng() > 0.55) {
        // Fine dark stone fracture crack for tactile obsidian detail
        drawFractureCrack(
          albedo.ctx,
          bump.ctx,
          rough.ctx,
          rng,
          sx + 18 + rng() * (sw - 36),
          sy + 18 + rng() * (sh - 36),
          3 + Math.floor(rng() * 2),
          14,
          'rgba(6, 4, 12, 0.65)',
        );
      }
    }
  }

  // Hairline faint arcane mortar seams at tile boundaries (ultra-restrained)
  emissive.ctx.strokeStyle = 'rgba(116, 86, 178, 0.16)';
  emissive.ctx.lineWidth = 1.0;
  for (let i = 1; i < grid; i++) {
    const pos = i * cell;
    emissive.ctx.beginPath();
    emissive.ctx.moveTo(0, pos);
    emissive.ctx.lineTo(TEX_SIZE, pos);
    emissive.ctx.stroke();
  }

  scatterMicroGrain(albedo.ctx, rng, 1500, 'rgba(145, 132, 180, 0.045)', 'rgba(4, 3, 10, 0.16)', 2.2);
  scatterMicroGrain(bump.ctx, rng, 1600, 'rgba(255, 255, 255, 0.08)', 'rgba(0, 0, 0, 0.14)', 2.2);

  return {
    map: finalizeTexture(albedo.canvas, true),
    bumpMap: finalizeTexture(bump.canvas, false),
    roughnessMap: finalizeTexture(rough.canvas, false),
    emissiveMap: finalizeTexture(emissive.canvas, true),
  };
}

// ============================================================================
// REAL POLY HAVEN CC0 1K PHOTOGRAMMETRY PBR TEXTURES (V7 AAA Overhaul)
// ============================================================================
const photoLoader = new THREE.TextureLoader();

export interface PhotoPbrSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

function loadPhotoTexture(
  url: string,
  isColor: boolean,
  repX: number,
  repY: number,
): THREE.Texture {
  const placeholder = new THREE.Texture();
  placeholder.wrapS = THREE.RepeatWrapping;
  placeholder.wrapT = THREE.RepeatWrapping;
  placeholder.repeat.set(repX, repY);
  placeholder.anisotropy = 8;
  placeholder.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;

  if (typeof window === 'undefined') {
    return placeholder;
  }

  let resolveLoad!: () => void;
  const loadPromise = new Promise<void>((resolve) => {
    resolveLoad = resolve;
  });
  trackAssetPromise(loadPromise);

  const tex = photoLoader.load(
    url,
    (loaded) => {
      loaded.wrapS = THREE.RepeatWrapping;
      loaded.wrapT = THREE.RepeatWrapping;
      loaded.repeat.set(repX, repY);
      loaded.anisotropy = 8;
      loaded.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      loaded.needsUpdate = true;
      resolveLoad();
    },
    undefined,
    () => {
      resolveLoad();
    },
  );
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

export type PhotoSurfacePrefix =
  | 'sanctuary'
  | 'darkwood'
  | 'bonegrave'
  | 'lavacavern'
  | 'stone_wall'
  | 'wood_planks';

/**
 * Loads a genuine Poly Haven CC0 1K photogrammetry PBR material set:
 * Diffuse (`_diff.jpg`), Tangent Normal (`_nor.jpg`), and ARM (`_arm.jpg` = R:AO, G:Roughness, B:Metalness).
 */
export function loadPolyHavenPbrSet(
  prefix: PhotoSurfacePrefix,
  repX = 1,
  repY = 1,
): PhotoPbrSet {
  const base = `./assets/textures/${prefix}`;
  const map = loadPhotoTexture(`${base}_diff.jpg`, true, repX, repY);
  const normalMap = loadPhotoTexture(`${base}_nor.jpg`, false, repX, repY);
  const arm = loadPhotoTexture(`${base}_arm.jpg`, false, repX, repY);
  return {
    map,
    normalMap,
    roughnessMap: arm,
    aoMap: arm,
  };
}

// ============================================================================
// PUBLIC EXPORTS
// ============================================================================

export function createZonePbrTextures(): ZoneTextureMap {
  return {
    sanctuary: buildSanctuaryTextures(),
    darkwood: buildDarkwoodTextures(),
    bonegrave: buildBonegraveTextures(),
    lavacavern: buildLavaCavernTextures(),
    rift: buildRiftTextures(),
  };
}

export interface SharedSurfaceMaps {
  metal: THREE.CanvasTexture;
  cloth: THREE.CanvasTexture;
  stone: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  organic: THREE.CanvasTexture;
}

let _sharedSurfaceCache: SharedSurfaceMaps | null = null;

function makeSurfaceBump(
  seed: number,
  draw: (ctx: CanvasRenderingContext2D, size: number, rng: () => number) => void,
): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createCanvas(size);
  const rng = createRng(seed);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  draw(ctx, size, rng);
  const tex = finalizeTexture(canvas, false);
  tex.repeat.set(1.5, 1.5);
  return tex;
}

/**
 * Shared procedural micro-surface PBR bump maps applied to 3D characters,
 * armor, weapons, monsters, props, and architecture so materials read as
 * hammered steel, woven cloth, carved stone, wood grain, and organic scales.
 */
export function getSharedSurfaceMaps(): SharedSurfaceMaps {
  if (_sharedSurfaceCache) return _sharedSurfaceCache;

  const metal = makeSurfaceBump(9011, (ctx, size, rng) => {
    // Brushed directional forging grain
    for (let i = 0; i < 420; i++) {
      const y = rng() * size;
      const len = 30 + rng() * 110;
      const x = rng() * size;
      ctx.strokeStyle = rng() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.11)';
      ctx.lineWidth = 0.8 + rng() * 1.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y + (rng() - 0.5) * 3);
      ctx.stroke();
    }
    // Subtle hammer dimples & armor battle scratches
    for (let i = 0; i < 85; i++) {
      const cx = rng() * size;
      const cy = rng() * size;
      const r = 4 + rng() * 10;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, 'rgba(20,20,20,0.18)');
      g.addColorStop(0.75, 'rgba(220,220,220,0.10)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const cloth = makeSurfaceBump(9022, (ctx, size, rng) => {
    // Cross-hatched medieval wool / velvet tapestry weave
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < size; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.14)';
    for (let j = 0; j < size; j += 4) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(size, j);
      ctx.stroke();
    }
    // Soft vertical drape folds
    for (let k = 0; k < 18; k++) {
      const fx = rng() * size;
      const w = 10 + rng() * 18;
      const grad = ctx.createLinearGradient(fx - w, 0, fx + w, 0);
      grad.addColorStop(0, 'rgba(128,128,128,0)');
      grad.addColorStop(0.5, rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.18)');
      grad.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(fx - w, 0, w * 2, size);
    }
  });

  const stone = makeSurfaceBump(9033, (ctx, size, rng) => {
    // Chiseled pitted granite & weathered masonry fractures
    for (let i = 0; i < 600; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1.5 + rng() * 5.5;
      ctx.fillStyle = rng() > 0.45 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, y, r, r * (0.7 + rng() * 0.6));
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.34)';
    ctx.lineWidth = 1.4;
    for (let c = 0; c < 14; c++) {
      let x = rng() * size;
      let y = rng() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (rng() - 0.5) * 44;
        y += (rng() - 0.5) * 44;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });

  const wood = makeSurfaceBump(9044, (ctx, size, rng) => {
    // Flowing wood grain rings & plank grooves
    for (let y = 0; y < size; y += 3) {
      ctx.strokeStyle = y % 6 === 0 ? 'rgba(0,0,0,0.20)' : 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1.2 + rng() * 0.8;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 16; x <= size; x += 16) {
        ctx.lineTo(x, y + Math.sin(x * 0.045 + y * 0.08) * 3.5);
      }
      ctx.stroke();
    }
    for (let p = 64; p < size; p += 64) {
      ctx.strokeStyle = 'rgba(0,0,0,0.42)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  });

  const organic = makeSurfaceBump(9055, (ctx, size, rng) => {
    // Reptilian/demonic scales, chitin ridges, and bone striation
    for (let row = 0; row < 18; row++) {
      for (let col = 0; col < 18; col++) {
        const cx = (col + (row % 2) * 0.5) * (size / 16);
        const cy = row * (size / 16);
        const r = 7 + rng() * 3;
        const g = ctx.createRadialGradient(cx, cy - 2, 1, cx, cy, r);
        g.addColorStop(0, 'rgba(255,255,255,0.22)');
        g.addColorStop(0.7, 'rgba(130,130,130,0.04)');
        g.addColorStop(1, 'rgba(0,0,0,0.28)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });

  _sharedSurfaceCache = { metal, cloth, stone, wood, organic };
  return _sharedSurfaceCache;
}

/**
 * Generates a 512x512 seamless weathered medieval flagstone road texture with
 * interlocking irregular stone slabs, compacted dark earth wheel ruts, and
 * organic cracked mossy edges that blend naturally into Darkwood & Bonegrave.
 */
export function createRoadTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = createCanvas();
  const rng = createRng(619421);

  // 1. Compacted dark loamy earth & gravel roadbed
  paintPeriodicNoiseField(ctx, 128, 6, 603, (n, n2) => {
    return [
      Math.round(28 + n * 22 + n2 * 8),
      Math.round(24 + n * 18 + n2 * 6),
      Math.round(20 + n * 14 + n2 * 5),
      255,
    ];
  });

  // 2. Interlocking irregular weathered medieval flagstone slabs (non-uniform masonry!)
  const rows = 10;
  const rowH = TEX_SIZE / rows;

  for (let r = 0; r < rows; r++) {
    const baseY = r * rowH;
    // Variable slab widths per row so joints stagger naturally like ancient paved roads
    const slabCols = r % 2 === 0 ? [0.16, 0.24, 0.20, 0.22, 0.18] : [0.22, 0.18, 0.24, 0.16, 0.20];
    let uCursor = 0.08; // Leave organic earth shoulder on left & right

    for (let c = 0; c < slabCols.length; c++) {
      const colSpan = slabCols[c] * 0.84;
      const sx = uCursor * TEX_SIZE;
      const sw = colSpan * TEX_SIZE;
      uCursor += colSpan;

      const uCenter = (sx + sw * 0.5) / TEX_SIZE;
      const edgeDist = Math.abs(uCenter - 0.5) * 2;

      // Occasional missing / sunken slab along shoulders or wheel ruts so dark earth peeks through
      const rutFactor = Math.min(Math.abs(uCenter - 0.34), Math.abs(uCenter - 0.66));
      if (edgeDist > 0.72 && rng() > 0.52) continue;
      if (rutFactor < 0.05 && rng() > 0.78) continue;

      const inset = 3 + rng() * 3.5;
      const x0 = sx + inset;
      const y0 = baseY + inset;
      const x1 = sx + sw - inset;
      const y1 = baseY + rowH - inset;

      // Build an interlocking 6-to-8 vertex irregular weathered flagstone polygon
      const jitter = (amp: number) => (rng() - 0.5) * amp;
      const poly: Array<[number, number]> = [
        [x0 + jitter(5), y0 + jitter(4)],
        [(x0 + x1) * 0.5 + jitter(7), y0 + jitter(3.5)],
        [x1 + jitter(5), y0 + jitter(4)],
        [x1 + jitter(4), (y0 + y1) * 0.5 + jitter(6)],
        [x1 + jitter(5), y1 + jitter(4)],
        [(x0 + x1) * 0.5 + jitter(7), y1 + jitter(3.5)],
        [x0 + jitter(5), y1 + jitter(4)],
        [x0 + jitter(4), (y0 + y1) * 0.5 + jitter(6)],
      ];

      const shade = 44 + Math.floor(rng() * 22);
      const warm = Math.floor(rng() * 8) - 2;
      const slabGrad = ctx.createLinearGradient(x0, y0, x1, y1);
      slabGrad.addColorStop(
        0,
        `rgb(${shade + warm + 7}, ${shade + Math.floor(warm * 0.5) + 6}, ${shade + 4})`,
      );
      slabGrad.addColorStop(
        1,
        `rgb(${shade + warm - 6}, ${shade + Math.floor(warm * 0.4) - 6}, ${shade - 7})`,
      );

      const tracePoly = (ox: number, oy: number) => {
        ctx.beginPath();
        ctx.moveTo(poly[0][0] + ox, poly[0][1] + oy);
        for (let p = 1; p < poly.length; p++) {
          ctx.lineTo(poly[p][0] + ox, poly[p][1] + oy);
        }
        ctx.closePath();
      };

      // Wrap vertically along V (Y axis) for seamless tiling down the road
      const yOffsets = [0];
      if (y0 < 8) yOffsets.push(TEX_SIZE);
      if (y1 > TEX_SIZE - 8) yOffsets.push(-TEX_SIZE);

      for (const oy of yOffsets) {
        // Recessed mortar & earth shadow beneath slab
        ctx.fillStyle = 'rgba(10, 8, 7, 0.62)';
        tracePoly(2.2, oy + 2.4);
        ctx.fill();

        // Main weathered flagstone body
        ctx.fillStyle = slabGrad;
        tracePoly(0, oy);
        ctx.fill();

        // Crisp worn upper stone bevel rim
        ctx.strokeStyle = 'rgba(196, 184, 162, 0.14)';
        ctx.lineWidth = 1.4;
        tracePoly(-0.6, oy - 0.6);
        ctx.stroke();

        // Dark weathered outer edge
        ctx.strokeStyle = 'rgba(12, 10, 9, 0.52)';
        ctx.lineWidth = 1.6;
        tracePoly(0, oy);
        ctx.stroke();

        // Hairline fracture across ~45% of slabs
        if (rng() > 0.55) {
          const cx = (x0 + x1) * 0.5 + jitter(10);
          const cy = (y0 + y1) * 0.5 + oy + jitter(8);
          ctx.strokeStyle = 'rgba(10, 9, 8, 0.52)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(cx - 10 - rng() * 10, cy + jitter(8));
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx + 10 + rng() * 10, cy + jitter(10));
          ctx.stroke();
        }
      }
    }
  }

  // 3. Compacted dark earth wagon ruts worn over the flagstones
  for (const trackX of [TEX_SIZE * 0.34, TEX_SIZE * 0.66]) {
    const grad = ctx.createLinearGradient(trackX - 42, 0, trackX + 42, 0);
    grad.addColorStop(0, 'rgba(20, 16, 13, 0)');
    grad.addColorStop(0.5, 'rgba(18, 14, 11, 0.52)');
    grad.addColorStop(1, 'rgba(20, 16, 13, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(trackX - 42, 0, 84, TEX_SIZE);
  }

  // 4. Organic moss & earth clumps creeping along cracked flagstone edges & shoulders
  for (let i = 0; i < 64; i++) {
    const side = rng() > 0.5 ? 1 : -1;
    const mx =
      rng() > 0.35
        ? TEX_SIZE * (0.5 + side * (0.28 + rng() * 0.2))
        : TEX_SIZE * (0.2 + rng() * 0.6);
    const my = rng() * TEX_SIZE;
    const mr = 7 + rng() * 18;
    const isMoss = rng() > 0.42;

    drawWrapped(TEX_SIZE, mx, my, mr, (ox, oy) => {
      const g = ctx.createRadialGradient(ox, oy, 1, ox, oy, mr);
      if (isMoss) {
        g.addColorStop(0, 'rgba(42, 56, 32, 0.52)');
        g.addColorStop(1, 'rgba(28, 38, 22, 0)');
      } else {
        g.addColorStop(0, 'rgba(26, 20, 15, 0.58)');
        g.addColorStop(1, 'rgba(20, 15, 11, 0)');
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ox, oy, mr, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  scatterMicroGrain(ctx, rng, 1800, 'rgba(176, 164, 146, 0.07)', 'rgba(8, 6, 5, 0.16)', 2.4);

  // 5. Organic irregular feathered alpha mask along left & right road borders (U = 0..1)
  const maskCanvas = createCanvas();
  const mImg = maskCanvas.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const mData = mImg.data;
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    // Seamless vertical edge undulation so road borders look organically cracked, not ruler-straight
    const edgeNoiseL = (periodicFbm(0.15, v, 5, 701) - 0.5) * 0.13;
    const edgeNoiseR = (periodicFbm(0.85, v, 5, 719) - 0.5) * 0.13;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const distFromLeft = u - (0.06 + edgeNoiseL);
      const distFromRight = 0.94 + edgeNoiseR - u;
      const edge = Math.min(distFromLeft, distFromRight);
      const alpha = Math.max(0, Math.min(1, edge / 0.18));
      const smooth = alpha * alpha * (3 - 2 * alpha);
      const idx = (y * TEX_SIZE + x) * 4;
      mData[idx] = 255;
      mData[idx + 1] = 255;
      mData[idx + 2] = 255;
      mData[idx + 3] = Math.round(smooth * 255);
    }
  }
  maskCanvas.ctx.putImageData(mImg, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas.canvas, 0, 0);
  ctx.restore();

  return finalizeTexture(canvas, true);
}
