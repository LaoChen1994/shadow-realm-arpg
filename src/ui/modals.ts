import {
  ACHIEVEMENT_DEFINITIONS,
  ALCHEMY_RECIPES,
  ENEMY_TEMPLATES,
  EQUIP_SLOTS,
  GEM_DEFINITIONS,
  GEM_ORDER,
  getReforgeCost,
  HERO_CLASSES,
  HP_POTION_COST,
  INITIAL_CAMPS,
  INITIAL_NPCS,
  INVENTORY_CAPACITY,
  ITEM_SET_ORDER,
  ITEM_SETS,
  KANAI_EXTRACT_COST,
  LIFE_MATERIALS,
  LIFE_MATERIAL_ORDER,
  MAX_CHARACTER_SLOTS,
  MAX_ENHANCE_LEVEL,
  MAX_KANAI_POWERS,
  MAX_LEVEL,
  MP_POTION_COST,
  QUEST_DEFINITIONS,
  RARITY_META,
  RIFT_ARENA,
  SHARED_STASH_CAPACITY,
  SHRINE_META,
  SKILL_TREE_NODES,
  SKILL_TREE_RESET_COST,
  SLOT_META,
  STORY_CHAPTERS,
  TALENT_DEFINITIONS,
  TALENT_RESET_COST,
  TAVERN_MEALS,
  TAVERN_RUMORS,
  TITLE_DEFINITIONS,
  WING_TIERS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONE_ORDER,
  ZONES,
} from '../shared/config.ts';
import type {
  AchievementCategory,
  ActiveModal,
  AlchemyRecipeId,
  EquipmentItem,
  EquipSlot,
  GameActions,
  GemKind,
  HeroClassId,
  ItemAffix,
  PlayerSettings,
  PrimaryAttrKey,
  SkillBranchId,
  TalentId,
  TavernMealId,
  TitleId,
  Vec2,
  WorldState,
  ZoneId,
} from '../shared/types.ts';
import { getWorldMapArtCanvas } from './mapArt.ts';
import {
  getClassPortraitSvg,
  getEquipSlotIconSvg,
  getNpcPortraitSvg,
  getSkillIconSvg,
  getTalentIconSvg,
} from './icons.ts';
import {
  createDefaultLifeMaterials,
  createDefaultLifeSkills,
  createDefaultLifeStats,
  getAchievementCurrentValue,
  lifeXpForNextLevel,
} from '../core/engine.ts';

const CLASS_ORDER: HeroClassId[] = ['warrior', 'mage', 'summoner'];

const ATTR_META: Array<{ key: PrimaryAttrKey; label: string; code: string; desc: string }> = [
  { key: 'str', label: '力量', code: 'STR', desc: '提升物理攻击力与少量生命上限（狂战士主属性）' },
  { key: 'agi', label: '敏捷', code: 'AGI', desc: '提升暴击率、攻击速度与移动速度' },
  { key: 'int', label: '智力', code: 'INT', desc: '提升法术与召唤强度、法力上限与冷却缩减（法师 / 召唤师主属性）' },
  { key: 'vit', label: '体力', code: 'VIT', desc: '大幅提升生命上限与物理防御力，增强生存能力' },
];

const TALENT_CATEGORY_LABELS: Record<'offense' | 'defense' | 'utility', string> = {
  offense: '进攻',
  defense: '生存',
  utility: '奇遇',
};

const SVG_CREST = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M12 2L14.8 7.5L21 8.5L16.5 13L17.6 19.2L12 16.2L6.4 19.2L7.5 13L3 8.5L9.2 7.5L12 2Z" stroke="#d8b26a" stroke-width="1.5" fill="rgba(216,178,106,0.22)"/>
  <circle cx="12" cy="11.5" r="2.2" fill="#f5d896"/>
</svg>`;

const SVG_POTION_HP_LG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M9 3h6v2l-1 1v2.2l4.4 5.4A4.5 4.5 0 0 1 14.9 21H9.1a4.5 4.5 0 0 1-3.5-7.4L10 8.2V6L9 5V3Z" fill="#7a111c" stroke="#f0b673" stroke-width="1.4"/>
  <path d="M7.3 14.2c1.8-.9 3.6.7 5.4 0 1.4-.5 2.7-.6 4 0a3.3 3.3 0 0 1-1.9 5.5H9.2a3.3 3.3 0 0 1-1.9-5.5Z" fill="#ee3c48"/>
  <rect x="9.5" y="2" width="5" height="2" rx="0.8" fill="#d8b26a"/>
</svg>`;

const SVG_POTION_MP_LG = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M9 3h6v2l-1 1v2.2l4.4 5.4A4.5 4.5 0 0 1 14.9 21H9.1a4.5 4.5 0 0 1-3.5-7.4L10 8.2V6L9 5V3Z" fill="#102a63" stroke="#9ac9ff" stroke-width="1.4"/>
  <path d="M7.3 14.2c1.8-.9 3.6.7 5.4 0 1.4-.5 2.7-.6 4 0a3.3 3.3 0 0 1-1.9 5.5H9.2a3.3 3.3 0 0 1-1.9-5.5Z" fill="#4ea2ff"/>
  <rect x="9.5" y="2" width="5" height="2" rx="0.8" fill="#d8b26a"/>
</svg>`;

const SVG_LOCK_MINI = `<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="5" y="11" width="14" height="10" rx="2"/>
  <path d="M8 11V7a4 4 0 0 1 8 0v4"/>
</svg>`;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatAffixValue(affix: ItemAffix): string {
  if (affix.isPercent) {
    const val = Number.isInteger(affix.value) ? String(affix.value) : affix.value.toFixed(1);
    return `+${val}%`;
  }
  return `+${Math.round(affix.value)}`;
}

function enhanceCost(item: EquipmentItem): number {
  return Math.floor((45 + item.level * 18) * Math.pow(1.45, item.enhanceLevel));
}

function enhanceRate(item: EquipmentItem): number {
  if (item.enhanceLevel < 3) return 100;
  if (item.enhanceLevel < 5) return 85;
  if (item.enhanceLevel < 7) return 65;
  return 45;
}

interface FeedbackMessage {
  ok: boolean;
  text: string;
}

export class ModalView {
  private readonly container: HTMLElement;
  private readonly actions: GameActions;
  private readonly root: HTMLDivElement;

  private lastSignature = '';
  private lastModal: ActiveModal = 'none';
  private lastState: WorldState | null = null;

  // Local UI state
  private selectedClass: HeroClassId = 'warrior';
  private heroName = '暗影行者';
  private targetCreateSlotId: string | null = null;
  private confirmDeleteSlotId: string | null = null;
  private authMode: 'login' | 'register' = 'login';
  private authUsername = '';
  private authPassword = '';
  private authBusy = false;
  private authMessage: { ok: boolean; text: string } | null = null;
  private authMessageSeq = 0;
  private invTab: 'bag' | 'stash' = 'bag';
  private selectedInvSource: 'bag' | 'equipped' | 'stash' = 'bag';
  private selectedInvId: string | null = null;
  private selectedEquipSlot: EquipSlot = 'weapon';
  private selectedBlacksmithSlot: EquipSlot = 'weapon';
  private blacksmithTab: 'forge' | 'cube' = 'forge';
  private selectedRiftTier = 1;
  private characterTab: 'stats' | 'talents' | 'titles' | 'wings' = 'stats';
  private marketTab: 'browse' | 'sell' | 'mine' = 'browse';
  private marketSellItemId: string | null = null;
  private marketSellPrice = '1200';
  private guildNameInput = '';
  private guildTagInput = '';
  private guildNoticeInput = '';
  private buildCodeInput = '';
  private confirmReset = false;
  private feedback: FeedbackMessage | null = null;
  private feedbackSeq = 0;

  private achCategoryFilter: 'all' | AchievementCategory = 'all';
  private bountyTab: 'all' | 'bounty' | 'side' = 'all';

  // Bound handlers for clean removal
  private readonly handleClickBound: (ev: MouseEvent) => void;
  private readonly handleDblClickBound: (ev: MouseEvent) => void;
  private readonly handleInputBound: (ev: Event) => void;
  private readonly handleKeyDownBound: (ev: KeyboardEvent) => void;

  constructor(container: HTMLElement, actions: GameActions) {
    this.container = container;
    this.actions = actions;

    this.root = document.createElement('div');
    this.root.style.position = 'absolute';
    this.root.style.inset = '0';
    this.root.style.pointerEvents = 'none';
    this.container.appendChild(this.root);

    this.handleClickBound = (ev) => this.onClick(ev);
    this.handleDblClickBound = (ev) => this.onDblClick(ev);
    this.handleInputBound = (ev) => this.onInput(ev);
    this.handleKeyDownBound = (ev) => this.onKeyDown(ev);

    this.root.addEventListener('click', this.handleClickBound);
    this.root.addEventListener('dblclick', this.handleDblClickBound);
    this.root.addEventListener('input', this.handleInputBound);
    this.root.addEventListener('keydown', this.handleKeyDownBound);
  }

  public render(state: WorldState): void {
    this.lastState = state;

    if (state.started && state.activeModal !== this.lastModal) {
      this.lastModal = state.activeModal;
      this.feedback = null;
      this.confirmReset = false;
      if (state.activeModal !== 'leaderboard' && state.inspectedHero) {
        this.actions.clearInspectedHero();
      }
      this.ensureValidSelection(state);
    }

    const sig = this.computeSignature(state);
    if (sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.rebuildDom(state);
    }

    // Live lightweight update for World Map player dot without rebuilding modal DOM
    if (state.started && state.activeModal === 'worldmap') {
      const dot = this.root.querySelector('[data-map-player]') as HTMLElement | null;
      if (dot) {
        dot.style.left = `${((state.player.x / WORLD_WIDTH) * 100).toFixed(2)}%`;
        dot.style.top = `${((state.player.y / WORLD_HEIGHT) * 100).toFixed(2)}%`;
      }
    }
  }

  private ensureValidSelection(state: WorldState): void {
    const { player } = state;
    if (state.activeModal === 'inventory') {
      if (this.invTab === 'stash') {
        if (state.sharedStash.length > 0) {
          const exists = state.sharedStash.some((i) => i.id === this.selectedInvId);
          if (this.selectedInvSource !== 'stash' || !exists) {
            this.selectedInvSource = 'stash';
            this.selectedInvId = state.sharedStash[0].id;
          }
          return;
        }
      }
      if (player.inventory.length > 0) {
        const exists = player.inventory.some((i) => i.id === this.selectedInvId);
        if (this.selectedInvSource === 'bag' && !exists) {
          this.selectedInvId = player.inventory[0].id;
        }
      } else {
        const firstEquipped = EQUIP_SLOTS.find((s) => Boolean(player.equipment[s]));
        if (firstEquipped) {
          this.selectedInvSource = 'equipped';
          this.selectedEquipSlot = firstEquipped;
        }
      }
    } else if (state.activeModal === 'blacksmith') {
      if (!player.equipment[this.selectedBlacksmithSlot]) {
        const firstEquipped = EQUIP_SLOTS.find((s) => Boolean(player.equipment[s]));
        if (firstEquipped) {
          this.selectedBlacksmithSlot = firstEquipped;
        }
      }
    } else if (state.activeModal === 'rift') {
      this.selectedRiftTier = Math.max(1, player.highestRiftTier + 1);
    }
  }

  private computeSignature(state: WorldState): string {
    if (!state.started) {
      const acct = state.account;
      const sum = acct.cloudSaveSummary;
      const sumSig = sum ? `${sum.heroName}:${sum.classId}:${sum.level}:${sum.powerScore}:${sum.updatedAt}` : '';
      const rosterSig = state.characterSlots
        .map((c) => `${c.slotId}:${c.heroName}:${c.classId}:${c.level}:${c.powerScore}:${c.zone}`)
        .join(',');
      return `title|${this.selectedClass}|${this.actions.hasSavedGame() ? 1 : 0}|${this.authMode}|${this.authBusy ? 1 : 0}|${this.authMessageSeq}|${acct.status}|${acct.username ?? ''}|${acct.hasCloudSave ? 1 : 0}|${sumSig}|${acct.lastAuthError ?? ''}|${rosterSig}|${state.sharedStash.length}|${this.targetCreateSlotId ?? ''}|${this.confirmDeleteSlotId ?? ''}`;
    }

    if (state.activeModal === 'none') {
      return 'none';
    }

    const { player } = state;
    switch (state.activeModal) {
      case 'inventory': {
        const eqSig = EQUIP_SLOTS.map((s) => {
          const it = player.equipment[s];
          return it ? `${it.id}:${it.enhanceLevel}:${it.setId ?? ''}` : '-';
        }).join(',');
        const bagSig = player.inventory
          .map((i) => `${i.id}:${i.enhanceLevel}:${i.setId ?? ''}:${i.locked ? 1 : 0}`)
          .join(',');
        const stashSig = state.sharedStash
          .map((i) => `${i.id}:${i.enhanceLevel}:${i.setId ?? ''}`)
          .join(',');
        const setSig = player.stats.activeSets.map((a) => `${a.setId}:${a.count}`).join(',');
        return `inv|${this.invTab}|${player.gold}|${player.stats.powerScore}|${eqSig}|${bagSig}|${stashSig}|${setSig}|${this.selectedInvSource}:${this.selectedInvId ?? ''}:${this.selectedEquipSlot}|${this.feedbackSeq}`;
      }
      case 'character': {
        const s = player.stats;
        const setSig = s.activeSets.map((a) => `${a.setId}:${a.count}`).join(',');
        const talSig = TALENT_DEFINITIONS.map((t) => player.talents[t.id] ?? 0).join(',');
        const titleSig = `${player.activeTitle ?? ''}|${player.unlockedTitles.join(',')}`;
        const wingSig = `${player.wingTier}:${player.wingMaterials?.feathers ?? 0}:${player.wingMaterials?.mayaGems ?? 0}`;
        return `char|${this.characterTab}|${player.level}|${player.gold}|${player.exp}|${player.expToNext}|${player.attrs.str},${player.attrs.agi},${player.attrs.int},${player.attrs.vit}|${player.unspentAttrPoints}|${player.unspentTalentPoints}|${talSig}|${titleSig}|${wingSig}|${s.atk},${s.def},${s.maxHp},${s.maxMp},${s.critRate.toFixed(1)},${s.critDmg.toFixed(0)},${s.lifeSteal.toFixed(1)},${Math.round(s.moveSpeed)},${s.atkSpeed.toFixed(1)},${s.cdr.toFixed(1)},${s.powerScore}|${player.kills},${player.bossKills},${player.legendaryDrops},${player.bestKillStreak},${player.highestRiftTier}|${setSig}|${this.confirmReset ? 1 : 0}|${this.feedbackSeq}`;
      }
      case 'blacksmith': {
        const eqSig = EQUIP_SLOTS.map((s) => {
          const it = player.equipment[s];
          if (!it) return '-';
          const affSig = it.affixes.map((a) => `${a.stat}:${a.value}`).join(';');
          const sockSig = (it.sockets ?? []).map((g) => g ?? '_').join('.');
          return `${it.id}:${it.enhanceLevel}:${it.powerScore}:${affSig}:${sockSig}`;
        }).join(',');
        const gemSig = GEM_ORDER.map((g) => player.gems?.[g] ?? 0).join(',');
        const cubeSig = `${player.extractedPowers?.length ?? 0}:${(player.equippedPowers ?? []).join('|')}`;
        let cCommon = 0;
        let cMagic = 0;
        let cRare = 0;
        for (const it of player.inventory) {
          if (it.rarity === 'common') cCommon++;
          else if (it.rarity === 'magic') cMagic++;
          else if (it.rarity === 'rare') cRare++;
        }
        return `bs|${this.blacksmithTab}|${player.gold}|${eqSig}|${gemSig}|${cubeSig}|${cCommon},${cMagic},${cRare}|${this.selectedBlacksmithSlot}|${this.feedbackSeq}`;
      }
      case 'merchant': {
        const bagSig = player.inventory.map((i) => `${i.id}:${i.sellPrice}:${i.locked ? 1 : 0}`).join(',');
        return `merc|${player.gold}|${player.hpPotions}|${player.mpPotions}|${bagSig}|${this.feedbackSeq}`;
      }
      case 'bounty': {
        const qSig = state.quests
          .map((q) => `${q.id}:${q.progress}:${q.completed ? 1 : 0}:${q.claimed ? 1 : 0}`)
          .join(',');
        return `bounty|${this.bountyTab}|${player.gold}|${player.level}|${qSig}|${this.feedbackSeq}`;
      }
      case 'worldmap': {
        const wpSig = [...player.unlockedWaypoints].sort().join(',');
        const bossAlive = state.enemies
          .filter((e) => e.tier === 'boss' && e.hp > 0)
          .map((e) => e.templateId)
          .sort()
          .join(',');
        const interSig = state.interactables
          .filter((i) => !i.opened)
          .map((i) => i.id)
          .sort()
          .join(',');
        const stChapter = STORY_CHAPTERS[Math.min(state.story.chapterIndex, STORY_CHAPTERS.length - 1)];
        const stReady = !state.story.completedAll && stChapter && state.story.progress >= stChapter.requiredCount ? 1 : 0;
        return `map|${state.currentZone}|${wpSig}|${bossAlive}|${interSig}|${state.story.chapterIndex}:${state.story.completedAll ? 1 : 0}:${stReady}`;
      }
      case 'rift': {
        const setSig = player.stats.activeSets.map((a) => `${a.setId}:${a.count}`).join(',');
        return `rift|${player.highestRiftTier}|${player.level}|${player.stats.powerScore}|${state.rift.active ? 1 : 0}:${state.rift.tier}|${this.selectedRiftTier}|${setSig}`;
      }
      case 'settings': {
        const st = player.settings;
        return `settings|${st.autoHpPotionThreshold}|${st.autoMpPotionThreshold}|${st.autoSalvageRarity}|${st.compactDamageText ? 1 : 0}|${st.enableBloom ? 1 : 0}|${st.enableTouchControls ? 1 : 0}`;
      }
      case 'skilltree': {
        const classNodes = SKILL_TREE_NODES.filter((n) => n.classId === player.classId);
        const nodeSig = classNodes.map((n) => player.skillTree[n.id] ?? 0).join(',');
        return `st|${player.classId}|${player.gold}|${player.unspentSkillPoints}|${nodeSig}|${this.feedbackSeq}`;
      }
      case 'story': {
        const s = state.story;
        return `story|${s.chapterIndex}|${s.progress}|${s.completedAll ? 1 : 0}|${this.feedbackSeq}`;
      }
      case 'leaderboard': {
        const acct = state.account;
        const lbSig = state.leaderboard
          .map((e) => `${e.rank}:${e.username}:${e.level}:${e.powerScore}:${e.highestRiftTier}`)
          .join(',');
        const insp = state.inspectedHero;
        const inspSig = insp ? `${insp.username}:${insp.powerScore}:${insp.updatedAt}` : '';
        return `lb|${acct.status}|${acct.username ?? ''}|${acct.cloudSyncing ? 1 : 0}|${acct.cloudSyncedAt ?? 0}|${lbSig}|${inspSig}|${this.feedbackSeq}`;
      }
      case 'market': {
        const acct = state.account;
        const mSig = state.marketListings.map((l) => `${l.id}:${l.price}`).join(',');
        const bagSig = player.inventory.map((i) => `${i.id}:${i.locked ? 1 : 0}`).join(',');
        return `mkt|${this.marketTab}|${this.marketSellItemId ?? ''}|${acct.status}|${acct.username ?? ''}|${player.gold}|${state.marketPendingGold}|${mSig}|${bagSig}|${this.feedbackSeq}`;
      }
      case 'worldboss': {
        const wb = state.worldBoss;
        const rSig = wb ? wb.rankings.map((r) => `${r.rank}:${r.totalDamage}`).join(',') : '';
        return `wb|${wb ? `${wb.cycle}:${wb.hp}:${wb.alive ? 1 : 0}:${wb.canClaimReward ? 1 : 0}:${wb.rewardClaimed ? 1 : 0}:${wb.myDamage}` : 'null'}|${rSig}|${player.stats.powerScore}|${this.feedbackSeq}`;
      }
      case 'guild': {
        const mg = state.myGuild;
        const gSig = state.guilds.map((g) => `${g.id}:${g.level}:${g.exp}:${g.memberCount}`).join(',');
        const mgSig = mg ? `${mg.id}:${mg.level}:${mg.exp}:${mg.memberCount}:${mg.members.map((m) => m.contribution).join(',')}` : 'none';
        return `gld|${state.account.status}|${state.account.username ?? ''}|${player.gold}|${player.stats.powerScore}|${mgSig}|${gSig}|${this.feedbackSeq}`;
      }
      case 'alchemy': {
        const mats = player.lifeMaterials ?? createDefaultLifeMaterials();
        const skills = player.lifeSkills ?? createDefaultLifeSkills();
        const mSig = LIFE_MATERIAL_ORDER.map((id) => mats[id] ?? 0).join(',');
        return `alc|${player.gold}|${player.hpPotions}|${player.mpPotions}|${skills.herbalismLv}:${skills.herbalismXp}|${skills.fishingLv}:${skills.fishingXp}|${skills.alchemyLv}:${skills.alchemyXp}|${mSig}|${this.feedbackSeq}`;
      }
      case 'achievements': {
        const claimed = (player.claimedAchievements ?? []).join(',');
        const ls = player.lifeStats ?? createDefaultLifeStats();
        return `ach|${this.achCategoryFilter}|${player.kills}|${player.bossKills}|${player.bestKillStreak}|${player.gold}|${player.legendaryDrops}|${player.highestRiftTier}|${player.unlockedWaypoints.length}|${state.story.chapterIndex}|${ls.herbsGathered}|${ls.fishCaught}|${ls.potionsBrewed}|${ls.maxEnhanceReached}|${claimed}|${this.feedbackSeq}`;
      }
      case 'tavern': {
        const tb = player.tavernBounty;
        const tbSig = tb ? `${tb.id}:${tb.progress}:${tb.completed ? 1 : 0}:${tb.completedCount}` : 'none';
        const buffSig = player.activeBuffs.map((b) => `${b.kind}:${Math.ceil(b.timer / 10)}`).join(',');
        return `tavern|${player.gold}|${Math.round(player.hp)}|${Math.round(player.mp)}|${tbSig}|${buffSig}|${this.feedbackSeq}`;
      }
    }
  }

  private rebuildDom(state: WorldState): void {
    if (!state.started) {
      this.root.innerHTML = this.renderTitleScreen(state);
      return;
    }

    if (state.activeModal === 'none') {
      this.root.innerHTML = '';
      return;
    }

    switch (state.activeModal) {
      case 'inventory':
        this.root.innerHTML = this.renderInventoryModal(state);
        break;
      case 'character':
        this.root.innerHTML = this.renderCharacterModal(state);
        break;
      case 'blacksmith':
        this.root.innerHTML = this.renderBlacksmithModal(state);
        break;
      case 'merchant':
        this.root.innerHTML = this.renderMerchantModal(state);
        break;
      case 'bounty':
        this.root.innerHTML = this.renderBountyModal(state);
        break;
      case 'worldmap':
        this.root.innerHTML = this.renderWorldMapModal(state);
        this.paintWorldMapCanvas();
        break;
      case 'rift':
        this.root.innerHTML = this.renderRiftModal(state);
        break;
      case 'settings':
        this.root.innerHTML = this.renderSettingsModal(state);
        break;
      case 'skilltree':
        this.root.innerHTML = this.renderSkillTreeModal(state);
        break;
      case 'story':
        this.root.innerHTML = this.renderStoryModal(state);
        break;
      case 'leaderboard':
        this.root.innerHTML = this.renderLeaderboardModal(state);
        break;
      case 'market':
        this.root.innerHTML = this.renderMarketModal(state);
        break;
      case 'worldboss':
        this.root.innerHTML = this.renderWorldBossModal(state);
        break;
      case 'guild':
        this.root.innerHTML = this.renderGuildModal(state);
        break;
      case 'alchemy':
        this.root.innerHTML = this.renderAlchemyModal(state);
        break;
      case 'achievements':
        this.root.innerHTML = this.renderAchievementsModal(state);
        break;
      case 'tavern':
        this.root.innerHTML = this.renderTavernModal(state);
        break;
    }
  }

  /* --------------------------------------------------------------------------
   * 1. Title & Class Selection Screen
   * ------------------------------------------------------------------------ */
  private renderTitleScreen(state: WorldState): string {
    const hasSave = this.actions.hasSavedGame();
    const acct = state.account;
    const isAuth = acct.status === 'authenticated' && Boolean(acct.username);
    const cloudSum = acct.cloudSaveSummary;

    const authNoticeText = this.authMessage?.text || acct.lastAuthError || '';
    const authNoticeOk = Boolean(this.authMessage?.ok && !acct.lastAuthError);

    let authBarHtml = '';
    if (isAuth && acct.username) {
      const cloudClassLabel = cloudSum ? HERO_CLASSES[cloudSum.classId]?.name ?? cloudSum.classId : '';
      const cloudInfoHtml = cloudSum
        ? `<span class="auth-cloud-pill is-ready">云端存档：Lv.${cloudSum.level} ${escapeHtml(cloudClassLabel)} · ${escapeHtml(cloudSum.heroName)} · 战力 ${cloudSum.powerScore.toLocaleString()}</span>`
        : `<span class="auth-cloud-pill">云端暂无存档 · 创建角色后将自动同步至后端</span>`;

      authBarHtml = `
        <div class="auth-pass-bar is-authenticated">
          <div class="auth-pass-left">
            <span class="auth-status-dot is-online"></span>
            <span class="auth-welcome">圣域通行证：<strong>${escapeHtml(acct.username)}</strong></span>
            ${cloudInfoHtml}
          </div>
          <div class="auth-pass-right">
            <button type="button" class="gothic-btn gothic-btn-sm" data-action="auth-logout" ${this.authBusy ? 'disabled' : ''}>
              退出账号
            </button>
          </div>
        </div>
      `;
    } else {
      const serverTag =
        acct.status === 'offline'
          ? '<span class="auth-server-tag is-offline">本地单机模式</span>'
          : '<span class="auth-server-tag is-online">云端后端在线</span>';

      authBarHtml = `
        <div class="auth-pass-bar">
          <div class="auth-pass-top">
            <div class="auth-mode-tabs">
              <button type="button" class="auth-tab-btn ${this.authMode === 'login' ? 'is-active' : ''}" data-action="auth-mode" data-mode="login">账号登录</button>
              <button type="button" class="auth-tab-btn ${this.authMode === 'register' ? 'is-active' : ''}" data-action="auth-mode" data-mode="register">注册新通行证</button>
            </div>
            ${serverTag}
            <div class="auth-form-fields">
              <input
                type="text"
                class="auth-input"
                maxlength="18"
                autocomplete="username"
                placeholder="账号（3-18位字母/数字/_）"
                value="${escapeHtml(this.authUsername)}"
                data-role="auth-username"
              />
              <input
                type="password"
                class="auth-input"
                maxlength="64"
                autocomplete="${this.authMode === 'register' ? 'new-password' : 'current-password'}"
                placeholder="密码（至少6位）"
                value="${escapeHtml(this.authPassword)}"
                data-role="auth-password"
              />
              <button
                type="button"
                class="gothic-btn gothic-btn-gold gothic-btn-sm auth-submit-btn"
                data-action="auth-submit"
                ${this.authBusy ? 'disabled' : ''}
              >
                ${this.authBusy ? '连接中...' : this.authMode === 'register' ? '注册并登录' : '登录云存档'}
              </button>
            </div>
          </div>
          ${
            authNoticeText
              ? `<div class="auth-feedback-line ${authNoticeOk ? 'is-ok' : 'is-err'}">${escapeHtml(authNoticeText)}</div>`
              : `<div class="auth-hint-line">登录圣域通行证可跨设备保存角色、装备、技能树与主线进度至后端服务器；亦可直接作为游客开玩。</div>`
          }
        </div>
      `;
    }

    const continueLabel =
      isAuth && cloudSum
        ? `读取云端存档继续 (Lv.${cloudSum.level} ${HERO_CLASSES[cloudSum.classId]?.name ?? ''})`
        : '继续上次存档';

    // Multi-character roster hall (up to 4 slots per account)
    const slotMap = new Map(state.characterSlots.map((c) => [c.slotId, c]));
    const slotIds = Array.from({ length: MAX_CHARACTER_SLOTS }, (_, i) => `slot_${i + 1}`);
    const firstEmptySlot = slotIds.find((id) => !slotMap.has(id)) ?? 'slot_1';
    const effectiveCreateSlot =
      this.targetCreateSlotId && !slotMap.has(this.targetCreateSlotId)
        ? this.targetCreateSlotId
        : firstEmptySlot;

    const rosterStripHtml =
      state.characterSlots.length > 0
        ? `
          <div class="char-hall-strip">
            <div class="char-hall-head">
              <span class="char-hall-title">账号角色大厅 (${state.characterSlots.length}/${MAX_CHARACTER_SLOTS})</span>
              <span class="char-hall-stash">账号共享仓库：<strong>${state.sharedStash.length}/${SHARED_STASH_CAPACITY}</strong> 件装备（全角色通用）</span>
            </div>
            <div class="char-slots-grid">
              ${slotIds
                .map((slotId, idx) => {
                  const char = slotMap.get(slotId);
                  if (!char) {
                    const isPicked = effectiveCreateSlot === slotId;
                    return `
                      <button type="button" class="char-slot-card is-empty ${isPicked ? 'is-target' : ''}" data-action="pick-create-slot" data-slot-id="${slotId}">
                        <span class="char-slot-plus">+</span>
                        <span class="char-slot-empty-text">空栏位 #${idx + 1}</span>
                        <span class="char-slot-empty-sub">${isPicked ? '下方选职建角' : '点击选用'}</span>
                      </button>
                    `;
                  }
                  const cls = HERO_CLASSES[char.classId];
                  const isConfirming = this.confirmDeleteSlotId === slotId;
                  return `
                    <div class="char-slot-card is-occupied">
                      <div class="char-slot-top">
                        <span class="char-slot-glyph" style="color:${cls.accentColor}; border-color:${cls.accentColor}">${getClassPortraitSvg(char.classId)}</span>
                        <div class="char-slot-meta">
                          <div class="char-slot-name">${escapeHtml(char.heroName)}</div>
                          <div class="char-slot-sub">Lv.${char.level} ${escapeHtml(cls.name)} · ${escapeHtml(ZONES[char.zone]?.name ?? '勇者庇护城')}</div>
                        </div>
                      </div>
                      <div class="char-slot-foot">
                        <span class="char-slot-power tabular-nums">战力 ${char.powerScore.toLocaleString()}</span>
                        <div class="char-slot-btns">
                          ${
                            isConfirming
                              ? `
                                <button type="button" class="gothic-btn gothic-btn-danger gothic-btn-sm" data-action="confirm-delete-slot" data-slot-id="${slotId}">确认删</button>
                                <button type="button" class="gothic-btn gothic-btn-sm" data-action="cancel-delete-slot">取消</button>
                              `
                              : `
                                <button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-action="play-slot" data-slot-id="${slotId}">进入</button>
                                <button type="button" class="gothic-btn gothic-btn-sm char-del-btn" data-action="ask-delete-slot" data-slot-id="${slotId}" title="删除该角色">删</button>
                              `
                          }
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    const createBtnLabel =
      state.characterSlots.length >= MAX_CHARACTER_SLOTS
        ? '角色栏已满（将覆盖1号位建角）'
        : state.characterSlots.length > 0
          ? `在栏位 #${effectiveCreateSlot.replace('slot_', '')} 创建新角色`
          : '踏入遗忘圣域（开始冒险）';

    const cardsHtml = CLASS_ORDER.map((classId) => {
      const cfg = HERO_CLASSES[classId];
      const selected = classId === this.selectedClass;
      const skillsHtml = cfg.skills
        .map(
          (sk) => `
            <div class="class-skill-chip" title="${escapeHtml(sk.description)}">
              <div class="class-skill-glyph" style="color:${sk.accentColor}; border-color:${sk.color}">${getSkillIconSvg(sk.id)}</div>
              <div class="class-skill-info">
                <div class="class-skill-name">${escapeHtml(sk.name)}</div>
                <div class="class-skill-meta">Lv.${sk.unlockLevel} · 耗蓝 ${sk.manaCost}</div>
              </div>
            </div>
          `,
        )
        .join('');

      return `
        <button type="button" class="class-card ${selected ? 'is-selected' : ''}" data-action="select-class" data-class="${classId}">
          <div class="class-card-top">
            <div class="class-seal" style="color:${cfg.accentColor}">${getClassPortraitSvg(classId)}</div>
            <div>
              <div class="class-name">${escapeHtml(cfg.name)}</div>
              <div class="class-title">${escapeHtml(cfg.title)}</div>
            </div>
            ${selected ? '<span class="class-selected-pill">已选职业</span>' : ''}
          </div>
          <p class="class-desc">${escapeHtml(cfg.description)}</p>
          <div class="class-stats-row tabular-nums">
            <div><span class="class-stat-k">力量</span><span class="class-stat-v ${cfg.primaryAttr === 'str' ? 'is-primary' : ''}">${cfg.baseStats.str}</span></div>
            <div><span class="class-stat-k">敏捷</span><span class="class-stat-v ${cfg.primaryAttr === 'agi' ? 'is-primary' : ''}">${cfg.baseStats.agi}</span></div>
            <div><span class="class-stat-k">智力</span><span class="class-stat-v ${cfg.primaryAttr === 'int' ? 'is-primary' : ''}">${cfg.baseStats.int}</span></div>
            <div><span class="class-stat-k">体力</span><span class="class-stat-v ${cfg.primaryAttr === 'vit' ? 'is-primary' : ''}">${cfg.baseStats.vit}</span></div>
          </div>
          <div class="class-skills-grid">${skillsHtml}</div>
        </button>
      `;
    }).join('');

    return `
      <div class="title-screen">
        <div class="title-card">
          <div class="title-header">
            <div class="title-crest">
              <span class="title-crest-line"></span>
              ${SVG_CREST}
              <span class="title-crest-line"></span>
            </div>
            <h1 class="title-main">暗影纪元：遗忘圣域</h1>
            <p class="title-subtitle">无缝开放世界 · 刷怪爆装 · 满屏光柱 · 暗黑传奇 ARPG</p>
          </div>

          ${authBarHtml}

          ${rosterStripHtml}

          <div class="class-grid">${cardsHtml}</div>

          <div class="title-actions-row">
            <div class="hero-name-field">
              <label for="hero-name-input">勇者名号</label>
              <input
                id="hero-name-input"
                type="text"
                class="hero-name-input"
                maxlength="10"
                value="${escapeHtml(this.heroName)}"
                placeholder="输入角色名"
                data-role="hero-name-input"
              />
            </div>

            <button type="button" class="gothic-btn gothic-btn-primary title-cta-btn" data-action="start-new" data-slot-id="${effectiveCreateSlot}">
              ${escapeHtml(createBtnLabel)}
            </button>

            ${
              hasSave
                ? `<button type="button" class="gothic-btn gothic-btn-gold title-cta-btn" data-action="continue-save">${escapeHtml(continueLabel)}</button>`
                : ''
            }
          </div>

          <div class="title-controls-bar">
            WASD / 点击移动 · 1-4 技能 · Q/E 药水 · Space 拾取 · F 交互 · I 背包 · C 角色 · K 技能树 · J 剧情 · M 地图 · L 榜单
          </div>
        </div>
      </div>
    `;
  }

  /* --------------------------------------------------------------------------
   * 2. Inventory & Equipment Modal
   * ------------------------------------------------------------------------ */
  private renderInventoryModal(state: WorldState): string {
    const { player } = state;

    // Resolve selected item
    let selectedItem: EquipmentItem | null = null;
    let selectedIsEquipped = false;
    let selectedIsStash = false;

    if (this.selectedInvSource === 'stash' && this.selectedInvId) {
      selectedItem = state.sharedStash.find((i) => i.id === this.selectedInvId) ?? null;
      selectedIsStash = Boolean(selectedItem);
    } else if (this.selectedInvSource === 'bag' && this.selectedInvId) {
      selectedItem = player.inventory.find((i) => i.id === this.selectedInvId) ?? null;
    } else if (this.selectedInvSource === 'equipped') {
      selectedItem = player.equipment[this.selectedEquipSlot] ?? null;
      selectedIsEquipped = Boolean(selectedItem);
    }

    if (!selectedItem && this.invTab === 'stash' && state.sharedStash.length > 0) {
      selectedItem = state.sharedStash[0];
      this.selectedInvSource = 'stash';
      this.selectedInvId = selectedItem.id;
      selectedIsStash = true;
    } else if (!selectedItem && player.inventory.length > 0) {
      selectedItem = player.inventory[0];
      this.selectedInvSource = 'bag';
      this.selectedInvId = selectedItem.id;
      selectedIsEquipped = false;
    } else if (!selectedItem) {
      const fallbackSlot = EQUIP_SLOTS.find((s) => Boolean(player.equipment[s]));
      if (fallbackSlot) {
        selectedItem = player.equipment[fallbackSlot] ?? null;
        this.selectedInvSource = 'equipped';
        this.selectedEquipSlot = fallbackSlot;
        selectedIsEquipped = true;
      }
    }

    // Left: 7 Equipped slots
    const equippedHtml = EQUIP_SLOTS.map((slot) => {
      const meta = SLOT_META[slot];
      const item = player.equipment[slot];
      const isSelected = selectedIsEquipped && this.selectedEquipSlot === slot;
      if (!item) {
        return `
          <div class="equip-slot-row" data-action="select-equipped" data-slot="${slot}">
            <div class="item-glyph-box">${getEquipSlotIconSvg(slot)}</div>
            <div class="equip-slot-meta">
              <div class="equip-slot-label">${meta.label}</div>
              <div class="equip-slot-name" style="color:var(--text-muted)">未穿戴</div>
            </div>
          </div>
        `;
      }
      return `
        <div class="equip-slot-row rarity-${item.rarity} ${isSelected ? 'is-selected' : ''}" data-action="select-equipped" data-slot="${slot}">
          <div class="item-glyph-box rarity-${item.rarity} rarity-text-${item.rarity}">
            ${getEquipSlotIconSvg(slot)}
            ${item.enhanceLevel > 0 ? `<span class="enhance-pill">+${item.enhanceLevel}</span>` : ''}
            ${item.setId ? '<span class="set-ribbon">套</span>' : ''}
          </div>
          <div class="equip-slot-meta">
            <div class="equip-slot-label">${meta.label} · Lv.${item.level}</div>
            <div class="equip-slot-name rarity-text-${item.rarity}">${escapeHtml(item.name)}</div>
            <div class="equip-slot-power tabular-nums">战力 ${item.powerScore}</div>
          </div>
          <button type="button" class="gothic-btn gothic-btn-sm" data-action="unequip-slot" data-slot="${slot}" title="卸下装备">卸下</button>
        </div>
      `;
    }).join('');

    // Active Sets summary under Equipped column
    const activeSetsSummaryHtml =
      player.stats.activeSets.length > 0
        ? `
          <div class="active-sets-panel">
            <div class="section-heading" style="margin-bottom:2px"><span>当前套装羁绊</span></div>
            ${player.stats.activeSets
              .map((as) => {
                const def = ITEM_SETS[as.setId];
                return `
                  <div class="active-set-mini">
                    <div class="set-box-header" style="font-size:11px">
                      <span>${escapeHtml(def.name)}</span>
                      <span class="set-box-count tabular-nums">${as.count}/4</span>
                    </div>
                    <div class="set-bonus-line ${as.has2pc ? 'is-active' : ''}" style="font-size:10px">${escapeHtml(def.bonus2Label)}</div>
                    <div class="set-bonus-line ${as.has4pc ? 'is-active' : ''}" style="font-size:10px">${escapeHtml(def.bonus4Label)}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : '';

    // Center: 36-slot Bag Grid OR 24-slot Account Shared Stash Grid
    const isStashTab = this.invTab === 'stash';
    const bagCells: string[] = [];
    if (isStashTab) {
      for (let idx = 0; idx < SHARED_STASH_CAPACITY; idx++) {
        const item = state.sharedStash[idx];
        if (!item) {
          bagCells.push(`<div class="bag-cell is-stash-slot"></div>`);
          continue;
        }
        const equippedSame = player.equipment[item.slot];
        const isUpgrade = item.powerScore > (equippedSame?.powerScore ?? 0);
        const isSelected = selectedIsStash && this.selectedInvId === item.id;
        bagCells.push(`
          <button
            type="button"
            class="bag-cell is-filled is-stash-slot rarity-${item.rarity} ${isSelected ? 'is-selected' : ''}"
            data-action="select-stash"
            data-item-id="${escapeHtml(item.id)}"
            title="${escapeHtml(item.name)} [账号共享仓库] (双击直接取出到背包)"
          >
            ${isUpgrade ? '<span class="bag-upgrade-arrow">▲</span>' : ''}
            ${item.enhanceLevel > 0 ? `<span class="enhance-pill">+${item.enhanceLevel}</span>` : ''}
            ${item.setId ? '<span class="set-ribbon">套</span>' : ''}
            <span class="bag-cell-glyph rarity-text-${item.rarity}">${getEquipSlotIconSvg(item.slot)}</span>
            <span class="bag-cell-lv tabular-nums">Lv.${item.level}</span>
          </button>
        `);
      }
    } else {
      for (let idx = 0; idx < INVENTORY_CAPACITY; idx++) {
        const item = player.inventory[idx];
        if (!item) {
          bagCells.push(`<div class="bag-cell"></div>`);
          continue;
        }
        const equippedSame = player.equipment[item.slot];
        const isUpgrade = item.powerScore > (equippedSame?.powerScore ?? 0);
        const isSelected = !selectedIsEquipped && !selectedIsStash && this.selectedInvId === item.id;
        bagCells.push(`
          <button
            type="button"
            class="bag-cell is-filled rarity-${item.rarity} ${isSelected ? 'is-selected' : ''}"
            data-action="select-bag"
            data-item-id="${escapeHtml(item.id)}"
            title="${escapeHtml(item.name)}${item.setId ? `【${ITEM_SETS[item.setId].name}】` : ''}${item.locked ? ' [已锁定]' : ''} (双击直接穿戴)"
          >
            ${isUpgrade ? '<span class="bag-upgrade-arrow">▲</span>' : ''}
            ${item.enhanceLevel > 0 ? `<span class="enhance-pill">+${item.enhanceLevel}</span>` : ''}
            ${item.locked ? `<span class="bag-lock-badge ${item.enhanceLevel > 0 ? 'has-enhance' : ''}" title="已锁定">${SVG_LOCK_MINI}</span>` : ''}
            ${item.setId ? '<span class="set-ribbon">套</span>' : ''}
            <span class="bag-cell-glyph rarity-text-${item.rarity}">${getEquipSlotIconSvg(item.slot)}</span>
            <span class="bag-cell-lv tabular-nums">Lv.${item.level}</span>
          </button>
        `);
      }
    }

    // Right: Inspector & Comparison
    const inspectorHtml = selectedItem
      ? this.renderItemInspector(selectedItem, selectedIsEquipped, selectedIsStash, player.equipment[selectedItem.slot], player)
      : `<div class="inspector-card"><div class="inspector-empty">点击左侧已穿戴装备、随身背包或账号共享仓库查看属性对比</div></div>`;

    const bestUpgrades = this.findBestUpgrades(player);

    return this.wrapModal(
      '背包与账号共享仓库',
      `
        <span class="metric-power tabular-nums">总战力 ${player.stats.powerScore.toLocaleString()}</span>
        <span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币</span>
      `,
      `
        ${this.renderFeedbackBanner()}
        <div class="inv-layout">
          <div>
            <div class="section-heading"><span>已穿戴装备 (7)</span></div>
            <div class="equipped-list">${equippedHtml}</div>
            ${activeSetsSummaryHtml}
          </div>

          <div>
            <div class="inv-storage-tabs">
              <button type="button" class="inv-tab-btn ${!isStashTab ? 'is-active' : ''}" data-action="inv-tab" data-tab="bag">
                随身背包 <span class="tabular-nums">(${player.inventory.length}/${INVENTORY_CAPACITY})</span>
              </button>
              <button type="button" class="inv-tab-btn is-stash ${isStashTab ? 'is-active' : ''}" data-action="inv-tab" data-tab="stash">
                账号共享仓库 <span class="tabular-nums">(${state.sharedStash.length}/${SHARED_STASH_CAPACITY})</span>
              </button>
            </div>
            ${
              isStashTab
                ? `<div class="stash-info-banner">跨角色互通仓库：战士、法师、暗影召唤师共享此处装备，自动同步至云端存档。</div>`
                : ''
            }
            <div class="bag-grid ${isStashTab ? 'is-stash-grid' : ''}">${bagCells.join('')}</div>
            ${
              isStashTab
                ? `
                  <div class="bag-toolbar">
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="inv-tab" data-tab="bag">返回随身背包存入装备</button>
                  </div>
                `
                : `
                  <div class="bag-toolbar">
                    <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-upgrade" data-action="equip-best" ${bestUpgrades.length === 0 ? 'disabled' : ''}>
                      一键换强装${bestUpgrades.length > 0 ? ` (${bestUpgrades.length})` : ''}
                    </button>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="sort-bag" ${player.inventory.length < 2 ? 'disabled' : ''}>
                      一键整理
                    </button>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="salvage" data-rarity="common">回收白装</button>
                    <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="salvage" data-rarity="magic">回收白+蓝</button>
                  </div>
                `
            }
          </div>

          <div>
            <div class="section-heading"><span>装备详情与对比</span></div>
            ${inspectorHtml}
          </div>
        </div>
      `,
    );
  }

  private findBestUpgrades(player: WorldState['player']): EquipmentItem[] {
    const chosen: EquipmentItem[] = [];
    for (const slot of EQUIP_SLOTS) {
      const currentPower = player.equipment[slot]?.powerScore ?? -1;
      let best: EquipmentItem | null = null;
      for (const item of player.inventory) {
        if (item.slot !== slot) continue;
        if (item.powerScore > currentPower && (!best || item.powerScore > best.powerScore)) {
          best = item;
        }
      }
      if (best) {
        chosen.push(best);
      }
    }
    return chosen;
  }

  private renderItemInspector(
    item: EquipmentItem,
    isEquipped: boolean,
    isStash: boolean,
    equippedInSlot: EquipmentItem | undefined,
    player: WorldState['player'],
  ): string {
    const slotMeta = SLOT_META[item.slot];
    const rarityMeta = RARITY_META[item.rarity];

    let setBoxHtml = '';
    if (item.setId) {
      const setDef = ITEM_SETS[item.setId];
      let wornCount = 0;
      for (const s of EQUIP_SLOTS) {
        if (player.equipment[s]?.setId === item.setId) wornCount += 1;
      }
      setBoxHtml = `
        <div class="set-bonus-box">
          <div class="set-box-header">
            <span>${escapeHtml(setDef.name)}</span>
            <span class="set-box-count tabular-nums">已穿戴 ${wornCount}/4</span>
          </div>
          <div class="set-bonus-line ${wornCount >= 2 ? 'is-active' : ''}">${escapeHtml(setDef.bonus2Label)}</div>
          <div class="set-bonus-line ${wornCount >= 4 ? 'is-active' : ''}">${escapeHtml(setDef.bonus4Label)}</div>
        </div>
      `;
    }

    let deltaHtml = '';
    if (!isEquipped) {
      if (!equippedInSlot) {
        deltaHtml = `<span class="delta-up tabular-nums">▲ +${item.powerScore} (空槽位)</span>`;
      } else {
        const diff = item.powerScore - equippedInSlot.powerScore;
        if (diff > 0) {
          deltaHtml = `<span class="delta-up tabular-nums">▲ +${diff} 战力</span>`;
        } else if (diff < 0) {
          deltaHtml = `<span class="delta-down tabular-nums">▼ ${diff} 战力</span>`;
        } else {
          deltaHtml = `<span class="delta-even">战力持平</span>`;
        }
      }
    } else {
      deltaHtml = `<span class="rarity-badge" style="color:var(--jade)">当前已穿戴</span>`;
    }

    const affixesHtml = item.affixes
      .map(
        (af) => `
          <div class="affix-row">
            <span>${escapeHtml(af.label)}</span>
            <span class="tabular-nums">${formatAffixValue(af)}</span>
          </div>
        `,
      )
      .join('');

    const compareMiniHtml =
      !isEquipped && equippedInSlot
        ? `
          <div class="compare-mini">
            当前已穿戴：
            <strong class="rarity-text-${equippedInSlot.rarity}">${escapeHtml(equippedInSlot.name)}${equippedInSlot.enhanceLevel > 0 ? ` +${equippedInSlot.enhanceLevel}` : ''}</strong>
            <span class="tabular-nums">（战力 ${equippedInSlot.powerScore}）</span>
          </div>
        `
        : '';

    const actionsHtml = isEquipped
      ? `
        <div class="inspector-actions">
          <button type="button" class="gothic-btn" data-action="unequip-slot" data-slot="${item.slot}">卸下装备</button>
        </div>
      `
      : isStash
        ? `
          <div class="inspector-actions">
            <button type="button" class="gothic-btn gothic-btn-gold" data-action="withdraw-stash" data-item-id="${escapeHtml(item.id)}">取回随身背包</button>
          </div>
        `
        : `
          <div class="inspector-actions">
            <button type="button" class="gothic-btn gothic-btn-primary" data-action="equip-item" data-item-id="${escapeHtml(item.id)}">穿戴装备</button>
            <button type="button" class="gothic-btn gothic-btn-gold" data-action="deposit-stash" data-item-id="${escapeHtml(item.id)}" title="存入账号共享仓库，本账号下其他职业角色可直接取用">存共享库</button>
            <button
              type="button"
              class="gothic-btn ${item.locked ? 'gothic-btn-locked' : ''}"
              data-action="toggle-lock"
              data-item-id="${escapeHtml(item.id)}"
              title="${item.locked ? '点击解除锁定' : '锁定装备以防误售与回收'}"
            >${SVG_LOCK_MINI} ${item.locked ? '已锁定' : '锁定'}</button>
            <button
              type="button"
              class="gothic-btn"
              data-action="sell-item"
              data-item-id="${escapeHtml(item.id)}"
              ${item.locked ? 'disabled title="已锁定，无法出售"' : ''}
            >出售 +${item.sellPrice}金</button>
          </div>
        `;

    return `
      <div class="inspector-card">
        <div class="inspector-head">
          <div class="item-glyph-box rarity-${item.rarity} rarity-text-${item.rarity}">
            ${getEquipSlotIconSvg(item.slot)}
            ${item.enhanceLevel > 0 ? `<span class="enhance-pill">+${item.enhanceLevel}</span>` : ''}
            ${item.setId ? '<span class="set-ribbon">套</span>' : ''}
          </div>
          <div style="min-width:0; flex:1">
            <div class="inspector-title rarity-text-${item.rarity}">
              ${escapeHtml(item.name)}${item.enhanceLevel > 0 ? ` +${item.enhanceLevel}` : ''}
            </div>
            <div class="inspector-sub">
              <span class="rarity-badge rarity-text-${item.rarity}">${rarityMeta.label}</span>
              <span>${slotMeta.label}</span>
              <span class="tabular-nums">需求 Lv.${item.level}</span>
            </div>
          </div>
        </div>

        <div class="inspector-power-row">
          <span class="metric-power tabular-nums">装备战力 ${item.powerScore}</span>
          ${deltaHtml}
        </div>

        <div class="affix-list">
          <div class="affix-base">
            <span>${escapeHtml(item.baseStat.label)}（基础）</span>
            <span class="tabular-nums">${formatAffixValue(item.baseStat)}</span>
          </div>
          ${affixesHtml || '<div style="font-size:11px;color:var(--text-muted)">无附加魔法词条</div>'}
        </div>

        ${item.legendaryEffect ? `<div class="legendary-box">${escapeHtml(item.legendaryEffect)}</div>` : ''}
        ${
          Array.isArray(item.sockets) && item.sockets.length > 0
            ? `
              <div class="item-sockets-strip">
                ${item.sockets
                  .map((g, idx) => {
                    if (!g) {
                      return `<span class="socket-pill is-empty">○ 空符文孔 #${idx + 1}</span>`;
                    }
                    const def = GEM_DEFINITIONS[g];
                    return `<span class="socket-pill is-filled" style="color:${def.color}; border-color:${def.color}">◆ ${escapeHtml(def.name)}</span>`;
                  })
                  .join('')}
              </div>
            `
            : ''
        }
        ${setBoxHtml}
        ${compareMiniHtml}
        ${actionsHtml}
      </div>
    `;
  }

  /* --------------------------------------------------------------------------
   * 3. Character & Attributes Modal
   * ------------------------------------------------------------------------ */
  private renderCharacterModal(state: WorldState): string {
    const { player } = state;
    const classCfg = HERO_CLASSES[player.classId];
    const stats = player.stats;
    const expPct =
      player.level >= MAX_LEVEL
        ? 100
        : Math.min(100, Math.round((player.exp / Math.max(1, player.expToNext)) * 100));

    const attrRows = ATTR_META.map((a) => {
      const val = player.attrs[a.key];
      const isPrimary = classCfg.primaryAttr === a.key;
      return `
        <div class="attr-row">
          <div class="attr-info">
            <div class="attr-name">
              <span>${a.label} ${a.code}</span>
              ${isPrimary ? '<span class="attr-primary-tag">职业主属性</span>' : ''}
            </div>
            <div class="attr-desc">${a.desc}</div>
          </div>
          <div class="attr-ctrl">
            <span class="attr-val tabular-nums">${val}</span>
            <button
              type="button"
              class="gothic-btn gothic-btn-gold gothic-btn-sm"
              data-action="alloc-attr"
              data-attr="${a.key}"
              ${player.unspentAttrPoints <= 0 ? 'disabled' : ''}
            >+1</button>
          </div>
        </div>
      `;
    }).join('');

    const combatStats: Array<[string, string]> = [
      ['攻击力', `${Math.round(stats.atk)}`],
      ['防御力', `${Math.round(stats.def)}`],
      ['生命上限', `${Math.round(stats.maxHp)}`],
      ['法力上限', `${Math.round(stats.maxMp)}`],
      ['暴击率', `${stats.critRate.toFixed(1)}%`],
      ['暴击伤害', `${stats.critDmg.toFixed(0)}%`],
      ['生命偷取', `${stats.lifeSteal.toFixed(1)}%`],
      ['移动速度', `${Math.round(stats.moveSpeed)}`],
      ['攻速加成', `+${stats.atkSpeed.toFixed(1)}%`],
      ['冷却缩减', `${stats.cdr.toFixed(1)}%`],
    ];

    const combatHtml = combatStats
      .map(
        ([k, v]) => `
          <div class="combat-stat-card">
            <span class="combat-stat-k">${k}</span>
            <span class="combat-stat-v tabular-nums">${v}</span>
          </div>
        `,
      )
      .join('');

    const resetFooterHtml = this.confirmReset
      ? `
        <span style="font-size:12px; color:#ffb8bc">确定清除当前存档并返回职业选择界面？</span>
        <button type="button" class="gothic-btn gothic-btn-danger gothic-btn-sm" data-action="reset-confirm">确认重置存档</button>
        <button type="button" class="gothic-btn gothic-btn-sm" data-action="reset-cancel">取消</button>
      `
      : `
        <button type="button" class="gothic-btn gothic-btn-danger gothic-btn-sm" data-action="reset-ask">返回标题 / 重置存档</button>
      `;

    const charSetsHtml =
      stats.activeSets.length === 0
        ? `<div class="active-set-mini" style="border-color:rgba(140,109,63,0.3); background:rgba(11,10,15,0.75); font-size:11px; color:var(--text-muted)">
            尚未穿戴套装装备。挑战「深渊秘境」必爆绿装套装，凑齐 2 件 / 4 件激活强力羁绊！
          </div>`
        : stats.activeSets
            .map((as) => {
              const def = ITEM_SETS[as.setId];
              return `
                <div class="active-set-mini">
                  <div class="set-box-header">
                    <span>${escapeHtml(def.name)}</span>
                    <span class="set-box-count tabular-nums">已穿戴 ${as.count}/4</span>
                  </div>
                  <div class="set-bonus-line ${as.has2pc ? 'is-active' : ''}">${escapeHtml(def.bonus2Label)}</div>
                  <div class="set-bonus-line ${as.has4pc ? 'is-active' : ''}">${escapeHtml(def.bonus4Label)}</div>
                </div>
              `;
            })
            .join('');

    return this.wrapModal(
      '角色属性与天赋专精',
      `
        <span class="metric-power tabular-nums">综合战力 ${stats.powerScore.toLocaleString()}</span>
        <span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币</span>
      `,
      `
        <div class="char-tabs">
          <button
            type="button"
            class="char-tab-btn ${this.characterTab === 'stats' ? 'is-active' : ''}"
            data-action="char-tab"
            data-tab="stats"
          >
            <span>基础属性与战绩</span>
            ${player.unspentAttrPoints > 0 ? `<span class="char-tab-pill tabular-nums">+${player.unspentAttrPoints}</span>` : ''}
          </button>
          <button
            type="button"
            class="char-tab-btn ${this.characterTab === 'talents' ? 'is-active' : ''}"
            data-action="char-tab"
            data-tab="talents"
          >
            <span>职业天赋专精</span>
            ${player.unspentTalentPoints > 0 ? `<span class="char-tab-pill tabular-nums">+${player.unspentTalentPoints}</span>` : ''}
          </button>
          <button
            type="button"
            class="char-tab-btn ${this.characterTab === 'titles' ? 'is-active' : ''}"
            data-action="char-tab"
            data-tab="titles"
          >
            <span>荣誉称号</span>
            <span class="tabular-nums" style="font-size:11px; opacity:0.8">(${player.unlockedTitles.length}/${TITLE_DEFINITIONS.length})</span>
          </button>
          <button
            type="button"
            class="char-tab-btn ${this.characterTab === 'wings' ? 'is-active' : ''}"
            data-action="char-tab"
            data-tab="wings"
          >
            <span>奇迹圣翼</span>
            <span class="tabular-nums" style="font-size:11px; color:#ffd45e">${player.wingTier}阶</span>
          </button>
        </div>

        ${this.renderFeedbackBanner()}

        ${
          this.characterTab === 'talents'
            ? this.renderTalentTab(state)
            : this.characterTab === 'titles'
              ? this.renderTitlesTab(state)
              : this.characterTab === 'wings'
                ? this.renderWingsTab(state)
                : `
              <div class="char-banner">
                <div class="char-banner-id">
                  <div class="class-seal" style="color:${classCfg.accentColor}">${getClassPortraitSvg(player.classId)}</div>
                  <div>
                    <div style="font-size:16px; font-weight:700; color:var(--text-primary)">
                      ${escapeHtml(player.name)}
                      <span style="font-size:12px; color:${classCfg.accentColor}; margin-left:6px">Lv.${player.level} ${classCfg.name}</span>
                    </div>
                    <div style="font-size:11px; color:var(--text-secondary)">${classCfg.title}</div>
                  </div>
                </div>

                <div class="char-exp-box">
                  <div class="section-heading" style="margin-bottom:4px">
                    <span>成长经验</span>
                    <span class="tabular-nums">${player.level >= MAX_LEVEL ? '已满级' : `${player.exp} / ${player.expToNext} (${expPct}%)`}</span>
                  </div>
                  <div class="exp-bar-wrap" style="min-width:0">
                    <div class="exp-bar-fill" style="width:${expPct}%"></div>
                    <div class="exp-bar-ticks"></div>
                  </div>
                </div>

                <div class="char-points-pill tabular-nums">
                  可分配属性点：${player.unspentAttrPoints}
                </div>
              </div>

              <div class="char-grid">
                <div>
                  <div class="section-heading"><span>四维基础属性</span></div>
                  <div class="attr-list">${attrRows}</div>

                  <div class="section-heading" style="margin-top:12px"><span>已激活套装羁绊</span></div>
                  <div class="active-sets-panel" style="margin-top:0">${charSetsHtml}</div>
                </div>

                <div>
                  <div class="section-heading"><span>综合战斗属性</span></div>
                  <div class="combat-stats-grid">${combatHtml}</div>

                  <div class="section-heading" style="margin-top:12px"><span>圣域冒险战绩</span></div>
                  <div class="record-grid tabular-nums">
                    <div class="record-card">
                      <div class="record-val">${player.kills.toLocaleString()}</div>
                      <div class="record-label">击杀怪物</div>
                    </div>
                    <div class="record-card">
                      <div class="record-val" style="color:#ff7e6b">${player.bossKills.toLocaleString()}</div>
                      <div class="record-label">斩杀首领</div>
                    </div>
                    <div class="record-card">
                      <div class="record-val" style="color:#ff9c3b">${player.legendaryDrops.toLocaleString()}</div>
                      <div class="record-label">爆出传奇暗金</div>
                    </div>
                    <div class="record-card">
                      <div class="record-val" style="color:#ffdf73">${player.bestKillStreak.toLocaleString()}</div>
                      <div class="record-label">最高连斩</div>
                    </div>
                    <div class="record-card">
                      <div class="record-val" style="color:#d499ff">${player.highestRiftTier > 0 ? `第 ${player.highestRiftTier} 层` : '未通关'}</div>
                      <div class="record-label">最高秘境</div>
                    </div>
                  </div>
                </div>
              </div>

              <div class="char-footer">${resetFooterHtml}</div>
            `
        }
      `,
    );
  }

  private renderTalentTab(state: WorldState): string {
    const { player } = state;
    let totalSpent = 0;
    for (const def of TALENT_DEFINITIONS) {
      totalSpent += player.talents[def.id] ?? 0;
    }
    const canReset = totalSpent > 0 && player.gold >= TALENT_RESET_COST;

    const cardsHtml = TALENT_DEFINITIONS.map((def) => {
      const rank = player.talents[def.id] ?? 0;
      const isMaxed = rank >= def.maxRank;
      const canUpgrade = player.unspentTalentPoints > 0 && !isMaxed;

      let pipsHtml = '';
      for (let i = 0; i < def.maxRank; i++) {
        pipsHtml += `<span class="talent-pip ${i < rank ? 'is-filled' : ''}"></span>`;
      }

      return `
        <div class="talent-card ${rank > 0 ? 'is-invested' : ''} ${isMaxed ? 'is-maxed' : ''}" style="--talent-color:${def.color}">
          <div class="talent-card-head">
            <div class="talent-glyph">${escapeHtml(def.glyph)}</div>
            <div class="talent-title-col">
              <div class="talent-name">${escapeHtml(def.name)}</div>
              <span class="talent-cat cat-${def.category}">${TALENT_CATEGORY_LABELS[def.category]}</span>
            </div>
          </div>

          <div class="talent-pips-row">
            <div class="talent-pips">${pipsHtml}</div>
            <span class="talent-rank-text tabular-nums">(${rank}/${def.maxRank})</span>
          </div>

          <div class="talent-summary">${escapeHtml(def.summaryPerRank)}</div>

          <button
            type="button"
            class="gothic-btn gothic-btn-sm ${canUpgrade ? 'gothic-btn-gold' : ''} talent-upgrade-btn"
            data-action="upgrade-talent"
            data-talent-id="${def.id}"
            ${!canUpgrade ? 'disabled' : ''}
          >
            ${isMaxed ? '已修至满级' : '+ 升级天赋'}
          </button>
        </div>
      `;
    }).join('');

    return `
      <div class="talent-toolbar">
        <div class="talent-toolbar-left">
          <div class="char-points-pill tabular-nums">
            可用天赋点：${player.unspentTalentPoints}
          </div>
          <span style="font-size:12px; color:var(--text-secondary)" class="tabular-nums">
            已投入 ${totalSpent} 点 · 每升 1 级自动获得 1 点专精天赋
          </span>
        </div>
        <button
          type="button"
          class="gothic-btn gothic-btn-sm gothic-btn-danger"
          data-action="reset-talents"
          ${!canReset ? 'disabled' : ''}
        >
          洗点重置 (${TALENT_RESET_COST}金)
        </button>
      </div>

      <div class="talent-grid">${cardsHtml}</div>
    `;
  }

  private renderTitlesTab(state: WorldState): string {
    const { player } = state;
    const cardsHtml = TITLE_DEFINITIONS.map((def) => {
      const unlocked = player.unlockedTitles.includes(def.id);
      const equipped = player.activeTitle === def.id;

      let statusBadge = `<span class="rarity-badge" style="color:var(--text-muted)">未解锁</span>`;
      if (equipped) {
        statusBadge = `<span class="rarity-badge" style="color:var(--gold-bright)">已佩戴</span>`;
      } else if (unlocked) {
        statusBadge = `<span class="rarity-badge" style="color:var(--jade)">已解锁</span>`;
      }

      const actionBtn = !unlocked
        ? `<button type="button" class="gothic-btn gothic-btn-sm" disabled>尚未解锁</button>`
        : equipped
          ? `<button type="button" class="gothic-btn gothic-btn-sm" data-action="equip-title" data-title-id="">卸下称号</button>`
          : `<button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="equip-title" data-title-id="${def.id}">佩戴称号</button>`;

      return `
        <div class="title-ach-card ${unlocked ? '' : 'is-locked'} ${equipped ? 'is-equipped' : ''}">
          <div class="title-ach-head">
            <span class="title-ach-name" style="color:${def.color}">「${escapeHtml(def.name)}」</span>
            ${statusBadge}
          </div>
          <div class="title-ach-cond">解锁条件：${escapeHtml(def.conditionText)}</div>
          <div class="title-ach-bonus">永久属性加成：${escapeHtml(def.bonusText)}</div>
          <div class="title-ach-footer">${actionBtn}</div>
        </div>
      `;
    }).join('');

    return `
      <div class="titles-intro">
        达成圣域冒险成就即可永久解锁荣誉称号！佩戴称号将在左上角名牌展示，并立即激活对应永久属性加成。
      </div>
      <div class="titles-grid">${cardsHtml}</div>
    `;
  }

  private renderWingsTab(state: WorldState): string {
    const { player } = state;
    const mat = player.wingMaterials ?? { feathers: 0, mayaGems: 0 };
    const nextDef = WING_TIERS.find((w) => w.tier === player.wingTier + 1);
    const canForge = Boolean(
      nextDef &&
        mat.feathers >= nextDef.feathersCost &&
        mat.mayaGems >= nextDef.mayaCost &&
        player.gold >= nextDef.goldCost,
    );

    const tierCards = WING_TIERS.map((w) => {
      const unlocked = player.wingTier >= w.tier;
      const isNext = player.wingTier + 1 === w.tier;
      return `
        <div class="wing-tier-card ${unlocked ? 'is-unlocked' : ''} ${isNext ? 'is-next' : ''}">
          <div class="wing-tier-head">
            <span class="wing-tier-badge" style="color:${w.color}; border-color:${w.color}">${w.tier}阶</span>
            <div>
              <div class="wing-tier-name" style="color:${w.color}">${escapeHtml(w.name)}</div>
              <div class="wing-tier-sub">${escapeHtml(w.subtitle)}</div>
            </div>
            <span class="rarity-badge" style="color:${unlocked ? '#66ffae' : isNext ? '#ffd45e' : 'var(--text-muted)'}">
              ${unlocked ? '已觉醒' : isNext ? '可锻造' : '未解锁'}
            </span>
          </div>
          <div class="wing-tier-bonus">${escapeHtml(w.bonusText)}</div>
          <div class="wing-tier-cost tabular-nums">
            <span>洛克之羽 ${w.feathersCost}</span>
            <span>玛雅宝石 ${w.mayaCost}</span>
            <span>${w.goldCost.toLocaleString()} 金币</span>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="wings-toolbar">
        <div class="wings-materials tabular-nums">
          <span class="wing-mat-pill is-feather">洛克之羽：<strong>${mat.feathers}</strong></span>
          <span class="wing-mat-pill is-maya">玛雅宝石：<strong>${mat.mayaGems}</strong></span>
          <span class="wing-mat-pill is-gold">金币：<strong>${player.gold.toLocaleString()}</strong></span>
        </div>
        ${
          nextDef
            ? `
              <button
                type="button"
                class="gothic-btn gothic-btn-primary"
                data-action="forge-wing"
                ${!canForge ? 'disabled' : ''}
              >
                锻造进阶：${escapeHtml(nextDef.name)}
              </button>
            `
            : `<span class="rarity-badge" style="color:#ff8459">已觉醒三阶绝世赤月炽天使六翼</span>`
        }
      </div>
      <div class="wings-hint">
        击败野外精英、世界首领或在深渊石碑开启「恶魔广场（5波血潮）」可大量获取洛克之羽与玛雅宝石！锻造三阶圣翼立即在 3D 角色背部觉醒六翼赤金光轮！
      </div>
      <div class="wings-grid">${tierCards}</div>
    `;
  }

  /* --------------------------------------------------------------------------
   * 4. Blacksmith Modal
   * ------------------------------------------------------------------------ */
  private renderBlacksmithModal(state: WorldState): string {
    const { player } = state;
    const npc = INITIAL_NPCS.find((n) => n.role === 'blacksmith');

    const slotCards = EQUIP_SLOTS.map((slot) => {
      const meta = SLOT_META[slot];
      const item = player.equipment[slot];
      const selected = this.selectedBlacksmithSlot === slot;
      if (!item) {
        return `
          <div class="equip-slot-row" style="opacity:0.45; cursor:default">
            <div class="item-glyph-box">${getEquipSlotIconSvg(slot)}</div>
            <div class="equip-slot-meta">
              <div class="equip-slot-label">${meta.label}</div>
              <div class="equip-slot-name" style="color:var(--text-muted)">未穿戴装备</div>
            </div>
          </div>
        `;
      }
      return `
        <div class="equip-slot-row rarity-${item.rarity} ${selected ? 'is-selected' : ''}" data-action="bs-select" data-slot="${slot}">
          <div class="item-glyph-box rarity-${item.rarity} rarity-text-${item.rarity}">
            ${getEquipSlotIconSvg(slot)}
            ${item.enhanceLevel > 0 ? `<span class="enhance-pill">+${item.enhanceLevel}</span>` : ''}
          </div>
          <div class="equip-slot-meta">
            <div class="equip-slot-label">${meta.label} · 强化 +${item.enhanceLevel}</div>
            <div class="equip-slot-name rarity-text-${item.rarity}">${escapeHtml(item.name)}</div>
            <div class="equip-slot-power tabular-nums">战力 ${item.powerScore}</div>
          </div>
        </div>
      `;
    }).join('');

    const targetItem = player.equipment[this.selectedBlacksmithSlot];
    let forgeHtml = `<div class="forge-box"><div class="inspector-empty">请先在左侧选择一件已穿戴装备进行强化</div></div>`;

    if (targetItem) {
      const slotMeta = SLOT_META[targetItem.slot];
      const isMax = targetItem.enhanceLevel >= MAX_ENHANCE_LEVEL;
      const cost = enhanceCost(targetItem);
      const rate = enhanceRate(targetItem);
      const canAfford = player.gold >= cost;
      const reforgeCost = getReforgeCost(targetItem.level, targetItem.rarity);
      const canReforge = player.gold >= reforgeCost;
      const nextBaseVal = targetItem.baseStat.isPercent
        ? +(targetItem.baseStat.value * 1.12).toFixed(1)
        : Math.max(Math.round(targetItem.baseStat.value) + 1, Math.round(targetItem.baseStat.value * 1.12));
      const nextPower = Math.max(targetItem.powerScore + 6, Math.round(targetItem.powerScore * 1.12));

      const currentAffixesHtml = targetItem.affixes
        .map(
          (af) => `
            <div class="affix-row">
              <span>${escapeHtml(af.label)}</span>
              <span class="tabular-nums">${formatAffixValue(af)}</span>
            </div>
          `,
        )
        .join('');

      forgeHtml = `
        <div class="forge-box">
          <div class="inspector-head">
            <div class="item-glyph-box rarity-${targetItem.rarity} rarity-text-${targetItem.rarity}">
              ${getEquipSlotIconSvg(targetItem.slot)}
              ${targetItem.enhanceLevel > 0 ? `<span class="enhance-pill">+${targetItem.enhanceLevel}</span>` : ''}
            </div>
            <div>
              <div class="inspector-title rarity-text-${targetItem.rarity}">${escapeHtml(targetItem.name)}</div>
              <div class="inspector-sub">
                <span>${slotMeta.label}</span>
                <span>${RARITY_META[targetItem.rarity].label}</span>
                <span class="tabular-nums">战力 ${targetItem.powerScore}</span>
              </div>
            </div>
          </div>

          <div class="forge-affixes-box">
            <div class="affix-base">
              <span>${escapeHtml(targetItem.baseStat.label)}（基础）</span>
              <span class="tabular-nums">${formatAffixValue(targetItem.baseStat)}</span>
            </div>
            ${currentAffixesHtml || '<div style="font-size:11px;color:var(--text-muted)">当前无附加词条</div>'}
            ${targetItem.legendaryEffect ? `<div class="legendary-box" style="margin-top:4px">${escapeHtml(targetItem.legendaryEffect)}</div>` : ''}
          </div>

          ${
            isMax
              ? `<div class="forge-upgrade-row"><span class="forge-lv-badge">已达最高神兵强化 +${MAX_ENHANCE_LEVEL}</span></div>`
              : `
                <div class="forge-upgrade-row tabular-nums">
                  <span class="forge-lv-badge">+${targetItem.enhanceLevel}</span>
                  <span class="forge-arrow">→</span>
                  <span class="forge-lv-badge" style="color:#66ffae">+${targetItem.enhanceLevel + 1}</span>
                </div>

                <div class="forge-meta-grid tabular-nums">
                  <div class="forge-meta-item">
                    <span style="color:var(--text-secondary)">${escapeHtml(targetItem.baseStat.label)}</span>
                    <span style="color:#66ffae; font-weight:700">${formatAffixValue(targetItem.baseStat)} → +${nextBaseVal}${targetItem.baseStat.isPercent ? '%' : ''}</span>
                  </div>
                  <div class="forge-meta-item">
                    <span style="color:var(--text-secondary)">预计战力</span>
                    <span style="color:#ffb85c; font-weight:700">${targetItem.powerScore} → ${nextPower}</span>
                  </div>
                  <div class="forge-meta-item">
                    <span style="color:var(--text-secondary)">强化费用</span>
                    <span style="color:${canAfford ? '#f5d04c' : '#ff6b72'}; font-weight:700">${cost.toLocaleString()} 金币</span>
                  </div>
                  <div class="forge-meta-item">
                    <span style="color:var(--text-secondary)">锻造成功率</span>
                    <span style="color:${rate >= 85 ? '#66ffae' : rate >= 65 ? '#f5d04c' : '#ff9c3b'}; font-weight:700">${rate}%</span>
                  </div>
                </div>

                <button
                  type="button"
                  class="gothic-btn gothic-btn-primary"
                  data-action="bs-enhance"
                  data-slot="${targetItem.slot}"
                  ${!canAfford ? 'disabled' : ''}
                >
                  铁匠强化（消耗 ${cost.toLocaleString()} 金币）
                </button>
              `
          }

          <div class="forge-reforge-box">
            <div class="forge-reforge-info">
              <div class="forge-reforge-title">神兵洗练 · 费用 <span class="tabular-nums" style="color:${canReforge ? '#f5d04c' : '#ff6b72'}">${reforgeCost.toLocaleString()} 金币</span></div>
              <div class="forge-reforge-note">重新随机附加词条，保留强化等级、镶嵌宝石与传奇特效</div>
            </div>
            <button
              type="button"
              class="gothic-btn gothic-btn-gold"
              data-action="bs-reforge"
              data-slot="${targetItem.slot}"
              ${!canReforge ? 'disabled' : ''}
            >
              洗练词条
            </button>
          </div>

          <div class="forge-sockets-box">
            <div class="forge-sockets-head">
              <span class="forge-reforge-title">符文宝石镶嵌（无损拆卸）</span>
              <div class="gem-pouch-pills tabular-nums">
                ${GEM_ORDER.map((gk) => {
                  const gd = GEM_DEFINITIONS[gk];
                  const cnt = player.gems?.[gk] ?? 0;
                  return `<span class="gem-pouch-pill" style="color:${gd.color}; border-color:${cnt > 0 ? gd.color : 'rgba(140,109,63,0.3)'}" title="${escapeHtml(gd.name)}：${escapeHtml(gd.desc)}">${gd.glyph}×${cnt}</span>`;
                }).join('')}
              </div>
            </div>
            ${
              Array.isArray(targetItem.sockets) && targetItem.sockets.length > 0
                ? `
                  <div class="forge-socket-rows">
                    ${targetItem.sockets
                      .map((curGem, sIdx) => {
                        if (curGem) {
                          const gd = GEM_DEFINITIONS[curGem];
                          return `
                            <div class="forge-socket-row is-filled">
                              <span class="socket-gem-badge" style="color:${gd.color}; border-color:${gd.color}">${gd.glyph}</span>
                              <div class="socket-gem-meta">
                                <div class="socket-gem-name" style="color:${gd.color}">孔位 #${sIdx + 1} · ${escapeHtml(gd.name)}</div>
                                <div class="socket-gem-desc">${escapeHtml(gd.desc)}</div>
                              </div>
                              <button type="button" class="gothic-btn gothic-btn-sm" data-action="bs-unsocket" data-slot="${targetItem.slot}" data-socket-idx="${sIdx}">拆卸</button>
                            </div>
                          `;
                        }
                        return `
                          <div class="forge-socket-row is-empty">
                            <span class="socket-gem-badge is-empty">○</span>
                            <div class="socket-gem-meta">
                              <div class="socket-gem-name">空镶嵌孔 #${sIdx + 1}</div>
                              <div class="socket-gem-btns">
                                ${GEM_ORDER.map((gk) => {
                                  const gd = GEM_DEFINITIONS[gk];
                                  const cnt = player.gems?.[gk] ?? 0;
                                  return `<button type="button" class="gem-insert-btn" style="color:${gd.color}; border-color:${cnt > 0 ? gd.color : 'rgba(140,109,63,0.3)'}" data-action="bs-socket" data-slot="${targetItem.slot}" data-socket-idx="${sIdx}" data-gem="${gk}" ${cnt <= 0 ? 'disabled' : ''} title="${escapeHtml(gd.desc)}">+${gd.glyph}${gd.name.slice(0, 2)}</button>`;
                                }).join('')}
                              </div>
                            </div>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>
                `
                : `<div class="forge-reforge-note">普通/魔法装备无镶嵌孔；穿戴 稀有 / 史诗 / 传奇 装备即可获得 1–2 个符文宝石孔位。</div>`
            }
          </div>
        </div>
      `;
    }

    const commonCount = player.inventory.filter((i) => i.rarity === 'common').length;
    const magicCount = player.inventory.filter((i) => i.rarity === 'common' || i.rarity === 'magic').length;
    const rareCount = player.inventory.filter(
      (i) => i.rarity === 'common' || i.rarity === 'magic' || i.rarity === 'rare',
    ).length;

    const isCubeTab = this.blacksmithTab === 'cube';
    const extractableLegendaries = player.inventory.filter(
      (i) => i.rarity === 'legendary' && Boolean(i.legendaryEffect) && !i.locked,
    );
    const extractedPowers = player.extractedPowers ?? [];
    const equippedPowers = player.equippedPowers ?? [];

    const cubeBodyHtml = `
      <div class="cube-layout">
        <div class="cube-panel">
          <div class="section-heading">
            <span>投入背包传奇装备萃取威能</span>
            <span class="tabular-nums" style="color:#ffd866">费用 ${KANAI_EXTRACT_COST} 金/次</span>
          </div>
          <div style="font-size:11px; color:var(--text-secondary); margin-bottom:8px">
            消耗一件未锁定的传奇暗金装备，永久提取其传奇特效存入远古魔盒（最多同时激活 ${MAX_KANAI_POWERS} 条，每条额外 +115 战力与 +5% 技能伤害）。
          </div>
          <div class="cube-list">
            ${
              extractableLegendaries.length > 0
                ? extractableLegendaries
                    .map((it) => {
                      const already = extractedPowers.includes(it.legendaryEffect ?? '');
                      const canAfford = player.gold >= KANAI_EXTRACT_COST;
                      return `
                        <div class="cube-item-card rarity-legendary">
                          <div class="cube-item-meta">
                            <div class="rarity-text-legendary" style="font-weight:700">${escapeHtml(it.name)}</div>
                            <div class="cube-effect-text">${escapeHtml(it.legendaryEffect ?? '')}</div>
                          </div>
                          <button
                            type="button"
                            class="gothic-btn gothic-btn-sm gothic-btn-primary"
                            data-action="cube-extract"
                            data-item-id="${escapeHtml(it.id)}"
                            ${already || !canAfford ? 'disabled' : ''}
                          >
                            ${already ? '已收录' : `萃取 (${KANAI_EXTRACT_COST}金)`}
                          </button>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="market-empty">随身背包暂无未锁定的可萃取传奇装备。</div>`
            }
          </div>
        </div>

        <div class="cube-panel">
          <div class="section-heading">
            <span>远古魔盒威能库 (${extractedPowers.length})</span>
            <span class="rarity-badge" style="color:#d499ff">已激活 ${equippedPowers.length}/${MAX_KANAI_POWERS}</span>
          </div>
          <div class="cube-list">
            ${
              extractedPowers.length > 0
                ? extractedPowers
                    .map((eff) => {
                      const active = equippedPowers.includes(eff);
                      return `
                        <div class="cube-power-card ${active ? 'is-active' : ''}">
                          <div class="cube-effect-text" style="color:${active ? '#ffe7a6' : 'var(--text-primary)'}">${escapeHtml(eff)}</div>
                          <button
                            type="button"
                            class="gothic-btn gothic-btn-sm ${active ? '' : 'gothic-btn-gold'}"
                            data-action="cube-toggle"
                            data-effect="${escapeHtml(eff)}"
                          >
                            ${active ? '卸下' : '激活威能'}
                          </button>
                        </div>
                      `;
                    })
                    .join('')
                : `<div class="market-empty">尚未萃取任何传奇威能，从左侧投入多余的暗金装备即可永久解锁！</div>`
            }
          </div>
        </div>
      </div>
    `;

    return this.wrapModal(
      '铁匠·赫拉德 — 神兵锻造与远古魔盒',
      `<span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币</span>`,
      `
        ${npc ? `<div class="npc-greeting-bar">“${escapeHtml(npc.greeting)}”</div>` : ''}
        <div class="char-tabs">
          <button type="button" class="char-tab-btn ${!isCubeTab ? 'is-active' : ''}" data-action="bs-tab" data-tab="forge">
            <span>神兵强化 · 洗练 · 宝石镶嵌</span>
          </button>
          <button type="button" class="char-tab-btn ${isCubeTab ? 'is-active' : ''}" data-action="bs-tab" data-tab="cube">
            <span>远古魔盒 · 传奇威能萃取</span>
            <span class="tabular-nums" style="font-size:11px; color:#d499ff">(${equippedPowers.length}/${MAX_KANAI_POWERS})</span>
          </button>
        </div>
        ${this.renderFeedbackBanner()}
        ${
          isCubeTab
            ? cubeBodyHtml
            : `
              <div class="bs-layout">
                <div>
                  <div class="section-heading"><span>选择要强化的已穿戴装备</span></div>
                  <div class="equipped-list">${slotCards}</div>
                </div>

                <div>
                  <div class="section-heading"><span>铁匠熔炉</span></div>
                  ${forgeHtml}

                  <div class="salvage-box">
                    <div class="section-heading" style="margin-bottom:4px">
                      <span>一键装备回收（换取金币）</span>
                      <span class="tabular-nums">背包 ${player.inventory.length}/${INVENTORY_CAPACITY}</span>
                    </div>
                    <div style="font-size:11px; color:var(--text-muted)">仅回收背包内未穿戴的低阶装备，史诗与传奇暗金绝对安全保留。</div>
                    <div class="salvage-btns">
                      <button type="button" class="gothic-btn gothic-btn-sm" data-action="salvage" data-rarity="common" ${commonCount === 0 ? 'disabled' : ''}>
                        回收所有普通装备 (${commonCount})
                      </button>
                      <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="salvage" data-rarity="magic" ${magicCount === 0 ? 'disabled' : ''}>
                        回收普通+魔法装备 (${magicCount})
                      </button>
                      <button type="button" class="gothic-btn gothic-btn-sm" data-action="salvage" data-rarity="rare" ${rareCount === 0 ? 'disabled' : ''}>
                        回收普通+魔法+稀有装备 (${rareCount})
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            `
        }
      `,
    );
  }

  /* --------------------------------------------------------------------------
   * 5. Merchant Modal
   * ------------------------------------------------------------------------ */
  private renderMerchantModal(state: WorldState): string {
    const { player } = state;
    const npc = INITIAL_NPCS.find((n) => n.role === 'merchant');

    const sellRows =
      player.inventory.length === 0
        ? `<div class="inspector-empty">背包内暂无可出售装备</div>`
        : `<div class="sell-list">${player.inventory
            .map((item) => {
              return `
                <div class="sell-item-row rarity-${item.rarity}">
                  <div class="item-glyph-box rarity-${item.rarity} rarity-text-${item.rarity}">${getEquipSlotIconSvg(item.slot)}</div>
                  <div class="equip-slot-meta">
                    <div class="equip-slot-name rarity-text-${item.rarity}">${escapeHtml(item.name)}</div>
                    <div class="equip-slot-label tabular-nums">Lv.${item.level} · 战力 ${item.powerScore}</div>
                  </div>
                  <button
                    type="button"
                    class="gothic-btn gothic-btn-sm gothic-btn-gold tabular-nums"
                    data-action="sell-item"
                    data-item-id="${escapeHtml(item.id)}"
                    ${item.locked ? 'disabled title="已锁定，无法出售"' : ''}
                  >
                    ${item.locked ? '已锁定' : `+${item.sellPrice}金`}
                  </button>
                </div>
              `;
            })
            .join('')}</div>`;

    return this.wrapModal(
      '药剂师·阿卡拉 — 补给与收购',
      `<span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币</span>`,
      `
        ${npc ? `<div class="npc-greeting-bar">“${escapeHtml(npc.greeting)}”</div>` : ''}
        ${this.renderFeedbackBanner()}

        <div class="section-heading"><span>秘制药水补给</span></div>
        <div class="potion-shop-grid">
          <div class="potion-shop-card">
            <div class="potion-shop-head">
              <div class="potion-shop-icon">${SVG_POTION_HP_LG}</div>
              <div style="flex:1">
                <div style="font-size:14px; font-weight:700; color:#ff8088">生命药水</div>
                <div style="font-size:11px; color:var(--text-secondary)">快捷键 [Q] · 瞬间恢复大量生命值</div>
              </div>
              <div class="tabular-nums" style="text-align:right">
                <div style="font-size:12px; font-weight:700; color:#f5d04c">${HP_POTION_COST} 金/瓶</div>
                <div style="font-size:11px; color:var(--text-muted)">持有 ${player.hpPotions}</div>
              </div>
            </div>
            <div class="potion-shop-btns">
              <button type="button" class="gothic-btn gothic-btn-sm" data-action="buy-potion" data-kind="hp" data-qty="1" ${player.gold < HP_POTION_COST ? 'disabled' : ''}>
                购买 x1 (${HP_POTION_COST}金)
              </button>
              <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-primary" data-action="buy-potion" data-kind="hp" data-qty="5" ${player.gold < HP_POTION_COST * 5 ? 'disabled' : ''}>
                购买 x5 (${HP_POTION_COST * 5}金)
              </button>
            </div>
          </div>

          <div class="potion-shop-card">
            <div class="potion-shop-head">
              <div class="potion-shop-icon">${SVG_POTION_MP_LG}</div>
              <div style="flex:1">
                <div style="font-size:14px; font-weight:700; color:#7cc4ff">法力药水</div>
                <div style="font-size:11px; color:var(--text-secondary)">快捷键 [E] · 瞬间恢复大量法力值</div>
              </div>
              <div class="tabular-nums" style="text-align:right">
                <div style="font-size:12px; font-weight:700; color:#f5d04c">${MP_POTION_COST} 金/瓶</div>
                <div style="font-size:11px; color:var(--text-muted)">持有 ${player.mpPotions}</div>
              </div>
            </div>
            <div class="potion-shop-btns">
              <button type="button" class="gothic-btn gothic-btn-sm" data-action="buy-potion" data-kind="mp" data-qty="1" ${player.gold < MP_POTION_COST ? 'disabled' : ''}>
                购买 x1 (${MP_POTION_COST}金)
              </button>
              <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="buy-potion" data-kind="mp" data-qty="5" ${player.gold < MP_POTION_COST * 5 ? 'disabled' : ''}>
                购买 x5 (${MP_POTION_COST * 5}金)
              </button>
            </div>
          </div>
        </div>

        <div class="section-heading">
          <span>背包装备快捷出售</span>
          <span class="tabular-nums">${player.inventory.length} / ${INVENTORY_CAPACITY}</span>
        </div>
        ${sellRows}
      `,
      'modal-window-md',
    );
  }

  /* --------------------------------------------------------------------------
   * 6. Bounty Board Modal
   * ------------------------------------------------------------------------ */
  private renderBountyModal(state: WorldState): string {
    const npc = INITIAL_NPCS.find((n) => n.role === 'bounty');
    const filteredDefs = QUEST_DEFINITIONS.filter((def) => {
      if (this.bountyTab === 'all') return true;
      const cat = def.category ?? 'bounty';
      return cat === this.bountyTab;
    });

    const rowsHtml = filteredDefs.map((def) => {
      const prog = state.quests.find((q) => q.id === def.id) ?? {
        id: def.id,
        progress: 0,
        completed: false,
        claimed: false,
      };
      const pct = Math.min(100, Math.round((prog.progress / def.requiredCount) * 100));
      const claimable = prog.completed && !prog.claimed;
      const isSide = def.category === 'side';

      const rewardGearHtml = def.rewardRarity
        ? `<span class="rarity-badge rarity-text-${def.rewardRarity}">必爆 ${RARITY_META[def.rewardRarity].label}装备</span>`
        : '';
      const rewardMatHtml = def.rewardMaterial
        ? `<span class="reward-pill" style="color:${LIFE_MATERIALS[def.rewardMaterial.id].color}">+${LIFE_MATERIALS[def.rewardMaterial.id].name}×${def.rewardMaterial.qty}</span>`
        : '';

      let actionHtml = `<span style="font-size:12px; color:var(--text-muted); white-space:nowrap" class="tabular-nums">进行中 ${prog.progress}/${def.requiredCount}</span>`;
      if (prog.claimed) {
        actionHtml = `<span class="rarity-badge" style="color:var(--jade)">已完成</span>`;
      } else if (claimable) {
        actionHtml = `<button type="button" class="gothic-btn gothic-btn-gold" data-action="claim-quest" data-quest-id="${def.id}">领取奖励</button>`;
      }

      return `
        <div class="bounty-card ${claimable ? 'is-claimable' : ''} ${prog.claimed ? 'is-claimed' : ''}">
          <div class="bounty-main">
            <div class="bounty-title-row">
              <span class="bounty-title">${escapeHtml(def.title)}</span>
              ${isSide ? '<span class="rarity-badge" style="color:#66f2b5">生活支线</span>' : ''}
              ${def.targetZone ? `<span class="hero-zone-danger">${ZONES[def.targetZone].name}</span>` : ''}
            </div>
            <div class="bounty-desc">${escapeHtml(def.description)}</div>
            <div class="bounty-progress-wrap">
              <div class="bounty-progress-track">
                <div class="bounty-progress-fill ${prog.completed ? 'is-done' : ''}" style="width:${pct}%"></div>
              </div>
              <span class="tabular-nums" style="font-size:11px; color:var(--text-secondary)">${prog.progress} / ${def.requiredCount}</span>
            </div>
            <div class="bounty-rewards">
              <span class="reward-pill metric-gold tabular-nums">+${def.rewardGold.toLocaleString()} 金币</span>
              <span class="reward-pill tabular-nums" style="color:#c9a6ff">+${def.rewardExp.toLocaleString()} 经验</span>
              ${rewardGearHtml}
              ${rewardMatHtml}
            </div>
          </div>
          <div>${actionHtml}</div>
        </div>
      `;
    }).join('');

    return this.wrapModal(
      '悬赏官·凯恩 — 圣域讨伐悬赏与生活支线',
      `<span class="metric-gold tabular-nums">${state.player.gold.toLocaleString()} 金币</span>`,
      `
        ${npc ? `<div class="npc-greeting-bar">“${escapeHtml(npc.greeting)}”</div>` : ''}
        <div class="v11-tab-row">
          <button type="button" class="gothic-btn gothic-btn-sm ${this.bountyTab === 'all' ? 'gothic-btn-gold' : ''}" data-action="bounty-tab" data-tab="all">全部委托 (${QUEST_DEFINITIONS.length})</button>
          <button type="button" class="gothic-btn gothic-btn-sm ${this.bountyTab === 'bounty' ? 'gothic-btn-gold' : ''}" data-action="bounty-tab" data-tab="bounty">讨伐悬赏</button>
          <button type="button" class="gothic-btn gothic-btn-sm ${this.bountyTab === 'side' ? 'gothic-btn-gold' : ''}" data-action="bounty-tab" data-tab="side">采药 / 垂钓 / 炼金支线</button>
          <button type="button" class="gothic-btn gothic-btn-sm" data-action="open-alchemy" style="margin-left:auto">前往炼金工坊 [L]</button>
        </div>
        <div class="bounty-list">${rowsHtml}</div>
      `,
      'modal-window-md',
    );
  }

  /* --------------------------------------------------------------------------
   * 7. World Map & Waypoints Modal (Hand-Drawn Dark-Parchment Cartography)
   * ------------------------------------------------------------------------ */
  private paintWorldMapCanvas(): void {
    const canvas = this.root.querySelector('[data-worldmap-art]') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(getWorldMapArtCanvas(), 0, 0, canvas.width, canvas.height);
  }

  private getStoryMapTarget(state: WorldState): { pos: Vec2; label: string } | null {
    const { story } = state;
    if (story.completedAll) return null;
    const chapter = STORY_CHAPTERS[Math.min(story.chapterIndex, STORY_CHAPTERS.length - 1)];
    if (!chapter) return null;

    if (chapter.kind === 'talk_npc' || story.progress >= chapter.requiredCount) {
      const npc =
        state.npcs.find((n) => chapter.speakerName.includes(n.name.split('·')[1] ?? n.name)) ??
        state.npcs.find((n) => n.role === 'bounty');
      return {
        pos: npc ? { x: npc.x, y: npc.y } : { x: 760, y: 500 },
        label: `主线 · 对话`,
      };
    }

    if (chapter.kind === 'kill_boss' && chapter.targetTemplateId) {
      const camp = INITIAL_CAMPS.find((c) => c.templateIds.includes(chapter.targetTemplateId!));
      if (camp) {
        return { pos: { x: camp.x, y: camp.y }, label: `主线` };
      }
    }

    if (chapter.targetZone) {
      return { pos: ZONES[chapter.targetZone].waypoint, label: `主线` };
    }

    return null;
  }

  private renderWorldMapModal(state: WorldState): string {
    const { player } = state;
    const toPct = (v: number, total: number) => ((v / total) * 100).toFixed(2);

    // Calligraphic region labels placed organically on clear parchment areas (zero pin overlap)
    const regionLabelPos: Record<ZoneId, { x: number; y: number }> = {
      sanctuary: { x: 17, y: 34 },
      darkwood: { x: 67, y: 10 },
      bonegrave: { x: 24, y: 68 },
      lavacavern: { x: 77, y: 55 },
    };

    const regionTitlesHtml = ZONE_ORDER.map((zoneId) => {
      const z = ZONES[zoneId];
      const pos = regionLabelPos[zoneId];
      return `
        <div class="map-region-title" style="left:${pos.x}%; top:${pos.y}%">
          <div class="map-region-name">${escapeHtml(z.name)}</div>
          <div class="map-region-lv">${z.safeZone ? '安全区主城' : `Lv.${z.minLevel}-${z.maxLevel}`}</div>
        </div>
      `;
    }).join('');

    const waypointPins = ZONE_ORDER.map((zoneId) => {
      const z = ZONES[zoneId];
      const unlocked = zoneId === 'sanctuary' || player.unlockedWaypoints.includes(zoneId);
      const left = toPct(z.waypoint.x, WORLD_WIDTH);
      const top = toPct(z.waypoint.y, WORLD_HEIGHT);
      return `
        <div class="map-pin" style="left:${left}%; top:${top}%">
          <button
            type="button"
            class="map-wp-btn ${unlocked ? '' : 'is-locked'}"
            data-action="teleport"
            data-zone="${zoneId}"
            ${unlocked ? '' : 'disabled'}
            title="${unlocked ? `点击传送至 ${z.name}` : `探索 ${z.name} 传送古阵后解锁`}"
          ></button>
          <span class="map-pin-label">${escapeHtml(z.name)}传送阵</span>
        </div>
      `;
    }).join('');

    const bossPins = INITIAL_CAMPS.filter((c) => c.bossCamp)
      .map((camp) => {
        const tplId = camp.templateIds[0];
        const tpl = ENEMY_TEMPLATES[tplId];
        if (!tpl) return '';
        const alive = state.enemies.some((e) => e.templateId === tplId && e.hp > 0);
        const left = toPct(camp.x, WORLD_WIDTH);
        const top = toPct(camp.y, WORLD_HEIGHT);
        return `
          <div class="map-pin map-boss-pin" style="left:${left}%; top:${top}%; opacity:${alive ? 1 : 0.45}">
            <div class="map-boss-dot">王</div>
            <span class="map-pin-label" style="border-color:#c9463e; color:#ffd7c2">${escapeHtml(tpl.name)} Lv.${tpl.level}</span>
          </div>
        `;
      })
      .join('');

    const interactablePins = state.interactables
      .filter((it) => !it.opened)
      .map((it) => {
        const left = toPct(it.x, WORLD_WIDTH);
        const top = toPct(it.y, WORLD_HEIGHT);
        if (it.kind === 'chest') {
          return `
            <div class="map-inter-pin map-chest-pin" style="left:${left}%; top:${top}%" title="${escapeHtml(it.name)}">
              <span class="map-chest-diamond"></span>
            </div>
          `;
        }
        const shrineMeta = it.shrineKind ? SHRINE_META[it.shrineKind] : null;
        const shrineColor = shrineMeta?.color ?? '#4de0ff';
        const tip = shrineMeta ? `${it.name}（${shrineMeta.description}）` : it.name;
        return `
          <div class="map-inter-pin map-shrine-pin" style="left:${left}%; top:${top}%; --shrine-color:${shrineColor}" title="${escapeHtml(tip)}">
            <span class="map-shrine-star"></span>
          </div>
        `;
      })
      .join('');

    const storyTarget = this.getStoryMapTarget(state);
    const storyPinHtml = storyTarget
      ? `
        <div class="map-pin map-story-pin" style="left:${toPct(storyTarget.pos.x, WORLD_WIDTH)}%; top:${toPct(Math.max(180, storyTarget.pos.y - 190), WORLD_HEIGHT)}%">
          <span class="map-story-beacon">${escapeHtml(storyTarget.label)}</span>
        </div>
      `
      : '';

    const playerLeft = toPct(player.x, WORLD_WIDTH);
    const playerTop = toPct(player.y, WORLD_HEIGHT);

    const waypointCards = ZONE_ORDER.map((zoneId) => {
      const z = ZONES[zoneId];
      const unlocked = zoneId === 'sanctuary' || player.unlockedWaypoints.includes(zoneId);
      const isCurrent = state.currentZone === zoneId;

      return `
        <div class="waypoint-card ${isCurrent ? 'is-current' : ''}">
          <div>
            <div class="waypoint-name">
              <span>${escapeHtml(z.name)}</span>
              ${isCurrent ? '<span class="waypoint-tag-here">当前位置</span>' : ''}
            </div>
            <div class="waypoint-sub">${escapeHtml(z.subtitle)}</div>
            <div style="font-size:10px; margin-top:3px; color:${unlocked ? '#6ce0ff' : 'var(--text-muted)'}">
              ${unlocked ? '传送阵已激活' : '未解锁（徒步靠近区域传送阵即可激活）'}
            </div>
          </div>
          <button
            type="button"
            class="gothic-btn gothic-btn-sm ${unlocked ? 'gothic-btn-gold' : ''}"
            data-action="teleport"
            data-zone="${zoneId}"
            ${unlocked ? '' : 'disabled'}
          >
            立即传送
          </button>
        </div>
      `;
    }).join('');

    return this.wrapModal(
      '遗忘圣域古卷舆图与传送阵',
      `<span class="hero-zone-danger">${escapeHtml(ZONES[state.currentZone].name)}</span>`,
      `
        <div class="worldmap-layout">
          <div>
            <div class="section-heading">
              <span>圣域手绘古卷全景</span>
              <span style="font-weight:500; color:var(--text-muted); font-size:10.5px">绿点: 自身 · 主线: 目标 · 红印: 首领 · 金菱: 宝箱 · 彩星: 神坛</span>
            </div>
            <div class="worldmap-canvas-wrap">
              <canvas class="worldmap-art-canvas" width="768" height="768" data-worldmap-art></canvas>
              ${regionTitlesHtml}
              ${interactablePins}
              ${waypointPins}
              ${bossPins}
              ${storyPinHtml}
              <div class="map-player-dot" data-map-player style="left:${playerLeft}%; top:${playerTop}%" title="你的当前位置"></div>
            </div>
          </div>

          <div>
            <div class="section-heading"><span>圣域传送古阵 (4)</span></div>
            <div class="waypoint-card-list">${waypointCards}</div>
          </div>
        </div>
      `,
    );
  }

  /* --------------------------------------------------------------------------
   * 8. Endless Rift Obelisk Modal
   * ------------------------------------------------------------------------ */
  private renderRiftModal(state: WorldState): string {
    const { player } = state;
    const npc = INITIAL_NPCS.find((n) => n.role === 'rift');
    const maxTier = Math.max(1, player.highestRiftTier + 1);
    const tier = Math.max(1, Math.min(maxTier, this.selectedRiftTier));
    this.selectedRiftTier = tier;

    const recLv = Math.min(MAX_LEVEL, 5 + tier * 2);
    const monsterMult = 1 + (tier - 1) * 0.35;
    const dropBonusPct = tier * 25;
    const lvColor =
      player.level >= recLv ? '#66ffae' : player.level >= recLv - 2 ? '#f5d04c' : '#ff7a80';

    const setsHtml = ITEM_SET_ORDER.map((setId) => {
      const def = ITEM_SETS[setId];
      const worn = player.stats.activeSets.find((s) => s.setId === setId)?.count ?? 0;
      return `
        <div class="rift-set-card">
          <div class="set-box-header">
            <span style="color:${def.color}">${escapeHtml(def.name)}</span>
            <span class="set-box-count tabular-nums">已穿戴 ${worn}/4</span>
          </div>
          <div class="set-bonus-line ${worn >= 2 ? 'is-active' : ''}">${escapeHtml(def.bonus2Label)}</div>
          <div class="set-bonus-line ${worn >= 4 ? 'is-active' : ''}">${escapeHtml(def.bonus4Label)}</div>
        </div>
      `;
    }).join('');

    return this.wrapModal(
      '深渊秘境石碑 — 无限冲层挑战',
      `<span class="rarity-badge tabular-nums" style="color:#e0b3ff">历史最高: 第 ${player.highestRiftTier} 层</span>`,
      `
        ${npc ? `<div class="npc-greeting-bar">“${escapeHtml(npc.greeting)}”</div>` : ''}

        <div class="rift-modal-grid">
          <div class="rift-selector-card">
            <div class="section-heading" style="margin-bottom:0">
              <span>选择挑战秘境层数</span>
              <span class="tabular-nums" style="color:var(--text-muted)">已解锁至第 ${maxTier} 层</span>
            </div>

            <div class="rift-stepper">
              <button
                type="button"
                class="gothic-btn rift-step-btn"
                data-action="rift-tier-delta"
                data-delta="-1"
                ${tier <= 1 ? 'disabled' : ''}
              >−</button>
              <div class="rift-tier-display tabular-nums">
                <div class="rift-tier-num">第 ${tier} 层</div>
                <div class="rift-tier-sub">${tier > player.highestRiftTier ? '全新冲层挑战' : '已通关层数'}</div>
              </div>
              <button
                type="button"
                class="gothic-btn rift-step-btn"
                data-action="rift-tier-delta"
                data-delta="1"
                ${tier >= maxTier ? 'disabled' : ''}
              >+</button>
            </div>

            <div class="rift-presets">
              <button type="button" class="gothic-btn gothic-btn-sm" data-action="rift-tier-set" data-tier="1" ${tier === 1 ? 'disabled' : ''}>第 1 层</button>
              <button type="button" class="gothic-btn gothic-btn-sm" data-action="rift-tier-set" data-tier="${Math.max(1, player.highestRiftTier)}" ${player.highestRiftTier <= 1 || tier === player.highestRiftTier ? 'disabled' : ''}>
                最高层 (第 ${Math.max(1, player.highestRiftTier)} 层)
              </button>
              <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="rift-tier-set" data-tier="${maxTier}" ${tier === maxTier ? 'disabled' : ''}>
                冲刺新层 (第 ${maxTier} 层)
              </button>
            </div>

            <div class="rift-preview-grid tabular-nums">
              <div class="rift-preview-stat">
                <span style="color:var(--text-secondary)">推荐等级</span>
                <span style="color:${lvColor}; font-weight:700">Lv.${recLv}</span>
              </div>
              <div class="rift-preview-stat">
                <span style="color:var(--text-secondary)">怪物强度</span>
                <span style="color:#ff9466; font-weight:700">×${monsterMult.toFixed(2)}</span>
              </div>
              <div class="rift-preview-stat">
                <span style="color:var(--text-secondary)">掉宝品质加成</span>
                <span style="color:#f5d04c; font-weight:700">+${dropBonusPct}%</span>
              </div>
              <div class="rift-preview-stat">
                <span style="color:var(--text-secondary)">挑战时限</span>
                <span style="color:#d499ff; font-weight:700">${Math.floor(RIFT_ARENA.timeLimitSec / 60)} 分钟</span>
              </div>
            </div>

            <div class="rift-guarantees">
              <div style="font-size:11px; font-weight:700; color:#8affc2">通关斩杀秘境守护者必得奖励</div>
              <div class="bounty-rewards">
                <span class="rarity-badge rarity-text-legendary">必爆传奇暗金</span>
                <span class="rarity-badge" style="color:#66ffae">必爆套装装备</span>
                <span class="reward-pill metric-gold">海量金币与经验</span>
              </div>
            </div>

            <button
              type="button"
              class="gothic-btn rift-cta-btn"
              data-action="enter-rift"
              data-tier="${tier}"
            >
              开启深渊秘境（第 ${tier} 层）
            </button>

            <div class="demon-square-box">
              <div class="demon-square-head">
                <span class="demon-square-title">恶魔广场 · 5波赤月血潮</span>
                <span class="rarity-badge" style="color:#ffd45e">圣翼材料圣地</span>
              </div>
              <div class="demon-square-desc">
                抵御 5 波魔潮（含第 3 波黄金宝藏哥布林群 + 第 5 波赤月领主），每波必掉洛克之羽，通关必爆玛雅宝石、冥界暗影符文与传奇装备！
              </div>
              <button type="button" class="gothic-btn gothic-btn-gold" data-action="enter-demon-square">
                进入恶魔广场（5波血潮挑战）
              </button>
            </div>

            ${
              state.rift.active
                ? `<button type="button" class="gothic-btn gothic-btn-sm" data-action="exit-rift-modal">离开当前秘境返回勇者庇护城</button>`
                : ''
            }
          </div>

          <div>
            <div class="section-heading"><span>深渊秘境专属传奇套装 (3)</span></div>
            <div class="rift-sets-showcase">${setsHtml}</div>
          </div>
        </div>
      `,
    );
  }

  /* --------------------------------------------------------------------------
   * 9. Smart Assist / QoL Settings Modal
   * ------------------------------------------------------------------------ */
  private renderSettingsModal(state: WorldState): string {
    const st = state.player.settings;

    const hpOptions: Array<{ val: number; label: string }> = [
      { val: 0, label: '关闭 (0%)' },
      { val: 35, label: '35%' },
      { val: 40, label: '40%' },
      { val: 55, label: '55%' },
      { val: 70, label: '70%' },
    ];

    const mpOptions: Array<{ val: number; label: string }> = [
      { val: 0, label: '关闭 (0%)' },
      { val: 30, label: '30%' },
      { val: 50, label: '50%' },
    ];

    const salvageOptions: Array<{ val: PlayerSettings['autoSalvageRarity']; label: string }> = [
      { val: 'none', label: '不自动回收' },
      { val: 'common', label: '自动回收普通(白)' },
      { val: 'magic', label: '自动回收普通+魔法(白+蓝)' },
    ];

    return this.wrapModal(
      '传奇智能辅助与偏好设置',
      `<span class="rarity-badge" style="color:var(--jade)">实时生效 · 自动保存</span>`,
      `
        <div class="settings-list">
          <div class="setting-row">
            <div>
              <div class="setting-title">自动喝生命药水</div>
              <div class="setting-desc">生命值低于所选比例且背包持有生命药水时自动触发保护喝药</div>
            </div>
            <div class="setting-pills tabular-nums">
              ${hpOptions
                .map(
                  (opt) => `
                    <button
                      type="button"
                      class="setting-pill-btn ${st.autoHpPotionThreshold === opt.val ? 'is-selected' : ''}"
                      data-action="set-hp-thresh"
                      data-val="${opt.val}"
                    >${opt.label}</button>
                  `,
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">自动喝法力药水</div>
              <div class="setting-desc">法力值低于所选比例且持有法力药水时自动补充蓝量，保证技能不断档</div>
            </div>
            <div class="setting-pills tabular-nums">
              ${mpOptions
                .map(
                  (opt) => `
                    <button
                      type="button"
                      class="setting-pill-btn ${st.autoMpPotionThreshold === opt.val ? 'is-selected' : ''}"
                      data-action="set-mp-thresh"
                      data-val="${opt.val}"
                    >${opt.label}</button>
                  `,
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-title">拾取自动回收低阶装备</div>
              <div class="setting-desc">拾取装备时自动将低品质装备折算为金币入账（套装与锁定装备绝不回收）</div>
            </div>
            <div class="setting-pills">
              ${salvageOptions
                .map(
                  (opt) => `
                    <button
                      type="button"
                      class="setting-pill-btn ${st.autoSalvageRarity === opt.val ? 'is-selected' : ''}"
                      data-action="set-auto-salvage"
                      data-val="${opt.val}"
                    >${opt.label}</button>
                  `,
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row setting-row-inline">
            <div>
              <div class="setting-title">精简战斗飘字</div>
              <div class="setting-desc">仅显示暴击、经验与传奇提示，刷怪满屏清怪时画面更清晰</div>
            </div>
            <button
              type="button"
              class="setting-toggle-btn ${st.compactDamageText ? 'is-on' : ''}"
              data-action="toggle-compact-dmg"
            >
              ${st.compactDamageText ? '已开启' : '已关闭'}
            </button>
          </div>

          <div class="setting-row setting-row-inline">
            <div>
              <div class="setting-title">电影级 WebGL 辉光特效 (UnrealBloom)</div>
              <div class="setting-desc">开启 Three.js HDR 后期泛光，让圣翼、法术、熔岩与传奇光柱呈现真实辉光（核显/低配可关闭保持满帧）</div>
            </div>
            <button
              type="button"
              class="setting-toggle-btn ${st.enableBloom ? 'is-on' : ''}"
              data-action="toggle-bloom"
            >
              ${st.enableBloom ? '已开启' : '已关闭'}
            </button>
          </div>

          <div class="setting-row setting-row-inline">
            <div>
              <div class="setting-title">移动端虚拟摇杆与技能轮盘</div>
              <div class="setting-desc">触屏手机/平板自动启用；桌面端也可手动开启体验 360° 虚拟摇杆 + 暗黑弧形技能轮盘操控</div>
            </div>
            <button
              type="button"
              class="setting-toggle-btn ${st.enableTouchControls ? 'is-on' : ''}"
              data-action="toggle-touch"
            >
              ${st.enableTouchControls ? '已开启' : '已关闭'}
            </button>
          </div>
        </div>
      `,
      'modal-window-md',
    );
  }

  /* --------------------------------------------------------------------------
   * 10. Class Branching Skill Tree Modal
   * ------------------------------------------------------------------------ */
  private renderSkillTreeModal(state: WorldState): string {
    const { player } = state;
    const classCfg = HERO_CLASSES[player.classId];
    const classNodes = SKILL_TREE_NODES.filter((n) => n.classId === player.classId);

    // Group into 3 branches in declaration order
    const branchIds: SkillBranchId[] = [];
    for (const node of classNodes) {
      if (!branchIds.includes(node.branchId)) {
        branchIds.push(node.branchId);
      }
    }

    let totalSpent = 0;
    for (const node of classNodes) {
      totalSpent += player.skillTree[node.id] ?? 0;
    }
    const canReset = totalSpent > 0 && player.gold >= SKILL_TREE_RESET_COST;

    const branchesHtml = branchIds
      .map((branchId) => {
        const nodes = classNodes
          .filter((n) => n.branchId === branchId)
          .sort((a, b) => a.tier - b.tier);
        const branchName = nodes[0]?.branchName ?? '';
        const branchColor = nodes[0]?.color ?? '#d8b26a';
        const branchSpent = nodes.reduce((sum, n) => sum + (player.skillTree[n.id] ?? 0), 0);
        const branchMax = nodes.reduce((sum, n) => sum + n.maxRank, 0);

        const nodesFlow = nodes
          .map((node, idx) => {
            const rank = player.skillTree[node.id] ?? 0;
            const reqRank = node.requires ? (player.skillTree[node.requires] ?? 0) : 1;
            const isLocked = Boolean(node.requires && reqRank < 1);
            const isMaxed = rank >= node.maxRank;
            const canUpgrade = !isLocked && !isMaxed && player.unspentSkillPoints > 0;

            let pipsHtml = '';
            for (let i = 0; i < node.maxRank; i++) {
              pipsHtml += `<span class="talent-pip ${i < rank ? 'is-filled' : ''}"></span>`;
            }

            const connectorHtml =
              idx > 0
                ? `<div class="skilltree-connector ${!isLocked ? 'is-unlocked' : ''}"></div>`
                : '';

            const actionArea = isLocked
              ? `<div class="skilltree-req-note">需先解锁前置节点</div>`
              : `
                <button
                  type="button"
                  class="gothic-btn gothic-btn-sm ${canUpgrade ? 'gothic-btn-gold' : ''} talent-upgrade-btn"
                  data-action="upgrade-skill-node"
                  data-node-id="${node.id}"
                  ${!canUpgrade ? 'disabled' : ''}
                >
                  ${isMaxed ? '已修至满级' : '+ 研习'}
                </button>
              `;

            return `
              ${connectorHtml}
              <div
                class="skilltree-node ${isLocked ? 'is-locked' : ''} ${rank > 0 ? 'is-invested' : ''} ${isMaxed ? 'is-maxed' : ''}"
                style="--node-color:${node.color}; --talent-color:${node.color}"
              >
                <div class="skilltree-node-top">
                  <div class="skilltree-glyph">${getTalentIconSvg(node.id)}</div>
                  <div class="skilltree-node-meta">
                    <div class="skilltree-node-name">
                      <span class="skilltree-tier-tag">T${node.tier}</span>
                      <span>${escapeHtml(node.name)}</span>
                    </div>
                    <div class="talent-pips-row" style="margin-top:4px">
                      <div class="talent-pips">${pipsHtml}</div>
                      <span class="talent-rank-text tabular-nums">(${rank}/${node.maxRank})</span>
                    </div>
                  </div>
                </div>
                <div class="skilltree-node-summary">${escapeHtml(node.summaryPerRank)}</div>
                ${actionArea}
              </div>
            `;
          })
          .join('');

        return `
          <div class="skilltree-branch" style="--branch-color:${branchColor}">
            <div class="skilltree-branch-head">
              <span class="skilltree-branch-name">${escapeHtml(branchName)}</span>
              <span class="skilltree-branch-pts tabular-nums">${branchSpent}/${branchMax}</span>
            </div>
            ${nodesFlow}
          </div>
        `;
      })
      .join('');

    return this.wrapModal(
      `职业技能树 — ${classCfg.name}`,
      `
        <span class="char-points-pill tabular-nums" style="padding:2px 9px">可用技能点: ${player.unspentSkillPoints}</span>
        <span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币</span>
      `,
      `
        ${this.renderFeedbackBanner()}
        <div class="talent-toolbar">
          <div class="talent-toolbar-left">
            <div class="char-points-pill tabular-nums">可用技能点：${player.unspentSkillPoints}</div>
            <span style="font-size:12px; color:var(--text-secondary)" class="tabular-nums">
              已投入 ${totalSpent} 点 · 每升级获得 1 点技能点，点亮前置即可研习下层绝技
            </span>
          </div>
          <button
            type="button"
            class="gothic-btn gothic-btn-sm gothic-btn-danger"
            data-action="reset-skilltree"
            ${!canReset ? 'disabled' : ''}
          >
            洗点重置 (${SKILL_TREE_RESET_COST}金)
          </button>
        </div>

        <div class="skilltree-grid">${branchesHtml}</div>

        <div class="buildcode-bar">
          <div class="buildcode-left">
            <span class="buildcode-label">流派码分享 / 抄作业</span>
            <input
              type="text"
              class="auth-input buildcode-input"
              placeholder="粘贴流派码（如 SRB1:summoner:s_legion_1=3）"
              value="${escapeHtml(this.buildCodeInput)}"
              data-role="buildcode-input"
            />
          </div>
          <div class="buildcode-actions">
            <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="export-buildcode">导出当前流派码</button>
            <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-primary" data-action="import-buildcode">一键导入套用</button>
          </div>
        </div>
      `,
    );
  }

  /* --------------------------------------------------------------------------
   * 11. Main Story Campaign Dialog Modal
   * ------------------------------------------------------------------------ */
  private renderStoryModal(state: WorldState): string {
    const { story } = state;

    const stepperHtml = STORY_CHAPTERS.map((ch, idx) => {
      const done = story.completedAll || idx < story.chapterIndex;
      const current = !story.completedAll && idx === story.chapterIndex;
      return `
        <div class="story-step-pill ${done ? 'is-done' : ''} ${current ? 'is-current' : ''}">
          ${done ? '✓ ' : ''}第${ch.chapterNum}章
        </div>
      `;
    }).join('');

    if (story.completedAll) {
      return this.wrapModal(
        '主线战役 — 遗忘圣域编年史',
        `<span class="rarity-badge" style="color:var(--jade)">全 ${STORY_CHAPTERS.length} 章已通关</span>`,
        `
          <div class="story-stepper">${stepperHtml}</div>
          <div class="story-speaker-card">
            <div class="story-portrait">${getNpcPortraitSvg('bounty')}</div>
            <div>
              <div class="story-chapter-title">圣域重光 · 传奇永存</div>
              <div class="story-speaker-meta">圣域导师·凯恩 · 庇护城守望者</div>
            </div>
          </div>
          <div class="story-dialog-box">
            <p>勇者，你已踏破翡翠古林、幽冥矿洞、赤月熔岩魔窟与无尽裂隙，亲手守卫了遗忘圣域的黎明！</p>
            <p>今后无论是深渊秘境冲层、冰霜魔龙讨伐，还是湖畔垂钓、野外采药炼金与圣域成就殿堂，整片大陆皆任你驰骋！</p>
          </div>
          <div class="story-actions-row">
            <button type="button" class="gothic-btn" data-action="close-modal">关闭</button>
            <button type="button" class="gothic-btn rift-cta-btn" style="width:auto; padding:8px 20px" data-action="story-open-rift">
              挑战无尽深渊秘境
            </button>
          </div>
        `,
        'modal-window-md',
      );
    }

    const chapter = STORY_CHAPTERS[Math.min(story.chapterIndex, STORY_CHAPTERS.length - 1)];
    const speakerRole: 'blacksmith' | 'merchant' | 'bounty' = chapter.speakerName.includes('赫拉德')
      ? 'blacksmith'
      : chapter.speakerName.includes('阿卡拉')
        ? 'merchant'
        : 'bounty';
    const clampedProg = Math.min(chapter.requiredCount, story.progress);
    const ready = story.progress >= chapter.requiredCount;
    const pct = Math.min(100, Math.round((clampedProg / Math.max(1, chapter.requiredCount)) * 100));

    const dialogParagraphs = chapter.dialogLines
      .map((line) => `<p>“${escapeHtml(line)}”</p>`)
      .join('');

    const rewardGearHtml = chapter.rewardRarity
      ? `<span class="rarity-badge rarity-text-${chapter.rewardRarity}">必爆 ${RARITY_META[chapter.rewardRarity].label}装备</span>`
      : '';
    const rewardPotionHtml = chapter.rewardPotions
      ? `<span class="reward-pill" style="color:#66e0ff">+红蓝药水 各${chapter.rewardPotions}瓶</span>`
      : '';

    return this.wrapModal(
      '主线战役 — 遗忘圣域编年史',
      `<span class="rarity-badge tabular-nums" style="color:var(--gold-bright)">进度 ${chapter.chapterNum} / ${STORY_CHAPTERS.length}</span>`,
      `
        ${this.renderFeedbackBanner()}
        <div class="story-stepper">${stepperHtml}</div>

        <div class="story-speaker-card">
          <div class="story-portrait">${getNpcPortraitSvg(speakerRole)}</div>
          <div>
            <div class="story-chapter-title">${escapeHtml(chapter.title)}</div>
            <div class="story-speaker-meta">${escapeHtml(chapter.speakerName)} · ${escapeHtml(chapter.speakerTitle)}</div>
          </div>
        </div>

        <div class="story-dialog-box">${dialogParagraphs}</div>

        <div class="story-objective-box">
          <div class="section-heading" style="margin-bottom:0">
            <span>当前章节目标</span>
            <span class="tabular-nums" style="color:${ready ? '#66ffae' : 'var(--gold-bright)'}">
              ${ready ? '目标已达成！' : `${clampedProg} / ${chapter.requiredCount}`}
            </span>
          </div>
          <div style="font-size:13px; color:var(--text-primary); font-weight:600">
            ${escapeHtml(chapter.objectiveText)}
          </div>
          <div class="bounty-progress-track" style="max-width:100%">
            <div class="bounty-progress-fill ${ready ? 'is-done' : ''}" style="width:${pct}%"></div>
          </div>
          ${rewardPotionHtml ? `<div class="bounty-rewards" style="margin-top:4px">${rewardPotionHtml}</div>` : ''}
          <div class="bounty-rewards">
            <span style="font-size:11px; color:var(--text-muted)">章节奖励：</span>
            <span class="reward-pill metric-gold tabular-nums">+${chapter.rewardGold.toLocaleString()} 金币</span>
            <span class="reward-pill tabular-nums" style="color:#c9a6ff">+${chapter.rewardExp.toLocaleString()} 经验</span>
            ${rewardGearHtml}
          </div>
        </div>

        <div class="story-actions-row">
          ${
            ready
              ? `
                <button type="button" class="gothic-btn" data-action="close-modal">稍后再领</button>
                <button type="button" class="gothic-btn gothic-btn-gold title-cta-btn" data-action="story-advance">
                  领取章节奖励 · 推进剧情
                </button>
              `
              : `
                <button type="button" class="gothic-btn gothic-btn-primary" data-action="close-modal">
                  前往完成目标（关闭）
                </button>
              `
          }
        </div>
      `,
      'modal-window-md',
    );
  }

  /* --------------------------------------------------------------------------
   * 11. Global Hero Leaderboard & Champion Build Inspection Modal
   * ------------------------------------------------------------------------ */
  private renderLeaderboardModal(state: WorldState): string {
    const acct = state.account;
    const isAuth = acct.status === 'authenticated' && Boolean(acct.username);
    const syncedText = acct.cloudSyncedAt
      ? new Date(acct.cloudSyncedAt).toLocaleTimeString('zh-CN', { hour12: false })
      : '尚未同步';

    const headerStatsHtml = isAuth
      ? `<span>通行证 <strong style="color:var(--gold-bright)">${escapeHtml(acct.username ?? '')}</strong></span><span>最近云同步 ${syncedText}</span>`
      : `<span>当前状态：<strong>${acct.status === 'offline' ? '离线单机' : '游客模式'}</strong></span>`;

    // Champion Build Inspection Sub-view
    if (state.inspectedHero) {
      const hero = state.inspectedHero;
      const cls = HERO_CLASSES[hero.classId];
      const titleDef = hero.activeTitle
        ? TITLE_DEFINITIONS.find((t) => t.id === hero.activeTitle)
        : undefined;

      const equipCardsHtml = EQUIP_SLOTS.map((slot) => {
        const meta = SLOT_META[slot];
        const it = hero.equipment[slot];
        if (!it) {
          return `
            <div class="inspect-equip-card is-empty">
              <div class="item-glyph-box">${getEquipSlotIconSvg(slot)}</div>
              <div class="inspect-equip-info">
                <div class="inspect-equip-slot">${meta.label}</div>
                <div class="inspect-equip-empty">未穿戴</div>
              </div>
            </div>
          `;
        }
        const affixLine = it.affixes.map((a) => `${a.label}${formatAffixValue(a)}`).join(' · ');
        return `
          <div class="inspect-equip-card rarity-${it.rarity}">
            <div class="item-glyph-box rarity-${it.rarity} rarity-text-${it.rarity}">
              ${getEquipSlotIconSvg(it.slot)}
              ${it.enhanceLevel > 0 ? `<span class="enhance-pill">+${it.enhanceLevel}</span>` : ''}
            </div>
            <div class="inspect-equip-info">
              <div class="inspect-equip-head">
                <span class="rarity-text-${it.rarity}" style="font-weight:700">${escapeHtml(it.name)}</span>
                <span class="tabular-nums" style="font-size:11px; color:#ffd866">战力 ${it.powerScore}</span>
              </div>
              <div class="inspect-equip-slot">${meta.label} · Lv.${it.level}${it.setId ? ` · 【${ITEM_SETS[it.setId]?.name ?? ''}】` : ''}</div>
              <div class="inspect-equip-affixes">${escapeHtml(affixLine || '基础属性装备')}</div>
            </div>
          </div>
        `;
      }).join('');

      const classNodes = SKILL_TREE_NODES.filter((n) => n.classId === hero.classId);
      const investedNodes = classNodes.filter((n) => (hero.skillTree[n.id] ?? 0) > 0);
      const championBuildCode = `SRB1:${hero.classId}:${investedNodes.map((n) => `${n.id}=${hero.skillTree[n.id]}`).join(',')}`;
      const skillChipsHtml =
        investedNodes.length > 0
          ? investedNodes
              .map(
                (n) => `
                  <div class="inspect-skill-chip">
                    <span class="inspect-skill-glyph">${getTalentIconSvg(n.id)}</span>
                    <div>
                      <div class="inspect-skill-name">${escapeHtml(n.name)} <strong class="tabular-nums">(${hero.skillTree[n.id]}/${n.maxRank})</strong></div>
                      <div class="inspect-skill-branch">${escapeHtml(n.branchName)} · T${n.tier}</div>
                    </div>
                  </div>
                `,
              )
              .join('')
          : `<div class="inspect-skill-empty">该英雄尚未点亮职业分支技能树节点。</div>`;

      return this.wrapModal(
        `英雄配装档案 — ${hero.heroName}`,
        headerStatsHtml,
        `
          <div class="inspect-header-banner">
            <div class="inspect-hero-left">
              <div class="char-slot-glyph is-lg" style="color:${cls.accentColor}; border-color:${cls.accentColor}">${getClassPortraitSvg(hero.classId)}</div>
              <div>
                <div class="inspect-hero-title">
                  <span>${escapeHtml(hero.heroName)}</span>
                  <span class="inspect-hero-class" style="color:${cls.accentColor}">${escapeHtml(cls.name)}</span>
                  ${titleDef ? `<span class="inspect-hero-badge" style="color:${titleDef.color}">「${escapeHtml(titleDef.name)}」</span>` : ''}
                </div>
                <div class="inspect-hero-stats tabular-nums">
                  <span>通行证：${escapeHtml(hero.username)}</span>
                  <span>等级 Lv.${hero.level}</span>
                  <span style="color:#ffd866">战力 ${hero.powerScore.toLocaleString()}</span>
                  <span>最高秘境 ${hero.highestRiftTier > 0 ? `第 ${hero.highestRiftTier} 层` : '—'}</span>
                  <span>击杀 ${hero.kills.toLocaleString()} / 首领 ${hero.bossKills}</span>
                </div>
              </div>
            </div>
            <button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-action="close-inspect">← 返回全服榜单</button>
          </div>

          <div class="inspect-layout">
            <div>
              <div class="section-heading"><span>神兵与穿戴装备 (7)</span></div>
              <div class="inspect-equip-grid">${equipCardsHtml}</div>
            </div>
            <div>
              <div class="section-heading">
                <span>职业技能树构筑 (${investedNodes.length} 项已点亮)</span>
                ${
                  investedNodes.length > 0
                    ? `<button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="copy-champion-build" data-build-code="${escapeHtml(championBuildCode)}">复制大佬流派码</button>`
                    : ''
                }
              </div>
              <div class="inspect-skill-list">${skillChipsHtml}</div>
            </div>
          </div>
        `,
        'modal-window-lg',
      );
    }

    const rowsHtml =
      state.leaderboard.length > 0
        ? state.leaderboard
            .map((entry) => {
              const cls = HERO_CLASSES[entry.classId];
              const isMe = isAuth && acct.username === entry.username;
              const rankClass =
                entry.rank === 1
                  ? 'is-rank-1'
                  : entry.rank === 2
                    ? 'is-rank-2'
                    : entry.rank === 3
                      ? 'is-rank-3'
                      : '';
              return `
                <tr class="lb-row ${isMe ? 'is-me' : ''}">
                  <td class="tabular-nums"><span class="lb-rank-badge ${rankClass}">${entry.rank}</span></td>
                  <td>
                    <div class="lb-hero-cell">
                      <span class="lb-hero-name">${escapeHtml(entry.heroName)}</span>
                      ${isMe ? '<span class="lb-me-tag">本人</span>' : ''}
                    </div>
                  </td>
                  <td class="lb-user-col">${escapeHtml(entry.username)}</td>
                  <td style="color:${cls?.accentColor ?? '#f0e6d2'}">${escapeHtml(cls?.name ?? entry.classId)}</td>
                  <td class="tabular-nums">Lv.${entry.level}</td>
                  <td class="tabular-nums lb-power-col">${entry.powerScore.toLocaleString()}</td>
                  <td class="tabular-nums">${entry.highestRiftTier > 0 ? `第 ${entry.highestRiftTier} 层` : '—'}</td>
                  <td>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="inspect-hero" data-username="${escapeHtml(entry.username)}">查看配装</button>
                  </td>
                </tr>
              `;
            })
            .join('')
        : `
          <tr>
            <td colspan="8" class="lb-empty-cell">
              ${
                acct.status === 'offline'
                  ? '当前处于本地单机模式，未连接到云端后端服务器。启动后端（pnpm start）即可启用全服英雄榜与云存档。'
                  : '排行榜暂无上榜记录，登录账号并同步云存档即可抢占全服榜首！'
              }
            </td>
          </tr>
        `;

    return this.wrapModal(
      '全服圣域英雄排行榜',
      headerStatsHtml,
      `
        ${this.renderFeedbackBanner()}
        <div class="lb-toolbar">
          <div class="lb-toolbar-desc">
            ${
              isAuth
                ? '点击任意上榜英雄的「查看配装」即可偷师装备词条与技能树流派；你的最强角色会自动参与全服排名。'
                : '返回标题页登录或注册圣域通行证，即可将多角色与共享仓库云端持久化并登上全服英雄榜。'
            }
          </div>
          <div class="lb-toolbar-actions">
            ${
              isAuth
                ? `<button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-action="cloud-sync-now" ${acct.cloudSyncing ? 'disabled' : ''}>${acct.cloudSyncing ? '同步中...' : '立即同步云存档'}</button>`
                : ''
            }
            <button type="button" class="gothic-btn gothic-btn-sm" data-action="refresh-leaderboard">刷新榜单</button>
          </div>
        </div>

        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>角色名</th>
                <th>通行证账号</th>
                <th>职业</th>
                <th>等级</th>
                <th>综合战力</th>
                <th>最高秘境</th>
                <th>配装档案</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `,
      'modal-window-lg',
    );
  }

  /* --------------------------------------------------------------------------
   * 12. Global Player Auction House Modal
   * ------------------------------------------------------------------------ */
  private renderMarketModal(state: WorldState): string {
    const { player, account } = state;
    const isAuth = account.status === 'authenticated' && Boolean(account.username);
    const listings = state.marketListings;
    const myListings = isAuth
      ? listings.filter((l) => l.sellerUsername === account.username)
      : [];
    const sellableBag = player.inventory.filter((i) => !i.locked);
    if (
      this.marketTab === 'sell' &&
      sellableBag.length > 0 &&
      !sellableBag.some((i) => i.id === this.marketSellItemId)
    ) {
      this.marketSellItemId = sellableBag[0].id;
    }

    let bodyContent = '';
    if (this.marketTab === 'browse') {
      const cardsHtml =
        listings.length > 0
          ? listings
              .map((l) => {
                const it = l.item;
                const slotMeta = SLOT_META[it.slot];
                const isMine = isAuth && l.sellerUsername === account.username;
                const canAfford = player.gold >= l.price;
                const affixSummary = [
                  `${it.baseStat.label}${formatAffixValue(it.baseStat)}`,
                  ...it.affixes.slice(0, 2).map((a) => `${a.label}${formatAffixValue(a)}`),
                ].join(' · ');
                return `
                  <div class="market-card rarity-${it.rarity}">
                    <div class="market-card-left">
                      <div class="item-glyph-box rarity-${it.rarity} rarity-text-${it.rarity}">
                        ${getEquipSlotIconSvg(it.slot)}
                        ${it.enhanceLevel > 0 ? `<span class="enhance-pill">+${it.enhanceLevel}</span>` : ''}
                      </div>
                      <div class="market-card-info">
                        <div class="market-item-name rarity-text-${it.rarity}">
                          ${escapeHtml(it.name)}${it.enhanceLevel > 0 ? ` +${it.enhanceLevel}` : ''}
                          <span class="tabular-nums" style="color:#ffd866; font-size:11px; margin-left:6px">战力 ${it.powerScore}</span>
                        </div>
                        <div class="market-item-meta">
                          <span>${slotMeta.label} · Lv.${it.level}</span>
                          ${it.setId ? `<span style="color:#66ffae">【${escapeHtml(ITEM_SETS[it.setId]?.name ?? '')}】</span>` : ''}
                          <span>卖家：${escapeHtml(l.sellerHeroName)} (${escapeHtml(l.sellerUsername)})</span>
                        </div>
                        <div class="market-item-affixes">${escapeHtml(affixSummary)}</div>
                      </div>
                    </div>
                    <div class="market-card-right">
                      <div class="market-price tabular-nums">${l.price.toLocaleString()} 金</div>
                      ${
                        isMine
                          ? `<button type="button" class="gothic-btn gothic-btn-sm" data-action="market-cancel" data-listing-id="${escapeHtml(l.id)}">下架取回</button>`
                          : `<button type="button" class="gothic-btn gothic-btn-sm gothic-btn-gold" data-action="market-buy" data-listing-id="${escapeHtml(l.id)}" ${!isAuth || !canAfford ? 'disabled' : ''}>${!isAuth ? '需登录' : canAfford ? '一口价购买' : '金币不足'}</button>`
                      }
                    </div>
                  </div>
                `;
              })
              .join('')
          : `<div class="market-empty">${account.status === 'offline' ? '当前为单机离线模式，启动全栈后端（pnpm start）即可使用全服拍卖行。' : '拍卖行暂时空无一物，切到「上架寄售」成为全服首位大商吧！'}</div>`;

      bodyContent = `<div class="market-list">${cardsHtml}</div>`;
    } else if (this.marketTab === 'sell') {
      const bagListHtml =
        sellableBag.length > 0
          ? sellableBag
              .map((it) => {
                const slotMeta = SLOT_META[it.slot];
                const isSel = this.marketSellItemId === it.id;
                return `
                  <button type="button" class="equip-slot-row rarity-${it.rarity} ${isSel ? 'is-selected' : ''}" data-action="market-pick-sell" data-item-id="${escapeHtml(it.id)}">
                    <div class="item-glyph-box rarity-${it.rarity} rarity-text-${it.rarity}">${getEquipSlotIconSvg(it.slot)}</div>
                    <div class="equip-slot-meta">
                      <div class="equip-slot-name rarity-text-${it.rarity}">${escapeHtml(it.name)}${it.enhanceLevel > 0 ? ` +${it.enhanceLevel}` : ''}</div>
                      <div class="equip-slot-label">${slotMeta.label} · Lv.${it.level} · 战力 ${it.powerScore}</div>
                    </div>
                  </button>
                `;
              })
              .join('')
          : `<div class="market-empty">随身背包暂无未锁定的可寄售装备。</div>`;

      const pickedItem = sellableBag.find((i) => i.id === this.marketSellItemId) ?? null;
      bodyContent = `
        <div class="market-sell-grid">
          <div class="market-sell-bag">${bagListHtml}</div>
          <div class="market-sell-form">
            <div class="section-heading"><span>设定寄售一口价</span></div>
            ${
              pickedItem
                ? `
                  <div class="market-picked-summary">
                    <strong class="rarity-text-${pickedItem.rarity}">${escapeHtml(pickedItem.name)}</strong>
                    <span class="tabular-nums" style="color:#ffd866">战力 ${pickedItem.powerScore}</span>
                  </div>
                  <div class="market-price-input-row">
                    <input type="number" min="50" max="999999" class="auth-input" value="${escapeHtml(this.marketSellPrice)}" data-role="market-price-input" />
                    <span style="color:#ffd866; font-weight:700">金币</span>
                  </div>
                  <div class="market-price-presets tabular-nums">
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="market-price-preset" data-price="500">500金</button>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="market-price-preset" data-price="1500">1,500金</button>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="market-price-preset" data-price="5000">5,000金</button>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="market-price-preset" data-price="12000">12,000金</button>
                  </div>
                  <button type="button" class="gothic-btn gothic-btn-primary" data-action="market-submit-sell" ${!isAuth ? 'disabled' : ''}>
                    ${isAuth ? '确认上架至全服拍卖行' : '需先登录通行证'}
                  </button>
                `
                : `<div class="market-empty">请先在左侧选择一件背包装备</div>`
            }
          </div>
        </div>
      `;
    } else {
      const mineHtml =
        myListings.length > 0
          ? myListings
              .map((l) => {
                const it = l.item;
                return `
                  <div class="market-card rarity-${it.rarity}">
                    <div class="market-card-left">
                      <div class="item-glyph-box rarity-${it.rarity} rarity-text-${it.rarity}">${getEquipSlotIconSvg(it.slot)}</div>
                      <div class="market-card-info">
                        <div class="market-item-name rarity-text-${it.rarity}">${escapeHtml(it.name)}</div>
                        <div class="market-item-meta">一口价 ${l.price.toLocaleString()} 金 · 战力 ${it.powerScore}</div>
                      </div>
                    </div>
                    <button type="button" class="gothic-btn gothic-btn-sm" data-action="market-cancel" data-listing-id="${escapeHtml(l.id)}">下架取回</button>
                  </div>
                `;
              })
              .join('')
          : `<div class="market-empty">你当前没有正在寄售中的装备。</div>`;

      bodyContent = `
        <div class="market-mailbox-bar">
          <div>
            <div style="font-weight:700; color:#ffe27a">拍卖售出收益信箱</div>
            <div style="font-size:12px; color:var(--text-secondary)">其他玩家买走你的装备后，金币会安全存入此处，随时一键领取！</div>
          </div>
          <button type="button" class="gothic-btn gothic-btn-gold" data-action="market-claim-gold" ${state.marketPendingGold <= 0 ? 'disabled' : ''}>
            ${state.marketPendingGold > 0 ? `领取收益 +${state.marketPendingGold.toLocaleString()} 金` : '暂无待领金币'}
          </button>
        </div>
        <div class="market-list">${mineHtml}</div>
      `;
    }

    return this.wrapModal(
      '全服圣域拍卖行 — 自由交易市场',
      `<span class="metric-gold tabular-nums">持有 ${player.gold.toLocaleString()} 金币</span>`,
      `
        ${this.renderFeedbackBanner()}
        <div class="market-tabs-row">
          <div class="char-tabs" style="margin-bottom:0">
            <button type="button" class="char-tab-btn ${this.marketTab === 'browse' ? 'is-active' : ''}" data-action="market-tab" data-tab="browse">
              <span>浏览与购买</span>
              <span class="tabular-nums" style="font-size:11px; opacity:0.85">(${listings.length})</span>
            </button>
            <button type="button" class="char-tab-btn ${this.marketTab === 'sell' ? 'is-active' : ''}" data-action="market-tab" data-tab="sell">
              <span>上架寄售</span>
              <span class="tabular-nums" style="font-size:11px; opacity:0.85">(${sellableBag.length})</span>
            </button>
            <button type="button" class="char-tab-btn ${this.marketTab === 'mine' ? 'is-active' : ''}" data-action="market-tab" data-tab="mine">
              <span>我的寄售与收益</span>
              ${state.marketPendingGold > 0 ? `<span class="char-tab-pill tabular-nums">+${state.marketPendingGold}金</span>` : ''}
            </button>
          </div>
          <button type="button" class="gothic-btn gothic-btn-sm" data-action="market-refresh">刷新市场</button>
        </div>
        ${bodyContent}
      `,
      'modal-window-lg',
    );
  }

  /* --------------------------------------------------------------------------
   * 13. Shared Server World Boss Raid Modal
   * ------------------------------------------------------------------------ */
  private renderWorldBossModal(state: WorldState): string {
    const wb = state.worldBoss;
    const { player } = state;

    if (!wb) {
      return this.wrapModal(
        '全服共斗世界首领 — 赤月魔龙讨伐',
        `<span class="metric-power tabular-nums">我的战力 ${player.stats.powerScore.toLocaleString()}</span>`,
        `
          ${this.renderFeedbackBanner()}
          <div class="market-empty">
            正在连接全服魔龙讨伐战场……（若处于单机离线模式，请运行 pnpm start 启动全栈后端）
            <div style="margin-top:12px">
              <button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-action="wb-refresh">重新连接战场</button>
            </div>
          </div>
        `,
        'modal-window-lg',
      );
    }

    const hpPct = Math.max(0, Math.min(100, (wb.hp / Math.max(1, wb.maxHp)) * 100));
    const respawnSec = wb.respawnAt ? Math.max(0, Math.ceil((wb.respawnAt - Date.now()) / 1000)) : 0;

    const rankRows =
      wb.rankings.length > 0
        ? wb.rankings
            .map((r) => {
              const cls = HERO_CLASSES[r.classId];
              const pct = ((r.totalDamage / Math.max(1, wb.maxHp)) * 100).toFixed(1);
              return `
                <tr class="lb-row ${r.heroName === player.name && r.totalDamage === wb.myDamage ? 'is-me' : ''}">
                  <td class="tabular-nums"><span class="lb-rank-badge ${r.rank <= 3 ? `is-rank-${r.rank}` : ''}">${r.rank}</span></td>
                  <td style="font-weight:700; color:#fff2d1">${escapeHtml(r.heroName)}</td>
                  <td style="color:${cls?.accentColor ?? '#eee'}">${escapeHtml(cls?.name ?? r.classId)}</td>
                  <td class="tabular-nums lb-power-col">${r.totalDamage.toLocaleString()}</td>
                  <td class="tabular-nums">${pct}%</td>
                  <td class="tabular-nums">${r.hits} 次</td>
                </tr>
              `;
            })
            .join('')
        : `<tr><td colspan="6" class="lb-empty-cell">尚无勇者出手，点击下方按钮打响全服讨伐第一枪！</td></tr>`;

    return this.wrapModal(
      `全服共斗世界首领 — 第 ${wb.cycle} 轮`,
      `<span class="metric-power tabular-nums">我的战力 ${player.stats.powerScore.toLocaleString()}</span>`,
      `
        ${this.renderFeedbackBanner()}
        <div class="wb-hero-banner ${wb.alive ? '' : 'is-slain'}">
          <div class="wb-banner-top">
            <div>
              <div class="wb-boss-name">
                <span class="boss-tag">全服共斗</span>
                <span>${escapeHtml(wb.name)}</span>
                <span class="wb-boss-lv tabular-nums">Lv.${wb.level}</span>
              </div>
              <div class="wb-boss-sub">${escapeHtml(wb.title)}</div>
            </div>
            <button type="button" class="gothic-btn gothic-btn-sm" data-action="wb-refresh">刷新血量</button>
          </div>

          <div class="wb-hp-track">
            <div class="wb-hp-fill" style="width:${hpPct.toFixed(1)}%"></div>
            <div class="wb-hp-text tabular-nums">
              ${wb.alive ? `${wb.hp.toLocaleString()} / ${wb.maxHp.toLocaleString()} (${hpPct.toFixed(1)}%)` : `已被全服讨伐！致命一击：${escapeHtml(wb.slainBy ?? '圣域勇者')}${respawnSec > 0 ? ` · ${respawnSec}s 后新一轮降临` : ''}`}
            </div>
          </div>

          <div class="wb-action-bar">
            <div class="wb-my-summary tabular-nums">
              <span>我的累计输出：<strong>${wb.myDamage.toLocaleString()}</strong></span>
              <span>当前全服排名：<strong>${wb.myRank ? `第 ${wb.myRank} 名` : '未参战'}</strong></span>
            </div>
            <div class="wb-action-btns">
              ${
                wb.alive
                  ? `<button type="button" class="gothic-btn gothic-btn-primary title-cta-btn" data-action="wb-attack">发动全力连招（共斗讨伐）</button>`
                  : wb.canClaimReward
                    ? `<button type="button" class="gothic-btn gothic-btn-gold title-cta-btn" data-action="wb-claim">领取全服讨伐宝箱！</button>`
                    : `<button type="button" class="gothic-btn" disabled>${wb.rewardClaimed ? '本轮宝箱已领取' : '等待下一轮首领降临'}</button>`
              }
            </div>
          </div>
        </div>

        <div class="wb-rewards-strip">
          <span><strong>全服前 3 名奖励：</strong>1,800 金币 · 4 洛克之羽 · 2 玛雅宝石 · 冥界暗影符文 · 必爆传奇暗金</span>
          <span><strong>参战奖励：</strong>850 金币 · 2 洛克之羽 · 1 玛雅宝石 · 赤炎红宝石 · 史诗装备</span>
        </div>

        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead>
              <tr>
                <th>名次</th>
                <th>勇者名号</th>
                <th>职业</th>
                <th>累计伤害</th>
                <th>输出占比</th>
                <th>连招次数</th>
              </tr>
            </thead>
            <tbody>${rankRows}</tbody>
          </table>
        </div>
      `,
      'modal-window-lg',
    );
  }

  private renderGuildModal(state: WorldState): string {
    const acct = state.account;
    const isAuth = acct.status === 'authenticated';
    const player = state.player;
    const myGuild = state.myGuild;
    const guilds = state.guilds;

    const headerStats = `
      <span class="tabular-nums">金币 ${player.gold.toLocaleString()}</span>
      <span class="tabular-nums" style="color:#ffd866">战力 ${player.stats.powerScore.toLocaleString()}</span>
    `;

    if (myGuild) {
      const expPct = myGuild.level >= 10
        ? 100
        : Math.max(0, Math.min(100, (myGuild.exp / Math.max(1, myGuild.expToNext)) * 100));
      const buffPct = myGuild.level * 2;
      const memberRows = myGuild.members
        .map((m, idx) => {
          const cls = HERO_CLASSES[m.classId] ?? HERO_CLASSES.warrior;
          const isMe = m.userId === acct.userId;
          return `
            <tr class="${isMe ? 'is-me' : ''}">
              <td class="tabular-nums">#${idx + 1}</td>
              <td>
                <span class="guild-role-badge ${m.role === 'leader' ? 'is-leader' : ''}">${m.role === 'leader' ? '盟主' : '战将'}</span>
                <strong>${escapeHtml(m.heroName)}</strong>
                <span class="muted-sub">(${escapeHtml(m.username)})</span>
              </td>
              <td style="color:${cls.accentColor}">${escapeHtml(cls.name)}</td>
              <td class="tabular-nums">Lv.${m.level}</td>
              <td class="tabular-nums" style="color:#ffd866;font-weight:700">${m.contribution.toLocaleString()}</td>
            </tr>
          `;
        })
        .join('');

      return this.wrapModal(
        '圣域行会 · 战盟大厅 [G]',
        headerStats,
        `
          ${this.renderFeedbackBanner()}
          <div class="guild-hall-banner">
            <div class="guild-hall-top">
              <div>
                <div class="guild-hall-title">
                  <span class="guild-tag-pill">[${escapeHtml(myGuild.tag)}]</span>
                  <strong>${escapeHtml(myGuild.name)}</strong>
                  <span class="guild-lv-pill">Lv.${myGuild.level}</span>
                </div>
                <div class="guild-hall-notice">公告：${escapeHtml(myGuild.notice)}</div>
              </div>
              <div class="guild-hall-actions">
                <button type="button" class="gothic-btn gothic-btn-sm" data-action="guild-refresh">刷新</button>
                <button type="button" class="gothic-btn gothic-btn-sm gothic-btn-danger" data-action="guild-leave">退出行会</button>
              </div>
            </div>

            <div class="guild-exp-track">
              <div class="guild-exp-fill" style="width:${expPct.toFixed(1)}%"></div>
              <div class="guild-exp-text tabular-nums">
                ${myGuild.level >= 10 ? '已达最高战盟等级 Lv.10' : `战盟经验 ${myGuild.exp} / ${myGuild.expToNext} (${expPct.toFixed(0)}%)`}
              </div>
            </div>

            <div class="guild-buff-row">
              <div class="guild-buff-pill">
                <span>全员圣域战旗加持：</span>
                <strong>攻击力 +${buffPct}% · 最大生命 +${buffPct}% · 战力 +${myGuild.level * 90}</strong>
              </div>
              <button
                type="button"
                class="gothic-btn gothic-btn-gold"
                data-action="guild-donate"
                ${player.gold < 500 ? 'disabled' : ''}
              >
                行会捐献（500 金币 → +100 经验）
              </button>
            </div>
          </div>

          <div class="guild-section-head">
            <span>战盟成员与贡献榜（${myGuild.memberCount} / ${myGuild.maxMembers}）</span>
            <span class="muted-sub">捐献金币可提升行会等级，最高 Lv.10（+20% 攻血）</span>
          </div>
          <div class="lb-table-wrap">
            <table class="lb-table">
              <thead>
                <tr>
                  <th>序位</th>
                  <th>成员名号</th>
                  <th>职业</th>
                  <th>等级</th>
                  <th>累计贡献</th>
                </tr>
              </thead>
              <tbody>${memberRows}</tbody>
            </table>
          </div>
        `,
        'modal-window-lg',
      );
    }

    const createCardHtml = isAuth
      ? `
        <div class="guild-create-card">
          <div class="guild-create-title">创立全新圣域战盟（消耗 1,000 金币）</div>
          <div class="guild-form-grid">
            <input
              type="text"
              class="auth-input"
              maxlength="12"
              placeholder="行会名称（2-12字，如：赤月战盟）"
              value="${escapeHtml(this.guildNameInput)}"
              data-role="guild-name-input"
            />
            <input
              type="text"
              class="auth-input"
              maxlength="4"
              placeholder="徽章简称（1-4字，如：赤月）"
              value="${escapeHtml(this.guildTagInput)}"
              data-role="guild-tag-input"
            />
            <input
              type="text"
              class="auth-input"
              maxlength="60"
              placeholder="招募公告（可选）"
              value="${escapeHtml(this.guildNoticeInput)}"
              data-role="guild-notice-input"
            />
            <button
              type="button"
              class="gothic-btn gothic-btn-gold"
              data-action="guild-create"
              ${player.gold < 1000 ? 'disabled' : ''}
            >
              创立行会（1,000 金）
            </button>
          </div>
        </div>
      `
      : `
        <div class="guild-guest-banner">
          <span>游客模式仅可浏览全服行会榜单；返回大厅登录云端账号即可创立或加入圣域行会，激活永久战旗属性加成！</span>
          <button type="button" class="gothic-btn gothic-btn-gold gothic-btn-sm" data-action="guild-go-login">去登录通行证</button>
        </div>
      `;

    const guildRows =
      guilds.length > 0
        ? guilds
            .map(
              (g, idx) => `
              <tr>
                <td class="tabular-nums">#${idx + 1}</td>
                <td>
                  <span class="guild-tag-pill">[${escapeHtml(g.tag)}]</span>
                  <strong>${escapeHtml(g.name)}</strong>
                  <div class="muted-sub">${escapeHtml(g.notice)}</div>
                </td>
                <td class="tabular-nums" style="color:#ffd866;font-weight:700">Lv.${g.level} (+${g.level * 2}%攻血)</td>
                <td>${escapeHtml(g.leaderUsername)}</td>
                <td class="tabular-nums">${g.memberCount} / ${g.maxMembers}</td>
                <td>
                  <button
                    type="button"
                    class="gothic-btn gothic-btn-sm gothic-btn-gold"
                    data-action="guild-join"
                    data-guild-id="${escapeHtml(g.id)}"
                    ${!isAuth || g.memberCount >= g.maxMembers ? 'disabled' : ''}
                  >
                    加入战盟
                  </button>
                </td>
              </tr>
            `,
            )
            .join('')
        : `<tr><td colspan="6" style="text-align:center;color:var(--text-secondary);padding:18px">全服尚未建立圣域行会，快来成为首位战盟盟主！</td></tr>`;

    return this.wrapModal(
      '圣域行会 · 全服战盟招募 [G]',
      headerStats,
      `
        ${this.renderFeedbackBanner()}
        ${createCardHtml}
        <div class="guild-section-head">
          <span>全服圣域行会榜（共 ${guilds.length} 个战盟）</span>
          <button type="button" class="gothic-btn gothic-btn-sm" data-action="guild-refresh">刷新列表</button>
        </div>
        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead>
              <tr>
                <th>排名</th>
                <th>战盟名称 / 公告</th>
                <th>等级与战旗加成</th>
                <th>盟主</th>
                <th>成员数</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>${guildRows}</tbody>
          </table>
        </div>
      `,
      'modal-window-lg',
    );
  }

  private renderFeedbackBanner(): string {
    if (!this.feedback) return '';
    return `<div class="modal-feedback ${this.feedback.ok ? '' : 'is-fail'}">${escapeHtml(this.feedback.text)}</div>`;
  }

  private wrapModal(
    title: string,
    headerStatsHtml: string,
    bodyHtml: string,
    extraWindowClass = '',
  ): string {
    return `
      <div class="modal-backdrop" data-action="backdrop-close">
        <div class="modal-window ${extraWindowClass}">
          <div class="modal-header">
            <div class="modal-header-left">
              ${SVG_CREST}
              <h2 class="modal-title">${escapeHtml(title)}</h2>
            </div>
            <div class="modal-header-stats">${headerStatsHtml}</div>
            <button type="button" class="modal-close-btn" data-action="close-modal" title="关闭窗口 [ESC]">×</button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
        </div>
      </div>
    `;
  }

  /* --------------------------------------------------------------------------
   * Event Delegation
   * ------------------------------------------------------------------------ */
  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.key !== 'Enter') return;
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    if (target.dataset.role === 'auth-username' || target.dataset.role === 'auth-password') {
      ev.preventDefault();
      const submitBtn = this.root.querySelector('[data-action="auth-submit"]') as HTMLButtonElement | null;
      submitBtn?.click();
    }
  }

  private onInput(ev: Event): void {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const val = (target as HTMLInputElement).value;
    if (target.dataset.role === 'hero-name-input') {
      this.heroName = val;
    } else if (target.dataset.role === 'auth-username') {
      this.authUsername = val;
    } else if (target.dataset.role === 'auth-password') {
      this.authPassword = val;
    } else if (target.dataset.role === 'buildcode-input') {
      this.buildCodeInput = val;
    } else if (target.dataset.role === 'market-price-input') {
      this.marketSellPrice = val;
    } else if (target.dataset.role === 'guild-name-input') {
      this.guildNameInput = val;
    } else if (target.dataset.role === 'guild-tag-input') {
      this.guildTagInput = val;
    } else if (target.dataset.role === 'guild-notice-input') {
      this.guildNoticeInput = val;
    }
  }

  private onDblClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const bagBtn = target.closest('[data-action="select-bag"]') as HTMLElement | null;
    if (bagBtn && bagBtn.dataset.itemId) {
      this.actions.equipItem(bagBtn.dataset.itemId);
      this.selectedInvId = null;
      this.forceRefresh();
      return;
    }
    const stashBtn = target.closest('[data-action="select-stash"]') as HTMLElement | null;
    if (stashBtn && stashBtn.dataset.itemId) {
      this.actions.withdrawFromStash(stashBtn.dataset.itemId);
      this.selectedInvId = null;
      this.forceRefresh();
    }
  }

  /* --------------------------------------------------------------------------
   * 15. V11 Life Skills & Alchemy Workshop Modal ([L])
   * ------------------------------------------------------------------------ */
  private renderAlchemyModal(state: WorldState): string {
    const player = state.player;
    const mats = player.lifeMaterials ?? createDefaultLifeMaterials();
    const skills = player.lifeSkills ?? createDefaultLifeSkills();
    const stats = player.lifeStats ?? createDefaultLifeStats();

    const skillCards = [
      {
        label: '野外采药术',
        lv: skills.herbalismLv,
        xp: skills.herbalismXp,
        next: lifeXpForNextLevel(skills.herbalismLv),
        color: '#4ef29b',
        tip: `已采 ${stats.herbsGathered} 株 · 等级越高双倍采集率越高（古林/矿洞/魔窟发光草丛按 F）`,
      },
      {
        label: '湖畔垂钓术',
        lv: skills.fishingLv,
        xp: skills.fishingXp,
        next: lifeXpForNextLevel(skills.fishingLv),
        color: '#52d6ff',
        tip: `已钓 ${stats.fishCaught} 条 · 等级越高越易钓起翡翠锦鲤与赤月龙鱼（庇护城东南翡翠池码头按 F）`,
      },
      {
        label: '秘术炼金术',
        lv: skills.alchemyLv,
        xp: skills.alchemyXp,
        next: lifeXpForNextLevel(skills.alchemyLv),
        color: '#c678ff',
        tip: `已炼 ${stats.potionsBrewed} 次 · 将草药与渔获炼制为强效战备合剂与寻宝鲜汤`,
      },
    ]
      .map((s) => {
        const pct = Math.min(100, Math.round((s.xp / Math.max(1, s.next)) * 100));
        return `
          <div class="life-skill-card" style="--life-color:${s.color}">
            <div class="life-skill-head">
              <span class="life-skill-name">${s.label}</span>
              <span class="life-skill-lv tabular-nums">Lv.${s.lv}</span>
            </div>
            <div class="bounty-progress-track" style="max-width:100%">
              <div class="bounty-progress-fill" style="width:${pct}%; background:${s.color}"></div>
            </div>
            <div class="life-skill-meta tabular-nums">${s.xp} / ${s.next} EXP</div>
            <div class="life-skill-tip">${s.tip}</div>
          </div>
        `;
      })
      .join('');

    const matChips = LIFE_MATERIAL_ORDER.map((id) => {
      const def = LIFE_MATERIALS[id];
      const count = mats[id] ?? 0;
      return `
        <div class="life-mat-chip ${count > 0 ? 'has-qty' : ''}" style="--mat-color:${def.color}" title="${escapeHtml(def.desc)}（产地：${ZONES[def.zone].name}）">
          <span class="life-mat-dot" style="background:${def.color}"></span>
          <span class="life-mat-name">${escapeHtml(def.name)}</span>
          <span class="life-mat-kind">${def.kind === 'herb' ? '草药' : '渔获'}</span>
          <strong class="life-mat-qty tabular-nums">×${count}</strong>
        </div>
      `;
    }).join('');

    const recipeCards = ALCHEMY_RECIPES.map((rec) => {
      let canCraft = player.gold >= rec.goldCost;
      const ingHtml = rec.ingredients
        .map((ing) => {
          const def = LIFE_MATERIALS[ing.id];
          const have = mats[ing.id] ?? 0;
          const ok = have >= ing.qty;
          if (!ok) canCraft = false;
          return `<span class="alchemy-ing-pill ${ok ? 'is-ok' : 'is-lack'}" style="--ing-color:${def.color}">${escapeHtml(def.name)} ${have}/${ing.qty}</span>`;
        })
        .join('');

      const kindLabel = rec.kind === 'dish' ? '鲜鱼料理' : rec.kind === 'elixir' ? '秘术合剂' : '补给秘药';

      return `
        <div class="alchemy-recipe-card ${canCraft ? 'is-craftable' : ''}" style="--rec-color:${rec.color}">
          <div class="alchemy-recipe-main">
            <div class="alchemy-recipe-head">
              <span class="alchemy-recipe-title" style="color:${rec.color}">${escapeHtml(rec.name)}</span>
              <span class="rarity-badge">${kindLabel}</span>
              <span class="reward-pill metric-gold tabular-nums">${rec.goldCost} 金币</span>
            </div>
            <div class="alchemy-recipe-desc">${escapeHtml(rec.desc)}</div>
            <div class="alchemy-ing-row">${ingHtml}</div>
          </div>
          <div>
            <button
              type="button"
              class="gothic-btn ${canCraft ? 'gothic-btn-gold' : ''}"
              data-action="brew-alchemy"
              data-recipe-id="${rec.id}"
              ${canCraft ? '' : 'disabled'}
            >
              ${canCraft ? '立即炼制' : '材料不足'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    return this.wrapModal(
      '圣域炼金工坊与生活百业',
      `<span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币 · 红药 ${player.hpPotions} / 蓝药 ${player.mpPotions}</span>`,
      `
        ${this.renderFeedbackBanner()}
        <div class="life-skills-grid">${skillCards}</div>
        <div class="section-heading" style="margin-top:12px">
          <span>草药与渔获材料袋</span>
          <span style="font-size:11px; color:var(--text-muted)">悬停查看产地 · 靠近野外发光草药/渔点按 [F] 采集</span>
        </div>
        <div class="life-mat-grid">${matChips}</div>
        <div class="section-heading" style="margin-top:12px">
          <span>炼金配方与旅店鲜汤</span>
          <span style="font-size:11px; color:var(--text-muted)">炼制即生效或存入药水栏，同步推进支线与成就</span>
        </div>
        <div class="alchemy-recipe-list">${recipeCards}</div>
      `,
      'modal-window-lg',
    );
  }

  /* --------------------------------------------------------------------------
   * 16. V11 Sanctuary Achievement Hall Modal ([U])
   * ------------------------------------------------------------------------ */
  private renderAchievementsModal(state: WorldState): string {
    const player = state.player;
    const claimedSet = new Set(player.claimedAchievements ?? []);
    let earnedPoints = 0;
    let totalPoints = 0;
    let unlockedCount = 0;
    let claimableCount = 0;

    for (const def of ACHIEVEMENT_DEFINITIONS) {
      totalPoints += def.points;
      const cur = getAchievementCurrentValue(state, def);
      const isDone = cur >= def.target;
      if (isDone) unlockedCount += 1;
      if (claimedSet.has(def.id)) {
        earnedPoints += def.points;
      } else if (isDone) {
        claimableCount += 1;
      }
    }

    const tabs: Array<{ id: 'all' | AchievementCategory; label: string }> = [
      { id: 'all', label: `全部 (${ACHIEVEMENT_DEFINITIONS.length})` },
      { id: 'combat', label: '战斗屠魔' },
      { id: 'exploration', label: '秘境探索' },
      { id: 'gear', label: '装备财富' },
      { id: 'life', label: '生活百业' },
    ];

    const tabsHtml = tabs
      .map(
        (t) =>
          `<button type="button" class="gothic-btn gothic-btn-sm ${this.achCategoryFilter === t.id ? 'gothic-btn-gold' : ''}" data-action="ach-tab" data-cat="${t.id}">${t.label}</button>`,
      )
      .join('');

    const visibleDefs = ACHIEVEMENT_DEFINITIONS.filter(
      (d) => this.achCategoryFilter === 'all' || d.category === this.achCategoryFilter,
    );

    // Sort claimable first, then in-progress, then claimed
    const sorted = [...visibleDefs].sort((a, b) => {
      const aClaimed = claimedSet.has(a.id);
      const bClaimed = claimedSet.has(b.id);
      const aReady = !aClaimed && getAchievementCurrentValue(state, a) >= a.target;
      const bReady = !bClaimed && getAchievementCurrentValue(state, b) >= b.target;
      if (aReady !== bReady) return aReady ? -1 : 1;
      if (aClaimed !== bClaimed) return aClaimed ? 1 : -1;
      return 0;
    });

    const cardsHtml = sorted
      .map((def) => {
        const cur = Math.min(def.target, getAchievementCurrentValue(state, def));
        const isClaimed = claimedSet.has(def.id);
        const isReady = !isClaimed && cur >= def.target;
        const pct = Math.min(100, Math.round((cur / Math.max(1, def.target)) * 100));

        const rewardGear = def.rewardRarity
          ? `<span class="rarity-badge rarity-text-${def.rewardRarity}">必爆 ${RARITY_META[def.rewardRarity].label}装备</span>`
          : '';
        const rewardMat = def.rewardMaterial
          ? `<span class="reward-pill" style="color:${LIFE_MATERIALS[def.rewardMaterial.id].color}">+${LIFE_MATERIALS[def.rewardMaterial.id].name}×${def.rewardMaterial.qty}</span>`
          : '';
        const rewardTitle = def.rewardTitle
          ? `<span class="reward-pill" style="color:#ffe07d">称号【${TITLE_DEFINITIONS.find((t) => t.id === def.rewardTitle)?.name ?? def.rewardTitle}】</span>`
          : '';

        let btnHtml = `<span class="tabular-nums" style="font-size:12px; color:var(--text-muted)">${cur}/${def.target}</span>`;
        if (isClaimed) {
          btnHtml = `<span class="rarity-badge" style="color:var(--jade)">已领取</span>`;
        } else if (isReady) {
          btnHtml = `<button type="button" class="gothic-btn gothic-btn-gold" data-action="claim-achievement" data-ach-id="${def.id}">领取奖励</button>`;
        }

        return `
          <div class="bounty-card ${isReady ? 'is-claimable' : ''} ${isClaimed ? 'is-claimed' : ''}">
            <div class="bounty-main">
              <div class="bounty-title-row">
                <span class="bounty-title">${escapeHtml(def.title)}</span>
                <span class="ach-points-pill tabular-nums">+${def.points} 成就点</span>
              </div>
              <div class="bounty-desc">${escapeHtml(def.description)}</div>
              <div class="bounty-progress-wrap">
                <div class="bounty-progress-track">
                  <div class="bounty-progress-fill ${cur >= def.target ? 'is-done' : ''}" style="width:${pct}%"></div>
                </div>
                <span class="tabular-nums" style="font-size:11px; color:var(--text-secondary)">${cur} / ${def.target}</span>
              </div>
              <div class="bounty-rewards">
                <span class="reward-pill metric-gold tabular-nums">+${def.rewardGold.toLocaleString()} 金币</span>
                <span class="reward-pill tabular-nums" style="color:#c9a6ff">+${def.rewardExp.toLocaleString()} 经验</span>
                ${rewardGear}
                ${rewardMat}
                ${rewardTitle}
              </div>
            </div>
            <div>${btnHtml}</div>
          </div>
        `;
      })
      .join('');

    return this.wrapModal(
      '圣域成就殿堂',
      `<span class="metric-gold tabular-nums">成就点 ${earnedPoints} / ${totalPoints} · 已达成 ${unlockedCount}/${ACHIEVEMENT_DEFINITIONS.length}</span>`,
      `
        ${this.renderFeedbackBanner()}
        <div class="ach-summary-banner">
          <div>
            <div style="font-size:14px; font-weight:700; color:var(--gold-bright)">遗忘圣域荣耀历程</div>
            <div style="font-size:12px; color:var(--text-secondary); margin-top:2px">完成战斗、探索、强化与采药垂钓炼金成就，领取传奇装备、称号与丰厚金币！</div>
          </div>
          <div class="ach-summary-stats tabular-nums">
            <span>待领奖励：<strong style="color:${claimableCount > 0 ? '#66ffae' : 'var(--text-muted)'}">${claimableCount}</strong></span>
            <span>成就点：<strong style="color:var(--gold-bright)">${earnedPoints}</strong></span>
          </div>
        </div>
        <div class="v11-tab-row">${tabsHtml}</div>
        <div class="bounty-list">${cardsHtml}</div>
      `,
      'modal-window-lg',
    );
  }

  /* --------------------------------------------------------------------------
   * 16. Adventurer's Tavern Modal (Meals + Repeatable Bounties + Lore Rumors)
   * ------------------------------------------------------------------------ */
  private renderTavernModal(state: WorldState): string {
    const { player } = state;
    const npc = INITIAL_NPCS.find((n) => n.role === 'tavern');
    const tb = player.tavernBounty;
    const rumor = TAVERN_RUMORS[(Math.floor(state.time / 20) + (tb?.completedCount ?? 0)) % TAVERN_RUMORS.length];

    const mealsHtml = TAVERN_MEALS.map((meal) => {
      const canBuy = player.gold >= meal.goldCost;
      const activeBuff = player.activeBuffs.find((b) => b.kind === meal.buffKind && b.timer > 0);
      return `
        <div class="tavern-meal-card">
          <div class="tavern-meal-head">
            <span class="tavern-meal-name" style="color:${meal.color}">${escapeHtml(meal.name)}</span>
            <span class="reward-pill metric-gold tabular-nums">${meal.goldCost} 金币</span>
          </div>
          <div class="tavern-meal-sub">${escapeHtml(meal.subtitle)}</div>
          <div class="tavern-meal-desc">${escapeHtml(meal.desc)}</div>
          <div class="tavern-meal-foot">
            <span class="tavern-buff-pill" style="border-color:${meal.color}; color:${meal.color}">
              ${activeBuff ? `生效中 ${Math.ceil(activeBuff.timer)}s` : escapeHtml(meal.buffDesc)}
            </span>
            <button
              type="button"
              class="gothic-btn gothic-btn-sm ${canBuy ? 'gothic-btn-gold' : ''}"
              data-action="buy-tavern-meal"
              data-meal-id="${meal.id}"
              ${canBuy ? '' : 'disabled'}
            >
              ${canBuy ? '立即享用' : '金币不足'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    let bountyHtml = `<div class="inspector-empty">正在整理今日酒馆悬赏令…</div>`;
    if (tb) {
      const pct = Math.min(100, Math.round((tb.progress / Math.max(1, tb.requiredCount)) * 100));
      const rewardRarityMeta = RARITY_META[tb.rewardRarity];
      const matPill = tb.rewardMaterial
        ? `<span class="reward-pill" style="color:${LIFE_MATERIALS[tb.rewardMaterial.id].color}">+${LIFE_MATERIALS[tb.rewardMaterial.id].name}×${tb.rewardMaterial.qty}</span>`
        : '';
      bountyHtml = `
        <div class="bounty-card ${tb.completed ? 'is-claimable' : ''}">
          <div class="bounty-main">
            <div class="bounty-title-row">
              <span class="bounty-title">${escapeHtml(tb.title)}</span>
              <span class="ach-points-pill tabular-nums">已累计完成 ${tb.completedCount} 轮</span>
            </div>
            <div class="bounty-desc">${escapeHtml(tb.description)}</div>
            <div class="bounty-progress-track">
              <div class="bounty-progress-fill" style="width:${pct}%"></div>
              <span class="bounty-progress-text tabular-nums">${tb.progress} / ${tb.requiredCount}</span>
            </div>
            <div class="bounty-rewards">
              <span class="reward-pill metric-gold tabular-nums">+${tb.rewardGold.toLocaleString()} 金币</span>
              <span class="reward-pill tabular-nums" style="color:#c9a6ff">+${tb.rewardExp.toLocaleString()} 经验</span>
              <span class="reward-pill" style="color:${rewardRarityMeta.color}">必得 ${rewardRarityMeta.label}装备</span>
              ${matPill}
            </div>
          </div>
          <div class="tavern-bounty-actions">
            ${
              tb.completed
                ? `<button type="button" class="gothic-btn gothic-btn-gold" data-action="claim-tavern-bounty">交付领奖</button>`
                : `<button type="button" class="gothic-btn gothic-btn-sm" data-action="reroll-tavern-bounty" ${player.gold < 50 ? 'disabled' : ''}>换一张 (50金)</button>`
            }
          </div>
        </div>
      `;
    }

    return this.wrapModal(
      '暗月旅店 — 酒馆老板娘·莉莉丝',
      `<span class="metric-gold tabular-nums">${player.gold.toLocaleString()} 金币</span>`,
      `
        <div class="tavern-hero-greeting">
          <div class="tavern-npc-portrait">${getNpcPortraitSvg('tavern')}</div>
          <div class="tavern-npc-speech">
            <div class="tavern-npc-name">酒馆老板娘·莉莉丝 <span class="rarity-badge" style="color:#f5a642">暗月旅店</span></div>
            <div class="tavern-npc-quote">“${escapeHtml(npc?.greeting ?? '')}”</div>
          </div>
        </div>
        ${this.renderFeedbackBanner()}

        <div class="section-heading"><span>炉火热餐与精酿（长效 180 秒增益）</span></div>
        <div class="tavern-meals-grid">${mealsHtml}</div>

        <div class="section-heading" style="margin-top:14px"><span>酒馆无限悬赏令（完成后立即刷新下一轮）</span></div>
        <div class="bounty-list">${bountyHtml}</div>

        <div class="tavern-rumor-box">
          <span class="tavern-rumor-tag">旅店传闻</span>
          <span>${escapeHtml(rumor)}</span>
        </div>
      `,
      'modal-window-lg',
    );
  }

  private onClick(ev: MouseEvent): void {
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    // Close when clicking directly on backdrop
    if (target.dataset.action === 'backdrop-close') {
      this.actions.closeModal();
      return;
    }

    const actionEl = target.closest('[data-action]') as HTMLElement | null;
    if (!actionEl) return;

    const action = actionEl.dataset.action;
    switch (action) {
      case 'close-modal':
        this.actions.closeModal();
        break;

      case 'select-class': {
        const cls = actionEl.dataset.class as HeroClassId | undefined;
        if (cls && cls !== this.selectedClass) {
          this.selectedClass = cls;
          this.forceRefresh();
        }
        break;
      }

      case 'start-new': {
        const cleanName = this.heroName.trim() || '暗影行者';
        const targetSlot = actionEl.dataset.slotId;
        this.confirmDeleteSlotId = null;
        if (targetSlot) {
          this.actions.createCharacterInSlot(targetSlot, this.selectedClass, cleanName);
        } else {
          this.actions.startNewGame(this.selectedClass, cleanName);
        }
        break;
      }

      case 'pick-create-slot': {
        const slotId = actionEl.dataset.slotId;
        if (slotId) {
          this.targetCreateSlotId = slotId;
          this.confirmDeleteSlotId = null;
          this.forceRefresh();
        }
        break;
      }

      case 'play-slot': {
        const slotId = actionEl.dataset.slotId;
        if (slotId) {
          this.confirmDeleteSlotId = null;
          this.actions.selectCharacterSlot(slotId);
        }
        break;
      }

      case 'ask-delete-slot': {
        const slotId = actionEl.dataset.slotId;
        if (slotId) {
          this.confirmDeleteSlotId = slotId;
          this.forceRefresh();
        }
        break;
      }

      case 'cancel-delete-slot': {
        this.confirmDeleteSlotId = null;
        this.forceRefresh();
        break;
      }

      case 'confirm-delete-slot': {
        const slotId = actionEl.dataset.slotId;
        if (slotId) {
          this.actions.deleteCharacterSlot(slotId);
          this.confirmDeleteSlotId = null;
          this.forceRefresh();
        }
        break;
      }

      case 'inv-tab': {
        const tab = actionEl.dataset.tab as 'bag' | 'stash' | undefined;
        if (tab && tab !== this.invTab) {
          this.invTab = tab;
          this.selectedInvId = null;
          this.selectedInvSource = tab === 'stash' ? 'stash' : 'bag';
          this.feedback = null;
          this.forceRefresh();
        }
        break;
      }

      case 'select-stash': {
        const id = actionEl.dataset.itemId;
        if (id) {
          this.selectedInvSource = 'stash';
          this.selectedInvId = id;
          this.forceRefresh();
        }
        break;
      }

      case 'deposit-stash': {
        const id = actionEl.dataset.itemId;
        if (id) {
          const ok = this.actions.depositToStash(id);
          if (ok) {
            this.selectedInvId = null;
            this.setFeedback(true, '已存入账号共享仓库，切换任意角色即可取用！');
          } else {
            this.setFeedback(false, `账号共享仓库已满（上限 ${SHARED_STASH_CAPACITY} 格）。`);
          }
        }
        break;
      }

      case 'withdraw-stash': {
        const id = actionEl.dataset.itemId;
        if (id) {
          const ok = this.actions.withdrawFromStash(id);
          if (ok) {
            this.selectedInvId = null;
            this.setFeedback(true, '已从共享仓库取回至随身背包！');
          } else {
            this.setFeedback(false, '随身背包已满，无法取出该装备。');
          }
        }
        break;
      }

      case 'inspect-hero': {
        const username = actionEl.dataset.username;
        if (username) {
          void this.actions.inspectLeaderboardHero(username).then((profile) => {
            if (!profile) {
              this.setFeedback(false, '暂无法加载该英雄的配装档案。');
            } else {
              this.forceRefresh();
            }
          });
        }
        break;
      }

      case 'close-inspect': {
        this.actions.clearInspectedHero();
        this.forceRefresh();
        break;
      }

      case 'continue-save':
        this.actions.continueSavedGame();
        break;

      case 'auth-mode': {
        const mode = actionEl.dataset.mode as 'login' | 'register' | undefined;
        if (mode && mode !== this.authMode) {
          this.authMode = mode;
          this.authMessage = null;
          this.authMessageSeq += 1;
          this.forceRefresh();
        }
        break;
      }

      case 'auth-submit': {
        if (this.authBusy) break;
        const username = this.authUsername.trim();
        const password = this.authPassword;
        if (!username || !password) {
          this.authMessage = { ok: false, text: '请输入账号和密码' };
          this.authMessageSeq += 1;
          this.forceRefresh();
          break;
        }
        this.authBusy = true;
        this.authMessage = null;
        this.authMessageSeq += 1;
        this.forceRefresh();
        const task =
          this.authMode === 'register'
            ? this.actions.registerAccount(username, password)
            : this.actions.loginAccount(username, password);
        void task.then((res) => {
          this.authBusy = false;
          if (res.ok) {
            this.authPassword = '';
            this.authMessage = {
              ok: true,
              text: this.authMode === 'register' ? '注册成功，已自动登录通行证！' : '登录成功，云端存档已就绪！',
            };
          } else {
            this.authMessage = { ok: false, text: res.error ?? '认证失败，请重试' };
          }
          this.authMessageSeq += 1;
          this.forceRefresh();
        });
        break;
      }

      case 'auth-logout': {
        if (this.authBusy) break;
        this.authBusy = true;
        this.authMessageSeq += 1;
        this.forceRefresh();
        void this.actions.logoutAccount().then(() => {
          this.authBusy = false;
          this.authMessage = { ok: true, text: '已安全退出登录。' };
          this.authMessageSeq += 1;
          this.forceRefresh();
        });
        break;
      }

      case 'cloud-sync-now': {
        void this.actions.syncCloudSaveNow().then((ok) => {
          if (ok) {
            void this.actions.refreshLeaderboard().then(() => {
              this.setFeedback(true, '云端存档已同步至后端数据库，全服排行榜已更新！');
            });
          } else {
            this.setFeedback(false, '云端同步失败，请检查后端服务器是否已启动。');
          }
        });
        break;
      }

      case 'refresh-leaderboard': {
        void this.actions.refreshLeaderboard().then((entries) => {
          this.setFeedback(true, `全服榜单已刷新，当前共 ${entries.length} 位上榜英雄。`);
        });
        break;
      }

      case 'select-bag': {
        const id = actionEl.dataset.itemId;
        if (id) {
          this.selectedInvSource = 'bag';
          this.selectedInvId = id;
          this.forceRefresh();
        }
        break;
      }

      case 'select-equipped': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        if (slot) {
          this.selectedInvSource = 'equipped';
          this.selectedEquipSlot = slot;
          this.forceRefresh();
        }
        break;
      }

      case 'equip-item': {
        const id = actionEl.dataset.itemId;
        if (id) {
          this.actions.equipItem(id);
          this.selectedInvId = null;
          this.setFeedback(true, '已穿戴新装备，战力已刷新！');
        }
        break;
      }

      case 'equip-best': {
        if (this.lastState) {
          const upgrades = this.findBestUpgrades(this.lastState.player);
          if (upgrades.length > 0) {
            for (const item of upgrades) {
              this.actions.equipItem(item.id);
            }
            this.selectedInvId = null;
            this.setFeedback(true, `已一键换装 ${upgrades.length} 件更强装备，战力已全面提升！`);
          } else {
            this.setFeedback(false, '当前已穿戴背包中最强装备，暂无可替换升级。');
          }
        }
        break;
      }

      case 'unequip-slot': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        if (slot) {
          this.actions.unequipSlot(slot);
          this.setFeedback(true, `已卸下${SLOT_META[slot].label}并放回背包。`);
        }
        break;
      }

      case 'sell-item': {
        const id = actionEl.dataset.itemId;
        if (id) {
          this.actions.sellItem(id);
          if (this.selectedInvId === id) {
            this.selectedInvId = null;
          }
          this.setFeedback(true, '已出售装备，金币已入账。');
        }
        break;
      }

      case 'toggle-lock': {
        const id = actionEl.dataset.itemId;
        if (id) {
          const locked = this.actions.toggleLockItem(id);
          this.setFeedback(true, locked ? '已锁定该装备，不会误售或被一键回收。' : '已解除该装备锁定。');
        }
        break;
      }

      case 'sort-bag': {
        this.actions.sortInventory();
        this.setFeedback(true, '背包已按稀有度与战力自动整理完成！');
        break;
      }

      case 'salvage': {
        const maxRarity = actionEl.dataset.rarity as 'common' | 'magic' | 'rare' | undefined;
        if (maxRarity) {
          const res = this.actions.salvageLowRarity(maxRarity);
          if (res.count > 0) {
            this.selectedInvId = null;
            this.setFeedback(true, `成功回收 ${res.count} 件装备，获得 ${res.gold.toLocaleString()} 金币！`);
          } else {
            this.setFeedback(false, '背包内没有符合条件的低阶装备可回收。');
          }
        }
        break;
      }

      case 'alloc-attr': {
        const attr = actionEl.dataset.attr as PrimaryAttrKey | undefined;
        if (attr) {
          this.actions.allocateAttr(attr);
          this.forceRefresh();
        }
        break;
      }

      case 'char-tab': {
        const tab = actionEl.dataset.tab as 'stats' | 'talents' | 'titles' | 'wings' | undefined;
        if (tab && tab !== this.characterTab) {
          this.characterTab = tab;
          this.feedback = null;
          this.forceRefresh();
        }
        break;
      }

      case 'forge-wing': {
        const res = this.actions.forgeNextWingTier();
        this.setFeedback(res.ok, res.message);
        break;
      }

      case 'equip-title': {
        const raw = actionEl.dataset.titleId ?? '';
        const titleId = raw ? (raw as TitleId) : null;
        const ok = this.actions.equipTitle(titleId);
        if (ok) {
          if (titleId) {
            const def = TITLE_DEFINITIONS.find((t) => t.id === titleId);
            this.setFeedback(true, `已佩戴称号「${def?.name ?? ''}」，永久加成已生效！`);
          } else {
            this.setFeedback(true, '已卸下当前荣誉称号。');
          }
        }
        break;
      }

      case 'upgrade-talent': {
        const talentId = actionEl.dataset.talentId as TalentId | undefined;
        if (talentId) {
          const ok = this.actions.upgradeTalent(talentId);
          const def = TALENT_DEFINITIONS.find((t) => t.id === talentId);
          if (ok && def) {
            this.setFeedback(true, `天赋「${def.name}」已提升，战斗属性已同步强化！`);
          } else {
            this.setFeedback(false, '可用天赋点不足或该天赋已达最高等级。');
          }
        }
        break;
      }

      case 'reset-talents': {
        const ok = this.actions.resetTalents();
        if (ok) {
          this.setFeedback(true, `已消耗 ${TALENT_RESET_COST} 金币重置天赋，所有专精天赋点已返还！`);
        } else {
          this.setFeedback(false, `洗点失败：需要 ${TALENT_RESET_COST} 金币且至少已投入 1 点天赋。`);
        }
        break;
      }

      case 'reset-ask':
        this.confirmReset = true;
        this.forceRefresh();
        break;

      case 'reset-cancel':
        this.confirmReset = false;
        this.forceRefresh();
        break;

      case 'reset-confirm':
        this.confirmReset = false;
        this.actions.resetSaveAndReturnTitle();
        break;

      case 'bs-select': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        if (slot) {
          this.selectedBlacksmithSlot = slot;
          this.forceRefresh();
        }
        break;
      }

      case 'bs-enhance': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        if (slot) {
          const res = this.actions.enhanceEquipped(slot);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'bs-reforge': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        if (slot) {
          const res = this.actions.reforgeEquipped(slot);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'bs-socket': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        const sIdx = Number(actionEl.dataset.socketIdx ?? -1);
        const gem = actionEl.dataset.gem as GemKind | undefined;
        if (slot && sIdx >= 0 && gem) {
          const res = this.actions.socketGem(slot, sIdx, gem);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'bs-unsocket': {
        const slot = actionEl.dataset.slot as EquipSlot | undefined;
        const sIdx = Number(actionEl.dataset.socketIdx ?? -1);
        if (slot && sIdx >= 0) {
          const res = this.actions.unsocketGem(slot, sIdx);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'bs-tab': {
        const tab = actionEl.dataset.tab as 'forge' | 'cube' | undefined;
        if (tab && tab !== this.blacksmithTab) {
          this.blacksmithTab = tab;
          this.feedback = null;
          this.forceRefresh();
        }
        break;
      }

      case 'cube-extract': {
        const id = actionEl.dataset.itemId;
        if (id) {
          const res = this.actions.extractLegendaryPower(id);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'cube-toggle': {
        const eff = actionEl.dataset.effect;
        if (eff) {
          const res = this.actions.toggleKanaiPower(eff);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'buy-potion': {
        const kind = actionEl.dataset.kind as 'hp' | 'mp' | undefined;
        const qty = Number(actionEl.dataset.qty ?? 1);
        if (kind && qty > 0) {
          const ok = this.actions.buyPotion(kind, qty);
          const label = kind === 'hp' ? '生命药水' : '法力药水';
          this.setFeedback(ok, ok ? `成功购入 ${label} x${qty}！` : '金币不足，无法购买药水。');
        }
        break;
      }

      case 'claim-quest': {
        const qid = actionEl.dataset.questId;
        if (qid) {
          this.actions.claimQuest(qid);
          this.forceRefresh();
        }
        break;
      }

      case 'bounty-tab': {
        const tab = actionEl.dataset.tab as 'all' | 'bounty' | 'side' | undefined;
        if (tab) {
          this.bountyTab = tab;
          this.forceRefresh();
        }
        break;
      }

      case 'open-alchemy': {
        this.actions.openModal('alchemy');
        break;
      }

      case 'brew-alchemy': {
        const rid = actionEl.dataset.recipeId as AlchemyRecipeId | undefined;
        if (rid) {
          const res = this.actions.brewAlchemyRecipe(rid);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'ach-tab': {
        const cat = actionEl.dataset.cat as 'all' | AchievementCategory | undefined;
        if (cat) {
          this.achCategoryFilter = cat;
          this.forceRefresh();
        }
        break;
      }

      case 'claim-achievement': {
        const aid = actionEl.dataset.achId;
        if (aid) {
          const res = this.actions.claimAchievement(aid);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'buy-tavern-meal': {
        const mid = actionEl.dataset.mealId as TavernMealId | undefined;
        if (mid) {
          const res = this.actions.buyTavernMeal(mid);
          this.setFeedback(res.ok, res.message);
        }
        break;
      }

      case 'claim-tavern-bounty': {
        const res = this.actions.claimTavernBounty();
        this.setFeedback(res.ok, res.message);
        break;
      }

      case 'reroll-tavern-bounty': {
        const res = this.actions.rerollTavernBounty();
        this.setFeedback(res.ok, res.message);
        break;
      }

      case 'teleport': {
        const zone = actionEl.dataset.zone as ZoneId | undefined;
        if (zone) {
          this.actions.teleportToZone(zone);
          this.actions.closeModal();
        }
        break;
      }

      case 'rift-tier-delta': {
        if (this.lastState) {
          const delta = Number(actionEl.dataset.delta ?? 0);
          const maxTier = Math.max(1, this.lastState.player.highestRiftTier + 1);
          this.selectedRiftTier = Math.max(1, Math.min(maxTier, this.selectedRiftTier + delta));
          this.forceRefresh();
        }
        break;
      }

      case 'rift-tier-set': {
        if (this.lastState) {
          const next = Number(actionEl.dataset.tier ?? 1);
          const maxTier = Math.max(1, this.lastState.player.highestRiftTier + 1);
          this.selectedRiftTier = Math.max(1, Math.min(maxTier, next));
          this.forceRefresh();
        }
        break;
      }

      case 'enter-rift': {
        const tier = Number(actionEl.dataset.tier ?? this.selectedRiftTier);
        this.actions.enterRift(Math.max(1, tier));
        this.actions.closeModal();
        break;
      }

      case 'enter-demon-square': {
        this.actions.enterDemonSquare();
        this.actions.closeModal();
        break;
      }

      case 'exit-rift-modal': {
        this.actions.exitRift();
        this.actions.closeModal();
        break;
      }

      case 'set-hp-thresh': {
        const val = Number(actionEl.dataset.val ?? 0);
        this.actions.updateSettings({ autoHpPotionThreshold: val });
        this.forceRefresh();
        break;
      }

      case 'set-mp-thresh': {
        const val = Number(actionEl.dataset.val ?? 0);
        this.actions.updateSettings({ autoMpPotionThreshold: val });
        this.forceRefresh();
        break;
      }

      case 'set-auto-salvage': {
        const val = actionEl.dataset.val as PlayerSettings['autoSalvageRarity'] | undefined;
        if (val) {
          this.actions.updateSettings({ autoSalvageRarity: val });
          this.forceRefresh();
        }
        break;
      }

      case 'toggle-compact-dmg': {
        if (this.lastState) {
          this.actions.updateSettings({
            compactDamageText: !this.lastState.player.settings.compactDamageText,
          });
          this.forceRefresh();
        }
        break;
      }

      case 'toggle-bloom': {
        if (this.lastState) {
          this.actions.updateSettings({
            enableBloom: !this.lastState.player.settings.enableBloom,
          });
          this.forceRefresh();
        }
        break;
      }

      case 'toggle-touch': {
        if (this.lastState) {
          this.actions.updateSettings({
            enableTouchControls: !this.lastState.player.settings.enableTouchControls,
          });
          this.forceRefresh();
        }
        break;
      }

      case 'upgrade-skill-node': {
        const nodeId = actionEl.dataset.nodeId;
        if (nodeId) {
          const ok = this.actions.upgradeSkillNode(nodeId);
          const node = SKILL_TREE_NODES.find((n) => n.id === nodeId);
          if (ok && node) {
            this.setFeedback(true, `已研习「${node.name}」，流派技能强度显著提升！`);
          } else {
            this.setFeedback(false, '可用技能点不足、未解锁前置节点或已达满级。');
          }
        }
        break;
      }

      case 'reset-skilltree': {
        const ok = this.actions.resetSkillTree();
        if (ok) {
          this.setFeedback(true, `已消耗 ${SKILL_TREE_RESET_COST} 金币重置职业技能树，所有技能点已返还！`);
        } else {
          this.setFeedback(false, `洗点失败：需要 ${SKILL_TREE_RESET_COST} 金币且至少已投入 1 点技能。`);
        }
        break;
      }

      case 'export-buildcode': {
        const code = this.actions.exportSkillBuildCode();
        this.buildCodeInput = code;
        try {
          void navigator.clipboard?.writeText(code);
        } catch {}
        this.setFeedback(true, `已导出并复制流派码：${code}`);
        break;
      }

      case 'import-buildcode': {
        const res = this.actions.importSkillBuildCode(this.buildCodeInput);
        this.setFeedback(res.ok, res.message);
        break;
      }

      case 'copy-champion-build': {
        const code = actionEl.dataset.buildCode ?? '';
        if (code) {
          this.buildCodeInput = code;
          try {
            void navigator.clipboard?.writeText(code);
          } catch {}
          this.setFeedback(true, `已复制大佬流派码：${code}（按 K 打开技能树即可一键导入！）`);
        }
        break;
      }

      case 'market-tab': {
        const tab = actionEl.dataset.tab as 'browse' | 'sell' | 'mine' | undefined;
        if (tab && tab !== this.marketTab) {
          this.marketTab = tab;
          this.feedback = null;
          this.forceRefresh();
        }
        break;
      }

      case 'market-refresh': {
        void this.actions.refreshMarket().then(() => {
          this.setFeedback(true, '全服拍卖行商品列表已刷新！');
        });
        break;
      }

      case 'market-pick-sell': {
        const id = actionEl.dataset.itemId;
        if (id) {
          this.marketSellItemId = id;
          this.forceRefresh();
        }
        break;
      }

      case 'market-price-preset': {
        const p = actionEl.dataset.price;
        if (p) {
          this.marketSellPrice = p;
          this.forceRefresh();
        }
        break;
      }

      case 'market-submit-sell': {
        if (!this.marketSellItemId) break;
        const price = Number(this.marketSellPrice);
        void this.actions.listItemOnMarket(this.marketSellItemId, price).then((res) => {
          if (res.ok) this.marketSellItemId = null;
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'market-buy': {
        const lid = actionEl.dataset.listingId;
        if (lid) {
          void this.actions.buyMarketListing(lid).then((res) => {
            this.setFeedback(res.ok, res.message);
          });
        }
        break;
      }

      case 'market-cancel': {
        const lid = actionEl.dataset.listingId;
        if (lid) {
          void this.actions.cancelMarketListing(lid).then((res) => {
            this.setFeedback(res.ok, res.message);
          });
        }
        break;
      }

      case 'market-claim-gold': {
        void this.actions.claimMarketGold().then((res) => {
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'wb-refresh': {
        void this.actions.refreshWorldBoss().then(() => {
          this.setFeedback(true, '全服世界首领血量与贡献榜已刷新！');
        });
        break;
      }

      case 'wb-attack': {
        void this.actions.attackWorldBoss().then((res) => {
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'wb-claim': {
        void this.actions.claimWorldBossReward().then((res) => {
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'guild-refresh': {
        void this.actions.refreshGuilds().then(() => {
          this.setFeedback(true, '全服行会列表与战旗数据已刷新！');
        });
        break;
      }

      case 'guild-create': {
        void this.actions.createGuild(this.guildNameInput, this.guildTagInput, this.guildNoticeInput).then((res) => {
          if (res.ok) {
            this.guildNameInput = '';
            this.guildTagInput = '';
            this.guildNoticeInput = '';
          }
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'guild-join': {
        const gid = actionEl.dataset.guildId;
        if (gid) {
          void this.actions.joinGuild(gid).then((res) => {
            this.setFeedback(res.ok, res.message);
          });
        }
        break;
      }

      case 'guild-leave': {
        void this.actions.leaveGuild().then((res) => {
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'guild-donate': {
        void this.actions.donateGuild().then((res) => {
          this.setFeedback(res.ok, res.message);
        });
        break;
      }

      case 'guild-go-login': {
        this.actions.returnToCharacterSelect();
        break;
      }

      case 'story-advance': {
        const ok = this.actions.advanceStory();
        if (ok) {
          this.setFeedback(true, '章节奖励已领取！主线剧情已推进至下一章。');
        }
        break;
      }

      case 'story-open-rift': {
        this.actions.openModal('rift');
        break;
      }
    }
  }

  private setFeedback(ok: boolean, text: string): void {
    this.feedback = { ok, text };
    this.feedbackSeq += 1;
    this.forceRefresh();
  }

  private forceRefresh(): void {
    if (this.lastState) {
      this.render(this.lastState);
    }
  }

  public destroy(): void {
    this.root.removeEventListener('click', this.handleClickBound);
    this.root.removeEventListener('dblclick', this.handleDblClickBound);
    this.root.removeEventListener('input', this.handleInputBound);
    this.root.removeEventListener('keydown', this.handleKeyDownBound);
    this.root.remove();
  }
}
