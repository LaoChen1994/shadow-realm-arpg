import {
  ELITE_MODIFIER_META,
  HERO_CLASSES,
  INITIAL_CAMPS,
  INVENTORY_CAPACITY,
  MAX_LEVEL,
  QUEST_DEFINITIONS,
  RIFT_ARENA,
  SHRINE_META,
  STORY_CHAPTERS,
  TITLE_DEFINITIONS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONES,
} from '../shared/config.ts';
import type {
  ActiveBuff,
  EnemyEntity,
  GameActions,
  HeroClassId,
  NpcEntity,
  ShrineKind,
  SkillDefinition,
  Vec2,
  WorldInteractable,
  WorldState,
} from '../shared/types.ts';
import { getWorldMapArtCanvas } from './mapArt.ts';
import { getClassPortraitSvg, getSkillIconSvg } from './icons.ts';
import { countClaimableAchievements } from '../core/engine.ts';

const SHRINE_GLYPHS: Record<ShrineKind, string> = {
  frenzy: '狂',
  haste: '疾',
  fortune: '宝',
};

const SVG_POTION_HP = `<svg class="potion-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M9 3h6v2l-1 1v2.2l4.4 5.4A4.5 4.5 0 0 1 14.9 21H9.1a4.5 4.5 0 0 1-3.5-7.4L10 8.2V6L9 5V3Z" fill="#7a111c" stroke="#f0b673" stroke-width="1.4"/>
  <path d="M7.3 14.2c1.8-.9 3.6.7 5.4 0 1.4-.5 2.7-.6 4 0a3.3 3.3 0 0 1-1.9 5.5H9.2a3.3 3.3 0 0 1-1.9-5.5Z" fill="#ee3c48"/>
  <rect x="9.5" y="2" width="5" height="2" rx="0.8" fill="#d8b26a"/>
</svg>`;

const SVG_POTION_MP = `<svg class="potion-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M9 3h6v2l-1 1v2.2l4.4 5.4A4.5 4.5 0 0 1 14.9 21H9.1a4.5 4.5 0 0 1-3.5-7.4L10 8.2V6L9 5V3Z" fill="#102a63" stroke="#9ac9ff" stroke-width="1.4"/>
  <path d="M7.3 14.2c1.8-.9 3.6.7 5.4 0 1.4-.5 2.7-.6 4 0a3.3 3.3 0 0 1-1.9 5.5H9.2a3.3 3.3 0 0 1-1.9-5.5Z" fill="#4ea2ff"/>
  <rect x="9.5" y="2" width="5" height="2" rx="0.8" fill="#d8b26a"/>
</svg>`;

const SVG_SOUND_ON = `<svg class="util-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" opacity="0.25"/>
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
  <path d="M15.5 8.5a5 5 0 0 1 0 7"/>
  <path d="M18.5 5.5a9 9 0 0 1 0 13"/>
</svg>`;

const SVG_SOUND_OFF = `<svg class="util-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
  <line x1="22" y1="9" x2="16" y2="15"/>
  <line x1="16" y1="9" x2="22" y2="15"/>
</svg>`;

const SVG_LOCK = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
  <rect x="5" y="11" width="14" height="10" rx="2"/>
  <path d="M8 11V7a4 4 0 0 1 8 0v4"/>
</svg>`;

const SVG_GEAR = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="3"/>
  <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>
</svg>`;

interface SkillSlotRefs {
  button: HTMLButtonElement;
  keyEl: HTMLElement;
  manaEl: HTMLElement;
  glyphEl: HTMLElement;
  nameEl: HTMLElement;
  cdCurtainEl: HTMLElement;
  cdTextEl: HTMLElement;
  lockTextEl: HTMLElement;
  ttTitleEl: HTMLElement;
  ttMetaEl: HTMLElement;
  ttDescEl: HTMLElement;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatClock(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class HudView {
  private readonly container: HTMLElement;
  private readonly actions: GameActions;
  private readonly root: HTMLDivElement;
  private readonly lowHpVignetteEl: HTMLElement;

  // Top-Left refs
  private readonly heroEmblemEl: HTMLElement;
  private readonly heroLvEl: HTMLElement;
  private readonly heroNameEl: HTMLElement;
  private readonly heroClassEl: HTMLElement;
  private readonly heroTitleEl: HTMLElement;
  private readonly heroPowerEl: HTMLElement;
  private readonly heroGoldEl: HTMLElement;
  private readonly zoneDotEl: HTMLElement;
  private readonly zoneNameEl: HTMLElement;
  private readonly zoneDangerEl: HTMLElement;
  private readonly cloudDotEl: HTMLElement;
  private readonly cloudLabelEl: HTMLElement;
  private readonly cloudSyncBtn: HTMLButtonElement;
  private readonly storyTrackerEl: HTMLElement;
  private readonly storyBodyEl: HTMLElement;
  private readonly questTrackerEl: HTMLElement;
  private readonly questListEl: HTMLElement;
  private readonly riftHudCardEl: HTMLElement;
  private readonly riftHudTitleEl: HTMLElement;
  private readonly riftHudTimerEl: HTMLElement;
  private readonly riftProgressFillEl: HTMLElement;
  private readonly riftProgressTextEl: HTMLElement;
  private readonly riftHudHintEl: HTMLElement;

  // Top-Center refs
  private readonly bossPanelEl: HTMLElement;
  private readonly bossNameEl: HTMLElement;
  private readonly bossLvEl: HTMLElement;
  private readonly bossHpFillEl: HTMLElement;
  private readonly bossHpTextEl: HTMLElement;
  private readonly targetFrameEl: HTMLElement;
  private readonly targetModPillEl: HTMLElement;
  private readonly targetNameEl: HTMLElement;
  private readonly targetLvEl: HTMLElement;
  private readonly targetModDescEl: HTMLElement;
  private readonly targetHpFillEl: HTMLElement;
  private readonly targetHpTextEl: HTMLElement;
  private readonly riftResultEl: HTMLElement;
  private readonly riftRankSealEl: HTMLElement;
  private readonly riftResultTitleEl: HTMLElement;
  private readonly riftResultSubEl: HTMLElement;
  private readonly riftNextBtn: HTMLButtonElement;
  private readonly zoneBannerEl: HTMLElement;
  private readonly zoneBannerTitleEl: HTMLElement;
  private readonly zoneBannerSubEl: HTMLElement;
  private readonly noticeFeedEl: HTMLElement;

  // Top-Right refs
  private readonly compassZonePillEl: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D | null;
  private readonly minimapCoordsEl: HTMLElement;
  private readonly streakBannerEl: HTMLElement;
  private readonly streakCountEl: HTMLElement;
  private readonly streakRankEl: HTMLElement;
  private readonly streakFillEl: HTMLElement;

  // Bottom-Center refs
  private readonly npcPromptBtn: HTMLButtonElement;
  private readonly npcPromptTextEl: HTMLElement;
  private readonly fishingPanelEl: HTMLElement;
  private readonly fishingTitleEl: HTMLElement;
  private readonly fishingTimerEl: HTMLElement;
  private readonly fishingSweetEl: HTMLElement;
  private readonly fishingPerfectEl: HTMLElement;
  private readonly fishingCursorEl: HTMLElement;
  private readonly respawnPillEl: HTMLElement;
  private readonly buffsStripEl: HTMLElement;
  private readonly hpLiquidEl: HTMLElement;
  private readonly hpValuesEl: HTMLElement;
  private readonly mpLiquidEl: HTMLElement;
  private readonly mpValuesEl: HTMLElement;
  private readonly hpPotionBtn: HTMLButtonElement;
  private readonly hpPotionCountEl: HTMLElement;
  private readonly mpPotionBtn: HTMLButtonElement;
  private readonly mpPotionCountEl: HTMLElement;
  private readonly skillSlots: SkillSlotRefs[] = [];
  private readonly expFillEl: HTMLElement;
  private readonly expLabelEl: HTMLElement;
  private readonly lootBadgeEl: HTMLElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly autoLabelEl: HTMLElement;
  private readonly bagBadgeEl: HTMLElement;
  private readonly attrBadgeEl: HTMLElement;
  private readonly skillBadgeEl: HTMLElement;
  private readonly achBadgeEl: HTMLElement;
  private readonly riftUtilBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly muteIconEl: HTMLElement;
  private readonly muteLabelEl: HTMLElement;

  // Bottom-Left World Chat & Online Presence refs
  private readonly chatDockEl: HTMLElement;
  private readonly chatOnlineEl: HTMLElement;
  private readonly chatFeedEl: HTMLElement;
  private readonly chatInputEl: HTMLInputElement;
  private readonly chatToggleBtn: HTMLButtonElement;
  private chatCollapsed = false;
  private lastChatSig = '';

  // Diff cache keys to avoid unnecessary DOM writes
  private lastClassId: HeroClassId | null = null;
  private lastStorySig = '';
  private lastQuestSig = '';
  private lastNoticeSig = '';
  private lastBuffSig = '';
  private lastMuted: boolean | null = null;
  private maxStreakTimerSeen = 6;
  private lastRiftTier = 1;
  private lastRiftCleared = false;
  private lastRiftMode: 'rift' | 'demon_square' = 'rift';
  private buffRefs: Map<ShrineKind, { timeEl: HTMLElement; fillEl: HTMLElement }> = new Map();

  constructor(container: HTMLElement, actions: GameActions) {
    this.container = container;
    this.actions = actions;

    this.root = document.createElement('div');
    this.root.className = 'hud-shell hud-hidden';
    this.root.innerHTML = `
      <div class="low-hp-vignette" data-el="low-hp-vignette"></div>

      <div class="hud-top-left">
        <div class="hero-badge gothic-panel" data-role="hero-badge" title="点击打开角色属性面板 [C]">
          <div class="hero-badge-top">
            <div class="hero-emblem" data-el="hero-emblem">
              <span data-el="hero-glyph">战</span>
              <span class="hero-lv-pill tabular-nums" data-el="hero-lv">Lv.1</span>
            </div>
            <div class="hero-identity">
              <div class="hero-name-row">
                <span class="hero-name" data-el="hero-name">暗影行者</span>
                <span class="hero-class-tag" data-el="hero-class">狂战士</span>
                <button type="button" class="hero-settings-btn" data-role="open-settings" title="传奇智能辅助与设置 [O]">
                  ${SVG_GEAR}
                  <span>辅助</span>
                </button>
              </div>
              <div class="hero-title-badge is-hidden" data-el="hero-title"></div>
              <div class="hero-metrics tabular-nums">
                <span class="metric-power" data-el="hero-power">战力 0</span>
                <span class="metric-gold" data-el="hero-gold">0 金</span>
              </div>
            </div>
          </div>
          <div class="hero-zone-bar">
            <span class="hero-zone-name">
              <span class="zone-status-dot is-safe" data-el="zone-dot"></span>
              <span data-el="zone-name">勇者庇护城</span>
            </span>
            <span class="hero-zone-danger is-safe" data-el="zone-danger">安全区</span>
          </div>
          <div class="hero-account-bar">
            <span class="hero-cloud-status" title="账号云存档实时同步状态">
              <span class="cloud-status-dot is-guest" data-el="cloud-dot"></span>
              <span data-el="cloud-label">游客本地存档</span>
            </span>
            <div class="hero-account-actions">
              <button type="button" class="hero-mini-btn is-hidden" data-el="cloud-sync-btn" title="立即将当前进度同步到云端服务器">同步</button>
              <button type="button" class="hero-mini-btn" data-role="switch-character" title="保存当前进度并返回角色大厅切换角色">换角</button>
              <button type="button" class="hero-mini-btn is-boss" data-role="open-worldboss" title="全服共斗世界首领讨伐 [V]">魔龙</button>
              <button type="button" class="hero-mini-btn is-guild" data-role="open-guild" title="圣域行会与战盟战旗 [G]">行会</button>
              <button type="button" class="hero-mini-btn" data-role="open-market" title="打开全服玩家拍卖行 [P]">拍卖</button>
              <button type="button" class="hero-mini-btn is-gold" data-role="open-leaderboard" title="查看全服圣域英雄排行榜 [L]">榜单</button>
            </div>
          </div>
        </div>

        <div class="story-tracker gothic-panel" data-role="story-tracker" data-el="story-tracker" title="点击打开主线剧情对话 [J]">
          <div data-el="story-body"></div>
        </div>

        <div class="quest-tracker gothic-panel" data-role="quest-tracker" data-el="quest-tracker" title="点击查看悬赏任务">
          <div class="quest-tracker-header">
            <span>圣域悬赏追踪</span>
            <span class="quest-tracker-hint">点击查看</span>
          </div>
          <div class="quest-tracker-list" data-el="quest-list"></div>
        </div>

        <div class="rift-hud-card gothic-panel is-hidden" data-el="rift-hud-card">
          <div class="rift-hud-header">
            <span class="rift-hud-title" data-el="rift-hud-title">深渊秘境 · 第 1 层</span>
            <span class="rift-hud-timer tabular-nums" data-el="rift-hud-timer">03:00</span>
          </div>
          <div class="rift-progress-track">
            <div class="rift-progress-fill" data-el="rift-progress-fill"></div>
            <div class="rift-progress-text tabular-nums" data-el="rift-progress-text">进度 0%</div>
          </div>
          <div class="rift-hud-footer">
            <span class="rift-hud-hint" data-el="rift-hud-hint">击杀秘境魔潮召唤守护者</span>
            <button type="button" class="gothic-btn gothic-btn-sm" data-action="exit-rift">离开秘境</button>
          </div>
        </div>
      </div>

      <div class="hud-top-center">
        <div class="boss-bar-panel is-hidden" data-el="boss-panel">
          <div class="boss-bar-header">
            <div class="boss-title-wrap">
              <span class="boss-tag">世界首领</span>
              <span class="boss-name" data-el="boss-name"></span>
            </div>
            <span class="boss-lv tabular-nums" data-el="boss-lv">Lv.1</span>
          </div>
          <div class="boss-hp-track">
            <div class="boss-hp-fill" data-el="boss-hp-fill" style="width: 100%"></div>
            <div class="boss-hp-segments"></div>
            <div class="boss-hp-text tabular-nums" data-el="boss-hp-text">0 / 0</div>
          </div>
        </div>

        <div class="target-frame is-hidden" data-el="target-frame">
          <div class="target-header">
            <div class="target-title-wrap">
              <span class="target-elite-pill">精英</span>
              <span class="target-mod-pill" data-el="target-mod-pill"></span>
              <span class="target-name" data-el="target-name"></span>
            </div>
            <span class="target-lv tabular-nums" data-el="target-lv">Lv.1</span>
          </div>
          <div class="target-mod-desc" data-el="target-mod-desc"></div>
          <div class="target-hp-track">
            <div class="target-hp-fill" data-el="target-hp-fill" style="width: 100%"></div>
            <div class="target-hp-text tabular-nums" data-el="target-hp-text">0 / 0</div>
          </div>
        </div>

        <div class="rift-result-banner is-hidden" data-el="rift-result">
          <div class="rift-rank-seal" data-el="rift-rank-seal">S</div>
          <div class="rift-result-info">
            <div class="rift-result-title" data-el="rift-result-title">深渊秘境通关！</div>
            <div class="rift-result-sub tabular-nums" data-el="rift-result-sub"></div>
          </div>
          <div class="rift-result-actions">
            <button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-el="rift-next-btn">挑战下一层</button>
            <button type="button" class="gothic-btn gothic-btn-sm" data-action="rift-result-exit">返回勇者庇护城</button>
          </div>
        </div>

        <div class="zone-banner is-hidden" data-el="zone-banner">
          <div class="zone-banner-title" data-el="zone-banner-title"></div>
          <div class="zone-banner-sub" data-el="zone-banner-sub"></div>
        </div>

        <div class="notice-feed" data-el="notice-feed"></div>
      </div>

      <div class="hud-top-right">
        <div class="compass-widget">
          <div class="compass-zone-pill" data-el="compass-zone-pill">勇者庇护城</div>
          <div class="compass-ring" data-role="minimap-open" title="点击打开遗忘圣域全景大地图 [M]">
            <span class="compass-cardinal compass-n">北</span>
            <span class="compass-cardinal compass-e">东</span>
            <span class="compass-cardinal compass-s">南</span>
            <span class="compass-cardinal compass-w">西</span>
            <div class="compass-canvas-clip">
              <canvas class="minimap-canvas" width="164" height="164" data-el="minimap-canvas"></canvas>
            </div>
          </div>
          <div class="compass-footer-pill">
            <span class="minimap-coords tabular-nums" data-el="minimap-coords">X:0 Y:0</span>
            <button type="button" class="minimap-open-btn" data-role="minimap-btn">大地图 [M]</button>
          </div>
        </div>

        <div class="streak-banner is-hidden" data-el="streak-banner">
          <div class="streak-top">
            <span class="streak-count tabular-nums" data-el="streak-count">3 连斩</span>
            <span class="streak-rank" data-el="streak-rank">连击</span>
          </div>
          <div class="streak-bar-track">
            <div class="streak-bar-fill" data-el="streak-fill"></div>
          </div>
        </div>
      </div>

      <div class="hud-bottom-center">
        <div class="respawn-pill is-hidden" data-el="respawn-pill">已在勇者庇护城重整旗鼓，生命与法力已完全恢复</div>

        <button type="button" class="npc-prompt-btn is-hidden" data-el="npc-prompt">
          <span class="npc-keycap">F</span>
          <span data-el="npc-prompt-text"></span>
        </button>

        <div class="fishing-bar-widget gothic-panel is-hidden" data-el="fishing-panel">
          <div class="fishing-bar-head">
            <span class="fishing-bar-title" data-el="fishing-title">垂钓中 · 圣域翡翠池码头</span>
            <span class="fishing-bar-timer tabular-nums" data-el="fishing-timer">8.0s</span>
          </div>
          <div class="fishing-track">
            <div class="fishing-zone-good" data-el="fishing-sweet"></div>
            <div class="fishing-zone-perfect" data-el="fishing-perfect"></div>
            <div class="fishing-cursor" data-el="fishing-cursor"></div>
          </div>
          <div class="fishing-bar-foot">
            <span class="fishing-bar-hint">落入金色中心【完美提竿】必得双倍珍鱼！</span>
            <div class="fishing-bar-actions">
              <button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-action="reel-fishing">提竿 [F/空格]</button>
              <button type="button" class="gothic-btn gothic-btn-sm" data-action="cancel-fishing">收竿</button>
            </div>
          </div>
        </div>

        <div class="buffs-strip is-hidden" data-el="buffs-strip"></div>

        <div class="action-console">
          <div class="globe-wrap globe-hp" title="生命值">
            <div class="globe-sphere">
              <div class="globe-liquid" data-el="hp-liquid" style="height: 100%"></div>
              <div class="globe-gloss"></div>
              <div class="globe-readout tabular-nums">
                <span class="globe-label">生命</span>
                <span class="globe-values" data-el="hp-values">0/0</span>
              </div>
            </div>
          </div>

          <button type="button" class="potion-slot" data-el="hp-potion-btn" title="喝下生命药水 [Q]">
            <span class="potion-key">Q</span>
            ${SVG_POTION_HP}
            <span class="potion-count tabular-nums" data-el="hp-potion-count">0</span>
          </button>

          <div class="console-center">
            <div class="skill-bar" data-el="skill-bar"></div>

            <div class="exp-bar-wrap">
              <div class="exp-bar-fill" data-el="exp-fill"></div>
              <div class="exp-bar-ticks"></div>
              <div class="exp-bar-label tabular-nums" data-el="exp-label">Lv.1 · 0%</div>
            </div>

            <div class="utility-bar">
              <button type="button" class="util-btn" data-action="pickup" title="拾取周围掉落 [Space]">
                <span>拾取</span>
                <span class="util-key">Space</span>
                <span class="util-badge is-gold tabular-nums" data-el="loot-badge"></span>
              </button>
              <button type="button" class="util-btn" data-action="auto" data-el="auto-btn" title="切换自动巡怪挂机">
                <span data-el="auto-label">自动挂机</span>
              </button>
              <button type="button" class="util-btn" data-action="inventory" title="背包与装备 [I]">
                <span>背包</span>
                <span class="util-key">I</span>
                <span class="util-badge tabular-nums" data-el="bag-badge"></span>
              </button>
              <button type="button" class="util-btn" data-action="character" title="角色属性与天赋 [C]">
                <span>角色</span>
                <span class="util-key">C</span>
                <span class="util-badge is-gold tabular-nums" data-el="attr-badge"></span>
              </button>
              <button type="button" class="util-btn util-btn-skill" data-action="skilltree" title="职业分支技能树 [K]">
                <span>技能</span>
                <span class="util-key">K</span>
                <span class="util-badge is-gold tabular-nums" data-el="skill-badge"></span>
              </button>
              <button type="button" class="util-btn" data-action="alchemy" title="采药钓鱼与炼金工坊 [L]">
                <span>炼金</span>
                <span class="util-key">L</span>
              </button>
              <button type="button" class="util-btn" data-action="achievements" title="圣域成就殿堂与奖励 [U]">
                <span>成就</span>
                <span class="util-key">U</span>
                <span class="util-badge is-gold tabular-nums" data-el="ach-badge"></span>
              </button>
              <button type="button" class="util-btn" data-action="worldmap" title="大地图传送 [M]">
                <span>地图</span>
                <span class="util-key">M</span>
              </button>
              <button type="button" class="util-btn util-btn-rift" data-action="rift" data-el="rift-util-btn" title="深渊秘境无限冲层 [R]">
                <span>秘境</span>
                <span class="util-key">R</span>
              </button>
              <button type="button" class="util-btn" data-action="town" title="传送回勇者庇护城 [T]">
                <span>回城</span>
                <span class="util-key">T</span>
              </button>
              <button type="button" class="util-btn" data-action="mute" data-el="mute-btn" title="开启或关闭音效">
                <span data-el="mute-icon">${SVG_SOUND_ON}</span>
                <span data-el="mute-label">音效</span>
              </button>
            </div>
          </div>

          <button type="button" class="potion-slot" data-el="mp-potion-btn" title="喝下法力药水 [E]">
            <span class="potion-key">E</span>
            ${SVG_POTION_MP}
            <span class="potion-count tabular-nums" data-el="mp-potion-count">0</span>
          </button>

          <div class="globe-wrap globe-mp" title="法力值">
            <div class="globe-sphere">
              <div class="globe-liquid" data-el="mp-liquid" style="height: 100%"></div>
              <div class="globe-gloss"></div>
              <div class="globe-readout tabular-nums">
                <span class="globe-label">法力</span>
                <span class="globe-values" data-el="mp-values">0/0</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="world-chat-dock gothic-panel" data-el="chat-dock">
        <div class="world-chat-head">
          <div class="world-chat-title">
            <span class="cloud-status-dot is-online"></span>
            <span>世界频道</span>
            <span class="world-chat-online tabular-nums" data-el="chat-online">在线 1 人</span>
          </div>
          <button type="button" class="hero-mini-btn" data-el="chat-toggle">收起</button>
        </div>
        <div class="world-chat-feed" data-el="chat-feed"></div>
        <div class="world-chat-form">
          <input type="text" class="world-chat-input" maxlength="100" placeholder="世界发言（回车发送）" data-el="chat-input" />
          <button type="button" class="hero-mini-btn is-gold" data-role="chat-send">发送</button>
        </div>
      </div>
    `;

    this.container.appendChild(this.root);

    // Query stable refs
    this.lowHpVignetteEl = this.mustQuery('[data-el="low-hp-vignette"]');
    this.heroEmblemEl = this.mustQuery('[data-el="hero-emblem"]');
    this.heroLvEl = this.mustQuery('[data-el="hero-lv"]');
    this.heroNameEl = this.mustQuery('[data-el="hero-name"]');
    this.heroClassEl = this.mustQuery('[data-el="hero-class"]');
    this.heroTitleEl = this.mustQuery('[data-el="hero-title"]');
    this.heroPowerEl = this.mustQuery('[data-el="hero-power"]');
    this.heroGoldEl = this.mustQuery('[data-el="hero-gold"]');
    this.zoneDotEl = this.mustQuery('[data-el="zone-dot"]');
    this.zoneNameEl = this.mustQuery('[data-el="zone-name"]');
    this.zoneDangerEl = this.mustQuery('[data-el="zone-danger"]');
    this.cloudDotEl = this.mustQuery('[data-el="cloud-dot"]');
    this.cloudLabelEl = this.mustQuery('[data-el="cloud-label"]');
    this.cloudSyncBtn = this.mustQuery('[data-el="cloud-sync-btn"]') as HTMLButtonElement;
    this.storyTrackerEl = this.mustQuery('[data-el="story-tracker"]');
    this.storyBodyEl = this.mustQuery('[data-el="story-body"]');
    this.questTrackerEl = this.mustQuery('[data-el="quest-tracker"]');
    this.questListEl = this.mustQuery('[data-el="quest-list"]');
    this.riftHudCardEl = this.mustQuery('[data-el="rift-hud-card"]');
    this.riftHudTitleEl = this.mustQuery('[data-el="rift-hud-title"]');
    this.riftHudTimerEl = this.mustQuery('[data-el="rift-hud-timer"]');
    this.riftProgressFillEl = this.mustQuery('[data-el="rift-progress-fill"]');
    this.riftProgressTextEl = this.mustQuery('[data-el="rift-progress-text"]');
    this.riftHudHintEl = this.mustQuery('[data-el="rift-hud-hint"]');

    this.bossPanelEl = this.mustQuery('[data-el="boss-panel"]');
    this.bossNameEl = this.mustQuery('[data-el="boss-name"]');
    this.bossLvEl = this.mustQuery('[data-el="boss-lv"]');
    this.bossHpFillEl = this.mustQuery('[data-el="boss-hp-fill"]');
    this.bossHpTextEl = this.mustQuery('[data-el="boss-hp-text"]');
    this.targetFrameEl = this.mustQuery('[data-el="target-frame"]');
    this.targetModPillEl = this.mustQuery('[data-el="target-mod-pill"]');
    this.targetNameEl = this.mustQuery('[data-el="target-name"]');
    this.targetLvEl = this.mustQuery('[data-el="target-lv"]');
    this.targetModDescEl = this.mustQuery('[data-el="target-mod-desc"]');
    this.targetHpFillEl = this.mustQuery('[data-el="target-hp-fill"]');
    this.targetHpTextEl = this.mustQuery('[data-el="target-hp-text"]');
    this.riftResultEl = this.mustQuery('[data-el="rift-result"]');
    this.riftRankSealEl = this.mustQuery('[data-el="rift-rank-seal"]');
    this.riftResultTitleEl = this.mustQuery('[data-el="rift-result-title"]');
    this.riftResultSubEl = this.mustQuery('[data-el="rift-result-sub"]');
    this.riftNextBtn = this.mustQuery('[data-el="rift-next-btn"]') as HTMLButtonElement;
    this.zoneBannerEl = this.mustQuery('[data-el="zone-banner"]');
    this.zoneBannerTitleEl = this.mustQuery('[data-el="zone-banner-title"]');
    this.zoneBannerSubEl = this.mustQuery('[data-el="zone-banner-sub"]');
    this.noticeFeedEl = this.mustQuery('[data-el="notice-feed"]');

    this.compassZonePillEl = this.mustQuery('[data-el="compass-zone-pill"]');
    this.minimapCanvas = this.mustQuery('[data-el="minimap-canvas"]') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.minimapCoordsEl = this.mustQuery('[data-el="minimap-coords"]');
    this.streakBannerEl = this.mustQuery('[data-el="streak-banner"]');
    this.streakCountEl = this.mustQuery('[data-el="streak-count"]');
    this.streakRankEl = this.mustQuery('[data-el="streak-rank"]');
    this.streakFillEl = this.mustQuery('[data-el="streak-fill"]');

    this.npcPromptBtn = this.mustQuery('[data-el="npc-prompt"]') as HTMLButtonElement;
    this.npcPromptTextEl = this.mustQuery('[data-el="npc-prompt-text"]');
    this.fishingPanelEl = this.mustQuery('[data-el="fishing-panel"]');
    this.fishingTitleEl = this.mustQuery('[data-el="fishing-title"]');
    this.fishingTimerEl = this.mustQuery('[data-el="fishing-timer"]');
    this.fishingSweetEl = this.mustQuery('[data-el="fishing-sweet"]');
    this.fishingPerfectEl = this.mustQuery('[data-el="fishing-perfect"]');
    this.fishingCursorEl = this.mustQuery('[data-el="fishing-cursor"]');
    this.respawnPillEl = this.mustQuery('[data-el="respawn-pill"]');
    this.buffsStripEl = this.mustQuery('[data-el="buffs-strip"]');
    this.hpLiquidEl = this.mustQuery('[data-el="hp-liquid"]');
    this.hpValuesEl = this.mustQuery('[data-el="hp-values"]');
    this.mpLiquidEl = this.mustQuery('[data-el="mp-liquid"]');
    this.mpValuesEl = this.mustQuery('[data-el="mp-values"]');
    this.hpPotionBtn = this.mustQuery('[data-el="hp-potion-btn"]') as HTMLButtonElement;
    this.hpPotionCountEl = this.mustQuery('[data-el="hp-potion-count"]');
    this.mpPotionBtn = this.mustQuery('[data-el="mp-potion-btn"]') as HTMLButtonElement;
    this.mpPotionCountEl = this.mustQuery('[data-el="mp-potion-count"]');
    this.expFillEl = this.mustQuery('[data-el="exp-fill"]');
    this.expLabelEl = this.mustQuery('[data-el="exp-label"]');
    this.lootBadgeEl = this.mustQuery('[data-el="loot-badge"]');
    this.autoBtn = this.mustQuery('[data-el="auto-btn"]') as HTMLButtonElement;
    this.autoLabelEl = this.mustQuery('[data-el="auto-label"]');
    this.bagBadgeEl = this.mustQuery('[data-el="bag-badge"]');
    this.attrBadgeEl = this.mustQuery('[data-el="attr-badge"]');
    this.skillBadgeEl = this.mustQuery('[data-el="skill-badge"]');
    this.achBadgeEl = this.mustQuery('[data-el="ach-badge"]');
    this.riftUtilBtn = this.mustQuery('[data-el="rift-util-btn"]') as HTMLButtonElement;
    this.muteBtn = this.mustQuery('[data-el="mute-btn"]') as HTMLButtonElement;
    this.muteIconEl = this.mustQuery('[data-el="mute-icon"]');
    this.muteLabelEl = this.mustQuery('[data-el="mute-label"]');

    this.chatDockEl = this.mustQuery('[data-el="chat-dock"]');
    this.chatOnlineEl = this.mustQuery('[data-el="chat-online"]');
    this.chatFeedEl = this.mustQuery('[data-el="chat-feed"]');
    this.chatInputEl = this.mustQuery('[data-el="chat-input"]') as HTMLInputElement;
    this.chatToggleBtn = this.mustQuery('[data-el="chat-toggle"]') as HTMLButtonElement;

    // Build 4 persistent skill slot buttons once
    const skillBarEl = this.mustQuery('[data-el="skill-bar"]');
    const keys: Array<'1' | '2' | '3' | '4'> = ['1', '2', '3', '4'];
    for (const key of keys) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'skill-slot';
      btn.innerHTML = `
        <span class="skill-key">${key}</span>
        <span class="skill-mana tabular-nums"></span>
        <span class="skill-glyph"></span>
        <span class="skill-name"></span>
        <span class="skill-cd-curtain"></span>
        <span class="skill-cd-text tabular-nums"></span>
        <span class="skill-lock-overlay">${SVG_LOCK}<span class="skill-lock-lv"></span></span>
        <div class="skill-tooltip">
          <div class="skill-tt-head">
            <span class="skill-tt-title"></span>
            <span class="skill-tt-key">[${key}]</span>
          </div>
          <div class="skill-tt-meta"></div>
          <div class="skill-tt-desc"></div>
        </div>
      `;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.actions.castSkill(key);
      });
      skillBarEl.appendChild(btn);

      this.skillSlots.push({
        button: btn,
        keyEl: btn.querySelector('.skill-key') as HTMLElement,
        manaEl: btn.querySelector('.skill-mana') as HTMLElement,
        glyphEl: btn.querySelector('.skill-glyph') as HTMLElement,
        nameEl: btn.querySelector('.skill-name') as HTMLElement,
        cdCurtainEl: btn.querySelector('.skill-cd-curtain') as HTMLElement,
        cdTextEl: btn.querySelector('.skill-cd-text') as HTMLElement,
        lockTextEl: btn.querySelector('.skill-lock-lv') as HTMLElement,
        ttTitleEl: btn.querySelector('.skill-tt-title') as HTMLElement,
        ttMetaEl: btn.querySelector('.skill-tt-meta') as HTMLElement,
        ttDescEl: btn.querySelector('.skill-tt-desc') as HTMLElement,
      });
    }

    // Bind static UI interactions once
    this.mustQuery('[data-role="open-settings"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.openModal('settings');
    });

    this.mustQuery('[data-role="open-leaderboard"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.openModal('leaderboard');
      void this.actions.refreshLeaderboard();
    });

    this.mustQuery('[data-role="open-market"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.openModal('market');
      void this.actions.refreshMarket();
    });

    this.mustQuery('[data-role="open-worldboss"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.openModal('worldboss');
      void this.actions.refreshWorldBoss();
    });

    this.mustQuery('[data-role="open-guild"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.openModal('guild');
      void this.actions.refreshGuilds();
    });

    this.mustQuery('[data-role="switch-character"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.returnToCharacterSelect();
    });

    this.cloudSyncBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void this.actions.syncCloudSaveNow();
    });

    this.mustQuery('[data-role="hero-badge"]').addEventListener('click', () => {
      this.actions.openModal('character');
    });

    this.mustQuery('[data-role="story-tracker"]').addEventListener('click', () => {
      this.actions.openStoryDialog();
    });

    this.mustQuery('[data-role="quest-tracker"]').addEventListener('click', () => {
      this.actions.openModal('bounty');
    });

    this.mustQuery('[data-role="minimap-open"]').addEventListener('click', () => {
      this.actions.openModal('worldmap');
    });

    this.mustQuery('[data-role="minimap-btn"]').addEventListener('click', () => {
      this.actions.openModal('worldmap');
    });

    this.npcPromptBtn.addEventListener('click', () => {
      this.actions.interactNearestNpc();
    });

    this.mustQuery('[data-action="reel-fishing"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.reelFishing();
    });

    this.mustQuery('[data-action="cancel-fishing"]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.actions.cancelFishing();
    });

    this.hpPotionBtn.addEventListener('click', () => {
      this.actions.useHpPotion();
    });

    this.mpPotionBtn.addEventListener('click', () => {
      this.actions.useMpPotion();
    });

    this.mustQuery('[data-action="pickup"]').addEventListener('click', () => {
      this.actions.pickupNearbyLoot();
    });

    this.autoBtn.addEventListener('click', () => {
      this.actions.toggleAutoCombat();
    });

    this.mustQuery('[data-action="inventory"]').addEventListener('click', () => {
      this.actions.openModal('inventory');
    });

    this.mustQuery('[data-action="character"]').addEventListener('click', () => {
      this.actions.openModal('character');
    });

    this.mustQuery('[data-action="skilltree"]').addEventListener('click', () => {
      this.actions.openModal('skilltree');
    });

    this.mustQuery('[data-action="alchemy"]').addEventListener('click', () => {
      this.actions.openModal('alchemy');
    });

    this.mustQuery('[data-action="achievements"]').addEventListener('click', () => {
      this.actions.openModal('achievements');
    });

    this.mustQuery('[data-action="worldmap"]').addEventListener('click', () => {
      this.actions.openModal('worldmap');
    });

    this.riftUtilBtn.addEventListener('click', () => {
      this.actions.openModal('rift');
    });

    this.mustQuery('[data-action="exit-rift"]').addEventListener('click', () => {
      this.actions.exitRift();
    });

    this.mustQuery('[data-action="rift-result-exit"]').addEventListener('click', () => {
      this.actions.exitRift();
    });

    this.riftNextBtn.addEventListener('click', () => {
      if (this.lastRiftMode === 'demon_square') {
        this.actions.enterDemonSquare();
        return;
      }
      const targetTier = this.lastRiftCleared ? this.lastRiftTier + 1 : this.lastRiftTier;
      this.actions.enterRift(Math.max(1, targetTier));
    });

    this.mustQuery('[data-action="town"]').addEventListener('click', () => {
      this.actions.teleportToZone('sanctuary');
    });

    this.muteBtn.addEventListener('click', () => {
      this.actions.toggleMute();
      this.syncMuteState();
    });

    this.chatToggleBtn.addEventListener('click', () => {
      this.chatCollapsed = !this.chatCollapsed;
      this.chatDockEl.classList.toggle('is-collapsed', this.chatCollapsed);
      this.chatToggleBtn.textContent = this.chatCollapsed ? '展开' : '收起';
    });

    const submitWorldChat = () => {
      const txt = this.chatInputEl.value.trim();
      if (!txt) return;
      this.chatInputEl.value = '';
      void this.actions.sendWorldChat(txt);
    };
    this.mustQuery('[data-role="chat-send"]').addEventListener('click', submitWorldChat);
    this.chatInputEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitWorldChat();
      }
    });
  }

  private mustQuery(selector: string): HTMLElement {
    const el = this.root.querySelector(selector);
    if (!el) {
      throw new Error(`HudView missing element: ${selector}`);
    }
    return el as HTMLElement;
  }

  public render(state: WorldState): void {
    if (!state.started) {
      this.root.classList.add('hud-hidden');
      return;
    }
    this.root.classList.remove('hud-hidden');

    const { player } = state;
    const classCfg = HERO_CLASSES[player.classId];
    const zoneCfg = ZONES[state.currentZone];

    // 1. Hero badge
    if (this.lastClassId !== player.classId) {
      this.lastClassId = player.classId;
      const glyphSpan = this.heroEmblemEl.querySelector('[data-el="hero-glyph"]');
      if (glyphSpan) {
        glyphSpan.innerHTML = getClassPortraitSvg(player.classId);
      }
      this.heroEmblemEl.style.borderColor = classCfg.accentColor;
      this.heroClassEl.textContent = classCfg.name;
      this.heroClassEl.style.color = classCfg.accentColor;
      this.syncSkillDefinitions(classCfg.skills);
    }

    this.heroLvEl.textContent = `Lv.${player.level}`;
    this.heroNameEl.textContent = player.guildTag ? `[${player.guildTag}] ${player.name}` : player.name;
    const titleDef = player.activeTitle
      ? TITLE_DEFINITIONS.find((t) => t.id === player.activeTitle)
      : undefined;
    if (titleDef) {
      this.heroTitleEl.textContent = `「${titleDef.name}」`;
      this.heroTitleEl.style.color = titleDef.color;
      this.heroTitleEl.classList.remove('is-hidden');
    } else {
      this.heroTitleEl.classList.add('is-hidden');
    }
    this.heroPowerEl.textContent = `战力 ${player.stats.powerScore.toLocaleString()}`;
    this.heroGoldEl.textContent = `${player.gold.toLocaleString()} 金`;

    if (state.rift.active) {
      const isDemonSq = state.rift.mode === 'demon_square';
      this.zoneNameEl.textContent = isDemonSq
        ? `恶魔广场 · 第 ${state.rift.wave ?? 1}/${state.rift.maxWaves ?? 5} 波`
        : `深渊秘境 · 第 ${state.rift.tier} 层`;
      this.zoneDotEl.className = 'zone-status-dot is-rift';
      this.zoneDangerEl.className = 'hero-zone-danger is-rift';
      this.zoneDangerEl.textContent = isDemonSq ? '5波血潮' : '限时冲层';
    } else {
      this.zoneNameEl.textContent = zoneCfg.name;
      this.zoneDotEl.className = `zone-status-dot ${zoneCfg.safeZone ? 'is-safe' : 'is-danger'}`;
      this.zoneDangerEl.className = `hero-zone-danger ${zoneCfg.safeZone ? 'is-safe' : ''}`;
      this.zoneDangerEl.textContent = zoneCfg.safeZone
        ? '安全区'
        : `推荐 Lv.${zoneCfg.minLevel}-${zoneCfg.maxLevel}`;
    }

    // Cloud / Local save status strip with one-click safe save
    const acct = state.account;
    if (acct.status === 'authenticated' && acct.username) {
      const isDirty = Boolean(acct.cloudDirty);
      this.cloudDotEl.className = `cloud-status-dot ${acct.cloudSyncing ? 'is-syncing' : isDirty ? 'is-dirty' : 'is-online'}`;
      this.cloudLabelEl.textContent = acct.cloudSyncing
        ? `同步中 · ${acct.username}`
        : isDirty
          ? `待同步 · ${acct.username}`
          : `已同步 · ${acct.username}`;
      this.cloudSyncBtn.classList.remove('is-hidden');
      this.cloudSyncBtn.classList.toggle('is-dirty', isDirty && !acct.cloudSyncing);
      this.cloudSyncBtn.textContent = acct.cloudSyncing ? '保存中' : isDirty ? '保存' : '已存';
      this.cloudSyncBtn.disabled = acct.cloudSyncing;
    } else if (acct.status === 'offline') {
      this.cloudDotEl.className = 'cloud-status-dot is-offline';
      this.cloudLabelEl.textContent = '离线本地存档';
      this.cloudSyncBtn.classList.remove('is-hidden');
      this.cloudSyncBtn.classList.remove('is-dirty');
      this.cloudSyncBtn.textContent = '保存';
      this.cloudSyncBtn.disabled = false;
    } else {
      this.cloudDotEl.className = 'cloud-status-dot is-guest';
      this.cloudLabelEl.textContent = '游客本地存档';
      this.cloudSyncBtn.classList.remove('is-hidden');
      this.cloudSyncBtn.classList.remove('is-dirty');
      this.cloudSyncBtn.textContent = '保存';
      this.cloudSyncBtn.disabled = false;
    }

    // 2. Story tracker + Quest tracker OR Greater Rift HUD
    this.renderRiftHud(state);
    if (!state.rift.active) {
      this.renderStoryTracker(state);
      this.renderQuestTracker(state);
    }

    // 3. Boss health bar & non-boss target unit frame
    const bossVisible = this.renderBossBar(state);
    this.renderTargetFrame(state, bossVisible);

    // 4. Zone entry banner
    if (state.zoneBanner && state.zoneBanner.timer > 0) {
      this.zoneBannerEl.classList.remove('is-hidden');
      this.zoneBannerTitleEl.textContent = state.zoneBanner.title;
      this.zoneBannerSubEl.textContent = state.zoneBanner.subtitle;
      const alpha = Math.min(1, state.zoneBanner.timer / 0.6);
      this.zoneBannerEl.style.opacity = alpha.toFixed(2);
    } else {
      this.zoneBannerEl.classList.add('is-hidden');
    }

    // 5. Notice feed & World Chat dock (diff-guarded)
    this.renderNotices(state);
    this.renderWorldChat(state);

    // 6. Circular Compass Minimap + zone pill + coords + Kill Streak Banner
    if (state.rift.active) {
      const isDemonSq = state.rift.mode === 'demon_square';
      this.compassZonePillEl.textContent = isDemonSq
        ? `恶魔广场 ${state.rift.wave ?? 1}/${state.rift.maxWaves ?? 5}`
        : `秘境 第${state.rift.tier}层`;
      this.compassZonePillEl.classList.add('is-rift');
      this.minimapCoordsEl.textContent = isDemonSq ? '恶魔广场' : '深渊秘境';
    } else {
      this.compassZonePillEl.textContent = zoneCfg.name;
      this.compassZonePillEl.classList.remove('is-rift');
      this.minimapCoordsEl.textContent = `X:${Math.round(player.x)} Y:${Math.round(player.y)}`;
    }
    this.drawMinimap(state);
    this.renderKillStreak(state);

    // 7. NPC / Interactable prompt, Interactive Fishing Bar, Active Buffs & Respawn pill
    this.renderFishingBar(state);
    this.renderInteractPrompt(state);
    this.renderActiveBuffs(player.activeBuffs);

    if (state.respawnBannerTimer > 0) {
      this.respawnPillEl.classList.remove('is-hidden');
    } else {
      this.respawnPillEl.classList.add('is-hidden');
    }

    // 8. HP & MP Globes + Low-HP Vignette
    const maxHp = Math.max(1, Math.round(player.stats.maxHp));
    const curHp = Math.max(0, Math.min(maxHp, Math.ceil(player.hp)));
    const hpRatio = player.hp / Math.max(1, player.stats.maxHp);
    const hpPct = (curHp / maxHp) * 100;
    this.hpLiquidEl.style.height = `${hpPct.toFixed(1)}%`;
    this.hpValuesEl.textContent = `${curHp}/${maxHp}`;

    const isLowHp = player.hp > 0 && hpRatio < 0.32;
    this.lowHpVignetteEl.classList.toggle('is-danger', isLowHp);

    const maxMp = Math.max(1, Math.round(player.stats.maxMp));
    const curMp = Math.max(0, Math.min(maxMp, Math.floor(player.mp)));
    const mpPct = (curMp / maxMp) * 100;
    this.mpLiquidEl.style.height = `${mpPct.toFixed(1)}%`;
    this.mpValuesEl.textContent = `${curMp}/${maxMp}`;

    // 9. Potions
    this.hpPotionCountEl.textContent = String(player.hpPotions);
    this.hpPotionBtn.classList.toggle('is-empty', player.hpPotions <= 0);
    this.hpPotionBtn.classList.toggle('is-urgent', isLowHp && player.hpPotions > 0);
    this.mpPotionCountEl.textContent = String(player.mpPotions);
    this.mpPotionBtn.classList.toggle('is-empty', player.mpPotions <= 0);

    // 10. Skills
    this.updateSkillStates(state, classCfg.skills);

    // 11. EXP Bar
    if (player.level >= MAX_LEVEL) {
      this.expFillEl.style.width = '100%';
      this.expLabelEl.textContent = `Lv.${player.level} · 已达满级`;
    } else {
      const expNeed = Math.max(1, player.expToNext);
      const expPct = Math.min(100, (player.exp / expNeed) * 100);
      this.expFillEl.style.width = `${expPct.toFixed(1)}%`;
      this.expLabelEl.textContent = `Lv.${player.level} · EXP ${Math.floor(expPct)}% (${player.exp}/${expNeed})`;
    }

    // 12. Utility bar badges & toggles
    let nearbyLoots = 0;
    for (const loot of state.loots) {
      if (Math.hypot(loot.x - player.x, loot.y - player.y) <= 240) {
        nearbyLoots += 1;
      }
    }
    if (nearbyLoots > 0) {
      this.lootBadgeEl.textContent = String(nearbyLoots);
      this.lootBadgeEl.classList.add('is-visible');
    } else {
      this.lootBadgeEl.classList.remove('is-visible');
    }

    this.autoBtn.classList.toggle('is-active', player.autoCombat);
    this.autoLabelEl.textContent = player.autoCombat ? '挂机中' : '自动挂机';

    const bagCount = player.inventory.length;
    let hasBagUpgrade = false;
    for (const item of player.inventory) {
      const equipped = player.equipment[item.slot];
      if (!equipped || item.powerScore > equipped.powerScore) {
        hasBagUpgrade = true;
        break;
      }
    }

    if (bagCount >= INVENTORY_CAPACITY - 6) {
      this.bagBadgeEl.textContent = `${bagCount}/${INVENTORY_CAPACITY}`;
      this.bagBadgeEl.classList.add('is-visible');
      this.bagBadgeEl.classList.remove('is-upgrade');
    } else if (hasBagUpgrade) {
      this.bagBadgeEl.textContent = '↑';
      this.bagBadgeEl.classList.add('is-visible', 'is-upgrade');
    } else {
      this.bagBadgeEl.classList.remove('is-visible', 'is-upgrade');
    }

    const totalUnspent = player.unspentAttrPoints + player.unspentTalentPoints;
    if (totalUnspent > 0) {
      this.attrBadgeEl.textContent = `+${totalUnspent}`;
      this.attrBadgeEl.classList.add('is-visible');
    } else {
      this.attrBadgeEl.classList.remove('is-visible');
    }

    if (player.unspentSkillPoints > 0) {
      this.skillBadgeEl.textContent = `+${player.unspentSkillPoints}`;
      this.skillBadgeEl.classList.add('is-visible');
    } else {
      this.skillBadgeEl.classList.remove('is-visible');
    }

    const claimableAch = countClaimableAchievements(state);
    if (claimableAch > 0) {
      this.achBadgeEl.textContent = String(claimableAch);
      this.achBadgeEl.classList.add('is-visible');
    } else {
      this.achBadgeEl.classList.remove('is-visible');
    }

    this.riftUtilBtn.classList.toggle('is-active', state.rift.active);

    this.syncMuteState();
  }

  private renderStoryTracker(state: WorldState): void {
    const { story } = state;
    const sig = `${story.chapterIndex}:${story.progress}:${story.completedAll ? 1 : 0}`;
    if (sig === this.lastStorySig) return;
    this.lastStorySig = sig;

    if (story.completedAll) {
      this.storyTrackerEl.classList.remove('is-ready');
      this.storyBodyEl.innerHTML = `
        <div class="story-tracker-header">
          <span>主线战役</span>
          <span style="color:var(--jade)">全章通关 [J]</span>
        </div>
        <div class="story-tracker-title">圣域重光 · 传奇归来</div>
        <div class="story-tracker-row" style="margin-bottom:0">
          <span class="story-tracker-obj">点击回顾战役或开启深渊秘境</span>
        </div>
      `;
      return;
    }

    const chapter = STORY_CHAPTERS[Math.min(story.chapterIndex, STORY_CHAPTERS.length - 1)];
    if (!chapter) return;

    const ready = story.progress >= chapter.requiredCount;
    const clampedProg = Math.min(chapter.requiredCount, story.progress);
    const pct = Math.min(100, Math.round((clampedProg / Math.max(1, chapter.requiredCount)) * 100));

    this.storyTrackerEl.classList.toggle('is-ready', ready);
    this.storyBodyEl.innerHTML = `
      <div class="story-tracker-header">
        <span>主线剧情 · ${chapter.chapterNum}/${STORY_CHAPTERS.length}</span>
        <span class="quest-tracker-hint">[J] 对话</span>
      </div>
      <div class="story-tracker-title">${escapeHtml(chapter.title)}</div>
      <div class="story-tracker-row">
        <span class="story-tracker-obj">${escapeHtml(chapter.objectiveText)}</span>
        ${
          ready
            ? '<span class="story-ready-pill">可推进！点击对话</span>'
            : `<span class="quest-mini-status tabular-nums">${clampedProg}/${chapter.requiredCount}</span>`
        }
      </div>
      <div class="quest-mini-bar">
        <div class="quest-mini-bar-fill ${ready ? 'is-done' : ''}" style="width:${pct}%"></div>
      </div>
    `;
  }

  private renderRiftHud(state: WorldState): void {
    const { rift } = state;
    if (!rift.active) {
      this.storyTrackerEl.classList.remove('is-hidden');
      this.questTrackerEl.classList.remove('is-hidden');
      this.riftHudCardEl.classList.add('is-hidden');
      this.riftResultEl.classList.add('is-hidden');
      return;
    }

    this.lastRiftTier = rift.tier;
    this.lastRiftCleared = rift.cleared;
    this.lastRiftMode = rift.mode === 'demon_square' ? 'demon_square' : 'rift';
    const isDemonSquare = this.lastRiftMode === 'demon_square';

    this.storyTrackerEl.classList.add('is-hidden');
    this.questTrackerEl.classList.add('is-hidden');
    this.riftHudCardEl.classList.remove('is-hidden');

    this.riftHudTitleEl.textContent = isDemonSquare
      ? `恶魔广场 · 第 ${rift.wave ?? 1}/${rift.maxWaves ?? 5} 波`
      : `深渊秘境 · 第 ${rift.tier} 层`;
    this.riftHudTimerEl.textContent = formatClock(rift.timeLeft);
    this.riftHudTimerEl.classList.toggle(
      'is-critical',
      !rift.cleared && (rift.timeLeft < 30 || rift.failed),
    );

    const pct = rift.cleared || rift.guardianSpawned ? 100 : Math.max(0, Math.min(100, rift.progress));
    this.riftProgressFillEl.style.width = `${pct.toFixed(1)}%`;
    this.riftProgressFillEl.classList.toggle('is-guardian', rift.guardianSpawned && !rift.cleared && !rift.failed);
    this.riftProgressFillEl.classList.toggle('is-cleared', rift.cleared);

    if (rift.cleared) {
      this.riftProgressTextEl.textContent = isDemonSquare ? '恶魔广场 5 波通关！' : '秘境已通关！';
      this.riftHudHintEl.textContent = isDemonSquare ? '已获得大量圣翼材料与传奇战利品' : '拾取满地战利品后可继续冲层';
    } else if (rift.failed) {
      this.riftProgressTextEl.textContent = isDemonSquare ? '恶魔广场超时' : '秘境挑战超时';
      this.riftHudHintEl.textContent = '提升战力或套装后再战';
    } else if (isDemonSquare) {
      this.riftProgressTextEl.textContent = `波次 ${rift.wave ?? 1}/${rift.maxWaves ?? 5} · 剩余 ${state.enemies.length} 怪`;
      this.riftHudHintEl.textContent = (rift.wave ?? 1) === 3 ? '击杀黄金哥布林群赢取宝石与金币！' : '每清 1 波奖励洛克之羽，第 5 波必爆传奇';
    } else if (rift.guardianSpawned) {
      this.riftProgressTextEl.textContent = '秘境守护者已现身！';
      this.riftHudHintEl.textContent = '斩杀秘境守护者即可通关';
    } else {
      this.riftProgressTextEl.textContent = `秘境进度 ${Math.floor(pct)}%`;
      this.riftHudHintEl.textContent = '清剿魔潮召唤秘境守护者';
    }

    if (rift.cleared || rift.failed) {
      this.riftResultEl.classList.remove('is-hidden');
      this.riftResultEl.classList.toggle('is-failed', rift.failed && !rift.cleared);

      if (rift.cleared) {
        const rank = rift.rank ?? 'B';
        this.riftRankSealEl.textContent = rank;
        this.riftRankSealEl.className = `rift-rank-seal rank-${rank}`;
        this.riftResultTitleEl.textContent = isDemonSquare
          ? '恶魔广场 · 5波血潮通关！'
          : `深渊秘境第 ${rift.tier} 层 通关！`;
        this.riftResultSubEl.textContent = isDemonSquare
          ? `通关用时 ${formatClock(rift.clearTime)} · 评价 ${rank} 级 · 已奖励洛克之羽、玛雅宝石与传奇装备`
          : `通关用时 ${formatClock(rift.clearTime)} · 评价 ${rank} 级 · 可自由拾取掉落后再继续`;
        this.riftNextBtn.textContent = isDemonSquare ? '再战恶魔广场' : `挑战第 ${rift.tier + 1} 层`;
      } else {
        this.riftRankSealEl.textContent = '×';
        this.riftRankSealEl.className = 'rift-rank-seal rank-F';
        this.riftResultTitleEl.textContent = isDemonSquare ? '恶魔广场挑战超时' : `第 ${rift.tier} 层 挑战超时`;
        this.riftResultSubEl.textContent = '限时已到，可重试或返回勇者庇护城强化装备';
        this.riftNextBtn.textContent = isDemonSquare ? '重新挑战恶魔广场' : `重试第 ${rift.tier} 层`;
      }
    } else {
      this.riftResultEl.classList.add('is-hidden');
    }
  }

  private syncSkillDefinitions(skills: SkillDefinition[]): void {
    for (let i = 0; i < this.skillSlots.length; i++) {
      const ref = this.skillSlots[i];
      const skill = skills[i];
      if (!skill) continue;

      ref.keyEl.textContent = skill.key;
      ref.manaEl.textContent = String(skill.manaCost);
      ref.glyphEl.innerHTML = getSkillIconSvg(skill.id);
      ref.glyphEl.style.color = skill.accentColor;
      ref.glyphEl.style.filter = `drop-shadow(0 0 6px ${skill.color})`;
      ref.nameEl.textContent = skill.name;
      ref.lockTextEl.textContent = `Lv.${skill.unlockLevel}`;

      ref.ttTitleEl.textContent = skill.name;
      ref.ttMetaEl.textContent = `法力 ${skill.manaCost} · 冷却 ${skill.cooldown}秒 · Lv.${skill.unlockLevel} 解锁`;
      ref.ttDescEl.textContent = skill.description;
    }
  }

  private updateSkillStates(state: WorldState, skills: SkillDefinition[]): void {
    const { player } = state;
    const cdrScale = Math.max(0.4, 1 - player.stats.cdr / 100);

    for (let i = 0; i < this.skillSlots.length; i++) {
      const ref = this.skillSlots[i];
      const skill = skills[i];
      if (!skill) continue;

      const locked = player.level < skill.unlockLevel;
      const cd = Math.max(0, player.skillCooldowns[skill.id] ?? 0);
      const effectiveMaxCd = Math.max(0.2, skill.cooldown * cdrScale);
      const oom = !locked && player.mp < skill.manaCost;
      const active = skill.kind === 'whirlwind' && player.whirlwindTimer > 0;

      ref.button.classList.toggle('is-locked', locked);
      ref.button.classList.toggle('is-oom', oom);
      ref.button.classList.toggle('is-cooldown', !locked && cd > 0.05);
      ref.button.classList.toggle('is-active', active);

      if (!locked && cd > 0.05) {
        const pct = Math.min(100, (cd / effectiveMaxCd) * 100);
        ref.cdCurtainEl.style.height = `${pct.toFixed(1)}%`;
        ref.cdTextEl.textContent = cd >= 10 ? String(Math.ceil(cd)) : cd.toFixed(1);
      } else {
        ref.cdCurtainEl.style.height = '0%';
        ref.cdTextEl.textContent = '';
      }
    }
  }

  private renderQuestTracker(state: WorldState): void {
    const sig = state.quests
      .map((q) => `${q.id}:${q.progress}:${q.completed ? 1 : 0}:${q.claimed ? 1 : 0}`)
      .join('|');
    if (sig === this.lastQuestSig) return;
    this.lastQuestSig = sig;

    const entries = QUEST_DEFINITIONS.map((def) => {
      const prog = state.quests.find((q) => q.id === def.id) ?? {
        id: def.id,
        progress: 0,
        completed: false,
        claimed: false,
      };
      return { def, prog };
    }).filter((e) => !e.prog.claimed);

    // Claimable quests surface first
    entries.sort((a, b) => Number(b.prog.completed) - Number(a.prog.completed));
    const visible = entries.slice(0, 3);

    if (visible.length === 0) {
      this.questListEl.innerHTML = `<div class="quest-mini-empty">全部圣域悬赏已完成</div>`;
      return;
    }

    this.questListEl.innerHTML = visible
      .map(({ def, prog }) => {
        const pct = Math.min(100, Math.round((prog.progress / def.requiredCount) * 100));
        const statusHtml = prog.completed
          ? `<span class="quest-mini-status is-claimable">可领取</span>`
          : `<span class="quest-mini-status tabular-nums">${prog.progress}/${def.requiredCount}</span>`;
        return `
          <div class="quest-mini-item">
            <div class="quest-mini-row">
              <span class="quest-mini-title">${escapeHtml(def.title)}</span>
              ${statusHtml}
            </div>
            <div class="quest-mini-bar">
              <div class="quest-mini-bar-fill ${prog.completed ? 'is-done' : ''}" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  private renderBossBar(state: WorldState): boolean {
    const boss = this.findFeaturedBoss(state);
    if (!boss) {
      this.bossPanelEl.classList.add('is-hidden');
      return false;
    }
    this.bossPanelEl.classList.remove('is-hidden');
    this.bossNameEl.textContent = boss.name;
    this.bossLvEl.textContent = `Lv.${boss.level}`;
    const maxHp = Math.max(1, boss.maxHp);
    const curHp = Math.max(0, Math.ceil(boss.hp));
    const pct = Math.max(0, Math.min(100, (boss.hp / maxHp) * 100));
    this.bossHpFillEl.style.width = `${pct.toFixed(1)}%`;
    this.bossHpTextEl.textContent = `${curHp.toLocaleString()} / ${Math.ceil(maxHp).toLocaleString()} (${Math.ceil(pct)}%)`;
    return true;
  }

  private renderTargetFrame(state: WorldState, bossVisible: boolean): void {
    if (bossVisible || !state.selectedTargetId) {
      this.targetFrameEl.classList.add('is-hidden');
      return;
    }

    const enemy = state.enemies.find(
      (e) => e.id === state.selectedTargetId && e.tier !== 'boss' && e.hp > 0,
    );
    if (!enemy) {
      this.targetFrameEl.classList.add('is-hidden');
      return;
    }

    this.targetFrameEl.classList.remove('is-hidden');
    const isElite = enemy.tier === 'elite';
    this.targetFrameEl.classList.toggle('is-elite', isElite);
    this.targetNameEl.textContent = enemy.name;
    this.targetLvEl.textContent = `Lv.${enemy.level}`;

    const modMeta =
      isElite && enemy.eliteModifier ? ELITE_MODIFIER_META[enemy.eliteModifier] : null;
    if (modMeta) {
      this.targetModPillEl.textContent = modMeta.label;
      this.targetModPillEl.style.color = modMeta.color;
      this.targetModPillEl.style.borderColor = modMeta.color;
      this.targetModPillEl.classList.add('is-visible');
      this.targetModDescEl.textContent = `${modMeta.label}词缀：${modMeta.description}`;
      this.targetModDescEl.classList.add('is-visible');
    } else {
      this.targetModPillEl.classList.remove('is-visible');
      this.targetModDescEl.classList.remove('is-visible');
    }

    const maxHp = Math.max(1, enemy.maxHp);
    const curHp = Math.max(0, Math.ceil(enemy.hp));
    const pct = Math.max(0, Math.min(100, (enemy.hp / maxHp) * 100));
    this.targetHpFillEl.style.width = `${pct.toFixed(1)}%`;
    this.targetHpTextEl.textContent = `${curHp.toLocaleString()} / ${Math.ceil(maxHp).toLocaleString()}`;
  }

  private findFeaturedBoss(state: WorldState): EnemyEntity | null {
    const { player } = state;
    if (state.selectedTargetId) {
      const selected = state.enemies.find(
        (e) => e.id === state.selectedTargetId && e.tier === 'boss' && e.hp > 0,
      );
      if (selected) return selected;
    }

    let nearest: EnemyEntity | null = null;
    let bestDist = 900;
    for (const enemy of state.enemies) {
      if (enemy.tier !== 'boss' || enemy.hp <= 0) continue;
      const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
      if (dist <= bestDist) {
        bestDist = dist;
        nearest = enemy;
      }
    }
    return nearest;
  }

  private renderNotices(state: WorldState): void {
    const recent = state.notices.slice(-4);
    const sig = recent.map((n) => `${n.id}:${n.tone}`).join('|');
    if (sig === this.lastNoticeSig) return;
    this.lastNoticeSig = sig;

    this.noticeFeedEl.innerHTML = recent
      .map(
        (n) => `<div class="notice-toast tone-${n.tone}">${escapeHtml(n.text)}</div>`,
      )
      .join('');
  }

  private renderWorldChat(state: WorldState): void {
    const count = Math.max(1, state.onlineCount || 1);
    this.chatOnlineEl.textContent = `在线 ${count} 人`;

    const msgs = state.worldChat.slice(-14);
    const sig = msgs.map((m) => m.id).join('|');
    if (sig === this.lastChatSig) return;
    this.lastChatSig = sig;

    if (msgs.length === 0) {
      this.chatFeedEl.innerHTML = `<div class="world-chat-line is-sys">连接云端服务器后即可实时同屏互动与世界聊天。</div>`;
      return;
    }

    this.chatFeedEl.innerHTML = msgs
      .map((m) => {
        if (m.kind === 'broadcast') {
          return `<div class="world-chat-line is-broadcast"><strong>【${escapeHtml(m.senderName)}】</strong>${escapeHtml(m.text)}</div>`;
        }
        const clsColor = m.classId ? HERO_CLASSES[m.classId]?.accentColor ?? '#9ef4ff' : '#9ef4ff';
        return `<div class="world-chat-line"><strong style="color:${clsColor}">${escapeHtml(m.senderName)}：</strong>${escapeHtml(m.text)}</div>`;
      })
      .join('');
    this.chatFeedEl.scrollTop = this.chatFeedEl.scrollHeight;
  }

  private findNearestNpc(state: WorldState, maxDist: number): { npc: NpcEntity; dist: number } | null {
    let best: NpcEntity | null = null;
    let bestD = maxDist;
    for (const npc of state.npcs) {
      const d = Math.hypot(npc.x - state.player.x, npc.y - state.player.y);
      if (d <= bestD) {
        bestD = d;
        best = npc;
      }
    }
    return best ? { npc: best, dist: bestD } : null;
  }

  private findNearestInteractable(
    state: WorldState,
    maxDist: number,
  ): { item: WorldInteractable; dist: number } | null {
    let best: WorldInteractable | null = null;
    let bestD = maxDist;
    for (const item of state.interactables) {
      if (item.opened) continue;
      const d = Math.hypot(item.x - state.player.x, item.y - state.player.y);
      if (d <= bestD) {
        bestD = d;
        best = item;
      }
    }
    return best ? { item: best, dist: bestD } : null;
  }

  private renderFishingBar(state: WorldState): void {
    const sess = state.fishing;
    if (!sess || !sess.active || state.activeModal !== 'none') {
      this.fishingPanelEl.classList.add('is-hidden');
      return;
    }
    this.fishingPanelEl.classList.remove('is-hidden');
    const remain = Math.max(0, sess.maxDuration - sess.elapsed);
    this.fishingTitleEl.textContent = `垂钓中 · ${sess.spotName}`;
    this.fishingTimerEl.textContent = `${remain.toFixed(1)}s`;
    this.fishingSweetEl.style.left = `${(sess.sweetStart * 100).toFixed(2)}%`;
    this.fishingSweetEl.style.width = `${((sess.sweetEnd - sess.sweetStart) * 100).toFixed(2)}%`;
    this.fishingPerfectEl.style.left = `${(sess.perfectStart * 100).toFixed(2)}%`;
    this.fishingPerfectEl.style.width = `${((sess.perfectEnd - sess.perfectStart) * 100).toFixed(2)}%`;
    this.fishingCursorEl.style.left = `${(sess.cursor * 100).toFixed(2)}%`;
    const inPerfect = sess.cursor >= sess.perfectStart && sess.cursor <= sess.perfectEnd;
    const inGood = sess.cursor >= sess.sweetStart && sess.cursor <= sess.sweetEnd;
    this.fishingCursorEl.classList.toggle('is-perfect', inPerfect);
    this.fishingCursorEl.classList.toggle('is-good', !inPerfect && inGood);
  }

  private renderInteractPrompt(state: WorldState): void {
    if (state.activeModal !== 'none' || state.fishing?.active) {
      this.npcPromptBtn.classList.add('is-hidden');
      return;
    }

    const nearNpc = this.findNearestNpc(state, 130);
    const nearInter = this.findNearestInteractable(state, 115);

    if (nearNpc && (!nearInter || nearNpc.dist <= nearInter.dist)) {
      this.npcPromptBtn.classList.remove('is-hidden', 'is-interactable', 'is-chest');
      this.npcPromptTextEl.textContent = `与 ${nearNpc.npc.name} 交谈（${nearNpc.npc.title}）`;
      return;
    }

    if (nearInter) {
      const { item } = nearInter;
      this.npcPromptBtn.classList.remove('is-hidden');
      this.npcPromptBtn.classList.toggle('is-chest', item.kind === 'chest');
      this.npcPromptBtn.classList.toggle('is-interactable', item.kind === 'shrine');
      if (item.kind === 'chest') {
        this.npcPromptTextEl.textContent = `开启 ${item.name}`;
      } else if (item.kind === 'herb') {
        this.npcPromptTextEl.textContent = `采集 ${item.name}（采药）`;
      } else if (item.kind === 'fishing_spot') {
        this.npcPromptTextEl.textContent = `抛竿垂钓 · ${item.name}`;
      } else {
        const meta = item.shrineKind ? SHRINE_META[item.shrineKind] : null;
        this.npcPromptTextEl.textContent = meta
          ? `激活 ${item.name}（${meta.description}）`
          : `激活 ${item.name}`;
      }
      return;
    }

    this.npcPromptBtn.classList.add('is-hidden');
  }

  private renderActiveBuffs(buffs: ActiveBuff[]): void {
    const active = buffs.filter((b) => b.timer > 0);
    if (active.length === 0) {
      if (this.lastBuffSig !== '') {
        this.lastBuffSig = '';
        this.buffRefs.clear();
        this.buffsStripEl.innerHTML = '';
        this.buffsStripEl.classList.add('is-hidden');
      }
      return;
    }

    this.buffsStripEl.classList.remove('is-hidden');
    const sig = active.map((b) => b.kind).join('|');
    if (sig !== this.lastBuffSig) {
      this.lastBuffSig = sig;
      this.buffRefs.clear();
      this.buffsStripEl.innerHTML = '';

      for (const buff of active) {
        const pill = document.createElement('div');
        pill.className = 'buff-pill';
        pill.style.setProperty('--buff-color', buff.color);
        pill.title = `${buff.name}：${buff.description}`;
        pill.innerHTML = `
          <span class="buff-glyph">${SHRINE_GLYPHS[buff.kind]}</span>
          <span class="buff-name">${escapeHtml(buff.name)}</span>
          <span class="buff-time tabular-nums"></span>
          <span class="buff-bar-track"><span class="buff-bar-fill"></span></span>
        `;
        this.buffsStripEl.appendChild(pill);
        this.buffRefs.set(buff.kind, {
          timeEl: pill.querySelector('.buff-time') as HTMLElement,
          fillEl: pill.querySelector('.buff-bar-fill') as HTMLElement,
        });
      }
    }

    for (const buff of active) {
      const ref = this.buffRefs.get(buff.kind);
      if (!ref) continue;
      ref.timeEl.textContent = `${Math.ceil(buff.timer)}s`;
      const pct = Math.max(0, Math.min(100, (buff.timer / Math.max(0.1, buff.maxTimer)) * 100));
      ref.fillEl.style.width = `${pct.toFixed(1)}%`;
    }
  }

  private renderKillStreak(state: WorldState): void {
    const { killStreak, killStreakTimer } = state.player;
    if (killStreak < 3 || killStreakTimer <= 0) {
      this.streakBannerEl.classList.add('is-hidden');
      this.maxStreakTimerSeen = 6;
      return;
    }

    if (killStreakTimer > this.maxStreakTimerSeen) {
      this.maxStreakTimerSeen = killStreakTimer;
    }

    let rankLabel = '连击';
    let rankClass = 'rank-1';
    if (killStreak >= 30) {
      rankLabel = '毁天灭地';
      rankClass = 'rank-4';
    } else if (killStreak >= 15) {
      rankLabel = '无双';
      rankClass = 'rank-3';
    } else if (killStreak >= 8) {
      rankLabel = '屠戮';
      rankClass = 'rank-2';
    }

    this.streakBannerEl.className = `streak-banner ${rankClass}`;
    this.streakCountEl.textContent = `${killStreak} 连斩`;
    this.streakRankEl.textContent = rankLabel;
    const pct = Math.max(0, Math.min(100, (killStreakTimer / Math.max(1, this.maxStreakTimerSeen)) * 100));
    this.streakFillEl.style.width = `${pct.toFixed(1)}%`;
  }

  private syncMuteState(): void {
    const muted = this.actions.isMuted();
    if (muted === this.lastMuted) return;
    this.lastMuted = muted;
    this.muteIconEl.innerHTML = muted ? SVG_SOUND_OFF : SVG_SOUND_ON;
    this.muteLabelEl.textContent = muted ? '静音' : '音效';
    this.muteBtn.classList.toggle('is-active', !muted);
  }

  private getActiveStoryTargetPos(state: WorldState): Vec2 | null {
    const { story } = state;
    if (story.completedAll) return null;
    const chapter = STORY_CHAPTERS[Math.min(story.chapterIndex, STORY_CHAPTERS.length - 1)];
    if (!chapter) return null;

    if (chapter.kind === 'talk_npc' || story.progress >= chapter.requiredCount) {
      const npc =
        state.npcs.find((n) => chapter.speakerName.includes(n.name.split('·')[1] ?? n.name)) ??
        state.npcs.find((n) => n.role === 'bounty');
      return npc ? { x: npc.x, y: npc.y } : { x: 760, y: 500 };
    }

    if (chapter.kind === 'kill_boss' && chapter.targetTemplateId) {
      const camp = INITIAL_CAMPS.find((c) => c.templateIds.includes(chapter.targetTemplateId!));
      if (camp) return { x: camp.x, y: camp.y };
    }

    if (chapter.targetZone) {
      return ZONES[chapter.targetZone].waypoint;
    }

    return null;
  }

  private drawMinimap(state: WorldState): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;

    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;

    if (state.rift.active) {
      this.drawRiftMinimap(ctx, w, h, state);
      return;
    }

    const { player } = state;
    const cx = w / 2;
    const cy = h / 2;
    const radarR = Math.min(w, h) / 2;
    const zoom = 2.05;
    const pxPerWorldX = (w / WORLD_WIDTH) * zoom;
    const pxPerWorldY = (h / WORLD_HEIGHT) * zoom;
    const toRadarX = (wx: number) => cx + (wx - player.x) * pxPerWorldX;
    const toRadarY = (wy: number) => cy + (wy - player.y) * pxPerWorldY;
    const pulse = 0.65 + 0.35 * Math.sin(state.time * 6);

    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.clip();

    // 1. Dark abyss margin + player-centered scrolling hand-drawn parchment cartography
    ctx.fillStyle = '#0e0b0d';
    ctx.fillRect(0, 0, w, h);

    const art = getWorldMapArtCanvas();
    ctx.drawImage(
      art,
      cx - player.x * pxPerWorldX,
      cy - player.y * pxPerWorldY,
      WORLD_WIDTH * pxPerWorldX,
      WORLD_HEIGHT * pxPerWorldY,
    );

    // 2. Waypoints
    for (const wp of state.waypoints) {
      const wx = toRadarX(wp.x);
      const wy = toRadarY(wp.y);
      if (Math.hypot(wx - cx, wy - cy) > radarR + 6) continue;
      const unlocked = wp.id === 'sanctuary' || player.unlockedWaypoints.includes(wp.id);

      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = unlocked ? '#6ce0ff' : '#5e5a64';
      ctx.strokeStyle = unlocked ? '#ffffff' : '#2a2630';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.strokeRect(-3.5, -3.5, 7, 7);
      ctx.restore();
    }

    // 3. NPCs
    for (const npc of state.npcs) {
      const nx = toRadarX(npc.x);
      const ny = toRadarY(npc.y);
      if (Math.hypot(nx - cx, ny - cy) > radarR + 5) continue;
      ctx.fillStyle = '#ffd65c';
      ctx.strokeStyle = '#241808';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(nx, ny, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 4. Unopened Chests & Shrines
    for (const inter of state.interactables) {
      if (inter.opened) continue;
      const ix = toRadarX(inter.x);
      const iy = toRadarY(inter.y);
      if (Math.hypot(ix - cx, iy - cy) > radarR + 6) continue;

      if (inter.kind === 'chest') {
        ctx.save();
        ctx.translate(ix, iy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#ffd85e';
        ctx.strokeStyle = '#fff9d6';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
        ctx.restore();
      } else {
        const shrineColor = (inter.shrineKind && SHRINE_META[inter.shrineKind]?.color) || '#4de0ff';
        const rOuter = 5 + pulse * 1;
        const rInner = 2;
        ctx.save();
        ctx.translate(ix, iy);
        ctx.fillStyle = shrineColor;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? rOuter : rInner;
          const a = (i * Math.PI) / 4;
          if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Loot beacons (set / legendary / epic)
    for (const loot of state.loots) {
      if (loot.kind !== 'equipment' || !loot.item) continue;
      const lx = toRadarX(loot.x);
      const ly = toRadarY(loot.y);
      if (Math.hypot(lx - cx, ly - cy) > radarR + 5) continue;

      if (loot.item.setId) {
        ctx.fillStyle = `rgba(78, 255, 162, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (loot.item.rarity === 'legendary') {
        ctx.fillStyle = `rgba(255, 138, 36, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(lx, ly, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff0b3';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(lx - 4.5, ly);
        ctx.lineTo(lx + 4.5, ly);
        ctx.moveTo(lx, ly - 4.5);
        ctx.lineTo(lx, ly + 4.5);
        ctx.stroke();
      } else if (loot.item.rarity === 'epic') {
        ctx.fillStyle = '#c678ff';
        ctx.beginPath();
        ctx.arc(lx, ly, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Enemies (nearby normal/elite + bosses)
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      const ex = toRadarX(enemy.x);
      const ey = toRadarY(enemy.y);
      const distPx = Math.hypot(ex - cx, ey - cy);

      if (enemy.tier === 'boss') {
        if (distPx <= radarR - 5) {
          ctx.fillStyle = '#ff3b30';
          ctx.beginPath();
          ctx.arc(ex, ey, 4.8 + pulse * 1.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffd88a';
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
        continue;
      }

      if (distPx > radarR - 2) continue;

      ctx.fillStyle = enemy.tier === 'elite' ? '#d47cff' : '#e04e4e';
      ctx.beginPath();
      ctx.arc(ex, ey, enemy.tier === 'elite' ? 3.1 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. Active Main Story Objective Beacon (clamps to compass edge if outside view)
    const storyPos = this.getActiveStoryTargetPos(state);
    if (storyPos) {
      const sx = toRadarX(storyPos.x);
      const sy = toRadarY(storyPos.y);
      const dx = sx - cx;
      const dy = sy - cy;
      const d = Math.hypot(dx, dy);

      if (d > 10) {
        const clamped = d > radarR - 10;
        const bx = clamped ? cx + (dx / d) * (radarR - 10) : sx;
        const by = clamped ? cy + (dy / d) * (radarR - 10) : sy;

        ctx.save();
        ctx.translate(bx, by);
        if (clamped) {
          ctx.rotate(Math.atan2(dy, dx));
          ctx.fillStyle = '#ffe278';
          ctx.strokeStyle = '#332006';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(6, 0);
          ctx.lineTo(-3.5, -4);
          ctx.lineTo(-2, 0);
          ctx.lineTo(-3.5, 4);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.strokeStyle = `rgba(255, 224, 108, ${pulse.toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, 6 + pulse * 2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#ffe580';
          ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
        }
        ctx.restore();
      }
    }

    // 8. Golden Player Directional Arrow centered in compass
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(player.facing);
    ctx.fillStyle = '#ffe78f';
    ctx.strokeStyle = '#1b1106';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, -4.6);
    ctx.lineTo(-2.6, 0);
    ctx.lineTo(-5, 4.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 9. Subtle inner glass vignette
    const vig = ctx.createRadialGradient(cx, cy, radarR * 0.62, cx, cy, radarR);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(6, 5, 8, 0.56)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
  }

  private drawRiftMinimap(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: WorldState,
  ): void {
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;
    const radarR = Math.min(w, h) / 2;
    const arenaPxR = radarR * 0.88;
    const scale = arenaPxR / RIFT_ARENA.radius;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.clip();

    // Cosmic Abyssal Rift Sanctum
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radarR);
    grad.addColorStop(0, '#311a4f');
    grad.addColorStop(0.68, '#1a0f2c');
    grad.addColorStop(1, '#0c0714');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Concentric arcane rune rings
    ctx.strokeStyle = 'rgba(180, 118, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, arenaPxR * 0.52, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(210, 152, 255, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, arenaPxR, 0, Math.PI * 2);
    ctx.stroke();

    const pulse = 0.65 + 0.35 * Math.sin(state.time * 6);
    const toMapX = (wx: number) => cx + (wx - RIFT_ARENA.centerX) * scale;
    const toMapY = (wy: number) => cy + (wy - RIFT_ARENA.centerY) * scale;

    // Loot beacons
    for (const loot of state.loots) {
      if (loot.kind !== 'equipment' || !loot.item) continue;
      const lx = toMapX(loot.x);
      const ly = toMapY(loot.y);
      if (loot.item.setId) {
        ctx.fillStyle = `rgba(78, 255, 162, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(lx, ly, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (loot.item.rarity === 'legendary') {
        ctx.fillStyle = `rgba(255, 138, 36, ${pulse.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(lx, ly, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (loot.item.rarity === 'epic') {
        ctx.fillStyle = '#c678ff';
        ctx.beginPath();
        ctx.arc(lx, ly, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Rift enemies & Guardian boss
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      const ex = toMapX(enemy.x);
      const ey = toMapY(enemy.y);
      if (enemy.tier === 'boss') {
        ctx.fillStyle = '#ff3b30';
        ctx.beginPath();
        ctx.arc(ex, ey, 5 + pulse * 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffd88a';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fillStyle = enemy.tier === 'elite' ? '#d47cff' : '#e05252';
        ctx.beginPath();
        ctx.arc(ex, ey, enemy.tier === 'elite' ? 2.9 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Golden-emerald Player arrow
    const px = toMapX(state.player.x);
    const py = toMapY(state.player.y);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(state.player.facing);
    ctx.fillStyle = '#ffe78f';
    ctx.strokeStyle = '#0a1f14';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(7, 0);
    ctx.lineTo(-4.5, -4);
    ctx.lineTo(-2.4, 0);
    ctx.lineTo(-4.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  public destroy(): void {
    this.root.remove();
  }
}
