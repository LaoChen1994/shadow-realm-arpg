import { WORLD_HEIGHT, WORLD_WIDTH } from '../shared/config.ts';

const MAP_SIZE = 768;

let cachedCanvas: HTMLCanvasElement | null = null;

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mx(wx: number): number {
  return (wx / WORLD_WIDTH) * MAP_SIZE;
}

function my(wy: number): number {
  return (wy / WORLD_HEIGHT) * MAP_SIZE;
}

function mr(wr: number): number {
  return (wr / WORLD_WIDTH) * MAP_SIZE;
}

function drawSoftWash(
  ctx: CanvasRenderingContext2D,
  wx: number,
  wy: number,
  radius: number,
  innerColor: string,
  outerColor = 'rgba(0, 0, 0, 0)',
): void {
  const cx = mx(wx);
  const cy = my(wy);
  const r = mr(radius);
  const grad = ctx.createRadialGradient(cx, cy, r * 0.06, cx, cy, r);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawPineTree(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, shade: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Subtle ink ground shadow
  ctx.fillStyle = 'rgba(6, 10, 8, 0.42)';
  ctx.beginPath();
  ctx.ellipse(1.5, 3.2, 5.2, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  ctx.strokeStyle = '#382a1e';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, 2.5);
  ctx.lineTo(0, -1);
  ctx.stroke();

  // Layered evergreen silhouette
  const darkCol = shade > 0.5 ? '#1b3826' : '#162f20';
  const hiCol = shade > 0.5 ? '#356647' : '#2b553b';

  ctx.fillStyle = darkCol;
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(5.4, -1.2);
  ctx.lineTo(3.2, -1.5);
  ctx.lineTo(6.2, 2.5);
  ctx.lineTo(-6.2, 2.5);
  ctx.lineTo(-3.2, -1.5);
  ctx.lineTo(-5.4, -1.2);
  ctx.closePath();
  ctx.fill();

  // Sunlit left canopy highlight
  ctx.fillStyle = hiCol;
  ctx.beginPath();
  ctx.moveTo(0, -8.5);
  ctx.lineTo(-4.5, -1.6);
  ctx.lineTo(-1.2, -1.6);
  ctx.lineTo(-4.8, 1.9);
  ctx.lineTo(0.4, 1.9);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawCragPeak(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, isLava: boolean): void {
  ctx.save();
  ctx.translate(x, y);

  // Dark shaded right slope
  ctx.fillStyle = isLava ? 'rgba(26, 12, 12, 0.82)' : 'rgba(18, 20, 32, 0.78)';
  ctx.beginPath();
  ctx.moveTo(0, -h);
  ctx.lineTo(w * 0.62, 0);
  ctx.lineTo(-w * 0.08, 0);
  ctx.closePath();
  ctx.fill();

  // Lit left slope
  ctx.fillStyle = isLava ? 'rgba(84, 34, 24, 0.64)' : 'rgba(54, 58, 86, 0.56)';
  ctx.beginPath();
  ctx.moveTo(0, -h);
  ctx.lineTo(-w * 0.6, 0);
  ctx.lineTo(-w * 0.08, 0);
  ctx.closePath();
  ctx.fill();

  // Crisp hand-drawn ridge ink
  ctx.strokeStyle = isLava ? 'rgba(216, 126, 82, 0.45)' : 'rgba(154, 160, 204, 0.42)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(-w * 0.62, 0);
  ctx.lineTo(0, -h);
  ctx.lineTo(w * 0.64, 0);
  ctx.moveTo(0, -h);
  ctx.lineTo(-w * 0.1, -h * 0.12);
  ctx.stroke();

  ctx.restore();
}

function drawHouseRoof(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tint: string): void {
  ctx.save();
  ctx.translate(x, y);
  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.fillRect(-w / 2 + 2, -h / 2 + 2, w, h);
  // Roof body
  ctx.fillStyle = tint;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = '#d8b26a';
  ctx.lineWidth = 1;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  // Ridge line
  ctx.strokeStyle = 'rgba(255, 232, 180, 0.55)';
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 1, 0);
  ctx.lineTo(w / 2 - 1, 0);
  ctx.stroke();
  ctx.restore();
}

function drawWindingRoad(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  width: number,
  color = 'rgba(154, 126, 84, 0.44)',
): void {
  if (pts.length < 2) return;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(mx(pts[0][0]), my(pts[0][1]));
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (mx(pts[i][0]) + mx(pts[i + 1][0])) * 0.5;
      const yc = (my(pts[i][1]) + my(pts[i + 1][1])) * 0.5;
      ctx.quadraticCurveTo(mx(pts[i][0]), my(pts[i][1]), xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(mx(last[0]), my(last[1]));
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Dark ink edge
  trace();
  ctx.strokeStyle = 'rgba(18, 13, 10, 0.65)';
  ctx.lineWidth = width + 3;
  ctx.stroke();

  // Warm parchment road fill
  trace();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();

  // Cartographer travel dash
  trace();
  ctx.setLineDash([4, 5]);
  ctx.strokeStyle = 'rgba(235, 206, 152, 0.36)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.restore();
}

function drawMineRail(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  if (pts.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Excavated dark tunnel floor
  ctx.beginPath();
  ctx.moveTo(mx(pts[0][0]), my(pts[0][1]));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(mx(pts[i][0]), my(pts[i][1]));
  }
  ctx.strokeStyle = 'rgba(12, 12, 22, 0.72)';
  ctx.lineWidth = 10;
  ctx.stroke();

  // Rail bed glow
  ctx.strokeStyle = 'rgba(116, 122, 186, 0.34)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Cross-ties dashed effect
  ctx.setLineDash([2.5, 4.5]);
  ctx.strokeStyle = 'rgba(168, 146, 122, 0.58)';
  ctx.lineWidth = 5.5;
  ctx.stroke();

  // Twin steel rails center gleam
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(186, 206, 255, 0.36)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

function drawLavaRiver(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, width: number): void {
  if (pts.length < 2) return;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(mx(pts[0][0]), my(pts[0][1]));
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (mx(pts[i][0]) + mx(pts[i + 1][0])) * 0.5;
      const yc = (my(pts[i][1]) + my(pts[i + 1][1])) * 0.5;
      ctx.quadraticCurveTo(mx(pts[i][0]), my(pts[i][1]), xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(mx(last[0]), my(last[1]));
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Volcanic heat halo
  trace();
  ctx.strokeStyle = 'rgba(214, 42, 16, 0.32)';
  ctx.lineWidth = width * 2.5;
  ctx.stroke();

  // Molten crimson channel
  trace();
  ctx.strokeStyle = 'rgba(235, 72, 24, 0.82)';
  ctx.lineWidth = width;
  ctx.stroke();

  // Incandescent magma core
  trace();
  ctx.strokeStyle = 'rgba(255, 198, 92, 0.88)';
  ctx.lineWidth = Math.max(1.4, width * 0.36);
  ctx.stroke();

  ctx.restore();
}

function paintWorldCartography(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rand = createRng(20261229);

  // 1. Aged obsidian-sepia parchment base
  const baseGrad = ctx.createRadialGradient(
    MAP_SIZE * 0.45,
    MAP_SIZE * 0.42,
    40,
    MAP_SIZE * 0.5,
    MAP_SIZE * 0.5,
    MAP_SIZE * 0.78,
  );
  baseGrad.addColorStop(0, '#2a231c');
  baseGrad.addColorStop(0.55, '#1d1816');
  baseGrad.addColorStop(1, '#110e11');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

  // Subtle parchment mottling
  for (let i = 0; i < 42; i++) {
    const x = rand() * MAP_SIZE;
    const y = rand() * MAP_SIZE;
    const r = 45 + rand() * 110;
    const warm = rand() > 0.45;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, warm ? 'rgba(130, 102, 66, 0.07)' : 'rgba(10, 8, 12, 0.14)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Organic feathered biome washes (NO flat rectangular boundaries!)
  // NW: 勇者庇护城 — warm sunlit stone & aged gold parchment
  drawSoftWash(ctx, 740, 720, 1200, 'rgba(166, 134, 84, 0.28)');
  drawSoftWash(ctx, 420, 420, 760, 'rgba(128, 98, 58, 0.18)');

  // NE: 翡翠古林 — deep emerald & mossy woodland
  drawSoftWash(ctx, 2500, 780, 1500, 'rgba(38, 106, 66, 0.34)');
  drawSoftWash(ctx, 3580, 720, 1280, 'rgba(28, 94, 58, 0.36)');
  drawSoftWash(ctx, 2950, 1520, 1150, 'rgba(32, 84, 52, 0.28)');
  drawSoftWash(ctx, 3720, 620, 560, 'rgba(78, 198, 116, 0.18)');

  // SW: 幽冥矿洞 — deep indigo slate & arcane violet shadow
  drawSoftWash(ctx, 840, 2650, 1450, 'rgba(54, 56, 118, 0.38)');
  drawSoftWash(ctx, 1320, 3380, 1350, 'rgba(72, 50, 124, 0.34)');
  drawSoftWash(ctx, 640, 3860, 760, 'rgba(116, 84, 212, 0.26)');

  // SE: 赤月熔岩魔窟 — scorched obsidian & crimson volcanic glow
  drawSoftWash(ctx, 3160, 2980, 1480, 'rgba(142, 36, 22, 0.42)');
  drawSoftWash(ctx, 3680, 3680, 1180, 'rgba(176, 46, 18, 0.44)');
  drawSoftWash(ctx, 2580, 3620, 960, 'rgba(118, 28, 22, 0.30)');
  drawSoftWash(ctx, 3840, 3860, 580, 'rgba(255, 110, 36, 0.26)');

  // 3. Faint antique cartography rhumb lines & latitude arcs
  ctx.save();
  ctx.strokeStyle = 'rgba(216, 178, 106, 0.08)';
  ctx.lineWidth = 0.9;
  const roseX = mx(1660);
  const roseY = my(1660);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    ctx.beginPath();
    ctx.moveTo(roseX + Math.cos(a) * 18, roseY + Math.sin(a) * 18);
    ctx.lineTo(roseX + Math.cos(a) * 900, roseY + Math.sin(a) * 900);
    ctx.stroke();
  }
  for (const rad of [140, 280, 420]) {
    ctx.beginPath();
    ctx.arc(roseX, roseY, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Organic elevation contour rings across wilderness
  ctx.save();
  ctx.strokeStyle = 'rgba(216, 186, 138, 0.1)';
  ctx.lineWidth = 1;
  const contourCenters: Array<[number, number, number, number]> = [
    [2240, 420, 280, 3],
    [3240, 1120, 360, 3],
    [3920, 1480, 260, 2],
    [420, 2240, 300, 3],
    [1640, 2940, 290, 2],
    [2960, 2320, 320, 3],
    [3980, 2880, 280, 3],
  ];
  for (const [cx, cy, baseR, rings] of contourCenters) {
    for (let k = 1; k <= rings; k++) {
      const r = mr(baseR * (k / rings));
      ctx.beginPath();
      for (let s = 0; s <= 24; s++) {
        const a = (s / 24) * Math.PI * 2;
        const wobble = 1 + 0.14 * Math.sin(a * 3 + cx) + 0.08 * Math.cos(a * 5 + cy);
        const px = mx(cx) + Math.cos(a) * r * wobble;
        const py = my(cy) + Math.sin(a) * r * wobble * 0.78;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();

  // 5. NE · 翡翠古林 winding brook + druidic stone circle
  ctx.save();
  ctx.lineCap = 'round';
  const brookPts: Array<[number, number]> = [
    [3480, 80],
    [3180, 460],
    [2760, 920],
    [2520, 1360],
    [2120, 1740],
    [1820, 1980],
  ];
  const traceBrook = () => {
    ctx.beginPath();
    ctx.moveTo(mx(brookPts[0][0]), my(brookPts[0][1]));
    for (let i = 1; i < brookPts.length - 1; i++) {
      const xc = (mx(brookPts[i][0]) + mx(brookPts[i + 1][0])) * 0.5;
      const yc = (my(brookPts[i][1]) + my(brookPts[i + 1][1])) * 0.5;
      ctx.quadraticCurveTo(mx(brookPts[i][0]), my(brookPts[i][1]), xc, yc);
    }
    const last = brookPts[brookPts.length - 1];
    ctx.lineTo(mx(last[0]), my(last[1]));
  };
  traceBrook();
  ctx.strokeStyle = 'rgba(20, 56, 68, 0.72)';
  ctx.lineWidth = 7.5;
  ctx.stroke();
  traceBrook();
  ctx.strokeStyle = 'rgba(94, 188, 196, 0.42)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();

  // Druidic Stone Ring around Treant Boss (3720, 620)
  ctx.save();
  const tx = mx(3720);
  const ty = my(620);
  ctx.strokeStyle = 'rgba(110, 232, 138, 0.48)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(tx, ty, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.fillStyle = '#8aa894';
    ctx.strokeStyle = '#1b261e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(tx + Math.cos(a) * 24, ty + Math.sin(a) * 24, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // 6. SW · 幽冥矿洞 mine tunnel tracks, crystal flecks & Bone Throne Crypt
  drawMineRail(ctx, [
    [760, 1420],
    [820, 2150],
    [640, 2560],
    [960, 3180],
    [640, 3860],
  ]);
  drawMineRail(ctx, [
    [820, 2150],
    [1360, 2480],
    [1620, 3420],
    [1180, 3680],
    [640, 3860],
  ]);

  // Glowing crystal mineral flecks in Bonegrave
  for (let i = 0; i < 34; i++) {
    const wx = 140 + rand() * 1840;
    const wy = 1660 + rand() * 2560;
    const cx = mx(wx);
    const cy = my(wy);
    const isCyan = rand() > 0.52;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = isCyan ? 'rgba(104, 216, 255, 0.65)' : 'rgba(182, 118, 255, 0.68)';
    ctx.beginPath();
    ctx.moveTo(0, -3.5);
    ctx.lineTo(2.4, 0);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-2.4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Bone Throne Crypt at (640, 3860)
  ctx.save();
  const bx = mx(640);
  const by = my(3860);
  ctx.fillStyle = 'rgba(42, 32, 74, 0.65)';
  ctx.beginPath();
  ctx.arc(bx, by, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(164, 144, 255, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(bx, by, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(bx, by, 17, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 7. SE · 赤月熔岩魔窟 magma rivers & Abyssal Caldera
  drawLavaRiver(
    ctx,
    [
      [2260, 2180],
      [2680, 2420],
      [3180, 2620],
      [3520, 3180],
      [3840, 3860],
    ],
    5.4,
  );
  drawLavaRiver(
    ctx,
    [
      [2340, 3880],
      [2880, 3580],
      [3380, 3640],
      [3840, 3860],
    ],
    4.6,
  );
  drawLavaRiver(
    ctx,
    [
      [4280, 2420],
      [3920, 2940],
      [3720, 3380],
      [3840, 3860],
    ],
    3.8,
  );

  // Abyssal Caldera crater at (3840, 3860)
  ctx.save();
  const ax = mx(3840);
  const ay = my(3860);
  const calGrad = ctx.createRadialGradient(ax, ay, 4, ax, ay, 34);
  calGrad.addColorStop(0, 'rgba(255, 206, 98, 0.85)');
  calGrad.addColorStop(0.45, 'rgba(235, 68, 22, 0.68)');
  calGrad.addColorStop(1, 'rgba(64, 12, 10, 0)');
  ctx.fillStyle = calGrad;
  ctx.beginPath();
  ctx.arc(ax, ay, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 166, 86, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(ax, ay, 27, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 8. Winding Medieval Roads connecting all 4 zones
  drawWindingRoad(
    ctx,
    [
      [1260, 740],
      [1620, 720],
      [1960, 760],
      [2460, 740],
      [3050, 960],
      [3480, 820],
      [3720, 620],
    ],
    5.2,
  );
  drawWindingRoad(
    ctx,
    [
      [760, 1260],
      [780, 1720],
      [820, 2150],
    ],
    5.2,
  );
  drawWindingRoad(
    ctx,
    [
      [1960, 760],
      [2160, 1340],
      [2260, 1980],
      [2640, 2560],
      [3080, 3140],
      [3560, 3580],
      [3840, 3860],
    ],
    4.6,
  );
  drawWindingRoad(
    ctx,
    [
      [1360, 2480],
      [1940, 2680],
      [2640, 2560],
    ],
    4.2,
  );

  // 9. Hand-drawn Pine Trees in 翡翠古林 (avoiding Sanctuary & roads)
  for (let i = 0; i < 145; i++) {
    const wx = 1560 + rand() * 2720;
    const wy = 110 + rand() * 1820;
    // Keep clear of Waypoint & Treant ring center
    if (Math.hypot(wx - 1960, wy - 760) < 160) continue;
    if (Math.hypot(wx - 3720, wy - 620) < 200) continue;
    drawPineTree(ctx, mx(wx), my(wy), 0.72 + rand() * 0.56, rand());
  }

  // 10. Jagged Mountain Crags in 幽冥矿洞 rim & 赤月熔岩魔窟
  for (let i = 0; i < 28; i++) {
    const wx = 120 + rand() * 1860;
    const wy = 1620 + rand() * 2600;
    if (Math.hypot(wx - 820, wy - 2150) < 220) continue;
    if (Math.hypot(wx - 640, wy - 3860) < 260) continue;
    drawCragPeak(ctx, mx(wx), my(wy), 16 + rand() * 14, 11 + rand() * 11, false);
  }
  for (let i = 0; i < 36; i++) {
    const wx = 2180 + rand() * 2080;
    const wy = 2080 + rand() * 2180;
    if (Math.hypot(wx - 2640, wy - 2560) < 220) continue;
    if (Math.hypot(wx - 3840, wy - 3860) < 280) continue;
    drawCragPeak(ctx, mx(wx), my(wy), 18 + rand() * 16, 13 + rand() * 13, true);
  }

  // 11. NW · 勇者庇护城 — Walled Castle Fortress, Gateways, Octagonal Plaza & Roofs
  ctx.save();
  const cMinX = mx(220);
  const cMaxX = mx(1280);
  const cMinY = my(220);
  const cMaxY = my(1280);
  const gateY = my(740);
  const gateX = mx(760);
  const gateHalf = 15;

  // Inner courtyard warm stone tint
  ctx.fillStyle = 'rgba(72, 58, 42, 0.42)';
  ctx.fillRect(cMinX, cMinY, cMaxX - cMinX, cMaxY - cMinY);

  // Courtyard cobblestone crossways
  ctx.strokeStyle = 'rgba(182, 152, 102, 0.36)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(gateX, cMinY + 12);
  ctx.lineTo(gateX, cMaxY + 8);
  ctx.moveTo(cMinX + 12, gateY);
  ctx.lineTo(cMaxX + 8, gateY);
  ctx.stroke();

  // Central octagonal plaza star at (760, 740)
  ctx.fillStyle = 'rgba(148, 118, 72, 0.32)';
  ctx.strokeStyle = 'rgba(224, 186, 118, 0.65)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = gateX + Math.cos(a) * 20;
    const py = gateY + Math.sin(a) * 20;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Miniature pitched-roof buildings (Blacksmith, Apothecary, Chapel, Rift Obelisk)
  drawHouseRoof(ctx, mx(560), my(560), 22, 14, '#7d442a');
  drawHouseRoof(ctx, mx(960), my(560), 22, 14, '#345d78');
  drawHouseRoof(ctx, mx(760), my(440), 26, 16, '#876832');

  // Arcane Rift Obelisk circle inside SW corner of castle
  ctx.strokeStyle = 'rgba(186, 122, 255, 0.68)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(mx(560), my(860), 10, 0, Math.PI * 2);
  ctx.stroke();

  // Castle stone curtain wall with East & South gate openings
  const strokeWall = (color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    // North wall
    ctx.moveTo(cMinX, cMinY);
    ctx.lineTo(cMaxX, cMinY);
    // East wall (upper & lower leaving East gate)
    ctx.moveTo(cMaxX, cMinY);
    ctx.lineTo(cMaxX, gateY - gateHalf);
    ctx.moveTo(cMaxX, gateY + gateHalf);
    ctx.lineTo(cMaxX, cMaxY);
    // South wall (left & right leaving South gate)
    ctx.moveTo(cMinX, cMaxY);
    ctx.lineTo(gateX - gateHalf, cMaxY);
    ctx.moveTo(gateX + gateHalf, cMaxY);
    ctx.lineTo(cMaxX, cMaxY);
    // West wall
    ctx.moveTo(cMinX, cMinY);
    ctx.lineTo(cMinX, cMaxY);
    ctx.stroke();
  };
  strokeWall('rgba(14, 10, 8, 0.88)', 7.5);
  strokeWall('#a68858', 3.4);
  strokeWall('rgba(245, 222, 170, 0.55)', 1.1);

  // Corner & gatehouse circular bastion towers
  const towers: Array<[number, number]> = [
    [cMinX, cMinY],
    [cMaxX, cMinY],
    [cMinX, cMaxY],
    [cMaxX, cMaxY],
    [cMaxX, gateY - gateHalf],
    [cMaxX, gateY + gateHalf],
    [gateX - gateHalf, cMaxY],
    [gateX + gateHalf, cMaxY],
  ];
  for (const [txp, typ] of towers) {
    ctx.fillStyle = '#231b14';
    ctx.beginPath();
    ctx.arc(txp, typ, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c4a26a';
    ctx.strokeStyle = '#2c2014';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(txp, typ, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // 12. Subtle Antique Compass Rose in Central Crossroads
  ctx.save();
  ctx.translate(roseX, roseY);
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = '#d8b26a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const len = i % 2 === 0 ? 28 : 16;
    ctx.fillStyle = i % 2 === 0 ? '#e5c17a' : '#8c6d3f';
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + 0.25) * 6, Math.sin(a + 0.25) * 6);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 13. Subtle Parchment Grain Speckles & Aged Edge Vignette
  ctx.save();
  for (let i = 0; i < 480; i++) {
    const gx = rand() * MAP_SIZE;
    const gy = rand() * MAP_SIZE;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(245, 224, 184, 0.045)' : 'rgba(6, 5, 8, 0.14)';
    ctx.fillRect(gx, gy, 1.5, 1.5);
  }

  const vig = ctx.createRadialGradient(
    MAP_SIZE * 0.5,
    MAP_SIZE * 0.5,
    MAP_SIZE * 0.34,
    MAP_SIZE * 0.5,
    MAP_SIZE * 0.5,
    MAP_SIZE * 0.72,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(8, 6, 10, 0.62)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

  // Subtle double-ruled antique border
  ctx.strokeStyle = 'rgba(216, 178, 106, 0.32)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, MAP_SIZE - 12, MAP_SIZE - 12);
  ctx.strokeStyle = 'rgba(216, 178, 106, 0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(11, 11, MAP_SIZE - 22, MAP_SIZE - 22);
  ctx.restore();
}

export function getWorldMapArtCanvas(): HTMLCanvasElement {
  if (!cachedCanvas) {
    cachedCanvas = document.createElement('canvas');
    cachedCanvas.width = MAP_SIZE;
    cachedCanvas.height = MAP_SIZE;
    paintWorldCartography(cachedCanvas);
  }
  return cachedCanvas;
}
