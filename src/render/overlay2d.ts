import * as THREE from 'three';
import {
  ELITE_MODIFIER_META,
  GEM_DEFINITIONS,
  INITIAL_CAMPS,
  ITEM_SETS,
  LIFE_MATERIALS,
  QUEST_DEFINITIONS,
  RARITY_META,
  SHRINE_META,
  TITLE_DEFINITIONS,
  ZONES,
} from '../shared/config.ts';
import type {
  EnemyEntity,
  FloatingText,
  NpcEntity,
  OnlineHeroPresence,
  PlayerState,
  SummonEntity,
  WaypointEntity,
  WorldInteractable,
  WorldState,
} from '../shared/types.ts';
import { WORLD_SCALE } from './types3d.ts';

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

interface CompassTarget {
  tx: number;
  ty: number;
  label: string;
  color: string;
  minDist: number;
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

const FONT_FAMILY = '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", sans-serif';

export class Overlay2D {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;

  // Reusable projection vector & loot label queue (zero per-frame GC churn)
  private readonly projVec = new THREE.Vector3();
  private readonly projOut = { sx: 0, sy: 0 };
  private readonly labelQueue: LootLabelBox[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Failed to acquire 2D context for Overlay2D');
    }
    this.ctx = context;
  }

  public resize(width: number, height: number, dpr: number): void {
    this.dpr = clamp(dpr || 1, 1, 2);
    const w = Math.max(1, Math.floor(width * this.dpr));
    const h = Math.max(1, Math.floor(height * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private project(
    worldX: number,
    worldY: number,
    heightMeters: number,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    pad = 180,
  ): boolean {
    this.projVec.set(worldX * WORLD_SCALE, heightMeters, worldY * WORLD_SCALE);
    this.projVec.project(camera);
    // Reject behind-camera or clipped points
    if (this.projVec.z > 1 || this.projVec.z < -1) return false;

    const sx = (this.projVec.x * 0.5 + 0.5) * width;
    const sy = (-this.projVec.y * 0.5 + 0.5) * height;
    if (sx < -pad || sx > width + pad || sy < -pad || sy > height + pad) {
      return false;
    }

    this.projOut.sx = sx;
    this.projOut.sy = sy;
    return true;
  }

  public render(
    state: WorldState,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // 1. Subtle cinematic Diablo edge vignette framing the 3D scene
    this.drawEdgeVignette(ctx, state, width, height);

    // 2. Overworld world markers (hidden inside Abyssal Rift)
    if (!state.rift.active) {
      let heroValid = false;
      let heroHeadX = 0;
      let heroHeadY = 0;
      let heroFeetY = 0;
      if (state.started && this.project(state.player.x, state.player.y, 2.35, camera, width, height, 240)) {
        heroValid = true;
        heroHeadX = this.projOut.sx;
        heroHeadY = this.projOut.sy;
        if (this.project(state.player.x, state.player.y, 0.0, camera, width, height, 240)) {
          heroFeetY = this.projOut.sy;
        } else {
          heroFeetY = heroHeadY + 64;
        }
      }

      for (const wp of state.waypoints) {
        const unlocked = state.player.unlockedWaypoints.includes(wp.id);
        this.drawWaypointLabel(
          ctx,
          wp,
          unlocked,
          heroValid,
          heroHeadX,
          heroHeadY,
          heroFeetY,
          camera,
          width,
          height,
        );
      }

      for (const inter of state.interactables) {
        if (!inter.opened) {
          this.drawInteractableLabel(ctx, inter, camera, width, height);
        }
      }

      const hasClaimableQuest = state.quests.some((q) => q.completed && !q.claimed);
      for (const npc of state.npcs) {
        this.drawNpcLabel(
          ctx,
          npc,
          hasClaimableQuest,
          state.started,
          state.time,
          camera,
          width,
          height,
        );
      }
    }

    // 3. Summons mini HP bars (when injured)
    for (const summon of state.summons) {
      if (summon.hp > 0 && summon.hp < summon.maxHp) {
        this.drawSummonBar(ctx, summon, camera, width, height);
      }
    }

    // 4. Enemy HP bars & Elite/Boss nameplates
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      const isSelected = state.selectedTargetId === enemy.id;
      this.drawEnemyPlate(ctx, enemy, isSelected, camera, width, height);
    }

    // 5. Player overhead honor title & mini HP bar when injured
    if (state.started) {
      this.drawPlayerOverhead(ctx, state.player, state.time, camera, width, height);
    }

    // 5.5 Remote Online Heroes in same zone (MMO live town presence)
    if (state.started && !state.rift.active && Array.isArray(state.onlineHeroes)) {
      for (const remote of state.onlineHeroes) {
        if (remote.zone !== state.currentZone) continue;
        this.drawRemoteHeroOverhead(ctx, remote, camera, width, height);
      }
    }

    // 6. Diegetic Golden Quest / Boss Compass Arrow around Hero
    if (state.started && state.activeModal === 'none') {
      this.drawQuestCompass(ctx, state, camera, width, height);
    }

    // 7. Priority-sorted anti-overlap ground loot pill labels
    this.drawLootLabels(ctx, state, camera, width, height);

    // 8. Elastic pop-in floating combat numbers
    this.drawFloatingTexts(ctx, state.floatingTexts, camera, width, height);

    ctx.restore();
  }

  // ==========================================================================
  // 1. SUBTLE DIABLO EDGE VIGNETTE
  // ==========================================================================

  private drawEdgeVignette(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    width: number,
    height: number,
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const innerR = Math.min(width, height) * 0.36;
    const outerR = Math.hypot(cx, cy) * 1.06;

    const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    if (state.rift.active) {
      const guardianActive = state.rift.guardianSpawned && !state.rift.cleared;
      grad.addColorStop(0, 'rgba(4, 2, 10, 0)');
      grad.addColorStop(
        0.68,
        guardianActive ? 'rgba(34, 5, 10, 0.2)' : 'rgba(16, 7, 32, 0.2)',
      );
      grad.addColorStop(
        1,
        guardianActive ? 'rgba(18, 2, 6, 0.58)' : 'rgba(6, 2, 14, 0.58)',
      );
    } else {
      grad.addColorStop(0, 'rgba(4, 4, 8, 0)');
      grad.addColorStop(0.7, 'rgba(4, 4, 10, 0.16)');
      grad.addColorStop(1, 'rgba(2, 2, 6, 0.52)');
    }

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // ==========================================================================
  // 2. WAYPOINT, INTERACTABLE & NPC LABELS
  // ==========================================================================

  private drawWaypointLabel(
    ctx: CanvasRenderingContext2D,
    wp: WaypointEntity,
    unlocked: boolean,
    heroValid: boolean,
    heroHeadX: number,
    heroHeadY: number,
    heroFeetY: number,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    if (!this.project(wp.x, wp.y, 0.05, camera, width, height)) return;

    const baseSY = this.projOut.sy;
    let sx = Math.round(this.projOut.sx);
    let sy = Math.round(baseSY + 34);
    const tagText = unlocked ? `✦ ${wp.name}` : `◇ ${wp.name} (未激活)`;

    ctx.save();
    ctx.font = `bold 12px ${FONT_FAMILY}`;
    const tw = ctx.measureText(tagText).width;
    const pillW = tw + 16;
    const pillH = 21;

    // Gently nudge away from hero head/body so waypoint pill never covers the hero
    if (
      heroValid &&
      Math.abs(sx - heroHeadX) < pillW * 0.5 + 44 &&
      sy > heroHeadY - 40 &&
      sy < heroFeetY + 18
    ) {
      if (baseSY <= heroHeadY + 14) {
        sy = Math.round(Math.min(baseSY - 28, heroHeadY - 44));
      } else {
        sy = Math.round(Math.max(sy, heroFeetY + 26));
      }
    }

    // Keep clear of top-left HUD quest tracker when playing
    if (sx - pillW * 0.5 < 284 && sy - pillH * 0.5 < 234) {
      const pushRight = 284 - (sx - pillW * 0.5);
      const pushDown = 234 - (sy - pillH * 0.5);
      if (pushRight < pushDown) sx = Math.round(284 + pillW * 0.5);
      else sy = Math.round(234 + pillH * 0.5);
    }

    sx = Math.round(clamp(sx, pillW * 0.5 + 10, width - pillW * 0.5 - 10));
    sy = Math.round(clamp(sy, pillH * 0.5 + 10, height - pillH * 0.5 - 10));

    drawRoundedRectPath(ctx, sx - pillW * 0.5, sy - pillH * 0.5, pillW, pillH, 5);
    ctx.fillStyle = 'rgba(10, 12, 18, 0.84)';
    ctx.fill();
    ctx.strokeStyle = unlocked ? 'rgba(114, 218, 255, 0.72)' : 'rgba(128, 134, 152, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = unlocked ? '#a6f0ff' : '#9aa1b2';
    ctx.fillText(tagText, sx, sy + 0.5);
    ctx.restore();
  }

  private drawInteractableLabel(
    ctx: CanvasRenderingContext2D,
    inter: WorldInteractable,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const isShrine = inter.kind === 'shrine';
    const isHerb = inter.kind === 'herb';
    const isFishing = inter.kind === 'fishing_spot';
    const anchorH = isShrine ? 3.1 : isHerb ? 1.35 : isFishing ? 1.25 : 1.7;
    if (!this.project(inter.x, inter.y, anchorH, camera, width, height)) return;

    const sx = Math.round(this.projOut.sx);
    const sy = Math.round(this.projOut.sy - 8);
    const accent = isHerb
      ? LIFE_MATERIALS[inter.herbMaterial ?? 'moonleaf'].color
      : isFishing
        ? '#5ee6ff'
        : isShrine && inter.shrineKind
          ? SHRINE_META[inter.shrineKind].color
          : '#ffd24d';
    const prefix = isHerb ? '✿ 采集 · ' : isFishing ? '⚓ 垂钓 · ' : '✦ ';
    const label = `${prefix}${inter.name || (isShrine ? '远古神坛' : '秘境宝箱')}`;

    ctx.save();
    ctx.font = `bold 11.5px ${FONT_FAMILY}`;
    const tw = ctx.measureText(label).width;
    const pw = tw + 16;
    const ph = 20;

    drawRoundedRectPath(ctx, sx - pw * 0.5, sy - ph * 0.5, pw, ph, 4);
    ctx.fillStyle = 'rgba(10, 11, 18, 0.86)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent;
    ctx.fillText(label, sx, sy + 0.5);
    ctx.restore();
  }

  private drawNpcLabel(
    ctx: CanvasRenderingContext2D,
    npc: NpcEntity,
    hasClaimableQuest: boolean,
    started: boolean,
    time: number,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const anchorH = npc.role === 'rift' ? 3.85 : 2.85;
    if (!this.project(npc.x, npc.y, anchorH, camera, width, height)) return;

    let sx = Math.round(this.projOut.sx);
    let sy = Math.round(this.projOut.sy - 12);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = `bold 12px ${FONT_FAMILY}`;
    const nameW = ctx.measureText(npc.name).width;
    ctx.font = `10px ${FONT_FAMILY}`;
    const titleW = ctx.measureText(npc.title).width;
    const boxW = Math.max(nameW, titleW) + 20;
    const boxH = 32;
    let bx = sx - boxW * 0.5;
    let by = sy - boxH * 0.5;

    // Keep NPC labels strictly clear of the top-left HUD / Quest Tracker panel (x <= 284, y <= 236)
    if (started) {
      const safeX = 286;
      const safeY = npc.role === 'bounty' && hasClaimableQuest ? 256 : 236;
      if (bx < safeX && by < safeY) {
        const pushRight = safeX - bx;
        const pushDown = safeY - by;
        if (pushRight <= pushDown) {
          bx = safeX;
        } else {
          by = safeY;
        }
      }
    }

    bx = Math.round(clamp(bx, 12, width - boxW - 12));
    by = Math.round(clamp(by, 12, height - boxH - 12));
    sx = Math.round(bx + boxW * 0.5);
    sy = Math.round(by + boxH * 0.5);

    // Subtle colored backing glow for Rift Obelisk & Bounty Master
    if (npc.role === 'rift' || (npc.role === 'bounty' && hasClaimableQuest)) {
      drawRoundedRectPath(ctx, bx - 2.5, by - 2.5, boxW + 5, boxH + 5, 7);
      ctx.fillStyle = `${npc.color}36`;
      ctx.fill();
    }

    drawRoundedRectPath(ctx, bx, by, boxW, boxH, 5);
    ctx.fillStyle = 'rgba(10, 11, 16, 0.86)';
    ctx.fill();
    ctx.strokeStyle = npc.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.font = `bold 11.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#fff0c4';
    ctx.fillText(npc.name, sx, by + 10.5);

    ctx.font = `10px ${FONT_FAMILY}`;
    ctx.fillStyle = npc.color;
    ctx.fillText(npc.title, sx, by + 23.5);

    // Pulsing golden quest marker above Bounty Master when a quest is ready to claim
    if (npc.role === 'bounty' && hasClaimableQuest) {
      const bounce = Math.sin(time * 5.8) * 3.5;
      const qy = by - 16 + bounce;
      ctx.font = `900 22px ${FONT_FAMILY}`;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(20, 12, 4, 0.95)';
      ctx.lineWidth = 4.5;
      ctx.strokeText('!', sx, qy);
      ctx.fillStyle = '#ffe052';
      ctx.fillText('!', sx, qy);
    }

    ctx.restore();
  }

  // ==========================================================================
  // 3. SUMMON & ENEMY / ELITE / BOSS HEALTHBARS & NAMEPLATES
  // ==========================================================================

  private drawSummonBar(
    ctx: CanvasRenderingContext2D,
    summon: SummonEntity,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    if (!this.project(summon.x, summon.y, 1.55, camera, width, height)) return;
    const sx = Math.round(this.projOut.sx);
    const sy = Math.round(this.projOut.sy);
    const bw = 34;
    const bh = 3.5;
    const hpRatio = clamp(summon.hp / Math.max(1, summon.maxHp), 0, 1);

    ctx.fillStyle = 'rgba(6, 12, 10, 0.84)';
    ctx.fillRect(sx - bw * 0.5 - 1, sy - 1, bw + 2, bh + 2);
    ctx.fillStyle = '#4ef2b8';
    ctx.fillRect(sx - bw * 0.5, sy, bw * hpRatio, bh);
  }

  private drawEnemyPlate(
    ctx: CanvasRenderingContext2D,
    enemy: EnemyEntity,
    isSelected: boolean,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const isBoss = enemy.tier === 'boss';
    const isElite = enemy.tier === 'elite';
    const showBar = isBoss || isElite || isSelected || enemy.hp < enemy.maxHp;
    if (!showBar) return;

    const rM = enemy.radius * WORLD_SCALE;
    const anchorH = isBoss
      ? Math.max(3.8, rM * 1.9 + 1.15)
      : isElite
        ? Math.max(2.75, rM * 2.1 + 0.9)
        : Math.max(2.15, rM * 2.0 + 0.72);

    if (!this.project(enemy.x, enemy.y, anchorH, camera, width, height)) return;

    const sx = Math.round(this.projOut.sx);
    const sy = Math.round(this.projOut.sy);

    const bw = isBoss ? 96 : isElite ? 60 : 40;
    const bh = isBoss ? 8 : isElite ? 6 : 4.5;
    const hpRatio = clamp(enemy.hp / Math.max(1, enemy.maxHp), 0, 1);

    ctx.save();

    // Dark gothic frame
    ctx.fillStyle = 'rgba(7, 7, 12, 0.9)';
    ctx.fillRect(sx - bw * 0.5 - 1.5, sy - 1.5, bw + 3, bh + 3);
    ctx.strokeStyle = isBoss
      ? '#ff9d3b'
      : isElite
        ? '#c678ff'
        : isSelected
          ? '#ff5a52'
          : 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = isBoss ? 1.3 : 1;
    ctx.strokeRect(sx - bw * 0.5 - 1.5, sy - 1.5, bw + 3, bh + 3);

    // Crimson health fill + subtle top glossy highlight
    const fillW = bw * hpRatio;
    ctx.fillStyle = isBoss ? '#e82e24' : isElite ? '#b654ff' : '#d93d38';
    ctx.fillRect(sx - bw * 0.5, sy, fillW, bh);
    if (fillW > 2) {
      ctx.fillStyle = 'rgba(255, 230, 210, 0.28)';
      ctx.fillRect(sx - bw * 0.5, sy, fillW, Math.max(1, bh * 0.34));
    }

    // Elite / Boss nameplate above bar
    if (isBoss || isElite) {
      const modMeta =
        isElite && enemy.eliteModifier ? ELITE_MODIFIER_META[enemy.eliteModifier] : null;
      ctx.font = isBoss
        ? `bold 12.5px ${FONT_FAMILY}`
        : `bold 11.5px ${FONT_FAMILY}`;
      ctx.textBaseline = 'bottom';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(5, 5, 10, 0.95)';
      ctx.lineWidth = 3.4;

      const textY = sy - 5;
      if (modMeta) {
        const modTag = `★ [${modMeta.label}] `;
        const rest = `Lv.${enemy.level} ${enemy.name}`;
        const tagW = ctx.measureText(modTag).width;
        const restW = ctx.measureText(rest).width;
        const startX = sx - (tagW + restW) * 0.5;

        ctx.textAlign = 'left';
        ctx.strokeText(modTag, startX, textY);
        ctx.fillStyle = modMeta.color;
        ctx.fillText(modTag, startX, textY);

        ctx.strokeText(rest, startX + tagW, textY);
        ctx.fillStyle = '#e2b8ff';
        ctx.fillText(rest, startX + tagW, textY);
      } else {
        const prefix = isBoss ? '♛ ' : '★ ';
        const label = `${prefix}Lv.${enemy.level} ${enemy.name}`;
        ctx.textAlign = 'center';
        ctx.strokeText(label, sx, textY);
        ctx.fillStyle = isBoss ? '#ffb854' : '#e2b8ff';
        ctx.fillText(label, sx, textY);
      }
    }

    ctx.restore();
  }

  // ==========================================================================
  // 4. PLAYER OVERHEAD HONOR TITLE & INJURED MINI HP BAR
  // ==========================================================================

  private drawPlayerOverhead(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    time: number,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const showHpBar = player.hp < player.stats.maxHp;
    const hasTitle = Boolean(player.activeTitle);
    if (!showHpBar && !hasTitle) return;

    if (!this.project(player.x, player.y, 2.7, camera, width, height)) return;

    const sx = Math.round(this.projOut.sx);
    const sy = Math.round(this.projOut.sy);

    ctx.save();

    if (showHpBar) {
      const bw = 48;
      const bh = 5;
      const hpRatio = clamp(player.hp / Math.max(1, player.stats.maxHp), 0, 1);
      ctx.fillStyle = 'rgba(8, 8, 14, 0.86)';
      ctx.fillRect(sx - bw * 0.5 - 1, sy - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#e03c42';
      ctx.fillRect(sx - bw * 0.5, sy, bw * hpRatio, bh);
    }

    if (player.activeTitle) {
      const titleDef = TITLE_DEFINITIONS.find((t) => t.id === player.activeTitle);
      if (titleDef) {
        const floatY = Math.sin(time * 2.4) * 1.6;
        const titleY = sy - (showHpBar ? 17 : 8) + floatY;
        const pulse = 0.82 + 0.18 * Math.sin(time * 3.6);
        const titleText = `《${titleDef.name}》`;

        ctx.font = `bold 11.5px ${FONT_FAMILY}`;
        const tw = ctx.measureText(titleText).width;
        const pillW = tw + 22;
        const pillH = 19;

        // Soft colored prestige glow behind honor banner
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const glowGrad = ctx.createRadialGradient(sx, titleY, 2, sx, titleY, pillW * 0.62);
        glowGrad.addColorStop(0, `${titleDef.color}4c`);
        glowGrad.addColorStop(0.6, `${titleDef.color}18`);
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = pulse;
        ctx.fillStyle = glowGrad;
        ctx.beginPath();
        ctx.ellipse(sx, titleY, pillW * 0.65, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Translucent dark prestige ribbon pill
        drawRoundedRectPath(ctx, sx - pillW * 0.5, titleY - pillH * 0.5, pillW, pillH, 9);
        ctx.fillStyle = 'rgba(9, 8, 16, 0.82)';
        ctx.fill();
        ctx.strokeStyle = `${titleDef.color}cc`;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Flanking diamond ornaments
        ctx.fillStyle = titleDef.color;
        for (const side of [-1, 1]) {
          const dx = sx + side * (pillW * 0.5 + 1);
          ctx.beginPath();
          ctx.moveTo(dx, titleY - 3.2);
          ctx.lineTo(dx + side * 3.5, titleY);
          ctx.lineTo(dx, titleY + 3.2);
          ctx.lineTo(dx - side * 2.2, titleY);
          ctx.closePath();
          ctx.fill();
        }

        // Crisp dark-outlined glowing title typography
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(5, 4, 10, 0.96)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(titleText, sx, titleY + 0.5);

        ctx.fillStyle = titleDef.color;
        ctx.fillText(titleText, sx, titleY + 0.5);
      }
    }

    ctx.restore();
  }

  private drawRemoteHeroOverhead(
    ctx: CanvasRenderingContext2D,
    remote: OnlineHeroPresence,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const ok = this.project(
      remote.x,
      remote.y,
      2.85,
      camera,
      width,
      height,
    );
    if (!ok) return;
    const { sx, sy } = this.projOut;
    if (sx < -120 || sx > width + 120 || sy < -60 || sy > height + 60) return;

    const classTag =
      remote.classId === 'warrior' ? '战' : remote.classId === 'mage' ? '法' : '召';
    const label = `[${classTag}] ${remote.heroName} · Lv.${remote.level}`;
    ctx.save();
    ctx.font = `700 11.5px ${FONT_FAMILY}`;
    const tw = ctx.measureText(label).width;
    const pillW = tw + 16;
    const pillH = 20;

    ctx.beginPath();
    ctx.roundRect(sx - pillW * 0.5, sy - pillH * 0.5, pillW, pillH, 10);
    ctx.fillStyle = 'rgba(10, 18, 28, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(102, 232, 255, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9ef4ff';
    ctx.fillText(label, sx, sy + 0.5);

    if (remote.activeTitle) {
      const titleDef = TITLE_DEFINITIONS.find((t) => t.id === remote.activeTitle);
      if (titleDef) {
        const tText = `《${titleDef.name}》`;
        ctx.font = `700 10.5px ${FONT_FAMILY}`;
        ctx.strokeStyle = 'rgba(5, 4, 10, 0.92)';
        ctx.lineWidth = 2.6;
        ctx.strokeText(tText, sx, sy - 16);
        ctx.fillStyle = titleDef.color;
        ctx.fillText(tText, sx, sy - 16);
      }
    }
    ctx.restore();
  }

  // ==========================================================================
  // 5. DIEGETIC GOLDEN QUEST / BOSS COMPASS ARROW
  // ==========================================================================

  private resolveCompassTarget(state: WorldState): CompassTarget | null {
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

  private drawQuestCompass(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const target = this.resolveCompassTarget(state);
    if (!target) return;

    const dxW = target.tx - state.player.x;
    const dyW = target.ty - state.player.y;
    const dist = Math.hypot(dxW, dyW);
    if (dist <= Math.max(260, target.minDist)) return;

    if (!this.project(state.player.x, state.player.y, 1.0, camera, width, height, 400)) {
      return;
    }
    const heroSX = this.projOut.sx;
    const heroSY = this.projOut.sy;

    // Project a point 120 world units along target vector for perspective-accurate screen angle
    const worldAngle = Math.atan2(dyW, dxW);
    const probeX = state.player.x + Math.cos(worldAngle) * 120;
    const probeY = state.player.y + Math.sin(worldAngle) * 120;
    this.projVec.set(probeX * WORLD_SCALE, 1.0, probeY * WORLD_SCALE);
    this.projVec.project(camera);
    const probeSX = (this.projVec.x * 0.5 + 0.5) * width;
    const probeSY = (-this.projVec.y * 0.5 + 0.5) * height;

    const screenAngle = Math.atan2(probeSY - heroSY, probeSX - heroSX);
    const orbitR = 74;
    const cx = heroSX + Math.cos(screenAngle) * orbitR;
    const cy = heroSY + Math.sin(screenAngle) * orbitR;

    const pulse = 0.5 + 0.5 * Math.sin(state.time * 3.8);
    const alpha = 0.76 + 0.22 * pulse;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Soft additive halo behind chevron
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 19);
    glow.addColorStop(0, `${target.color}78`);
    glow.addColorStop(0.55, `${target.color}2a`);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Ornate Diablo golden rune chevron
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(screenAngle);

    ctx.strokeStyle = `${target.color}90`;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-11, -5.5);
    ctx.lineTo(-5.5, 0);
    ctx.lineTo(-11, 5.5);
    ctx.stroke();

    ctx.fillStyle = target.color;
    ctx.strokeStyle = 'rgba(8, 6, 12, 0.94)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(10.5, 0);
    ctx.lineTo(-4.5, -7.2);
    ctx.lineTo(-1.2, 0);
    ctx.lineTo(-4.5, 7.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fff9de';
    ctx.beginPath();
    ctx.moveTo(6.5, 0);
    ctx.lineTo(-1.5, -2.2);
    ctx.lineTo(-0.4, 0);
    ctx.lineTo(-1.5, 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Compact distance pill offset outward (extra clearance if pointing straight up near title)
    const pointingUp = Math.sin(screenAngle) < -0.62;
    const pillOrbitR = pointingUp ? 108 : 98;
    const text = `${target.label} ${Math.round(dist / 10)}m`;

    ctx.font = `bold 10.5px ${FONT_FAMILY}`;
    const tw = ctx.measureText(text).width;
    const pw = tw + 12;
    const ph = 18;
    const px = clamp(heroSX + Math.cos(screenAngle) * pillOrbitR, pw * 0.5 + 12, width - pw * 0.5 - 12);
    const py = clamp(heroSY + Math.sin(screenAngle) * pillOrbitR, ph * 0.5 + 12, height - ph * 0.5 - 12);

    drawRoundedRectPath(ctx, px - pw * 0.5, py - ph * 0.5, pw, ph, 4);
    ctx.fillStyle = 'rgba(9, 10, 16, 0.84)';
    ctx.fill();
    ctx.strokeStyle = `${target.color}bb`;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = target.color;
    ctx.fillText(text, px, py + 0.5);

    ctx.restore();
  }

  // ==========================================================================
  // 6. PRIORITY-SORTED GROUND LOOT PILL LABELS (ANTI-OVERLAP)
  // ==========================================================================

  private drawLootLabels(
    ctx: CanvasRenderingContext2D,
    state: WorldState,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    const boxes = this.labelQueue;
    boxes.length = 0;

    ctx.save();
    ctx.font = `bold 12px ${FONT_FAMILY}`;

    for (const loot of state.loots) {
      const anchorH =
        loot.kind === 'equipment' && (loot.item?.setId || loot.item?.rarity === 'legendary')
          ? 1.15
          : 0.78;
      if (!this.project(loot.x, loot.y, anchorH, camera, width, height, 140)) continue;

      const sx = this.projOut.sx;
      const sy = this.projOut.sy - 14;

      if (loot.kind === 'equipment' && loot.item) {
        const item = loot.item;
        const meta = RARITY_META[item.rarity];
        const setDef = item.setId ? ITEM_SETS[item.setId] : null;
        const enh = item.enhanceLevel > 0 ? ` +${item.enhanceLevel}` : '';
        const text = setDef
          ? `◆ [套装·${setDef.name}] ${item.name}${enh}`
          : `[${meta.label}] ${item.name}${enh}`;

        const isSet = Boolean(setDef);
        const isLeg = item.rarity === 'legendary';
        const isEpic = item.rarity === 'epic';

        ctx.font =
          isSet || isLeg ? `bold 12.5px ${FONT_FAMILY}` : `bold 11.5px ${FONT_FAMILY}`;
        const tw = ctx.measureText(text).width;

        const priority = isSet
          ? 7
          : isLeg
            ? 6
            : isEpic
              ? 5
              : item.rarity === 'rare'
                ? 4
                : item.rarity === 'magic'
                  ? 3
                  : 2;

        boxes.push({
          x: sx,
          y: sy,
          w: tw + (isSet ? 20 : 16),
          h: isSet || isLeg ? 23 : 20,
          text,
          color: isSet ? '#68ffb4' : meta.color,
          bg: isSet
            ? 'rgba(8, 28, 18, 0.94)'
            : isLeg
              ? 'rgba(34, 14, 6, 0.93)'
              : 'rgba(10, 11, 16, 0.88)',
          border: isSet ? '#38f59b' : meta.color,
          isLegendary: isLeg,
          isEpic,
          isSet,
          priority,
        });
      } else if (loot.kind === 'gem' && loot.gemKind) {
        const gDef = GEM_DEFINITIONS[loot.gemKind];
        const text = `◆ ${gDef.name}`;
        ctx.font = `bold 12px ${FONT_FAMILY}`;
        const tw = ctx.measureText(text).width;
        boxes.push({
          x: sx,
          y: sy,
          w: tw + 14,
          h: 20,
          text,
          color: gDef.color,
          bg: 'rgba(14, 10, 20, 0.88)',
          border: gDef.color,
          isLegendary: loot.gemKind === 'shadow_rune',
          isEpic: true,
          isSet: false,
          priority: 3,
        });
      } else if (loot.kind === 'hp_potion' || loot.kind === 'mp_potion') {
        const text = loot.kind === 'hp_potion' ? '生命药水' : '法力药水';
        ctx.font = `bold 11.5px ${FONT_FAMILY}`;
        const tw = ctx.measureText(text).width;
        boxes.push({
          x: sx,
          y: sy,
          w: tw + 12,
          h: 18,
          text,
          color: loot.kind === 'hp_potion' ? '#ff7d87' : '#7ec2ff',
          bg: 'rgba(10, 11, 16, 0.8)',
          border:
            loot.kind === 'hp_potion'
              ? 'rgba(232, 72, 86, 0.68)'
              : 'rgba(72, 162, 245, 0.68)',
          isLegendary: false,
          isEpic: false,
          isSet: false,
          priority: 1,
        });
      } else if (loot.kind === 'gold' && (loot.amount ?? 0) > 0) {
        const text = `${loot.amount} 金币`;
        ctx.font = `bold 11.5px ${FONT_FAMILY}`;
        const tw = ctx.measureText(text).width;
        boxes.push({
          x: sx,
          y: sy,
          w: tw + 12,
          h: 18,
          text,
          color: '#f7d86a',
          bg: 'rgba(12, 11, 8, 0.76)',
          border: 'rgba(235, 196, 76, 0.54)',
          isLegendary: false,
          isEpic: false,
          isSet: false,
          priority: 0,
        });
      }
    }

    // Sort bottom-to-top so vertical upward nudge cleanly stacks overlapping labels
    // Higher priority stays anchored closer to its true drop position
    boxes.sort((a, b) => b.y - a.y || b.priority - a.priority);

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

    // Render low priority first so Set > Legendary > Epic always sit cleanly on top
    boxes.sort((a, b) => a.priority - b.priority);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const box of boxes) {
      const rx = Math.round(box.x - box.w * 0.5);
      const ry = Math.round(box.y - box.h * 0.5);

      if (box.isSet || box.isLegendary || box.isEpic) {
        drawRoundedRectPath(ctx, rx - 2.5, ry - 2.5, box.w + 5, box.h + 5, 6);
        ctx.fillStyle = box.isSet
          ? 'rgba(43, 232, 138, 0.36)'
          : box.isLegendary
            ? 'rgba(255, 138, 36, 0.3)'
            : 'rgba(198, 120, 255, 0.24)';
        ctx.fill();
      }

      drawRoundedRectPath(ctx, rx, ry, box.w, box.h, 4);
      ctx.fillStyle = box.bg;
      ctx.fill();
      ctx.strokeStyle = box.border;
      ctx.lineWidth = box.isSet ? 2 : box.isLegendary ? 1.8 : 1.1;
      ctx.stroke();

      if (box.isSet) {
        drawRoundedRectPath(ctx, rx + 1.5, ry + 1.5, box.w - 3, box.h - 3, 3);
        ctx.strokeStyle = 'rgba(255, 214, 92, 0.62)';
        ctx.lineWidth = 0.95;
        ctx.stroke();
      }

      ctx.font =
        box.isSet || box.isLegendary
          ? `bold 12.5px ${FONT_FAMILY}`
          : `bold 11.5px ${FONT_FAMILY}`;
      ctx.fillStyle = box.color;
      ctx.fillText(box.text, Math.round(box.x), Math.round(box.y) + 0.5);
    }

    ctx.restore();
  }

  // ==========================================================================
  // 7. ELASTIC POP-IN FLOATING COMBAT TEXT
  // ==========================================================================

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    floatingTexts: FloatingText[],
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): void {
    if (floatingTexts.length === 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (const ft of floatingTexts) {
      const maxLife = Math.max(0.001, ft.maxLife);
      const ratio = clamp(ft.life / maxLife, 0, 1);
      const elapsed = Math.max(0, maxLife - ft.life);
      const liftMeters = 1.95 + (1 - ratio) * 0.95;

      if (!this.project(ft.x, ft.y, liftMeters, camera, width, height, 100)) continue;

      const sx = this.projOut.sx;
      const sy = this.projOut.sy;
      const alpha = ratio < 0.28 ? ratio / 0.28 : 1;

      // Elastic pop-in scale curve over first 0.14s (1.38x -> 1.0x for crits, 1.18x -> 1.0x for normal)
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
      ctx.font = `900 ${fontSize}px ${FONT_FAMILY}`;

      if (isCritPop) {
        ctx.strokeStyle = 'rgba(255, 168, 36, 0.38)';
        ctx.lineWidth = Math.max(7, fontSize * 0.34);
        ctx.strokeText(ft.text, sx, sy);
      }

      ctx.strokeStyle = 'rgba(6, 4, 9, 0.96)';
      ctx.lineWidth = Math.max(3.4, fontSize * 0.24);
      ctx.strokeText(ft.text, sx, sy);

      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, sx, sy);
    }

    ctx.restore();
  }
}
