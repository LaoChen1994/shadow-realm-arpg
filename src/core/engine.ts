import {
  ACHIEVEMENT_DEFINITIONS,
  ALCHEMY_RECIPES,
  DEFAULT_PLAYER_GEMS,
  DEFAULT_PLAYER_SETTINGS,
  DEFAULT_WING_MATERIALS,
  EQUIP_SLOTS,
  GEM_DEFINITIONS,
  HERO_CLASSES,
  HP_POTION_COST,
  INITIAL_NPCS,
  INVENTORY_CAPACITY,
  KANAI_EXTRACT_COST,
  LIFE_MATERIALS,
  MAX_CHARACTER_SLOTS,
  MAX_ENHANCE_LEVEL,
  MAX_KANAI_POWERS,
  MP_POTION_COST,
  QUEST_DEFINITIONS,
  RARITY_META,
  RARITY_ORDER,
  RIFT_ARENA,
  SHARED_STASH_CAPACITY,
  SHRINE_META,
  SKILL_TREE_NODES,
  SKILL_TREE_RESET_COST,
  STORY_CHAPTERS,
  TALENT_DEFINITIONS,
  TALENT_RESET_COST,
  TAVERN_MEALS,
  TITLE_DEFINITIONS,
  WING_TIERS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONES,
  ZONE_ORDER,
  expForLevel,
  getReforgeCost,
  getZoneAt,
} from '../shared/config.ts';
import type {
  AccountState,
  AchievementDefinition,
  AlchemyRecipeId,
  CloudSaveSummary,
  ActiveModal,
  CharacterSlotSummary,
  EnemyEntity,
  EquipSlot,
  EquipmentItem,
  FishingSessionState,
  GameActions,
  GemKind,
  GroundLoot,
  GuildInfo,
  HeroClassId,
  InputState,
  ItemRarity,
  ItemSetId,
  LeaderboardEntry,
  LeaderboardInspectProfile,
  LifeMaterialId,
  LifeSkillsState,
  LifeStats,
  MarketListing,
  OnlineHeroPresence,
  PlayerSettings,
  PlayerState,
  PrimaryAttrKey,
  QaSceneId,
  QuestProgress,
  RiftState,
  SavePayload,
  SoundEvent,
  StoredCharacterSlot,
  StoryState,
  TalentId,
  TavernBountyState,
  TavernMealId,
  TitleId,
  WaypointEntity,
  WorldBossState,
  WorldChatMessage,
  WorldInteractable,
  WingTier,
  WorldState,
  ZoneId,
} from '../shared/types.ts';
import {
  apiAttackWorldBoss,
  apiBuyMarketListing,
  apiCancelMarketListing,
  apiClaimMarketGold,
  apiClaimWorldBossReward,
  apiCreateGuild,
  apiCreateMarketListing,
  apiDeleteCloudSave,
  apiDonateGuild,
  apiFetchGuilds,
  apiFetchLeaderboard,
  apiFetchMarket,
  apiFetchMe,
  apiFetchWorldBoss,
  apiInspectLeaderboardHero,
  apiJoinGuild,
  apiLeaveGuild,
  apiLogin,
  apiLogout,
  apiPushSave,
  apiRegister,
  apiSendWorldChat,
  apiWorldHeartbeat,
  type CloudSaveEnvelope,
} from '../net/api.ts';
import {
  damagePlayer,
  executeSkill,
  grantExpAndCheckLevelUp,
  hasLegendaryEffect,
  performBasicAttack,
  pushNotice,
  pushSound,
  spawnCombatDecal,
  spawnEnemyProjectile,
  spawnFloatingText,
  spawnParticles,
  updateCombatSystems,
} from './combat.ts';
import {
  calculateItemPower,
  computePlayerStats,
  enhanceItem,
  generateEquipment,
  getEnhanceCost,
  reforgeItemAffixes,
  rollChestDrops,
} from './loot.ts';
import {
  clampToRiftArena,
  createInitialCamps,
  createInitialInteractables,
  generateWorldObstacles,
  populateInitialEnemies,
  resolveObstacleCollisions,
  spawnEnemyFromTemplate,
  spawnScaledRiftEnemy,
  updateWorldCampsAndEnemies,
} from './world.ts';

const SAVE_STORAGE_KEY = 'shadow_realm_arpg_save_v1';
const MUTE_STORAGE_KEY = 'shadow_realm_arpg_muted_v1';
const AUTOSAVE_INTERVAL_SEC = 3;
/** Cloud save periodic throttle (60s) to slash DB writes by ~20x while localStorage stays at 3s */
export const CLOUD_SYNC_INTERVAL_MS = 60_000;
/** Coalescing debounce for high-value milestone cloud syncs (level up, legendary loot, enhance, etc.) */
export const CLOUD_CRITICAL_DEBOUNCE_MS = 800;
const KEEPALIVE_COOLDOWN_MS = 1_500;

export interface SaveReconcileResult {
  source: 'none' | 'local' | 'cloud' | 'merged';
  payload: SavePayload | null;
  shouldPushToCloud: boolean;
  reason: string;
}

function getHeroProgressScore(p: SavePayload['player']): number {
  return (
    (p.level ?? 1) * 1_000_000 +
    (p.kills ?? 0) * 1_000 +
    (p.highestRiftTier ?? 0) * 50_000 +
    (p.exp ?? 0) +
    Math.floor((p.gold ?? 0) / 10)
  );
}

function isLocalSlotNewer(
  localSlot: StoredCharacterSlot,
  cloudSlot: StoredCharacterSlot,
): boolean {
  const lTs = localSlot.updatedAt ?? localSlot.payload.savedAt ?? 0;
  const cTs = cloudSlot.updatedAt ?? cloudSlot.payload.savedAt ?? 0;
  if (lTs > cTs + 1000) return true;
  if (cTs > lTs + 1000) return false;
  return getHeroProgressScore(localSlot.payload.player) > getHeroProgressScore(cloudSlot.payload.player);
}

/**
 * Pure local-vs-cloud save reconciliation invoked on login, session bootstrap, and network reconnect.
 * - Isolates accounts via `accountUserId` so Account A's local cache never leaks into Account B.
 * - Preserves newer offline local progress and merges multi-character roster slots across devices.
 */
export function reconcileLocalAndCloudSave(
  localPayload: Partial<SavePayload> | null,
  cloudEnvelope: CloudSaveEnvelope | null,
  userId: string,
): SaveReconcileResult {
  const localValid = Boolean(
    localPayload &&
      localPayload.version === 1 &&
      localPayload.player &&
      typeof localPayload.player === 'object' &&
      (!localPayload.accountUserId || localPayload.accountUserId === userId),
  );
  const local = localValid ? (localPayload as SavePayload) : null;
  const cloud =
    cloudEnvelope?.payload &&
    cloudEnvelope.payload.version === 1 &&
    cloudEnvelope.payload.player
      ? cloudEnvelope.payload
      : null;

  if (!local && !cloud) {
    return { source: 'none', payload: null, shouldPushToCloud: false, reason: 'no_saves' };
  }

  if (local && !cloud) {
    return {
      source: 'local',
      payload: { ...local, accountUserId: userId },
      shouldPushToCloud: true,
      reason: 'local_only_upload',
    };
  }

  if (!local && cloud) {
    return {
      source: 'cloud',
      payload: { ...cloud, accountUserId: userId },
      shouldPushToCloud: false,
      reason: 'cloud_only_download',
    };
  }

  // Both local (same user or adoptable guest) and cloud exist: compare timestamps, progress & per-slot rosters
  const l = local!;
  const c = cloud!;
  const localTs = l.savedAt ?? 0;
  const cloudTs = Math.max(c.savedAt ?? 0, cloudEnvelope?.updatedAt ?? 0);

  const localPrimaryWins =
    localTs > cloudTs + 1000 ||
    (Math.abs(localTs - cloudTs) <= 1000 &&
      getHeroProgressScore(l.player) > getHeroProgressScore(c.player));

  const localRoster: Record<string, StoredCharacterSlot> = { ...(l.roster ?? {}) };
  if (Object.keys(localRoster).length === 0) {
    const sid = l.slotId || 'slot_1';
    const { roster: _r, sharedStash: _s, ...single } = l;
    localRoster[sid] = {
      slotId: sid,
      payload: single,
      powerScore: 0,
      updatedAt: localTs,
    };
  }

  const cloudRoster: Record<string, StoredCharacterSlot> = { ...(c.roster ?? {}) };
  if (Object.keys(cloudRoster).length === 0) {
    const sid = c.slotId || 'slot_1';
    const { roster: _r, sharedStash: _s, ...single } = c;
    cloudRoster[sid] = {
      slotId: sid,
      payload: single,
      powerScore: cloudEnvelope?.summary?.powerScore ?? 0,
      updatedAt: cloudTs,
    };
  }

  const mergedRoster: Record<string, StoredCharacterSlot> = {};
  const allSlotIds = new Set([...Object.keys(localRoster), ...Object.keys(cloudRoster)]);
  let tookFromLocal = false;
  let tookFromCloud = false;

  for (const sid of allSlotIds) {
    const ls = localRoster[sid];
    const cs = cloudRoster[sid];
    if (ls && !cs) {
      mergedRoster[sid] = ls;
      tookFromLocal = true;
    } else if (!ls && cs) {
      mergedRoster[sid] = cs;
      tookFromCloud = true;
    } else if (ls && cs) {
      if (isLocalSlotNewer(ls, cs)) {
        mergedRoster[sid] = ls;
        tookFromLocal = true;
      } else {
        mergedRoster[sid] = cs;
        tookFromCloud = true;
      }
    }
  }

  const winner = localPrimaryWins ? l : c;
  const activeSid = winner.slotId || Object.keys(mergedRoster)[0] || 'slot_1';
  const activeSlot = mergedRoster[activeSid];
  const primarySingle = activeSlot ? activeSlot.payload : winner;

  // Prefer shared stash from whichever side had the newer primary timestamp (or union unique item IDs if merged)
  const primaryStash = localPrimaryWins ? (l.sharedStash ?? []) : (c.sharedStash ?? []);
  const secondaryStash = localPrimaryWins ? (c.sharedStash ?? []) : (l.sharedStash ?? []);
  const mergedStash = [...primaryStash];
  if (tookFromLocal && tookFromCloud) {
    const seenIds = new Set(mergedStash.map((it) => it.id));
    for (const it of secondaryStash) {
      if (!seenIds.has(it.id) && mergedStash.length < SHARED_STASH_CAPACITY) {
        mergedStash.push(it);
        seenIds.add(it.id);
      }
    }
  }

  const reconciled: SavePayload = {
    version: 1,
    savedAt: Math.max(localTs, cloudTs),
    accountUserId: userId,
    slotId: activeSid,
    player: primarySingle.player,
    quests: primarySingle.quests,
    story: primarySingle.story,
    sharedStash: mergedStash,
    roster: mergedRoster,
  };

  if (localPrimaryWins || tookFromLocal) {
    return {
      source: tookFromCloud ? 'merged' : 'local',
      payload: reconciled,
      shouldPushToCloud: true,
      reason: tookFromCloud ? 'merged_local_and_cloud_slots' : 'local_newer_than_cloud',
    };
  }

  return {
    source: 'cloud',
    payload: reconciled,
    shouldPushToCloud: false,
    reason: 'cloud_newer_or_equal',
  };
}

const SANCTUARY_SPAWN_X = 760;
const SANCTUARY_SPAWN_Y = 820;

const memoryStorage = new Map<string, string>();

function getStorageAdapter(): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
} {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
      return ls;
    }
  } catch {
    // Fallback to memory storage when localStorage is inaccessible
  }
  return {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryStorage.set(key, value);
    },
    removeItem: (key: string) => {
      memoryStorage.delete(key);
    },
  };
}

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWaypoints(): WaypointEntity[] {
  const colors: Record<ZoneId, string> = {
    sanctuary: '#f5c85c',
    darkwood: '#58d68d',
    bonegrave: '#8a96ff',
    lavacavern: '#ff6633',
  };
  return ZONE_ORDER.map((zoneId) => {
    const z = ZONES[zoneId];
    return {
      id: zoneId,
      name: z.name,
      x: z.waypoint.x,
      y: z.waypoint.y,
      radius: 30,
      color: colors[zoneId],
    };
  });
}

function createInactiveRift(): RiftState {
  return {
    active: false,
    mode: 'rift',
    wave: 0,
    maxWaves: 0,
    tier: 1,
    progress: 0,
    timeLeft: RIFT_ARENA.timeLimitSec,
    maxTime: RIFT_ARENA.timeLimitSec,
    guardianSpawned: false,
    cleared: false,
    failed: false,
    clearTime: 0,
    rank: null,
    returnPos: { x: SANCTUARY_SPAWN_X, y: SANCTUARY_SPAWN_Y },
  };
}

function createInitialStory(): StoryState {
  return {
    chapterIndex: 0,
    progress: 1, // Chapter 1 is talk_npc, ready to read/claim right away
    completedAll: false,
  };
}

function createDefaultAccountState(): AccountState {
  return {
    status: 'guest',
    username: null,
    userId: null,
    cloudSyncedAt: null,
    cloudSyncing: false,
    cloudDirty: false,
    hasCloudSave: false,
    cloudSaveSummary: null,
    lastAuthError: null,
  };
}

function createInitialQuests(): QuestProgress[] {
  return QUEST_DEFINITIONS.map((def) => ({
    id: def.id,
    progress: 0,
    completed: false,
    claimed: false,
  }));
}

function createFreshPlayer(classId: HeroClassId, heroName?: string): PlayerState {
  const cls = HERO_CLASSES[classId];
  const starterRng = createSeededRng(
    classId === 'warrior' ? 101 : classId === 'mage' ? 202 : 303,
  );
  const starterWeapon = generateEquipment(1, 'magic', 'weapon', starterRng);
  starterWeapon.name =
    classId === 'warrior'
      ? '新兵精钢重剑'
      : classId === 'mage'
        ? '学徒奥术法杖'
        : '幽影唤灵法杖';

  const starterArmor = generateEquipment(1, 'common', 'armor', starterRng);
  starterArmor.name =
    classId === 'warrior'
      ? '铁铸胸甲'
      : classId === 'mage'
        ? '布纹法袍'
        : '冥纹法袍';

  const attrs: Record<PrimaryAttrKey, number> = { ...cls.baseStats };
  const equipment: Partial<Record<EquipSlot, EquipmentItem>> = {
    weapon: starterWeapon,
    armor: starterArmor,
  };
  const stats = computePlayerStats({ classId, level: 1, attrs, equipment });

  const skillCooldowns: Record<string, number> = {};
  for (const skill of cls.skills) {
    skillCooldowns[skill.id] = 0;
  }

  const trimmedName = heroName?.trim();

  return {
    name: trimmedName && trimmedName.length > 0 ? trimmedName : cls.name,
    classId,
    level: 1,
    exp: 0,
    expToNext: expForLevel(1),
    gold: 120,
    hpPotions: 5,
    mpPotions: 5,
    x: SANCTUARY_SPAWN_X,
    y: SANCTUARY_SPAWN_Y,
    vx: 0,
    vy: 0,
    facing: Math.PI * 0.5,
    radius: 20,
    hp: stats.maxHp,
    mp: stats.maxMp,
    attrs,
    unspentAttrPoints: 0,
    talents: {},
    unspentTalentPoints: 1,
    skillTree: {},
    unspentSkillPoints: 2,
    equipment,
    inventory: [],
    gems: { ...DEFAULT_PLAYER_GEMS },
    wingTier: 0,
    wingMaterials: { ...DEFAULT_WING_MATERIALS },
    extractedPowers: [],
    equippedPowers: [],
    skillCooldowns,
    basicAttackCd: 0,
    hitFlash: 0,
    attackAnim: 0,
    whirlwindTimer: 0,
    invulnTimer: 0,
    autoCombat: false,
    stats,
    kills: 0,
    bossKills: 0,
    legendaryDrops: 0,
    unlockedWaypoints: ['sanctuary'],
    activeBuffs: [],
    killStreak: 0,
    killStreakTimer: 0,
    bestKillStreak: 0,
    highestRiftTier: 0,
    unlockedTitles: [],
    activeTitle: null,
    lifeMaterials: createDefaultLifeMaterials(),
    lifeSkills: createDefaultLifeSkills(),
    lifeStats: createDefaultLifeStats(),
    claimedAchievements: [],
    settings: { ...DEFAULT_PLAYER_SETTINGS },
  };
}

export function createDefaultLifeMaterials(): Record<LifeMaterialId, number> {
  return {
    moonleaf: 0,
    emerald_moss: 0,
    ghost_orchid: 0,
    dragon_bloom: 0,
    silver_trout: 0,
    jade_koi: 0,
    abyss_eel: 0,
    crimson_arowana: 0,
  };
}

export function createDefaultLifeSkills(): LifeSkillsState {
  return {
    herbalismLv: 1,
    herbalismXp: 0,
    fishingLv: 1,
    fishingXp: 0,
    alchemyLv: 1,
    alchemyXp: 0,
  };
}

export function createDefaultLifeStats(): LifeStats {
  return {
    herbsGathered: 0,
    fishCaught: 0,
    potionsBrewed: 0,
    maxEnhanceReached: 0,
    rareFishCaught: 0,
  };
}

export function lifeXpForNextLevel(level: number): number {
  return 60 + Math.max(0, level - 1) * 45;
}

export function getAchievementCurrentValue(
  state: WorldState,
  def: AchievementDefinition,
): number {
  const p = state.player;
  const ls = p.lifeStats ?? createDefaultLifeStats();
  switch (def.metric) {
    case 'kills':
      return p.kills;
    case 'boss_kills':
      return p.bossKills;
    case 'best_streak':
      return p.bestKillStreak;
    case 'waypoints':
      return p.unlockedWaypoints.length;
    case 'story_chapter':
      return state.story.completedAll ? STORY_CHAPTERS.length : state.story.chapterIndex + 1;
    case 'rift_tier':
      return p.highestRiftTier;
    case 'gold':
      return p.gold;
    case 'legendaries':
      return p.legendaryDrops;
    case 'max_enhance': {
      let maxEnh = ls.maxEnhanceReached ?? 0;
      for (const slot of EQUIP_SLOTS) {
        const it = p.equipment[slot];
        if (it && it.enhanceLevel > maxEnh) maxEnh = it.enhanceLevel;
      }
      return maxEnh;
    }
    case 'herbs_gathered':
      return ls.herbsGathered;
    case 'fish_caught':
      return ls.fishCaught;
    case 'potions_brewed':
      return ls.potionsBrewed;
    case 'side_quests_claimed': {
      const sideIds = new Set(
        QUEST_DEFINITIONS.filter((q) => q.category === 'side').map((q) => q.id),
      );
      return state.quests.filter((q) => q.claimed && sideIds.has(q.id)).length;
    }
  }
}

export function countClaimableAchievements(state: WorldState): number {
  const claimed = new Set(state.player.claimedAchievements ?? []);
  let n = 0;
  for (const def of ACHIEVEMENT_DEFINITIONS) {
    if (!claimed.has(def.id) && getAchievementCurrentValue(state, def) >= def.target) {
      n += 1;
    }
  }
  return n;
}

let engineUidCounter = 1;
function nextEngineId(prefix: string): string {
  engineUidCounter += 1;
  return `${prefix}_${engineUidCounter}`;
}

export class GameEngine implements GameActions {
  private state: WorldState;
  private muted: boolean;
  private autosaveTimer = 0;
  private autoHpPotionCd = 0;
  private autoMpPotionCd = 0;
  private titleCheckTimer = 0;
  private qaMode = false;
  private accountState: AccountState = createDefaultAccountState();
  private leaderboardCache: LeaderboardEntry[] = [];
  private inspectedHero: LeaderboardInspectProfile | null = null;
  private marketListingsCache: MarketListing[] = [];
  private marketPendingGoldCache = 0;
  private readonly presenceSessionId = `ses_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  private onlineHeroesCache: OnlineHeroPresence[] = [];
  private onlineCountCache = 1;
  private worldChatCache: WorldChatMessage[] = [];
  private worldBossCache: WorldBossState | null = null;
  private myGuildCache: GuildInfo | null = null;
  private guildsCache: GuildInfo[] = [];
  private roster: Record<string, StoredCharacterSlot> = {};
  private sharedStash: EquipmentItem[] = [];
  private activeSlotId: string | null = null;
  private cloudSaveEnvelope: CloudSaveEnvelope | null = null;
  private cloudSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCloudFingerprint: string | null = null;
  private lastCloudSyncAtMs = 0;
  private lastKeepaliveAtMs = 0;
  private cloudSyncInFlightPromise: Promise<boolean> | null = null;
  private lastLocalSavedFingerprint: string | null = null;
  private localUnsavedSinceManualSave = false;
  private overworldSnapshot: {
    enemies: EnemyEntity[];
    loots: GroundLoot[];
    interactables: WorldInteractable[];
    currentZone: ZoneId;
  } | null = null;

  constructor() {
    this.muted = this.loadMuteFlag();
    this.hydrateVaultFromLocalStorage();
    this.state = this.createWorldState('warrior', false);
  }

  private loadMuteFlag(): boolean {
    try {
      return getStorageAdapter().getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private createWorldState(
    classId: HeroClassId,
    started: boolean,
    heroName?: string,
  ): WorldState {
    const obstacles = generateWorldObstacles();
    const camps = createInitialCamps();
    const enemies = populateInitialEnemies(camps, obstacles);
    const player = createFreshPlayer(classId, heroName);
    const currentZone = getZoneAt(player.x, player.y);

    return {
      started,
      time: 0,
      worldWidth: WORLD_WIDTH,
      worldHeight: WORLD_HEIGHT,
      currentZone,
      rift: createInactiveRift(),
      story: createInitialStory(),
      account: { ...this.accountState },
      leaderboard: [...this.leaderboardCache],
      inspectedHero: this.inspectedHero,
      marketListings: [...this.marketListingsCache],
      marketPendingGold: this.marketPendingGoldCache,
      onlineHeroes: [...this.onlineHeroesCache],
      onlineCount: this.onlineCountCache,
      worldChat: [...this.worldChatCache],
      worldBoss: this.worldBossCache,
      myGuild: this.myGuildCache,
      guilds: [...this.guildsCache],
      activeSlotId: this.activeSlotId,
      characterSlots: this.computeCharacterSlotSummaries(),
      sharedStash: [...this.sharedStash],
      player,
      enemies,
      summons: [],
      projectiles: [],
      effects: [],
      decals: [],
      particles: [],
      floatingTexts: [],
      loots: [],
      npcs: INITIAL_NPCS.map((n) => ({ ...n })),
      waypoints: buildWaypoints(),
      obstacles,
      interactables: createInitialInteractables(),
      fishing: null,
      camps,
      quests: createInitialQuests(),
      notices: [],
      activeModal: 'none',
      selectedTargetId: null,
      moveTarget: null,
      screenShake: 0,
      hitstopTimer: 0,
      soundQueue: [],
      respawnBannerTimer: 0,
      zoneBanner: started
        ? {
            title: ZONES[currentZone].name,
            subtitle: ZONES[currentZone].subtitle,
            timer: 3.0,
          }
        : null,
    };
  }

  public getState(): WorldState {
    return this.state;
  }

  public drainSoundQueue(): SoundEvent[] {
    if (this.state.soundQueue.length === 0) return [];
    const copy = [...this.state.soundQueue];
    this.state.soundQueue.length = 0;
    return copy;
  }

  private computeCharacterSlotSummaries(): CharacterSlotSummary[] {
    const slotIds = Array.from({ length: MAX_CHARACTER_SLOTS }, (_, i) => `slot_${i + 1}`);
    const list: CharacterSlotSummary[] = [];
    for (const id of slotIds) {
      const entry = this.roster[id];
      if (!entry?.payload?.player) continue;
      const p = entry.payload.player;
      const rawClass = p.classId as string;
      const cls: HeroClassId =
        rawClass === 'warrior' || rawClass === 'mage' || rawClass === 'summoner'
          ? rawClass
          : 'summoner';
      list.push({
        slotId: id,
        heroName: p.name || HERO_CLASSES[cls].name,
        classId: cls,
        level: Math.max(1, Math.round(p.level || 1)),
        powerScore: Math.max(0, Math.round(entry.powerScore || 0)),
        highestRiftTier: Math.max(0, Math.round(p.highestRiftTier || 0)),
        zone: getZoneAt(p.x ?? SANCTUARY_SPAWN_X, p.y ?? SANCTUARY_SPAWN_Y),
        updatedAt: entry.updatedAt || entry.payload.savedAt || Date.now(),
      });
    }
    return list;
  }

  private findFirstFreeSlotId(): string {
    for (let i = 1; i <= MAX_CHARACTER_SLOTS; i++) {
      const id = `slot_${i}`;
      if (!this.roster[id]) return id;
    }
    return 'slot_1';
  }

  private hydrateVaultFromPayload(parsed: Partial<SavePayload> | null): void {
    if (!parsed || parsed.version !== 1) return;
    if (Array.isArray(parsed.sharedStash)) {
      this.sharedStash = parsed.sharedStash.slice(0, SHARED_STASH_CAPACITY);
    }
    if (parsed.roster && typeof parsed.roster === 'object' && Object.keys(parsed.roster).length > 0) {
      const nextRoster: Record<string, StoredCharacterSlot> = {};
      for (const [k, v] of Object.entries(parsed.roster)) {
        if (v?.payload?.player) {
          nextRoster[k] = {
            slotId: k,
            payload: v.payload,
            powerScore: typeof v.powerScore === 'number' ? v.powerScore : 0,
            updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : (v.payload.savedAt ?? Date.now()),
          };
        }
      }
      this.roster = nextRoster;
      const preferred = parsed.slotId && this.roster[parsed.slotId] ? parsed.slotId : Object.keys(this.roster)[0] ?? null;
      this.activeSlotId = preferred;
      return;
    }
    // Backwards-compatible migration from V1/V2 single-hero save payload into slot_1
    if (parsed.player) {
      const p = parsed.player;
      const rawClass = p.classId as string;
      const cls: HeroClassId = rawClass === 'ranger' ? 'summoner' : (rawClass as HeroClassId);
      const safeCls: HeroClassId = cls in HERO_CLASSES ? cls : 'warrior';
      const stats = computePlayerStats({
        classId: safeCls,
        level: p.level ?? 1,
        attrs: p.attrs ?? HERO_CLASSES[safeCls].baseStats,
        equipment: p.equipment ?? {},
        activeBuffs: p.activeBuffs ?? [],
        talents: p.talents ?? {},
        skillTree: p.skillTree ?? {},
        activeTitle: p.activeTitle ?? null,
      });
      const slotId = parsed.slotId || 'slot_1';
      this.roster = {
        [slotId]: {
          slotId,
          payload: {
            version: 1,
            savedAt: parsed.savedAt ?? Date.now(),
            slotId,
            player: p,
            quests: Array.isArray(parsed.quests) ? parsed.quests : createInitialQuests(),
            story: parsed.story,
          },
          powerScore: stats.powerScore,
          updatedAt: parsed.savedAt ?? Date.now(),
        },
      };
      this.activeSlotId = slotId;
    }
  }

  private hydrateVaultFromLocalStorage(): void {
    try {
      const raw = getStorageAdapter().getItem(SAVE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SavePayload>;
      this.hydrateVaultFromPayload(parsed);
    } catch {
      // ignore corrupted storage
    }
  }

  private syncAccountIntoState(): void {
    this.state.account = { ...this.accountState };
    this.state.leaderboard = [...this.leaderboardCache];
    this.state.inspectedHero = this.inspectedHero;
    this.state.marketListings = [...this.marketListingsCache];
    this.state.marketPendingGold = this.marketPendingGoldCache;
    this.state.onlineHeroes = [...this.onlineHeroesCache];
    this.state.onlineCount = this.onlineCountCache;
    this.state.worldChat = [...this.worldChatCache];
    this.state.worldBoss = this.worldBossCache;
    this.state.myGuild = this.myGuildCache;
    this.state.guilds = [...this.guildsCache];
    this.state.activeSlotId = this.activeSlotId;
    this.state.characterSlots = this.computeCharacterSlotSummaries();
    this.state.sharedStash = [...this.sharedStash];
  }

  private buildSavePayload(): SavePayload {
    const slotId = this.activeSlotId || this.findFirstFreeSlotId();
    this.activeSlotId = slotId;
    const now = Date.now();
    const {
      stats: _stats,
      hitFlash: _hitFlash,
      attackAnim: _attackAnim,
      whirlwindTimer: _whirlwindTimer,
      invulnTimer: _invulnTimer,
      vx: _vx,
      vy: _vy,
      ...persistedPlayer
    } = this.state.player;

    const singleHeroPayload: Omit<SavePayload, 'roster' | 'sharedStash'> = {
      version: 1,
      savedAt: now,
      accountUserId: this.accountState.status === 'authenticated' ? this.accountState.userId : null,
      slotId,
      player: persistedPlayer,
      quests: this.state.quests,
      story: this.state.story,
    };

    this.roster[slotId] = {
      slotId,
      payload: singleHeroPayload,
      powerScore: this.state.player.stats.powerScore,
      updatedAt: now,
    };

    return {
      ...singleHeroPayload,
      sharedStash: [...this.sharedStash],
      roster: { ...this.roster },
    };
  }

  /**
   * Produces a stable fingerprint of meaningful gameplay progress, stripping
   * volatile timestamps (`savedAt`, `roster[*].updatedAt`) and per-frame
   * transient fields (`facing`, `hp`, `mp`, cooldowns, timers) so idling,
   * mouse movement, or HP/MP regen never triggers redundant cloud DB writes.
   */
  private normalizePlayerForFingerprint(rp: SavePayload['player']): Record<string, unknown> {
    const {
      facing: _facing,
      hp: _hp,
      mp: _mp,
      skillCooldowns: _skillCooldowns,
      basicAttackCd: _basicAttackCd,
      killStreakTimer: _killStreakTimer,
      activeBuffs: _activeBuffs,
      guildLevel: _guildLevel,
      guildTag: _guildTag,
      ...stablePlayer
    } = rp;
    return {
      ...stablePlayer,
      x: Math.round(rp.x / 64),
      y: Math.round(rp.y / 64),
    };
  }

  private computeSaveFingerprint(payload: SavePayload): string {
    const normalizedRoster: Record<string, unknown> = {};
    for (const [sid, slot] of Object.entries(payload.roster ?? {})) {
      const { savedAt: _sAt, player: rp, ...restSlotPayload } = slot.payload;
      normalizedRoster[sid] = {
        slotId: slot.slotId,
        powerScore: slot.powerScore,
        ...restSlotPayload,
        player: this.normalizePlayerForFingerprint(rp),
      };
    }

    return JSON.stringify({
      version: payload.version,
      slotId: payload.slotId,
      player: this.normalizePlayerForFingerprint(payload.player),
      quests: payload.quests,
      story: payload.story,
      sharedStash: payload.sharedStash ?? [],
      roster: normalizedRoster,
    });
  }

  public hasUnsavedCloudChanges(): boolean {
    if (this.qaMode || !this.state.started || this.accountState.status !== 'authenticated') {
      return false;
    }
    if (this.accountState.cloudSyncing) {
      return true;
    }
    const fp = this.computeSaveFingerprint(this.buildSavePayload());
    return this.lastCloudFingerprint === null || fp !== this.lastCloudFingerprint;
  }

  /**
   * Returns true when closing or refreshing the browser tab should trigger a
   * native save-retention confirmation dialog so progress isn't lost mid-session.
   */
  public shouldPromptBeforeUnload(): boolean {
    if (this.qaMode || !this.state.started) {
      return false;
    }
    if (this.accountState.status === 'authenticated') {
      return this.hasUnsavedCloudChanges();
    }
    return this.localUnsavedSinceManualSave;
  }

  private applyCloudSaveEnvelope(envelope: CloudSaveEnvelope | null): void {
    this.cloudSaveEnvelope = envelope;
    this.accountState.hasCloudSave = Boolean(envelope);
    this.accountState.cloudSaveSummary = envelope?.summary ? { ...envelope.summary } : null;
    this.accountState.cloudSyncedAt = envelope?.updatedAt ?? null;
    this.accountState.cloudDirty = false;
    if (envelope?.payload) {
      this.roster = {};
      this.sharedStash = [];
      this.activeSlotId = null;
      this.hydrateVaultFromPayload(envelope.payload);
      this.lastCloudFingerprint = this.computeSaveFingerprint(envelope.payload);
      this.lastCloudSyncAtMs = Date.now();
      this.localUnsavedSinceManualSave = false;
      try {
        getStorageAdapter().setItem(SAVE_STORAGE_KEY, JSON.stringify(envelope.payload));
      } catch {
        // Ignore storage errors
      }
    } else {
      this.lastCloudFingerprint = null;
    }
    this.syncAccountIntoState();
  }

  private scheduleCloudSync(immediate = false, isDirty = true): void {
    if (this.qaMode || !this.state.started || this.accountState.status !== 'authenticated') {
      return;
    }
    if (!isDirty) {
      return;
    }

    const elapsed = Date.now() - this.lastCloudSyncAtMs;
    const delayMs = immediate
      ? CLOUD_CRITICAL_DEBOUNCE_MS
      : Math.max(CLOUD_CRITICAL_DEBOUNCE_MS, CLOUD_SYNC_INTERVAL_MS - elapsed);

    if (this.cloudSyncTimer) {
      if (!immediate) {
        // Keep existing periodic timer running rather than resetting on every 3s local autosave
        return;
      }
      clearTimeout(this.cloudSyncTimer);
    }

    this.cloudSyncTimer = setTimeout(() => {
      this.cloudSyncTimer = null;
      void this.syncCloudSaveNow(false);
    }, delayMs);
  }

  public flushCloudSaveKeepalive(): boolean {
    if (this.qaMode || !this.state.started || this.accountState.status !== 'authenticated') {
      return false;
    }
    const payload = this.buildSavePayload();
    const fp = this.computeSaveFingerprint(payload);
    if (this.lastCloudFingerprint !== null && fp === this.lastCloudFingerprint) {
      return false;
    }
    const now = Date.now();
    if (now - this.lastKeepaliveAtMs < KEEPALIVE_COOLDOWN_MS) {
      return false;
    }
    this.lastKeepaliveAtMs = now;
    if (this.cloudSyncTimer) {
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    void apiPushSave(payload, this.state.player.stats.powerScore, true);
    return true;
  }

  private readLocalCachedSave(): Partial<SavePayload> | null {
    try {
      const raw = getStorageAdapter().getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as Partial<SavePayload>;
    } catch {
      return null;
    }
  }

  private async reconcileAndApplyOnAuth(
    cloudEnvelope: CloudSaveEnvelope | null,
    userId: string,
    notifyUser: boolean,
  ): Promise<SaveReconcileResult> {
    const localCached = this.readLocalCachedSave();
    const res = reconcileLocalAndCloudSave(localCached, cloudEnvelope, userId);

    if (!res.payload) {
      this.applyCloudSaveEnvelope(null);
      return res;
    }

    const powerScore = computePlayerStats(res.payload.player).powerScore;
    const syntheticSummary: CloudSaveSummary = {
      heroName: res.payload.player.name,
      classId: res.payload.player.classId,
      level: res.payload.player.level,
      powerScore,
      highestRiftTier: res.payload.player.highestRiftTier ?? 0,
      kills: res.payload.player.kills ?? 0,
      updatedAt: res.payload.savedAt ?? Date.now(),
    };

    const envelopeToApply: CloudSaveEnvelope = {
      payload: res.payload,
      summary: res.source === 'cloud' && cloudEnvelope?.summary ? cloudEnvelope.summary : syntheticSummary,
      updatedAt: res.source === 'cloud' && cloudEnvelope?.updatedAt ? cloudEnvelope.updatedAt : syntheticSummary.updatedAt,
    };

    this.applyCloudSaveEnvelope(envelopeToApply);

    if (res.shouldPushToCloud) {
      this.accountState.cloudDirty = true;
      this.syncAccountIntoState();
      const pushRes = await apiPushSave(res.payload, powerScore, false);
      if (pushRes.ok) {
        this.lastCloudFingerprint = this.computeSaveFingerprint(res.payload);
        this.lastCloudSyncAtMs = Date.now();
        this.accountState.cloudDirty = false;
        this.accountState.hasCloudSave = true;
        this.accountState.cloudSyncedAt = pushRes.updatedAt ?? Date.now();
        if (pushRes.summary) {
          this.accountState.cloudSaveSummary = { ...pushRes.summary };
        }
        this.syncAccountIntoState();
        if (notifyUser && this.state.started) {
          pushNotice(
            this.state,
            res.source === 'merged'
              ? '已自动比对本地与云端存档并合并多角色最新进度！'
              : '检测到本地离线进度更新，已自动同步至云端！',
            'gold',
          );
        }
      }
    } else if (notifyUser && this.state.started && res.source === 'cloud') {
      pushNotice(this.state, '云端存档已是最新进度，已同步至本地缓存。', 'info');
    }

    return res;
  }

  public async reconcileOnReconnect(): Promise<void> {
    if (this.qaMode) return;
    await this.bootstrapAccountSession();
  }

  public async bootstrapAccountSession(): Promise<void> {
    const res = await apiFetchMe();
    if (!res.reachable) {
      this.accountState = {
        ...createDefaultAccountState(),
        status: 'offline',
      };
      this.syncAccountIntoState();
      return;
    }
    if (res.authenticated && res.user) {
      this.accountState = {
        status: 'authenticated',
        username: res.user.username,
        userId: res.user.id,
        cloudSyncedAt: res.save?.updatedAt ?? null,
        cloudSyncing: false,
        cloudDirty: false,
        hasCloudSave: Boolean(res.save),
        cloudSaveSummary: res.save?.summary ?? null,
        lastAuthError: null,
      };
      await this.reconcileAndApplyOnAuth(res.save ?? null, res.user.id, false);
    } else {
      this.accountState = createDefaultAccountState();
      this.syncAccountIntoState();
    }
    void this.refreshLeaderboard();
    void this.refreshGuilds();
  }

  public async registerAccount(
    username: string,
    password: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await apiRegister(username, password);
    if (!res.ok || !res.user) {
      this.accountState.lastAuthError = res.error ?? '注册失败';
      this.syncAccountIntoState();
      return { ok: false, error: this.accountState.lastAuthError };
    }
    this.accountState = {
      status: 'authenticated',
      username: res.user.username,
      userId: res.user.id,
      cloudSyncedAt: null,
      cloudSyncing: false,
      cloudDirty: false,
      hasCloudSave: false,
      cloudSaveSummary: null,
      lastAuthError: null,
    };
    if (this.state.started && !this.qaMode) {
      // Persist current active guest progress before reconciling so it uploads cleanly to the new account
      this.saveGame();
    }
    await this.reconcileAndApplyOnAuth(res.save ?? null, res.user.id, true);
    void this.refreshLeaderboard();
    void this.refreshGuilds();
    return { ok: true };
  }

  public async loginAccount(
    username: string,
    password: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await apiLogin(username, password);
    if (!res.ok || !res.user) {
      this.accountState.lastAuthError = res.error ?? '登录失败';
      this.syncAccountIntoState();
      return { ok: false, error: this.accountState.lastAuthError };
    }
    this.accountState = {
      status: 'authenticated',
      username: res.user.username,
      userId: res.user.id,
      cloudSyncedAt: res.save?.updatedAt ?? null,
      cloudSyncing: false,
      cloudDirty: false,
      hasCloudSave: Boolean(res.save),
      cloudSaveSummary: res.save?.summary ?? null,
      lastAuthError: null,
    };
    await this.reconcileAndApplyOnAuth(res.save ?? null, res.user.id, true);
    void this.refreshLeaderboard();
    void this.refreshGuilds();
    return { ok: true };
  }

  public async logoutAccount(): Promise<void> {
    if (this.state.started && !this.qaMode && this.accountState.status === 'authenticated') {
      await this.syncCloudSaveNow(false);
    }
    if (this.cloudSyncTimer) {
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    await apiLogout();
    this.cloudSaveEnvelope = null;
    this.lastCloudFingerprint = null;
    this.lastCloudSyncAtMs = 0;
    this.localUnsavedSinceManualSave = false;
    this.roster = {};
    this.sharedStash = [];
    this.activeSlotId = null;
    try {
      getStorageAdapter().removeItem(SAVE_STORAGE_KEY);
    } catch {
      // ignore
    }
    this.accountState = createDefaultAccountState();
    this.myGuildCache = null;
    this.applyGuildBuffToPlayer();
    this.syncAccountIntoState();
  }

  public async syncCloudSaveNow(notify = true, force = false): Promise<boolean> {
    if (this.qaMode || !this.state.started) {
      return false;
    }
    // Guest / Offline mode: perform immediate local save and clear close-retention flag
    if (this.accountState.status !== 'authenticated') {
      this.saveGame({ markManualSaved: true });
      if (notify) {
        pushNotice(this.state, '本地存档已安全保存！现在可以放心关闭页面。', 'gold');
      }
      return true;
    }
    if (this.cloudSyncTimer) {
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    if (this.cloudSyncInFlightPromise) {
      await this.cloudSyncInFlightPromise;
    }
    const payload = this.buildSavePayload();
    const fp = this.computeSaveFingerprint(payload);
    if (!force && this.lastCloudFingerprint !== null && fp === this.lastCloudFingerprint) {
      this.accountState.cloudDirty = false;
      this.localUnsavedSinceManualSave = false;
      this.syncAccountIntoState();
      if (notify) {
        pushNotice(this.state, '云端存档已是最新状态，现在可以放心关闭页面。', 'info');
      }
      return true;
    }

    this.accountState.cloudSyncing = true;
    this.syncAccountIntoState();

    const runSync = async (): Promise<boolean> => {
      const res = await apiPushSave(payload, this.state.player.stats.powerScore, false);
      this.accountState.cloudSyncing = false;
      if (res.ok) {
        this.lastCloudFingerprint = fp;
        this.lastCloudSyncAtMs = Date.now();
        this.accountState.cloudDirty = false;
        this.localUnsavedSinceManualSave = false;
        this.cloudSaveEnvelope = {
          payload,
          summary: res.summary ?? {
            heroName: this.state.player.name,
            classId: this.state.player.classId,
            level: this.state.player.level,
            powerScore: this.state.player.stats.powerScore,
            highestRiftTier: this.state.player.highestRiftTier,
            kills: this.state.player.kills,
            updatedAt: res.updatedAt ?? Date.now(),
          },
          updatedAt: res.updatedAt ?? Date.now(),
        };
        this.accountState.cloudSyncedAt = this.cloudSaveEnvelope.updatedAt;
        this.accountState.hasCloudSave = true;
        this.accountState.cloudSaveSummary = { ...this.cloudSaveEnvelope.summary };
        this.syncAccountIntoState();
        if (notify) {
          pushNotice(this.state, '云端存档同步成功！数据已安全保存，可放心关闭页面。', 'gold');
        }
        return true;
      }
      this.accountState.cloudDirty = true;
      this.syncAccountIntoState();
      if (notify) {
        pushNotice(this.state, '云端同步失败，已保留本地存档，请检查后端服务状态。', 'danger');
      }
      return false;
    };

    const p = runSync();
    this.cloudSyncInFlightPromise = p;
    try {
      return await p;
    } finally {
      if (this.cloudSyncInFlightPromise === p) {
        this.cloudSyncInFlightPromise = null;
      }
    }
  }

  public async refreshLeaderboard(): Promise<LeaderboardEntry[]> {
    const entries = await apiFetchLeaderboard();
    this.leaderboardCache = entries;
    this.syncAccountIntoState();
    return entries;
  }

  public async inspectLeaderboardHero(username: string): Promise<LeaderboardInspectProfile | null> {
    const profile = await apiInspectLeaderboardHero(username);
    this.inspectedHero = profile;
    this.syncAccountIntoState();
    return profile;
  }

  public clearInspectedHero(): void {
    this.inspectedHero = null;
    this.syncAccountIntoState();
  }

  public async refreshMarket(): Promise<void> {
    const res = await apiFetchMarket();
    this.marketListingsCache = res.listings;
    this.marketPendingGoldCache = res.pendingGold;
    this.syncAccountIntoState();
  }

  public async listItemOnMarket(
    itemId: string,
    price: number,
  ): Promise<{ ok: boolean; message: string }> {
    if (this.accountState.status !== 'authenticated') {
      return { ok: false, message: '请先登录圣域通行证后再使用全服拍卖行！' };
    }
    const player = this.state.player;
    const idx = player.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) {
      return { ok: false, message: '未在随身背包中找到该装备。' };
    }
    const item = player.inventory[idx];
    if (item.locked) {
      return { ok: false, message: '该装备已锁定，请先解锁后再上架寄售。' };
    }
    const res = await apiCreateMarketListing(item, price, player.name);
    if (!res.ok || !res.listing) {
      return { ok: false, message: res.error ?? '上架失败，请稍后重试。' };
    }
    player.inventory.splice(idx, 1);
    pushSound(this.state, 'loot_coin');
    pushNotice(
      this.state,
      `已将「${item.name}」以 ${res.listing.price.toLocaleString()} 金币上架至全服拍卖行！`,
      'gold',
    );
    this.saveGame();
    await this.syncCloudSaveNow(false);
    await this.refreshMarket();
    return { ok: true, message: `「${item.name}」已成功上架寄售（一口价 ${res.listing.price.toLocaleString()} 金）！` };
  }

  public async buyMarketListing(listingId: string): Promise<{ ok: boolean; message: string }> {
    if (this.accountState.status !== 'authenticated') {
      return { ok: false, message: '请先登录圣域通行证后再购买拍卖行装备！' };
    }
    const player = this.state.player;
    const target = this.marketListingsCache.find((l) => l.id === listingId);
    if (!target) {
      await this.refreshMarket();
      return { ok: false, message: '该商品信息已变更，已自动刷新拍卖行。' };
    }
    if (player.inventory.length >= INVENTORY_CAPACITY) {
      return { ok: false, message: '随身背包已满，请先腾出空格再购买！' };
    }
    if (player.gold < target.price) {
      return { ok: false, message: `金币不足！购买该装备需要 ${target.price.toLocaleString()} 金币。` };
    }
    const res = await apiBuyMarketListing(listingId);
    if (!res.ok || !res.listing) {
      await this.refreshMarket();
      return { ok: false, message: res.error ?? '购买失败，可能已被其他勇者拍走。' };
    }
    player.gold -= res.listing.price;
    player.inventory.push(res.listing.item);
    pushSound(this.state, res.listing.item.rarity === 'legendary' ? 'loot_legendary' : 'loot_rare');
    pushNotice(
      this.state,
      `成交！花费 ${res.listing.price.toLocaleString()} 金币购得「${res.listing.item.name}」并已放入背包！`,
      'legendary',
    );
    this.saveGame();
    await this.syncCloudSaveNow(false);
    await this.refreshMarket();
    return { ok: true, message: `成功购入「${res.listing.item.name}」，已放入随身背包！` };
  }

  public async cancelMarketListing(listingId: string): Promise<{ ok: boolean; message: string }> {
    const player = this.state.player;
    if (player.inventory.length >= INVENTORY_CAPACITY) {
      return { ok: false, message: '随身背包已满，请先留出 1 个空格再下架取回！' };
    }
    const res = await apiCancelMarketListing(listingId);
    if (!res.ok || !res.listing) {
      await this.refreshMarket();
      return { ok: false, message: res.error ?? '下架失败，该装备可能已售出。' };
    }
    player.inventory.push(res.listing.item);
    pushSound(this.state, 'loot_coin');
    this.saveGame();
    await this.syncCloudSaveNow(false);
    await this.refreshMarket();
    return { ok: true, message: `已下架「${res.listing.item.name}」并退回至随身背包。` };
  }

  public async claimMarketGold(): Promise<{ ok: boolean; amount: number; message: string }> {
    const res = await apiClaimMarketGold();
    if (!res.ok || res.amount <= 0) {
      await this.refreshMarket();
      return { ok: false, amount: 0, message: res.error ?? '当前暂无可领取的拍卖收益。' };
    }
    this.state.player.gold += res.amount;
    this.marketPendingGoldCache = 0;
    this.syncAccountIntoState();
    pushSound(this.state, 'loot_coin');
    pushNotice(this.state, `成功领取全服拍卖行售出收益 +${res.amount.toLocaleString()} 金币！`, 'gold');
    this.saveGame();
    await this.syncCloudSaveNow(false);
    await this.refreshMarket();
    return { ok: true, amount: res.amount, message: `成功领取拍卖收益 +${res.amount.toLocaleString()} 金币！` };
  }

  public async pollWorldPresence(): Promise<void> {
    if (!this.state.started || this.qaMode) return;
    const p = this.state.player;
    const res = await apiWorldHeartbeat({
      sessionId: this.presenceSessionId,
      heroName: p.name,
      classId: p.classId,
      level: p.level,
      wingTier: p.wingTier,
      activeTitle: p.activeTitle,
      zone: this.state.currentZone,
      x: p.x,
      y: p.y,
      facing: p.facing,
    });
    if (!res.ok) return;
    this.onlineCountCache = Math.max(1, res.onlineCount);
    this.onlineHeroesCache = res.players.filter((h) => h.sessionId !== this.presenceSessionId);
    this.worldChatCache = res.messages;
    this.syncAccountIntoState();
  }

  public async sendWorldChat(rawText: string): Promise<boolean> {
    const text = rawText.trim().slice(0, 120);
    if (!text) return false;
    const p = this.state.player;
    const res = await apiSendWorldChat({
      kind: 'chat',
      senderName: p.name,
      classId: p.classId,
      text,
    });
    if (res.ok && res.messages) {
      this.worldChatCache = res.messages;
      this.syncAccountIntoState();
      return true;
    }
    return false;
  }

  public async refreshWorldBoss(): Promise<void> {
    const actorId = this.accountState.userId ?? this.presenceSessionId;
    const boss = await apiFetchWorldBoss(actorId);
    if (boss) {
      this.worldBossCache = boss;
      this.syncAccountIntoState();
    }
  }

  public async attackWorldBoss(): Promise<{
    ok: boolean;
    damage?: number;
    crit?: boolean;
    killingBlow?: boolean;
    message: string;
  }> {
    const player = this.state.player;
    const actorId = this.accountState.userId ?? this.presenceSessionId;
    const res = await apiAttackWorldBoss({
      actorId,
      heroName: player.name,
      classId: player.classId,
      powerScore: player.stats.powerScore,
    });
    if (res.boss) {
      this.worldBossCache = res.boss;
      this.syncAccountIntoState();
    }
    if (!res.ok) {
      return { ok: false, message: res.error ?? '讨伐攻击未能命中。' };
    }
    pushSound(this.state, res.crit ? 'crit' : 'hit');
    if (res.killingBlow) {
      pushSound(this.state, 'level_up');
      pushNotice(
        this.state,
        `致命一击！你造成 ${(res.damage ?? 0).toLocaleString()} 伤害斩杀了全服世界首领！快领取讨伐宝箱！`,
        'legendary',
      );
      return {
        ok: true,
        damage: res.damage,
        crit: res.crit,
        killingBlow: true,
        message: `致命一击 ${(res.damage ?? 0).toLocaleString()}！全服世界首领已被讨伐，快领取排名宝箱！`,
      };
    }
    return {
      ok: true,
      damage: res.damage,
      crit: res.crit,
      killingBlow: false,
      message: `${res.crit ? '暴击连招！' : '技能命中！'}对世界首领造成 ${(res.damage ?? 0).toLocaleString()} 点伤害！`,
    };
  }

  public async claimWorldBossReward(): Promise<{ ok: boolean; message: string }> {
    const player = this.state.player;
    const actorId = this.accountState.userId ?? this.presenceSessionId;
    const res = await apiClaimWorldBossReward(actorId);
    if (res.boss) {
      this.worldBossCache = res.boss;
      this.syncAccountIntoState();
    }
    if (!res.ok || !res.reward) {
      return { ok: false, message: res.error ?? '领取全服首领宝箱失败。' };
    }
    const rw = res.reward;
    player.gold += rw.gold;
    player.wingMaterials.feathers += rw.feathers;
    player.wingMaterials.mayaGems += rw.mayaGems;
    player.gems[rw.gemKind] = (player.gems[rw.gemKind] ?? 0) + 1;
    const gear = generateEquipment(Math.max(8, player.level + 2), rw.rarity);
    if (player.inventory.length < INVENTORY_CAPACITY) {
      player.inventory.push(gear);
    } else {
      this.sharedStash.push(gear);
    }
    if (gear.rarity === 'legendary') {
      player.legendaryDrops += 1;
    }
    pushSound(this.state, 'loot_legendary');
    const gDef = GEM_DEFINITIONS[rw.gemKind];
    const msg = `领取全服第 ${rw.rank} 名魔龙宝箱：+${rw.gold}金、+${rw.feathers}洛克之羽、+${rw.mayaGems}玛雅宝石、${gDef.name} 与「${gear.name}」！`;
    pushNotice(this.state, msg, 'legendary');
    this.saveGame();
    if (this.accountState.status === 'authenticated') {
      void this.syncCloudSaveNow(false);
    }
    return { ok: true, message: msg };
  }

  private applyGuildBuffToPlayer(): void {
    const g = this.myGuildCache;
    const nextLv = g ? g.level : 0;
    const nextTag = g ? g.tag : null;
    if (this.state.player.guildLevel !== nextLv || this.state.player.guildTag !== nextTag) {
      this.state.player.guildLevel = nextLv;
      this.state.player.guildTag = nextTag;
      this.recomputePlayerStats(true);
    }
  }

  public async refreshGuilds(): Promise<void> {
    const res = await apiFetchGuilds();
    if (!res.ok) return;
    this.myGuildCache = res.myGuild;
    this.guildsCache = res.guilds;
    this.applyGuildBuffToPlayer();
    this.syncAccountIntoState();
  }

  public async createGuild(
    name: string,
    tag: string,
    notice: string,
  ): Promise<{ ok: boolean; message: string }> {
    const CREATE_COST = 1000;
    if (this.accountState.status !== 'authenticated') {
      return { ok: false, message: '请先登录云端账号（圣域通行证）后再创立行会。' };
    }
    if (this.state.player.gold < CREATE_COST) {
      return { ok: false, message: `创立圣域行会需要 ${CREATE_COST.toLocaleString()} 金币，当前金币不足。` };
    }
    const p = this.state.player;
    const res = await apiCreateGuild({
      name,
      tag,
      notice,
      heroName: p.name,
      classId: p.classId,
      level: p.level,
    });
    if (!res.ok || !res.guild) {
      return { ok: false, message: res.error ?? '创立行会失败。' };
    }
    p.gold -= CREATE_COST;
    this.myGuildCache = res.myGuild ?? res.guild;
    if (res.guilds) this.guildsCache = res.guilds;
    this.applyGuildBuffToPlayer();
    this.syncAccountIntoState();
    pushSound(this.state, 'level_up');
    const msg = `成功创立圣域行会「[${res.guild.tag}] ${res.guild.name}」，已激活全员战旗属性加成！`;
    pushNotice(this.state, msg, 'legendary');
    this.saveGame();
    void this.syncCloudSaveNow(false);
    return { ok: true, message: msg };
  }

  public async joinGuild(guildId: string): Promise<{ ok: boolean; message: string }> {
    if (this.accountState.status !== 'authenticated') {
      return { ok: false, message: '请先登录云端账号后再加入行会。' };
    }
    const p = this.state.player;
    const res = await apiJoinGuild({
      guildId,
      heroName: p.name,
      classId: p.classId,
      level: p.level,
    });
    if (!res.ok || !res.guild) {
      return { ok: false, message: res.error ?? '加入行会失败。' };
    }
    this.myGuildCache = res.myGuild ?? res.guild;
    if (res.guilds) this.guildsCache = res.guilds;
    this.applyGuildBuffToPlayer();
    this.syncAccountIntoState();
    pushSound(this.state, 'level_up');
    const msg = `成功加入圣域行会「[${res.guild.tag}] ${res.guild.name}」(Lv.${res.guild.level})，攻击与生命 +${res.guild.level * 2}%！`;
    pushNotice(this.state, msg, 'gold');
    this.saveGame();
    void this.syncCloudSaveNow(false);
    return { ok: true, message: msg };
  }

  public async leaveGuild(): Promise<{ ok: boolean; message: string }> {
    if (this.accountState.status !== 'authenticated') {
      return { ok: false, message: '请先登录云端账号。' };
    }
    const res = await apiLeaveGuild();
    if (!res.ok) {
      return { ok: false, message: res.error ?? '退出行会失败。' };
    }
    this.myGuildCache = res.myGuild ?? null;
    if (res.guilds) this.guildsCache = res.guilds;
    this.applyGuildBuffToPlayer();
    this.syncAccountIntoState();
    const msg = res.disbanded
      ? `已退出并解散圣域行会「${res.guildName ?? ''}」。`
      : `已退出圣域行会「${res.guildName ?? ''}」。`;
    pushNotice(this.state, msg, 'info');
    this.saveGame();
    void this.syncCloudSaveNow(false);
    return { ok: true, message: msg };
  }

  public async donateGuild(): Promise<{ ok: boolean; leveledUp?: boolean; message: string }> {
    const DONATE_COST = 500;
    if (this.accountState.status !== 'authenticated') {
      return { ok: false, message: '请先登录云端账号后再捐献。' };
    }
    if (this.state.player.gold < DONATE_COST) {
      return { ok: false, message: `行会捐献需要 ${DONATE_COST} 金币，当前金币不足。` };
    }
    const p = this.state.player;
    const res = await apiDonateGuild({
      heroName: p.name,
      classId: p.classId,
      level: p.level,
    });
    if (!res.ok || !res.guild) {
      return { ok: false, message: res.error ?? '行会捐献失败。' };
    }
    p.gold -= DONATE_COST;
    this.myGuildCache = res.myGuild ?? res.guild;
    if (res.guilds) this.guildsCache = res.guilds;
    this.applyGuildBuffToPlayer();
    this.syncAccountIntoState();
    pushSound(this.state, res.leveledUp ? 'level_up' : 'loot_coin');
    const msg = res.leveledUp
      ? `捐献成功！行会「${res.guild.name}」晋升至 Lv.${res.guild.level}，全员攻击与生命提升至 +${res.guild.level * 2}%！`
      : `捐献 500 金币成功！行会经验 +100，你的战盟贡献 +100！`;
    pushNotice(this.state, msg, res.leveledUp ? 'legendary' : 'gold');
    this.saveGame();
    void this.syncCloudSaveNow(false);
    return { ok: true, leveledUp: res.leveledUp, message: msg };
  }

  private broadcastWorldEvent(text: string): void {
    if (this.qaMode || this.accountState.status === 'offline') return;
    void apiSendWorldChat({
      kind: 'broadcast',
      senderName: '全服通告',
      text,
    }).then((res) => {
      if (res.ok && res.messages) {
        this.worldChatCache = res.messages;
        this.syncAccountIntoState();
      }
    });
  }

  public saveGame(options?: { immediateCloud?: boolean; markManualSaved?: boolean }): void {
    if (!this.state.started || this.qaMode) return;
    try {
      const payload = this.buildSavePayload();
      const fp = this.computeSaveFingerprint(payload);
      getStorageAdapter().setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));

      const isCloudDirty = this.lastCloudFingerprint === null || fp !== this.lastCloudFingerprint;
      if (this.accountState.status === 'authenticated') {
        this.accountState.cloudDirty = isCloudDirty;
      } else {
        this.accountState.cloudDirty = false;
      }

      if (options?.markManualSaved) {
        this.lastLocalSavedFingerprint = fp;
        this.localUnsavedSinceManualSave = false;
      } else if (this.lastLocalSavedFingerprint === null) {
        this.lastLocalSavedFingerprint = fp;
      } else if (fp !== this.lastLocalSavedFingerprint) {
        this.localUnsavedSinceManualSave = true;
      }

      this.syncAccountIntoState();
      this.scheduleCloudSync(Boolean(options?.immediateCloud), isCloudDirty);
    } catch {
      // Ignore storage quota or serialization errors safely
    }
  }

  public hasSavedGame(): boolean {
    if (Object.keys(this.roster).length > 0) {
      return true;
    }
    if (this.accountState.status === 'authenticated' && this.cloudSaveEnvelope?.payload) {
      return true;
    }
    try {
      const raw = getStorageAdapter().getItem(SAVE_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<SavePayload>;
      return parsed.version === 1 && Boolean(parsed.player?.classId);
    } catch {
      return false;
    }
  }

  public createCharacterInSlot(slotId: string, classId: HeroClassId, heroName?: string): void {
    this.qaMode = false;
    this.activeSlotId = slotId;
    this.state = this.createWorldState(classId, true, heroName);
    this.autosaveTimer = 0;
    pushNotice(
      this.state,
      `欢迎来到遗忘圣域！向东踏入翡翠古林讨伐怪物，或拜访悬赏官·凯恩查看任务。`,
      'info',
    );
    this.saveGame();
    if (this.accountState.status === 'authenticated') {
      void this.syncCloudSaveNow(false);
    }
  }

  public startNewGame(classId: HeroClassId, heroName?: string): void {
    const slotId = this.findFirstFreeSlotId();
    this.createCharacterInSlot(slotId, classId, heroName);
  }

  public selectCharacterSlot(slotId: string): boolean {
    const slot = this.roster[slotId];
    if (!slot?.payload?.player) return false;
    this.activeSlotId = slotId;
    return this.loadSingleHeroPayload(slot.payload);
  }

  public deleteCharacterSlot(slotId: string): boolean {
    if (!this.roster[slotId]) return false;
    delete this.roster[slotId];
    const remainingIds = Object.keys(this.roster);
    this.activeSlotId = remainingIds[0] ?? null;

    if (remainingIds.length === 0) {
      try {
        getStorageAdapter().removeItem(SAVE_STORAGE_KEY);
      } catch {
        // Ignore
      }
      if (this.accountState.status === 'authenticated') {
        this.cloudSaveEnvelope = null;
        this.accountState.hasCloudSave = false;
        this.accountState.cloudSaveSummary = null;
        this.accountState.cloudSyncedAt = null;
        void apiDeleteCloudSave();
      }
    } else {
      const nextLead = this.roster[remainingIds[0]];
      const bundle: SavePayload = {
        ...nextLead.payload,
        sharedStash: [...this.sharedStash],
        roster: { ...this.roster },
      };
      try {
        getStorageAdapter().setItem(SAVE_STORAGE_KEY, JSON.stringify(bundle));
      } catch {
        // Ignore
      }
      if (this.accountState.status === 'authenticated') {
        void apiPushSave(bundle, nextLead.powerScore, false).then((res) => {
          if (res.ok) {
            this.cloudSaveEnvelope = {
              payload: bundle,
              summary: res.summary ?? this.accountState.cloudSaveSummary!,
              updatedAt: res.updatedAt ?? Date.now(),
            };
            this.accountState.cloudSaveSummary = res.summary ?? this.accountState.cloudSaveSummary;
            this.accountState.cloudSyncedAt = res.updatedAt ?? Date.now();
            this.syncAccountIntoState();
          }
        });
      }
    }

    this.syncAccountIntoState();
    return true;
  }

  public returnToCharacterSelect(): void {
    if (this.state.started && !this.qaMode) {
      this.saveGame();
      if (this.accountState.status === 'authenticated') {
        void this.syncCloudSaveNow(false);
      }
    }
    this.state.started = false;
    this.state.activeModal = 'none';
    this.syncAccountIntoState();
  }

  public depositToStash(itemId: string): boolean {
    const player = this.state.player;
    const idx = player.inventory.findIndex((it) => it.id === itemId);
    if (idx === -1) return false;
    if (this.sharedStash.length >= SHARED_STASH_CAPACITY) {
      pushNotice(this.state, `账号共享仓库已满（上限 ${SHARED_STASH_CAPACITY} 格）！`, 'danger');
      return false;
    }
    const [item] = player.inventory.splice(idx, 1);
    this.sharedStash.push(item);
    this.state.sharedStash = [...this.sharedStash];
    pushSound(this.state, 'loot_coin');
    pushNotice(this.state, `已将「${item.name}」存入账号共享仓库，本账号下所有角色均可取用！`, 'gold');
    this.saveGame();
    return true;
  }

  public withdrawFromStash(itemId: string): boolean {
    const player = this.state.player;
    const idx = this.sharedStash.findIndex((it) => it.id === itemId);
    if (idx === -1) return false;
    if (player.inventory.length >= INVENTORY_CAPACITY) {
      pushNotice(this.state, '随身背包已满，请先清理背包空间再取出装备！', 'danger');
      return false;
    }
    const [item] = this.sharedStash.splice(idx, 1);
    player.inventory.push(item);
    this.state.sharedStash = [...this.sharedStash];
    pushSound(this.state, 'enhance_ok');
    pushNotice(this.state, `已从共享仓库取出「${item.name}」放入背包！`, 'info');
    this.saveGame();
    return true;
  }

  public continueSavedGame(): boolean {
    if (this.activeSlotId && this.roster[this.activeSlotId]) {
      return this.selectCharacterSlot(this.activeSlotId);
    }
    const firstSlotId = Object.keys(this.roster)[0];
    if (firstSlotId) {
      return this.selectCharacterSlot(firstSlotId);
    }
    try {
      this.qaMode = false;
      let parsed: Partial<SavePayload> | null = null;
      if (this.accountState.status === 'authenticated' && this.cloudSaveEnvelope?.payload) {
        parsed = this.cloudSaveEnvelope.payload;
      } else {
        const raw = getStorageAdapter().getItem(SAVE_STORAGE_KEY);
        if (!raw) return false;
        parsed = JSON.parse(raw) as Partial<SavePayload>;
      }
      if (!parsed || parsed.version !== 1 || !parsed.player) {
        return false;
      }
      this.hydrateVaultFromPayload(parsed);
      return this.loadSingleHeroPayload(parsed);
    } catch {
      return false;
    }
  }

  private loadSingleHeroPayload(parsed: Partial<SavePayload>): boolean {
    try {
      this.qaMode = false;
      if (!parsed || parsed.version !== 1 || !parsed.player) {
        return false;
      }

      // Migrate legacy 'ranger' saves seamlessly to 'summoner'
      const rawClassId = parsed.player.classId as string;
      const migratedClassId = (
        rawClassId === 'ranger' ? 'summoner' : rawClassId
      ) as HeroClassId;
      if (!(migratedClassId in HERO_CLASSES)) {
        return false;
      }

      const fresh = this.createWorldState(migratedClassId, true);
      const savedPlayer = parsed.player;
      const savedBuffs = Array.isArray(savedPlayer.activeBuffs)
        ? savedPlayer.activeBuffs.filter((b) => b && b.timer > 0)
        : [];
      const savedTalents =
        savedPlayer.talents && typeof savedPlayer.talents === 'object'
          ? { ...savedPlayer.talents }
          : {};
      const savedSkillTree =
        savedPlayer.skillTree && typeof savedPlayer.skillTree === 'object'
          ? { ...savedPlayer.skillTree }
          : {};
      const savedTitles: TitleId[] = Array.isArray(savedPlayer.unlockedTitles)
        ? [...savedPlayer.unlockedTitles]
        : [];
      const savedActiveTitle: TitleId | null =
        savedPlayer.activeTitle && savedTitles.includes(savedPlayer.activeTitle)
          ? savedPlayer.activeTitle
          : null;
      const savedSettings: PlayerSettings = savedPlayer.settings
        ? { ...DEFAULT_PLAYER_SETTINGS, ...savedPlayer.settings }
        : { ...DEFAULT_PLAYER_SETTINGS };
      const stats = computePlayerStats({
        classId: migratedClassId,
        level: savedPlayer.level,
        attrs: savedPlayer.attrs,
        equipment: savedPlayer.equipment ?? {},
        activeBuffs: savedBuffs,
        talents: savedTalents,
        skillTree: savedSkillTree,
        activeTitle: savedActiveTitle,
        wingTier: (savedPlayer.wingTier ?? 0) as WingTier,
        equippedPowers: Array.isArray(savedPlayer.equippedPowers) ? savedPlayer.equippedPowers : [],
        guildLevel: savedPlayer.guildLevel ?? 0,
      });

      const unlocked = Array.isArray(savedPlayer.unlockedWaypoints)
        ? [...new Set<ZoneId>(['sanctuary', ...savedPlayer.unlockedWaypoints])]
        : (['sanctuary'] as ZoneId[]);

      const rebuiltCooldowns: Record<string, number> = {};
      for (const skill of HERO_CLASSES[migratedClassId].skills) {
        rebuiltCooldowns[skill.id] = savedPlayer.skillCooldowns?.[skill.id] ?? 0;
      }

      fresh.player = {
        ...savedPlayer,
        classId: migratedClassId,
        talents: savedTalents,
        unspentTalentPoints:
          typeof savedPlayer.unspentTalentPoints === 'number'
            ? savedPlayer.unspentTalentPoints
            : Math.max(1, savedPlayer.level),
        skillTree: savedSkillTree,
        unspentSkillPoints:
          typeof savedPlayer.unspentSkillPoints === 'number'
            ? savedPlayer.unspentSkillPoints
            : Math.max(2, savedPlayer.level + 1),
        unlockedTitles: savedTitles,
        activeTitle: savedActiveTitle,
        settings: savedSettings,
        equipment: savedPlayer.equipment ?? {},
        inventory: Array.isArray(savedPlayer.inventory) ? savedPlayer.inventory : [],
        gems: savedPlayer.gems
          ? { ...DEFAULT_PLAYER_GEMS, ...savedPlayer.gems }
          : { ruby: 0, sapphire: 0, emerald: 0, shadow_rune: 0 },
        wingTier: (savedPlayer.wingTier ?? 0) as WingTier,
        wingMaterials: savedPlayer.wingMaterials
          ? {
              feathers: Math.max(0, Math.round(savedPlayer.wingMaterials.feathers || 0)),
              mayaGems: Math.max(0, Math.round(savedPlayer.wingMaterials.mayaGems || 0)),
            }
          : { ...DEFAULT_WING_MATERIALS },
        extractedPowers: Array.isArray(savedPlayer.extractedPowers)
          ? [...new Set(savedPlayer.extractedPowers)]
          : [],
        equippedPowers: Array.isArray(savedPlayer.equippedPowers)
          ? savedPlayer.equippedPowers.slice(0, MAX_KANAI_POWERS)
          : [],
        skillCooldowns: rebuiltCooldowns,
        unlockedWaypoints: unlocked,
        activeBuffs: savedBuffs,
        killStreak: typeof savedPlayer.killStreak === 'number' ? savedPlayer.killStreak : 0,
        killStreakTimer:
          typeof savedPlayer.killStreakTimer === 'number' ? savedPlayer.killStreakTimer : 0,
        bestKillStreak:
          typeof savedPlayer.bestKillStreak === 'number' ? savedPlayer.bestKillStreak : 0,
        highestRiftTier:
          typeof savedPlayer.highestRiftTier === 'number' ? savedPlayer.highestRiftTier : 0,
        lifeMaterials: {
          ...createDefaultLifeMaterials(),
          ...(savedPlayer.lifeMaterials ?? {}),
        },
        lifeSkills: {
          ...createDefaultLifeSkills(),
          ...(savedPlayer.lifeSkills ?? {}),
        },
        lifeStats: {
          ...createDefaultLifeStats(),
          ...(savedPlayer.lifeStats ?? {}),
        },
        claimedAchievements: Array.isArray(savedPlayer.claimedAchievements)
          ? [...savedPlayer.claimedAchievements]
          : [],
        tavernBounty: savedPlayer.tavernBounty ? { ...savedPlayer.tavernBounty } : null,
        vx: 0,
        vy: 0,
        hitFlash: 0,
        attackAnim: 0,
        whirlwindTimer: 0,
        invulnTimer: 0,
        stats,
        hp: Math.max(1, Math.min(stats.maxHp, savedPlayer.hp)),
        mp: Math.max(0, Math.min(stats.maxMp, savedPlayer.mp)),
      };

      // Merge saved quest progress with current definitions
      const savedMap = new Map<string, QuestProgress>();
      if (Array.isArray(parsed.quests)) {
        for (const q of parsed.quests) {
          savedMap.set(q.id, q);
        }
      }
      fresh.quests = QUEST_DEFINITIONS.map((def) => {
        const existing = savedMap.get(def.id);
        return existing
          ? {
              id: def.id,
              progress: existing.progress,
              completed: existing.completed,
              claimed: existing.claimed,
            }
          : { id: def.id, progress: 0, completed: false, claimed: false };
      });

      if (parsed.story && typeof parsed.story.chapterIndex === 'number') {
        const safeIdx = Math.max(
          0,
          Math.min(STORY_CHAPTERS.length, Math.floor(parsed.story.chapterIndex)),
        );
        fresh.story = {
          chapterIndex: safeIdx,
          progress: Math.max(0, Math.floor(parsed.story.progress ?? 0)),
          completedAll:
            Boolean(parsed.story.completedAll) || safeIdx >= STORY_CHAPTERS.length,
        };
      } else {
        fresh.story = createInitialStory();
      }

      fresh.currentZone = getZoneAt(fresh.player.x, fresh.player.y);
      fresh.zoneBanner = {
        title: ZONES[fresh.currentZone].name,
        subtitle: ZONES[fresh.currentZone].subtitle,
        timer: 2.8,
      };
      this.state = fresh;
      this.autosaveTimer = 0;
      pushNotice(this.state, `存档已载入，欢迎回到 ${ZONES[fresh.currentZone].name}！`, 'info');
      return true;
    } catch {
      return false;
    }
  }

  public resetSaveAndReturnTitle(): void {
    try {
      getStorageAdapter().removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore
    }
    if (this.cloudSyncTimer) {
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    this.roster = {};
    this.sharedStash = [];
    this.activeSlotId = null;
    if (this.accountState.status === 'authenticated') {
      this.cloudSaveEnvelope = null;
      this.accountState.hasCloudSave = false;
      this.accountState.cloudSaveSummary = null;
      this.accountState.cloudSyncedAt = null;
      void apiDeleteCloudSave();
    }
    this.state = this.createWorldState('warrior', false);
    this.autosaveTimer = 0;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      getStorageAdapter().setItem(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      // Ignore
    }
    return this.muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public openModal(modal: ActiveModal): void {
    this.state.activeModal = modal;
    if (modal !== 'none') {
      this.state.moveTarget = null;
      this.state.fishing = null;
    }
    if (modal === 'tavern') {
      this.ensureTavernBounty();
    }
  }

  public closeModal(): void {
    this.state.activeModal = 'none';
  }

  public toggleAutoCombat(): void {
    this.state.player.autoCombat = !this.state.player.autoCombat;
    pushNotice(
      this.state,
      this.state.player.autoCombat
        ? '自动挂机战斗已开启：自动寻怪、施法、拾取与喝药。'
        : '自动挂机战斗已关闭。',
      'info',
    );
  }

  public useHpPotion(): void {
    const player = this.state.player;
    if (player.hpPotions <= 0 || player.hp >= player.stats.maxHp) return;
    player.hpPotions -= 1;
    const heal = Math.max(25, Math.round(player.stats.maxHp * 0.45));
    player.hp = Math.min(player.stats.maxHp, player.hp + heal);
    pushSound(this.state, 'potion');
    spawnFloatingText(this.state, player.x, player.y - 30, `+${heal} HP`, '#5cff88', 1.1);
    spawnParticles(this.state, player.x, player.y, '#ff5c6c', 10, 95, 4);
  }

  public useMpPotion(): void {
    const player = this.state.player;
    if (player.mpPotions <= 0 || player.mp >= player.stats.maxMp) return;
    player.mpPotions -= 1;
    const restore = Math.max(20, Math.round(player.stats.maxMp * 0.5));
    player.mp = Math.min(player.stats.maxMp, player.mp + restore);
    pushSound(this.state, 'potion');
    spawnFloatingText(this.state, player.x, player.y - 30, `+${restore} MP`, '#5cb8ff', 1.1);
    spawnParticles(this.state, player.x, player.y, '#4da8ff', 10, 95, 4);
  }

  public castSkill(slotKey: '1' | '2' | '3' | '4'): void {
    if (!this.state.started) return;
    const player = this.state.player;
    const cls = HERO_CLASSES[player.classId];
    const skill = cls.skills.find((s) => s.key === slotKey);
    if (!skill) return;

    if (player.level < skill.unlockLevel) {
      pushNotice(
        this.state,
        `「${skill.name}」需要 Lv.${skill.unlockLevel} 才能解锁！`,
        'danger',
      );
      return;
    }

    const cd = player.skillCooldowns[skill.id] ?? 0;
    if (cd > 0) return;

    if (player.mp < skill.manaCost) {
      pushNotice(this.state, '法力不足！请按 E 喝蓝药或等待回复。', 'danger');
      return;
    }

    player.mp = Math.max(0, player.mp - skill.manaCost);
    const cdrScale = 1 - Math.min(50, player.stats.cdr) / 100;
    player.skillCooldowns[skill.id] = Math.max(0.3, skill.cooldown * cdrScale);

    // Choose smart target point: selected enemy -> nearest enemy within skill range -> facing direction
    let targetX = player.x + Math.cos(player.facing) * Math.min(skill.range, 220);
    let targetY = player.y + Math.sin(player.facing) * Math.min(skill.range, 220);

    const selected = this.state.selectedTargetId
      ? this.state.enemies.find((e) => e.id === this.state.selectedTargetId && e.hp > 0)
      : undefined;

    if (selected) {
      targetX = selected.x;
      targetY = selected.y;
    } else {
      let bestDist = skill.range + 120;
      for (const enemy of this.state.enemies) {
        if (enemy.hp <= 0) continue;
        const d = Math.hypot(enemy.x - player.x, enemy.y - player.y);
        if (d < bestDist) {
          bestDist = d;
          targetX = enemy.x;
          targetY = enemy.y;
        }
      }
    }

    executeSkill(this.state, skill, targetX, targetY);
  }

  public pickupLootById(lootId: string): void {
    const idx = this.state.loots.findIndex((l) => l.id === lootId);
    if (idx === -1) return;
    const loot = this.state.loots[idx];
    const player = this.state.player;

    if (loot.kind === 'gold') {
      const amount = loot.amount ?? 10;
      player.gold += amount;
      this.state.loots.splice(idx, 1);
      pushSound(this.state, 'loot_coin');
      spawnFloatingText(this.state, loot.x, loot.y - 12, `+${amount} 金币`, '#ffd859', 0.95);
      return;
    }

    if (loot.kind === 'hp_potion') {
      const qty = loot.amount ?? 1;
      player.hpPotions += qty;
      this.state.loots.splice(idx, 1);
      pushSound(this.state, 'loot_coin');
      spawnFloatingText(this.state, loot.x, loot.y - 12, `+${qty} 生命药水`, '#ff707d', 0.95);
      return;
    }

    if (loot.kind === 'mp_potion') {
      const qty = loot.amount ?? 1;
      player.mpPotions += qty;
      this.state.loots.splice(idx, 1);
      pushSound(this.state, 'loot_coin');
      spawnFloatingText(this.state, loot.x, loot.y - 12, `+${qty} 法力药水`, '#66b8ff', 0.95);
      return;
    }

    if (loot.kind === 'gem' && loot.gemKind) {
      const gem = loot.gemKind;
      const gDef = GEM_DEFINITIONS[gem];
      player.gems[gem] = (player.gems[gem] ?? 0) + 1;
      this.state.loots.splice(idx, 1);
      pushSound(this.state, gem === 'shadow_rune' ? 'loot_legendary' : 'loot_rare');
      spawnFloatingText(this.state, loot.x, loot.y - 16, `+1 ${gDef.name}`, gDef.color, 1.15);
      pushNotice(this.state, `拾取符文宝石「${gDef.name}」（${gDef.desc}），可前往铁匠铺镶嵌！`, 'gold');
      this.saveGame({ immediateCloud: true });
      return;
    }

    if (loot.kind === 'equipment' && loot.item) {
      const item = loot.item;
      const autoRarity = player.settings.autoSalvageRarity;
      if (
        autoRarity !== 'none' &&
        !item.setId &&
        !item.locked &&
        RARITY_ORDER.indexOf(item.rarity) <= RARITY_ORDER.indexOf(autoRarity)
      ) {
        player.gold += item.sellPrice;
        this.state.loots.splice(idx, 1);
        pushSound(this.state, 'loot_coin');
        spawnFloatingText(
          this.state,
          loot.x,
          loot.y - 16,
          `+${item.sellPrice}金 (自动回收)`,
          '#ffd859',
          1.05,
        );
        this.checkTitleUnlocks();
        this.saveGame();
        return;
      }

      if (player.inventory.length >= INVENTORY_CAPACITY) {
        pushNotice(this.state, '背包已满！请先回铁匠铺一键回收低阶装备。', 'danger');
        return;
      }
      player.inventory.push(item);
      this.state.loots.splice(idx, 1);

      const meta = RARITY_META[item.rarity];
      pushSound(
        this.state,
        item.rarity === 'legendary'
          ? 'loot_legendary'
          : item.rarity === 'epic' || item.rarity === 'rare'
            ? 'loot_rare'
            : 'loot_coin',
      );
      spawnFloatingText(this.state, loot.x, loot.y - 16, `获得 ${item.name}`, meta.color, 1.05);
      if (item.rarity === 'legendary' || item.rarity === 'epic') {
        pushNotice(
          this.state,
          `拾取 ${meta.label} 装备「${item.name}」(战力 ${item.powerScore})`,
          item.rarity === 'legendary' ? 'legendary' : 'gold',
        );
        if (item.rarity === 'legendary') {
          this.broadcastWorldEvent(
            `勇者「${player.name}」在 ${ZONES[this.state.currentZone].name} 喜获传奇暗金「${item.name}」(战力 ${item.powerScore})！`,
          );
        }
      }
      this.saveGame({
        immediateCloud: item.rarity === 'legendary' || item.rarity === 'epic' || Boolean(item.setId),
      });
    }
  }

  public pickupNearbyLoot(): void {
    const player = this.state.player;
    const nearbyIds = this.state.loots
      .filter((l) => Math.hypot(l.x - player.x, l.y - player.y) <= 180)
      .map((l) => l.id);

    for (const id of nearbyIds) {
      this.pickupLootById(id);
    }
  }

  public teleportToZone(zoneId: ZoneId): void {
    if (this.state.rift.active) {
      this.exitRift();
    }
    const player = this.state.player;
    if (zoneId !== 'sanctuary' && !player.unlockedWaypoints.includes(zoneId)) {
      pushNotice(
        this.state,
        `尚未解锁「${ZONES[zoneId].name}」传送阵，请先徒步探索激活！`,
        'danger',
      );
      return;
    }

    const wp = ZONES[zoneId].waypoint;
    const resolved = resolveObstacleCollisions(
      wp.x,
      wp.y + 62,
      player.radius,
      this.state.obstacles,
      this.state.worldWidth,
      this.state.worldHeight,
    );
    player.x = resolved.x;
    player.y = resolved.y;
    player.vx = 0;
    player.vy = 0;
    this.state.currentZone = zoneId;
    this.state.moveTarget = null;
    this.state.selectedTargetId = null;
    this.state.activeModal = 'none';
    this.state.zoneBanner = {
      title: ZONES[zoneId].name,
      subtitle: ZONES[zoneId].subtitle,
      timer: 3.0,
    };

    this.state.effects.push({
      id: nextEngineId('efx'),
      kind: 'teleport',
      x: player.x,
      y: player.y,
      radius: 90,
      color: '#6ec6ff',
      timer: 0.7,
      maxTimer: 0.7,
      fromPlayer: true,
    });
    spawnParticles(this.state, player.x, player.y, '#88d4ff', 22, 140, 4.5);
    pushSound(this.state, 'teleport');
    this.saveGame();
  }

  private recomputePlayerStats(preserveRatio = false): void {
    const player = this.state.player;
    const prevMaxHp = Math.max(1, player.stats.maxHp);
    const prevMaxMp = Math.max(1, player.stats.maxMp);
    const hpRatio = player.hp / prevMaxHp;
    const mpRatio = player.mp / prevMaxMp;

    player.stats = computePlayerStats(player);

    if (preserveRatio) {
      player.hp = Math.min(player.stats.maxHp, Math.max(1, Math.round(player.stats.maxHp * hpRatio)));
      player.mp = Math.min(player.stats.maxMp, Math.round(player.stats.maxMp * mpRatio));
    } else {
      player.hp = Math.min(player.stats.maxHp, player.hp);
      player.mp = Math.min(player.stats.maxMp, player.mp);
    }
  }

  public equipItem(itemId: string): void {
    const player = this.state.player;
    const idx = player.inventory.findIndex((it) => it.id === itemId);
    if (idx === -1) return;

    const item = player.inventory[idx];
    const prev = player.equipment[item.slot];
    player.inventory.splice(idx, 1);
    if (prev) {
      player.inventory.push(prev);
    }
    player.equipment[item.slot] = item;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'enhance_ok');
    this.saveGame();
  }

  public unequipSlot(slot: EquipSlot): void {
    const player = this.state.player;
    const equipped = player.equipment[slot];
    if (!equipped) return;

    if (player.inventory.length >= INVENTORY_CAPACITY) {
      pushNotice(this.state, '背包空间不足，无法卸下装备！', 'danger');
      return;
    }

    delete player.equipment[slot];
    player.inventory.push(equipped);
    this.recomputePlayerStats(false);
    this.saveGame();
  }

  public sellItem(itemId: string): void {
    const player = this.state.player;
    const idx = player.inventory.findIndex((it) => it.id === itemId);
    if (idx === -1) return;
    if (player.inventory[idx].locked) {
      pushNotice(this.state, '该装备已锁定，请先解锁后再出售。', 'danger');
      return;
    }
    const [removed] = player.inventory.splice(idx, 1);
    player.gold += removed.sellPrice;
    pushSound(this.state, 'loot_coin');
    pushNotice(this.state, `出售「${removed.name}」获得 ${removed.sellPrice} 金币`, 'gold');
    this.checkTitleUnlocks();
    this.saveGame();
  }

  public toggleLockItem(itemId: string): boolean {
    const player = this.state.player;
    const invItem = player.inventory.find((it) => it.id === itemId);
    if (invItem) {
      invItem.locked = !invItem.locked;
      this.saveGame();
      return Boolean(invItem.locked);
    }

    for (const slot of EQUIP_SLOTS) {
      const eq = player.equipment[slot];
      if (eq && eq.id === itemId) {
        eq.locked = !eq.locked;
        this.saveGame();
        return Boolean(eq.locked);
      }
    }

    return false;
  }

  public sortInventory(): void {
    const player = this.state.player;
    player.inventory.sort((a, b) => {
      const lockDiff = Number(Boolean(b.locked)) - Number(Boolean(a.locked));
      if (lockDiff !== 0) return lockDiff;
      const rarityDiff = RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity);
      if (rarityDiff !== 0) return rarityDiff;
      const setDiff = Number(Boolean(b.setId)) - Number(Boolean(a.setId));
      if (setDiff !== 0) return setDiff;
      return b.powerScore - a.powerScore;
    });
    this.saveGame();
  }

  public salvageLowRarity(
    maxRarity: 'common' | 'magic' | 'rare',
  ): { count: number; gold: number } {
    const player = this.state.player;
    const threshold = RARITY_ORDER.indexOf(maxRarity);
    let count = 0;
    let gold = 0;
    const kept: EquipmentItem[] = [];

    for (const item of player.inventory) {
      if (!item.locked && RARITY_ORDER.indexOf(item.rarity) <= threshold) {
        count += 1;
        gold += item.sellPrice;
      } else {
        kept.push(item);
      }
    }

    player.inventory = kept;
    if (count > 0) {
      player.gold += gold;
      pushSound(this.state, 'loot_coin');
      pushNotice(this.state, `一键回收 ${count} 件装备，获得 ${gold} 金币！`, 'gold');
      this.checkTitleUnlocks();
      this.saveGame();
    }

    return { count, gold };
  }

  public enhanceEquipped(slot: EquipSlot): { ok: boolean; message: string } {
    const player = this.state.player;
    const item = player.equipment[slot];
    if (!item) {
      return { ok: false, message: '该部位尚未穿戴装备。' };
    }
    if (item.enhanceLevel >= MAX_ENHANCE_LEVEL) {
      return { ok: false, message: `「${item.name}」已强化至满级 +${MAX_ENHANCE_LEVEL}！` };
    }

    const cost = getEnhanceCost(item);
    if (player.gold < cost) {
      return { ok: false, message: `金币不足！本次强化需要 ${cost} 金币。` };
    }

    player.gold -= cost;
    const res = enhanceItem(item);
    if (res.ok) {
      player.equipment[slot] = res.item;
      const ls = this.ensureLifeState().lifeStats;
      if (res.item.enhanceLevel > ls.maxEnhanceReached) {
        ls.maxEnhanceReached = res.item.enhanceLevel;
      }
      this.recomputePlayerStats(false);
      pushSound(this.state, 'enhance_ok');
      const msg = `强化成功！「${res.item.name}」提升至 +${res.item.enhanceLevel}（战力 ${res.item.powerScore}）`;
      pushNotice(this.state, msg, 'gold');
      this.saveGame({ immediateCloud: true });
      return { ok: true, message: msg };
    }

    pushSound(this.state, 'enhance_fail');
    const msg = `强化失败，消耗 ${cost} 金币，装备完好无损。`;
    pushNotice(this.state, msg, 'danger');
    this.saveGame({ immediateCloud: true });
    return { ok: false, message: msg };
  }

  public reforgeEquipped(slot: EquipSlot): { ok: boolean; message: string } {
    const player = this.state.player;
    const item = player.equipment[slot];
    if (!item) {
      return { ok: false, message: '该部位尚未穿戴装备。' };
    }

    const cost = getReforgeCost(item.level, item.rarity);
    if (player.gold < cost) {
      return { ok: false, message: `金币不足！本次重铸需要 ${cost} 金币。` };
    }

    player.gold -= cost;
    const reforged = reforgeItemAffixes(item);
    player.equipment[slot] = reforged;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'enhance_ok');
    const msg = `重铸完成！「${reforged.name}」词条已刷新（战力 ${reforged.powerScore}）`;
    pushNotice(this.state, msg, 'gold');
    this.saveGame({ immediateCloud: true });
    return { ok: true, message: msg };
  }

  public socketGem(
    slot: EquipSlot,
    socketIndex: number,
    gem: GemKind,
  ): { ok: boolean; message: string } {
    const player = this.state.player;
    const item = player.equipment[slot];
    if (!item) {
      return { ok: false, message: '该部位尚未穿戴装备。' };
    }
    if (!Array.isArray(item.sockets) || socketIndex < 0 || socketIndex >= item.sockets.length) {
      return { ok: false, message: '该装备没有可用的符文宝石镶嵌孔。' };
    }
    if ((player.gems[gem] ?? 0) <= 0) {
      return { ok: false, message: `背包内「${GEM_DEFINITIONS[gem].name}」数量不足。` };
    }
    const prevGem = item.sockets[socketIndex];
    if (prevGem) {
      player.gems[prevGem] = (player.gems[prevGem] ?? 0) + 1;
    }
    player.gems[gem] -= 1;
    const nextSockets = [...item.sockets];
    nextSockets[socketIndex] = gem;
    const updated: EquipmentItem = {
      ...item,
      sockets: nextSockets,
      powerScore: 0,
    };
    updated.powerScore = calculateItemPower(updated);
    player.equipment[slot] = updated;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'enhance_ok');
    const gDef = GEM_DEFINITIONS[gem];
    const msg = `镶嵌成功！「${updated.name}」已镶入 ${gDef.name}（${gDef.desc}）`;
    pushNotice(this.state, msg, 'gold');
    this.saveGame();
    return { ok: true, message: msg };
  }

  public unsocketGem(slot: EquipSlot, socketIndex: number): { ok: boolean; message: string } {
    const player = this.state.player;
    const item = player.equipment[slot];
    if (!item || !Array.isArray(item.sockets)) {
      return { ok: false, message: '该装备没有可拆卸的宝石。' };
    }
    const existing = item.sockets[socketIndex];
    if (!existing) {
      return { ok: false, message: '该孔位目前为空。' };
    }
    player.gems[existing] = (player.gems[existing] ?? 0) + 1;
    const nextSockets = [...item.sockets];
    nextSockets[socketIndex] = null;
    const updated: EquipmentItem = {
      ...item,
      sockets: nextSockets,
      powerScore: 0,
    };
    updated.powerScore = calculateItemPower(updated);
    player.equipment[slot] = updated;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'loot_coin');
    const gDef = GEM_DEFINITIONS[existing];
    const msg = `已无损拆下「${gDef.name}」并放回宝石袋。`;
    pushNotice(this.state, msg, 'info');
    this.saveGame();
    return { ok: true, message: msg };
  }

  public extractLegendaryPower(itemId: string): { ok: boolean; message: string } {
    const player = this.state.player;
    const idx = player.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) {
      return { ok: false, message: '未在随身背包中找到该传奇装备。' };
    }
    const item = player.inventory[idx];
    if (item.locked) {
      return { ok: false, message: '该传奇装备已锁定，请先解锁后再投入远古魔盒萃取。' };
    }
    if (item.rarity !== 'legendary' || !item.legendaryEffect) {
      return { ok: false, message: '仅拥有传奇特效的暗金装备可进行远古魔盒萃取！' };
    }
    if (player.extractedPowers.includes(item.legendaryEffect)) {
      return { ok: false, message: '该传奇威能已在你的魔盒威能库中，无需重复萃取！' };
    }
    if (player.gold < KANAI_EXTRACT_COST) {
      return { ok: false, message: `金币不足！萃取传奇威能需要 ${KANAI_EXTRACT_COST} 金币。` };
    }

    player.gold -= KANAI_EXTRACT_COST;
    const effect = item.legendaryEffect;
    player.inventory.splice(idx, 1);
    player.extractedPowers.push(effect);
    if (player.equippedPowers.length < MAX_KANAI_POWERS) {
      player.equippedPowers.push(effect);
    }
    this.recomputePlayerStats(false);
    pushSound(this.state, 'level_up');
    spawnParticles(this.state, player.x, player.y, '#c77dff', 30, 165, 5);
    const msg = `远古魔盒萃取成功！已永久收录威能：${effect}`;
    pushNotice(this.state, msg, 'legendary');
    this.saveGame({ immediateCloud: true });
    return { ok: true, message: msg };
  }

  public toggleKanaiPower(effect: string): { ok: boolean; message: string } {
    const player = this.state.player;
    if (!player.extractedPowers.includes(effect)) {
      return { ok: false, message: '尚未萃取该传奇威能。' };
    }
    const eqIdx = player.equippedPowers.indexOf(effect);
    if (eqIdx !== -1) {
      player.equippedPowers.splice(eqIdx, 1);
      this.recomputePlayerStats(false);
      pushSound(this.state, 'loot_coin');
      this.saveGame();
      return { ok: true, message: '已卸下该魔盒威能槽位。' };
    }
    if (player.equippedPowers.length >= MAX_KANAI_POWERS) {
      return {
        ok: false,
        message: `远古魔盒最多同时激活 ${MAX_KANAI_POWERS} 条传奇威能，请先卸下一条再切换！`,
      };
    }
    player.equippedPowers.push(effect);
    this.recomputePlayerStats(false);
    pushSound(this.state, 'enhance_ok');
    this.saveGame();
    return { ok: true, message: '已激活魔盒威能！战斗中无需穿戴原装备即可生效。' };
  }

  private activateInteractable(inter: WorldInteractable): boolean {
    if (inter.opened) return false;

    if (inter.kind === 'fishing_spot') {
      return this.startFishingSession(inter);
    }

    const player = this.state.player;

    inter.opened = true;
    inter.respawnTimer = inter.respawnDelay;

    if (inter.kind === 'chest') {
      const hasFortune = player.activeBuffs.some(
        (b) => b.kind === 'fortune' && b.timer > 0,
      );
      const drops = rollChestDrops(inter.zone, inter.x, inter.y, hasFortune);
      let hasLegendary = false;
      for (const drop of drops) {
        this.state.loots.push(drop);
        if (drop.kind === 'equipment' && drop.item?.rarity === 'legendary') {
          hasLegendary = true;
          player.legendaryDrops += 1;
        }
      }
      pushSound(this.state, hasLegendary ? 'loot_legendary' : 'loot_rare');
      spawnParticles(this.state, inter.x, inter.y, '#ffd859', 22, 150, 5);
      spawnFloatingText(this.state, inter.x, inter.y - 30, '开启秘境宝箱!', '#ffe27a', 1.25);
      pushNotice(
        this.state,
        hasLegendary
          ? `开启「${inter.name}」，爆出了传奇暗金宝物！`
          : `开启「${inter.name}」，满地金币与装备等你拾取！`,
        hasLegendary ? 'legendary' : 'gold',
      );
      this.state.screenShake = Math.max(this.state.screenShake, 0.16);
      return true;
    }

    if (inter.kind === 'shrine' && inter.shrineKind) {
      const meta = SHRINE_META[inter.shrineKind];
      const existing = player.activeBuffs.find((b) => b.kind === inter.shrineKind);
      if (existing) {
        existing.timer = meta.duration;
        existing.maxTimer = meta.duration;
      } else {
        player.activeBuffs.push({
          kind: inter.shrineKind,
          name: meta.name,
          description: meta.description,
          color: meta.color,
          timer: meta.duration,
          maxTimer: meta.duration,
        });
      }
      this.recomputePlayerStats(false);
      pushSound(this.state, 'level_up');
      pushSound(this.state, 'teleport');
      this.state.effects.push({
        id: nextEngineId('efx'),
        kind: 'level_up',
        x: inter.x,
        y: inter.y,
        radius: 105,
        color: meta.color,
        timer: 0.8,
        maxTimer: 0.8,
        fromPlayer: true,
      });
      spawnParticles(this.state, inter.x, inter.y, meta.color, 24, 155, 5);
      spawnFloatingText(this.state, inter.x, inter.y - 36, meta.name, meta.color, 1.3);
      pushNotice(
        this.state,
        `激活「${meta.name}」：${meta.description}（持续 ${meta.duration} 秒）`,
        'gold',
      );
      return true;
    }

    if (inter.kind === 'herb') {
      const matId: LifeMaterialId = inter.herbMaterial ?? 'moonleaf';
      const matDef = LIFE_MATERIALS[matId];
      const { lifeMaterials, lifeSkills, lifeStats } = this.ensureLifeState();
      const doubleChance = Math.min(0.55, 0.1 + (lifeSkills.herbalismLv - 1) * 0.08);
      const yieldQty = Math.random() < doubleChance ? 2 : 1;
      lifeMaterials[matId] = (lifeMaterials[matId] ?? 0) + yieldQty;
      lifeStats.herbsGathered += 1;

      // Life skill XP & level-up
      lifeSkills.herbalismXp += 22;
      let leveled = false;
      while (lifeSkills.herbalismXp >= lifeXpForNextLevel(lifeSkills.herbalismLv)) {
        lifeSkills.herbalismXp -= lifeXpForNextLevel(lifeSkills.herbalismLv);
        lifeSkills.herbalismLv += 1;
        leveled = true;
      }

      // Advance side quests & tavern bounty
      this.recordSideQuestAction('gather_herb', 1);
      if (matId === 'ghost_orchid') {
        this.recordSideQuestAction('gather_ghost_orchid', 1);
      }
      this.recordTavernBountyAction('gather_herb', 1);

      pushSound(this.state, 'loot_rare');
      spawnParticles(this.state, inter.x, inter.y, matDef.color, 18, 120, 4.5);
      spawnFloatingText(
        this.state,
        inter.x,
        inter.y - 26,
        `+${yieldQty} ${matDef.name}`,
        matDef.color,
        1.15,
      );
      pushNotice(
        this.state,
        leveled
          ? `采集到「${matDef.name}」×${yieldQty}！采药术提升至 Lv.${lifeSkills.herbalismLv}！`
          : `采集到「${matDef.name}」×${yieldQty}（已存入炼金材料袋）`,
        leveled ? 'gold' : 'info',
      );
      this.checkTitleUnlocks();
      this.saveGame();
      return true;
    }

    return false;
  }

  private startFishingSession(inter: WorldInteractable): boolean {
    if (this.state.fishing?.active) {
      return false;
    }
    const { lifeSkills } = this.ensureLifeState();
    const center = 0.36 + Math.random() * 0.28;
    const sweetHalf = Math.min(0.20, 0.13 + (lifeSkills.fishingLv - 1) * 0.012);
    const perfectHalf = Math.min(0.075, 0.048 + (lifeSkills.fishingLv - 1) * 0.005);
    const speed = Math.max(0.72, 1.08 - (lifeSkills.fishingLv - 1) * 0.04);

    this.state.moveTarget = null;
    this.state.player.facing = Math.atan2(inter.y - this.state.player.y, inter.x - this.state.player.x);
    this.state.fishing = {
      active: true,
      spotId: inter.id,
      spotName: inter.name,
      zone: inter.zone,
      cursor: 0.06,
      dir: 1,
      speed,
      sweetStart: Math.max(0.14, center - sweetHalf),
      sweetEnd: Math.min(0.86, center + sweetHalf),
      perfectStart: Math.max(0.18, center - perfectHalf),
      perfectEnd: Math.min(0.82, center + perfectHalf),
      elapsed: 0,
      maxDuration: 8.5,
    };

    pushSound(this.state, 'teleport');
    spawnParticles(this.state, inter.x, inter.y, '#64d8ff', 14, 95, 3.8);
    spawnFloatingText(this.state, inter.x, inter.y - 26, '浮漂入水！瞄准金区提竿', '#7fe6ff', 1.08);
    pushNotice(this.state, `已在「${inter.name}」抛竿！浮标落入金色咬钩区时按 [F] 或 [空格] 提竿！`, 'info');
    return true;
  }

  public cancelFishing(): void {
    if (!this.state.fishing?.active) return;
    this.state.fishing = null;
    pushNotice(this.state, '已收竿取消本次垂钓。', 'info');
  }

  public reelFishing(): {
    ok: boolean;
    quality?: 'perfect' | 'great' | 'normal';
    fishName?: string;
    message: string;
  } {
    const sess: FishingSessionState | null = this.state.fishing;
    if (!sess || !sess.active) {
      return { ok: false, message: '当前尚未抛竿垂钓。' };
    }

    const inter = this.state.interactables.find((it) => it.id === sess.spotId);
    const spotX = inter?.x ?? this.state.player.x;
    const spotY = inter?.y ?? this.state.player.y;
    const spotZone = inter?.zone ?? sess.zone;
    const spotName = inter?.name ?? sess.spotName;

    if (inter) {
      inter.opened = true;
      inter.respawnTimer = inter.respawnDelay;
    }
    this.state.fishing = null;

    const quality: 'perfect' | 'great' | 'normal' =
      sess.cursor >= sess.perfectStart && sess.cursor <= sess.perfectEnd
        ? 'perfect'
        : sess.cursor >= sess.sweetStart && sess.cursor <= sess.sweetEnd
          ? 'great'
          : 'normal';

    const player = this.state.player;
    const { lifeMaterials, lifeSkills, lifeStats } = this.ensureLifeState();
    const rareBoost = Math.min(0.28, (lifeSkills.fishingLv - 1) * 0.04) + (quality === 'great' ? 0.28 : 0);
    const roll = Math.random();
    let fishId: LifeMaterialId = 'silver_trout';
    let isRareFish = false;

    if (quality === 'perfect') {
      isRareFish = true;
      if (roll < 0.36 + rareBoost * 0.5) {
        fishId = 'crimson_arowana';
      } else if (spotZone === 'bonegrave') {
        fishId = 'abyss_eel';
      } else {
        fishId = 'jade_koi';
      }
    } else if (roll < 0.08 + rareBoost * 0.45) {
      fishId = 'crimson_arowana';
      isRareFish = true;
    } else if (spotZone === 'bonegrave' && roll < 0.52 + rareBoost) {
      fishId = 'abyss_eel';
      isRareFish = true;
    } else if (spotZone === 'darkwood' && roll < 0.54 + rareBoost) {
      fishId = 'jade_koi';
      isRareFish = true;
    } else if (roll < 0.34 + rareBoost) {
      fishId = 'jade_koi';
      isRareFish = true;
    }

    const catchQty = quality === 'perfect' ? 2 : 1;
    const fishDef = LIFE_MATERIALS[fishId];
    lifeMaterials[fishId] = (lifeMaterials[fishId] ?? 0) + catchQty;
    lifeStats.fishCaught += catchQty;
    if (isRareFish) {
      lifeStats.rareFishCaught += catchQty;
    }

    const baseXp = isRareFish ? 34 : 20;
    const xpMult = quality === 'perfect' ? 2 : quality === 'great' ? 1.5 : 1;
    lifeSkills.fishingXp += Math.round(baseXp * xpMult);
    let leveled = false;
    while (lifeSkills.fishingXp >= lifeXpForNextLevel(lifeSkills.fishingLv)) {
      lifeSkills.fishingXp -= lifeXpForNextLevel(lifeSkills.fishingLv);
      lifeSkills.fishingLv += 1;
      leveled = true;
    }

    const treasureChance = quality === 'perfect' ? 0.45 : quality === 'great' ? 0.25 : 0.14;
    let bonusText = '';
    if (Math.random() < treasureChance) {
      const bonusGold = (quality === 'perfect' ? 180 : 120) + player.level * 22;
      player.gold += bonusGold;
      bonusText = `，并打捞出沉没钱袋 +${bonusGold} 金币`;
    }

    this.recordSideQuestAction('catch_fish', catchQty);
    if (isRareFish) {
      this.recordSideQuestAction('catch_rare_fish', catchQty);
    }
    this.recordTavernBountyAction('catch_fish', catchQty);

    const qualityTag = quality === 'perfect' ? '完美提竿！' : quality === 'great' ? '精准提竿！' : '';
    pushSound(this.state, quality === 'perfect' || isRareFish ? 'loot_legendary' : 'loot_coin');
    spawnParticles(
      this.state,
      spotX,
      spotY,
      quality === 'perfect' ? '#ffd859' : fishDef.color,
      quality === 'perfect' ? 28 : 20,
      145,
      4.8,
    );
    spawnFloatingText(
      this.state,
      spotX,
      spotY - 30,
      `${qualityTag}钓起 ${fishDef.name}${catchQty > 1 ? ` ×${catchQty}` : ''}!`,
      quality === 'perfect' ? '#ffe066' : fishDef.color,
      quality === 'perfect' ? 1.32 : isRareFish ? 1.22 : 1.1,
    );
    const msg = leveled
      ? `${qualityTag}在「${spotName}」钓起「${fishDef.name}」×${catchQty}${bonusText}！垂钓术提升至 Lv.${lifeSkills.fishingLv}！`
      : `${qualityTag}在「${spotName}」钓起「${fishDef.name}」×${catchQty}${bonusText}！`;
    pushNotice(
      this.state,
      msg,
      quality === 'perfect' || fishId === 'crimson_arowana' ? 'legendary' : isRareFish ? 'gold' : 'info',
    );
    this.checkTitleUnlocks();
    this.saveGame();
    return { ok: true, quality, fishName: fishDef.name, message: msg };
  }

  private createTavernBounty(level: number, completedCount: number, forceDifferentFrom?: string): TavernBountyState {
    const lv = Math.max(1, level);
    const templates: Array<() => Omit<TavernBountyState, 'progress' | 'completed' | 'completedCount'>> = [
      () => ({
        id: `tb_kill_any_${completedCount}`,
        title: '荒野除魔令',
        description: `在圣域任意野外区域斩杀 ${5 + Math.min(10, lv)} 只魔物，保障商路安全。`,
        kind: 'kill_any',
        requiredCount: 5 + Math.min(10, lv),
        rewardGold: 220 + lv * 42,
        rewardExp: 180 + lv * 48,
        rewardRarity: lv >= 8 ? 'epic' : 'rare',
        rewardMaterial: { id: 'moonleaf', qty: 2 },
      }),
      () => {
        const zone: ZoneId = lv >= 12 ? 'lavacavern' : lv >= 6 ? 'bonegrave' : 'darkwood';
        const zName = ZONES[zone].name;
        const count = 4 + Math.min(8, Math.floor(lv * 0.7));
        return {
          id: `tb_zone_${zone}_${completedCount}`,
          title: `${zName}巡狩委托`,
          description: `深入「${zName}」清剿 ${count} 只作祟魔物。`,
          kind: 'kill_zone',
          targetZone: zone,
          requiredCount: count,
          rewardGold: 280 + lv * 50,
          rewardExp: 230 + lv * 56,
          rewardRarity: lv >= 7 ? 'epic' : 'rare',
          rewardMaterial: { id: zone === 'lavacavern' ? 'dragon_bloom' : zone === 'bonegrave' ? 'ghost_orchid' : 'emerald_moss', qty: 2 },
        };
      },
      () => ({
        id: `tb_herb_${completedCount}`,
        title: '旅店香料采办',
        description: '暗月旅店急需新鲜草药熬汤，前往野外采集 2 份草药。',
        kind: 'gather_herb',
        requiredCount: 2,
        rewardGold: 240 + lv * 36,
        rewardExp: 190 + lv * 42,
        rewardRarity: 'rare',
        rewardMaterial: { id: 'jade_koi', qty: 1 },
      }),
      () => ({
        id: `tb_fish_${completedCount}`,
        title: '翡翠池鲜鱼订单',
        description: '酒馆食客点名要吃鲜鱼烩汤，在任意钓点钓起 2 条渔获。',
        kind: 'catch_fish',
        requiredCount: 2,
        rewardGold: 250 + lv * 38,
        rewardExp: 200 + lv * 44,
        rewardRarity: 'rare',
        rewardMaterial: { id: 'emerald_moss', qty: 2 },
      }),
    ];

    const idx = completedCount % templates.length;
    if (forceDifferentFrom) {
      for (let attempt = 0; attempt < templates.length; attempt += 1) {
        const cand = templates[(idx + attempt) % templates.length]();
        if (cand.title !== forceDifferentFrom) {
          return {
            ...cand,
            progress: 0,
            completed: false,
            completedCount,
          };
        }
      }
    }

    const picked = templates[idx]();
    return {
      ...picked,
      progress: 0,
      completed: false,
      completedCount,
    };
  }

  public ensureTavernBounty(): TavernBountyState {
    if (!this.state.player.tavernBounty) {
      this.state.player.tavernBounty = this.createTavernBounty(this.state.player.level, 0);
    }
    return this.state.player.tavernBounty;
  }

  private recordTavernBountyAction(kind: 'gather_herb' | 'catch_fish', delta: number): void {
    const tb = this.state.player.tavernBounty;
    if (!tb || tb.completed || tb.kind !== kind) return;
    tb.progress = Math.min(tb.requiredCount, tb.progress + delta);
    if (tb.progress >= tb.requiredCount) {
      tb.completed = true;
      pushNotice(this.state, `酒馆悬赏「${tb.title}」已完成！回暗月旅店找莉莉丝领奖！`, 'gold');
      pushSound(this.state, 'quest_complete');
    }
  }

  public buyTavernMeal(mealId: TavernMealId): { ok: boolean; message: string } {
    const meal = TAVERN_MEALS.find((m) => m.id === mealId);
    if (!meal) return { ok: false, message: '未找到该酒馆热餐。' };

    const player = this.state.player;
    if (player.gold < meal.goldCost) {
      return { ok: false, message: `金币不足！享用「${meal.name}」需要 ${meal.goldCost} 金币。` };
    }

    player.gold -= meal.goldCost;
    if (meal.restoreHp) player.hp = player.stats.maxHp;
    if (meal.restoreMp) player.mp = player.stats.maxMp;

    const existing = player.activeBuffs.find((b) => b.kind === meal.buffKind);
    if (existing) {
      existing.name = meal.buffName;
      existing.description = meal.buffDesc;
      existing.color = meal.color;
      existing.timer = Math.max(existing.timer, meal.buffDuration);
      existing.maxTimer = Math.max(existing.maxTimer, meal.buffDuration);
    } else {
      player.activeBuffs.push({
        kind: meal.buffKind,
        name: meal.buffName,
        description: meal.buffDesc,
        color: meal.color,
        timer: meal.buffDuration,
        maxTimer: meal.buffDuration,
      });
    }

    this.recomputePlayerStats(false);
    pushSound(this.state, 'potion');
    const msg = `享用了「${meal.name}」！获得 ${meal.buffDuration} 秒「${meal.buffName}」（${meal.buffDesc}）！`;
    pushNotice(this.state, msg, 'gold');
    this.saveGame({ immediateCloud: true });
    return { ok: true, message: msg };
  }

  public claimTavernBounty(): { ok: boolean; message: string } {
    const tb = this.ensureTavernBounty();
    if (!tb.completed) {
      return { ok: false, message: `悬赏尚未完成（${tb.progress}/${tb.requiredCount}）。` };
    }

    const player = this.state.player;
    const { lifeMaterials } = this.ensureLifeState();
    player.gold += tb.rewardGold;
    grantExpAndCheckLevelUp(this.state, tb.rewardExp);

    let extraText = '';
    if (tb.rewardMaterial) {
      lifeMaterials[tb.rewardMaterial.id] =
        (lifeMaterials[tb.rewardMaterial.id] ?? 0) + tb.rewardMaterial.qty;
      extraText += ` + ${LIFE_MATERIALS[tb.rewardMaterial.id].name}×${tb.rewardMaterial.qty}`;
    }

    const rewardGear = generateEquipment(Math.max(player.level, 3), tb.rewardRarity);
    if (player.inventory.length < INVENTORY_CAPACITY) {
      player.inventory.push(rewardGear);
      extraText += ` + [${rewardGear.name}]`;
    } else {
      this.state.loots.push({
        id: nextEngineId('loot'),
        x: player.x + 24,
        y: player.y + 12,
        vx: 0,
        vy: 0,
        age: 0,
        kind: 'equipment',
        item: rewardGear,
      });
      extraText += ` + [${rewardGear.name}](已掉落脚下)`;
    }

    const nextCount = tb.completedCount + 1;
    const finishedTitle = tb.title;
    player.tavernBounty = this.createTavernBounty(player.level, nextCount, finishedTitle);

    pushSound(this.state, 'quest_complete');
    const msg = `交付酒馆悬赏「${finishedTitle}」！获得 +${tb.rewardGold} 金币、+${tb.rewardExp} 经验${extraText}，已刷新下一份悬赏！`;
    pushNotice(this.state, msg, 'gold');
    this.checkTitleUnlocks();
    this.saveGame({ immediateCloud: true });
    return { ok: true, message: msg };
  }

  public rerollTavernBounty(): { ok: boolean; message: string } {
    const tb = this.ensureTavernBounty();
    const cost = 50;
    const player = this.state.player;
    if (player.gold < cost) {
      return { ok: false, message: `刷新悬赏令需要 ${cost} 金币。` };
    }
    player.gold -= cost;
    player.tavernBounty = this.createTavernBounty(
      player.level,
      tb.completedCount + 1,
      tb.title,
    );
    player.tavernBounty.completedCount = tb.completedCount;
    pushSound(this.state, 'loot_coin');
    const msg = `已更换新悬赏令：「${player.tavernBounty.title}」！`;
    pushNotice(this.state, msg, 'info');
    this.saveGame();
    return { ok: true, message: msg };
  }

  private ensureLifeState(): {
    lifeMaterials: Record<LifeMaterialId, number>;
    lifeSkills: LifeSkillsState;
    lifeStats: LifeStats;
    claimedAchievements: string[];
  } {
    const p = this.state.player;
    if (!p.lifeMaterials) p.lifeMaterials = createDefaultLifeMaterials();
    if (!p.lifeSkills) p.lifeSkills = createDefaultLifeSkills();
    if (!p.lifeStats) p.lifeStats = createDefaultLifeStats();
    if (!p.claimedAchievements) p.claimedAchievements = [];
    return {
      lifeMaterials: p.lifeMaterials,
      lifeSkills: p.lifeSkills,
      lifeStats: p.lifeStats,
      claimedAchievements: p.claimedAchievements,
    };
  }

  private recordSideQuestAction(
    actionKind: NonNullable<(typeof QUEST_DEFINITIONS)[number]['actionKind']>,
    delta: number,
  ): void {
    for (const def of QUEST_DEFINITIONS) {
      if (def.actionKind !== actionKind) continue;
      const qp = this.state.quests.find((q) => q.id === def.id);
      if (!qp || qp.completed) continue;
      qp.progress = Math.min(def.requiredCount, qp.progress + delta);
      if (qp.progress >= def.requiredCount) {
        qp.completed = true;
        pushNotice(this.state, `支线委托「${def.title}」已完成！打开悬赏面板领取丰厚奖励！`, 'gold');
        pushSound(this.state, 'quest_complete');
      }
    }
  }

  public brewAlchemyRecipe(recipeId: AlchemyRecipeId): { ok: boolean; message: string } {
    const recipe = ALCHEMY_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return { ok: false, message: '未知的炼金配方。' };

    const player = this.state.player;
    const { lifeMaterials, lifeSkills, lifeStats } = this.ensureLifeState();

    if (player.gold < recipe.goldCost) {
      return { ok: false, message: `金币不足！炼制「${recipe.name}」需要 ${recipe.goldCost} 金币。` };
    }

    for (const ing of recipe.ingredients) {
      if ((lifeMaterials[ing.id] ?? 0) < ing.qty) {
        return {
          ok: false,
          message: `材料不足：缺少「${LIFE_MATERIALS[ing.id].name}」（需 ${ing.qty} 个，当前 ${lifeMaterials[ing.id] ?? 0} 个）。`,
        };
      }
    }

    player.gold -= recipe.goldCost;
    for (const ing of recipe.ingredients) {
      lifeMaterials[ing.id] = Math.max(0, (lifeMaterials[ing.id] ?? 0) - ing.qty);
    }

    if (recipe.hpPotionsGain) {
      player.hpPotions = Math.min(99, player.hpPotions + recipe.hpPotionsGain);
    }
    if (recipe.mpPotionsGain) {
      player.mpPotions = Math.min(99, player.mpPotions + recipe.mpPotionsGain);
    }
    if (recipe.fullRestore) {
      player.hp = player.stats.maxHp;
      player.mp = player.stats.maxMp;
    }
    if (recipe.buffKind && recipe.buffDuration) {
      const existing = player.activeBuffs.find((b) => b.kind === recipe.buffKind);
      const name = recipe.buffName ?? recipe.name;
      const desc = recipe.buffDesc ?? recipe.desc;
      if (existing) {
        existing.name = name;
        existing.description = desc;
        existing.timer = Math.max(existing.timer, recipe.buffDuration);
        existing.maxTimer = Math.max(existing.maxTimer, recipe.buffDuration);
      } else {
        player.activeBuffs.push({
          kind: recipe.buffKind,
          name,
          description: desc,
          color: recipe.color,
          timer: recipe.buffDuration,
          maxTimer: recipe.buffDuration,
        });
      }
      this.recomputePlayerStats(false);
    }

    lifeStats.potionsBrewed += 1;
    lifeSkills.alchemyXp += recipe.alchemyXp;
    let leveled = false;
    while (lifeSkills.alchemyXp >= lifeXpForNextLevel(lifeSkills.alchemyLv)) {
      lifeSkills.alchemyXp -= lifeXpForNextLevel(lifeSkills.alchemyLv);
      lifeSkills.alchemyLv += 1;
      leveled = true;
    }

    this.recordSideQuestAction('brew_alchemy', 1);
    pushSound(this.state, 'potion');
    const msg = leveled
      ? `成功炼制「${recipe.name}」！炼金术升至 Lv.${lifeSkills.alchemyLv}！`
      : `成功炼制「${recipe.name}」！`;
    pushNotice(this.state, msg, recipe.id === 'elixir_dragon' ? 'legendary' : 'gold');
    this.checkTitleUnlocks();
    this.saveGame({ immediateCloud: true });
    return { ok: true, message: msg };
  }

  public claimAchievement(achievementId: string): { ok: boolean; message: string } {
    const def = ACHIEVEMENT_DEFINITIONS.find((a) => a.id === achievementId);
    if (!def) return { ok: false, message: '未找到该成就。' };

    const { lifeMaterials, claimedAchievements } = this.ensureLifeState();
    if (claimedAchievements.includes(def.id)) {
      return { ok: false, message: '该成就奖励已领取。' };
    }

    const current = getAchievementCurrentValue(this.state, def);
    if (current < def.target) {
      return { ok: false, message: `成就尚未达成（${current}/${def.target}）。` };
    }

    claimedAchievements.push(def.id);
    const player = this.state.player;
    player.gold += def.rewardGold;
    grantExpAndCheckLevelUp(this.state, def.rewardExp);

    const extras: string[] = [];
    if (def.rewardRarity) {
      const rewardItem = generateEquipment(Math.max(player.level, 5), def.rewardRarity);
      if (player.inventory.length < INVENTORY_CAPACITY) {
        player.inventory.push(rewardItem);
      } else {
        this.state.loots.push({
          id: nextEngineId('loot'),
          x: player.x + 28,
          y: player.y + 18,
          vx: 35,
          vy: 15,
          age: 0,
          kind: 'equipment',
          item: rewardItem,
        });
      }
      if (def.rewardRarity === 'legendary') {
        player.legendaryDrops += 1;
      }
      extras.push(`获赠「${rewardItem.name}」`);
    }
    if (def.rewardMaterial) {
      lifeMaterials[def.rewardMaterial.id] =
        (lifeMaterials[def.rewardMaterial.id] ?? 0) + def.rewardMaterial.qty;
      extras.push(`${LIFE_MATERIALS[def.rewardMaterial.id].name}×${def.rewardMaterial.qty}`);
    }
    if (def.rewardTitle && !player.unlockedTitles.includes(def.rewardTitle)) {
      player.unlockedTitles.push(def.rewardTitle);
      const tDef = TITLE_DEFINITIONS.find((t) => t.id === def.rewardTitle);
      if (tDef) extras.push(`解锁称号【${tDef.name}】`);
    }

    pushSound(this.state, 'quest_complete');
    const extraStr = extras.length > 0 ? `，${extras.join('、')}` : '';
    const msg = `领取成就「${def.title}」奖励：+${def.rewardGold} 金币、+${def.rewardExp} 经验${extraStr}！`;
    pushNotice(this.state, msg, def.rewardRarity === 'legendary' ? 'legendary' : 'gold');
    this.checkTitleUnlocks();
    this.saveGame({ immediateCloud: true });
    return { ok: true, message: msg };
  }

  public buyPotion(kind: 'hp' | 'mp', qty: number): boolean {
    if (qty <= 0) return false;
    const player = this.state.player;
    const unitCost = kind === 'hp' ? HP_POTION_COST : MP_POTION_COST;
    const total = unitCost * qty;
    if (player.gold < total) {
      pushNotice(this.state, `金币不足，需要 ${total} 金币！`, 'danger');
      return false;
    }
    player.gold -= total;
    if (kind === 'hp') {
      player.hpPotions += qty;
    } else {
      player.mpPotions += qty;
    }
    pushSound(this.state, 'loot_coin');
    pushNotice(
      this.state,
      `购买 ${qty} 瓶${kind === 'hp' ? '生命药水' : '法力药水'}（-${total} 金币）`,
      'info',
    );
    this.saveGame();
    return true;
  }

  public allocateAttr(attr: PrimaryAttrKey): boolean {
    const player = this.state.player;
    if (player.unspentAttrPoints <= 0) return false;
    player.unspentAttrPoints -= 1;
    player.attrs[attr] += 1;

    const prevMaxHp = player.stats.maxHp;
    const prevMaxMp = player.stats.maxMp;
    player.stats = computePlayerStats(player);
    const hpGain = Math.max(0, player.stats.maxHp - prevMaxHp);
    const mpGain = Math.max(0, player.stats.maxMp - prevMaxMp);
    player.hp = Math.min(player.stats.maxHp, player.hp + hpGain);
    player.mp = Math.min(player.stats.maxMp, player.mp + mpGain);
    this.saveGame();
    return true;
  }

  public upgradeTalent(talentId: TalentId): boolean {
    const player = this.state.player;
    if (player.unspentTalentPoints <= 0) return false;

    const def = TALENT_DEFINITIONS.find((t) => t.id === talentId);
    if (!def) return false;

    const currentRank = player.talents[talentId] ?? 0;
    if (currentRank >= def.maxRank) return false;

    player.unspentTalentPoints -= 1;
    player.talents[talentId] = currentRank + 1;

    const prevMaxHp = player.stats.maxHp;
    const prevMaxMp = player.stats.maxMp;
    player.stats = computePlayerStats(player);
    const hpGain = Math.max(0, player.stats.maxHp - prevMaxHp);
    const mpGain = Math.max(0, player.stats.maxMp - prevMaxMp);
    player.hp = Math.min(player.stats.maxHp, player.hp + hpGain);
    player.mp = Math.min(player.stats.maxMp, player.mp + mpGain);

    pushSound(this.state, 'level_up');
    pushSound(this.state, 'enhance_ok');
    pushNotice(
      this.state,
      `天赋「${def.name}」提升至 Lv.${currentRank + 1}/${def.maxRank}！`,
      'gold',
    );
    this.saveGame();
    return true;
  }

  public resetTalents(): boolean {
    const player = this.state.player;
    let totalSpent = 0;
    for (const def of TALENT_DEFINITIONS) {
      totalSpent += Math.max(0, player.talents[def.id] ?? 0);
    }
    if (totalSpent <= 0) return false;

    if (player.gold < TALENT_RESET_COST) {
      pushNotice(
        this.state,
        `重置天赋需要 ${TALENT_RESET_COST} 金币，当前金币不足！`,
        'danger',
      );
      return false;
    }

    player.gold -= TALENT_RESET_COST;
    player.talents = {};
    player.unspentTalentPoints += totalSpent;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'teleport');
    pushNotice(
      this.state,
      `已消耗 ${TALENT_RESET_COST} 金币重置天赋，返还 ${totalSpent} 点天赋点！`,
      'info',
    );
    this.saveGame();
    return true;
  }

  public upgradeSkillNode(nodeId: string): boolean {
    const player = this.state.player;
    if (player.unspentSkillPoints <= 0) return false;

    const node = SKILL_TREE_NODES.find((n) => n.id === nodeId);
    if (!node || node.classId !== player.classId) return false;

    const currentRank = player.skillTree[nodeId] ?? 0;
    if (currentRank >= node.maxRank) return false;

    // Enforce prerequisite node rank >= 1
    if (node.requires && (player.skillTree[node.requires] ?? 0) < 1) {
      return false;
    }

    player.unspentSkillPoints -= 1;
    player.skillTree[nodeId] = currentRank + 1;

    const prevMaxHp = player.stats.maxHp;
    const prevMaxMp = player.stats.maxMp;
    player.stats = computePlayerStats(player);
    const hpGain = Math.max(0, player.stats.maxHp - prevMaxHp);
    const mpGain = Math.max(0, player.stats.maxMp - prevMaxMp);
    player.hp = Math.min(player.stats.maxHp, player.hp + hpGain);
    player.mp = Math.min(player.stats.maxMp, player.mp + mpGain);

    pushSound(this.state, 'level_up');
    pushNotice(
      this.state,
      `技能树节点「${node.name}」提升至 Lv.${currentRank + 1}/${node.maxRank}！`,
      'gold',
    );
    this.saveGame();
    return true;
  }

  public resetSkillTree(): boolean {
    const player = this.state.player;
    let totalSpent = 0;
    for (const val of Object.values(player.skillTree)) {
      totalSpent += Math.max(0, val);
    }
    if (totalSpent <= 0) return false;

    if (player.gold < SKILL_TREE_RESET_COST) {
      pushNotice(
        this.state,
        `重置技能树需要 ${SKILL_TREE_RESET_COST} 金币，当前金币不足！`,
        'danger',
      );
      return false;
    }

    player.gold -= SKILL_TREE_RESET_COST;
    player.skillTree = {};
    player.unspentSkillPoints += totalSpent;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'teleport');
    pushNotice(
      this.state,
      `已消耗 ${SKILL_TREE_RESET_COST} 金币重置技能树，返还 ${totalSpent} 点技能点！`,
      'info',
    );
    this.saveGame();
    return true;
  }

  public exportSkillBuildCode(): string {
    const player = this.state.player;
    const classNodes = SKILL_TREE_NODES.filter((n) => n.classId === player.classId);
    const parts: string[] = [];
    for (const node of classNodes) {
      const rank = player.skillTree[node.id] ?? 0;
      if (rank > 0) {
        parts.push(`${node.id}=${rank}`);
      }
    }
    return `SRB1:${player.classId}:${parts.join(',')}`;
  }

  public importSkillBuildCode(rawCode: string): { ok: boolean; message: string } {
    const trimmed = rawCode.trim();
    const match = trimmed.match(/^SRB1:(warrior|mage|summoner):([a-zA-Z0-9_=,]*)$/);
    if (!match) {
      return { ok: false, message: '流派码格式无效！示例：SRB1:summoner:s_legion_1=3,s_legion_2=2' };
    }
    const targetClass = match[1] as HeroClassId;
    const player = this.state.player;
    if (targetClass !== player.classId) {
      return {
        ok: false,
        message: `该流派码适用于「${HERO_CLASSES[targetClass].name}」，与当前职业不符！`,
      };
    }

    const classNodes = SKILL_TREE_NODES.filter((n) => n.classId === player.classId);
    const nodeMap = new Map(classNodes.map((n) => [n.id, n]));
    const requested = new Map<string, number>();
    const rawEntries = match[2] ? match[2].split(',').filter(Boolean) : [];
    for (const entry of rawEntries) {
      const [id, rankStr] = entry.split('=');
      const node = nodeMap.get(id);
      const rank = Number(rankStr);
      if (node && Number.isInteger(rank) && rank > 0) {
        requested.set(id, Math.min(node.maxRank, rank));
      }
    }

    // Refund currently invested points and re-apply in tier order (1 -> 2 -> 3)
    let totalPool = player.unspentSkillPoints;
    for (const node of classNodes) {
      totalPool += player.skillTree[node.id] ?? 0;
    }

    const nextTree: Record<string, number> = {};
    let appliedPoints = 0;
    const orderedNodes = [...classNodes].sort((a, b) => a.tier - b.tier);
    for (const node of orderedNodes) {
      const want = requested.get(node.id) ?? 0;
      if (want <= 0 || totalPool <= 0) continue;
      if (node.requires && (nextTree[node.requires] ?? 0) < 1) continue;
      const spend = Math.min(want, node.maxRank, totalPool);
      if (spend > 0) {
        nextTree[node.id] = spend;
        totalPool -= spend;
        appliedPoints += spend;
      }
    }

    player.skillTree = nextTree;
    player.unspentSkillPoints = totalPool;
    this.recomputePlayerStats(false);
    pushSound(this.state, 'enhance_ok');
    const msg = `流派码导入成功！已套用 ${appliedPoints} 点技能配置（剩余可用 ${totalPool} 点）。`;
    pushNotice(this.state, msg, 'gold');
    this.saveGame();
    return { ok: true, message: msg };
  }

  public openStoryDialog(): void {
    this.openModal('story');
  }

  public advanceStory(): boolean {
    const story = this.state.story;
    if (story.completedAll) return false;

    const chapter = STORY_CHAPTERS[story.chapterIndex];
    if (!chapter || story.progress < chapter.requiredCount) return false;

    const player = this.state.player;
    player.gold += chapter.rewardGold;
    grantExpAndCheckLevelUp(this.state, chapter.rewardExp);
    if (chapter.rewardPotions) {
      player.hpPotions = Math.min(99, player.hpPotions + chapter.rewardPotions);
      player.mpPotions = Math.min(99, player.mpPotions + chapter.rewardPotions);
    }

    let rewardItemName = '';
    if (chapter.rewardRarity) {
      const rewardItem = generateEquipment(
        Math.max(player.level, chapter.chapterNum * 2),
        chapter.rewardRarity,
      );
      rewardItemName = rewardItem.name;
      if (player.inventory.length < INVENTORY_CAPACITY) {
        player.inventory.push(rewardItem);
      } else {
        this.state.loots.push({
          id: nextEngineId('loot'),
          x: player.x + 28,
          y: player.y + 18,
          vx: 40,
          vy: 20,
          age: 0,
          kind: 'equipment',
          item: rewardItem,
        });
      }
      if (chapter.rewardRarity === 'legendary') {
        player.legendaryDrops += 1;
      }
    }

    story.chapterIndex += 1;
    if (story.chapterIndex >= STORY_CHAPTERS.length) {
      story.completedAll = true;
      story.progress = 0;
    } else {
      const nextChapter = STORY_CHAPTERS[story.chapterIndex];
      story.progress =
        nextChapter.kind === 'talk_npc' ||
        (nextChapter.kind === 'clear_rift' && player.highestRiftTier >= 1)
          ? 1
          : 0;
    }

    pushSound(this.state, 'quest_complete');
    pushNotice(
      this.state,
      rewardItemName
        ? `完成主线「${chapter.title}」：+${chapter.rewardGold} 金币，+${chapter.rewardExp} 经验，获得「${rewardItemName}」！`
        : `完成主线「${chapter.title}」：+${chapter.rewardGold} 金币，+${chapter.rewardExp} 经验！`,
      chapter.rewardRarity === 'legendary' ? 'legendary' : 'gold',
    );
    this.checkTitleUnlocks();
    this.saveGame({ immediateCloud: true });
    return true;
  }

  public equipTitle(titleId: TitleId | null): boolean {
    const player = this.state.player;
    if (titleId === null) {
      player.activeTitle = null;
      this.recomputePlayerStats(false);
      this.saveGame();
      return true;
    }

    if (!player.unlockedTitles.includes(titleId)) {
      return false;
    }

    const prevMaxHp = player.stats.maxHp;
    player.activeTitle = titleId;
    player.stats = computePlayerStats(player);
    const hpGain = Math.max(0, player.stats.maxHp - prevMaxHp);
    player.hp = Math.min(player.stats.maxHp, player.hp + hpGain);
    player.mp = Math.min(player.stats.maxMp, player.mp);

    const def = TITLE_DEFINITIONS.find((t) => t.id === titleId);
    if (def) {
      pushNotice(this.state, `已佩戴称号【${def.name}】（${def.bonusText}）`, 'gold');
    }
    this.saveGame();
    return true;
  }

  public updateSettings(patch: Partial<PlayerSettings>): void {
    const player = this.state.player;
    player.settings = {
      ...player.settings,
      ...patch,
    };
    this.recomputePlayerStats(false);
    this.saveGame();
  }

  private checkTitleUnlocks(): void {
    const player = this.state.player;
    const ls = player.lifeStats ?? createDefaultLifeStats();
    const sideIds = new Set(
      QUEST_DEFINITIONS.filter((q) => q.category === 'side').map((q) => q.id),
    );
    const sideClaimed = this.state.quests.filter((q) => q.claimed && sideIds.has(q.id)).length;

    // Auto-sync Chapter 7 clear_rift progress if player already conquered Rift Tier 1+
    const activeStoryChapter = STORY_CHAPTERS[this.state.story.chapterIndex];
    if (
      !this.state.story.completedAll &&
      activeStoryChapter?.kind === 'clear_rift' &&
      player.highestRiftTier >= 1 &&
      this.state.story.progress < activeStoryChapter.requiredCount
    ) {
      this.state.story.progress = activeStoryChapter.requiredCount;
    }

    const checks: Array<{ id: TitleId; met: boolean }> = [
      { id: 'novice_hunter', met: player.kills >= 10 },
      { id: 'slaughter_king', met: player.bestKillStreak >= 20 },
      { id: 'boss_slayer', met: player.bossKills >= 1 },
      { id: 'legend_collector', met: player.legendaryDrops >= 3 },
      { id: 'rift_conqueror', met: player.highestRiftTier >= 3 },
      { id: 'rich_tycoon', met: player.gold >= 3000 },
      { id: 'master_alchemist', met: ls.potionsBrewed >= 3 },
      { id: 'grand_angler', met: ls.fishCaught >= 5 },
      { id: 'sanctuary_polymath', met: sideClaimed >= 3 },
    ];

    let unlockedAny = false;
    for (const check of checks) {
      if (!check.met || player.unlockedTitles.includes(check.id)) continue;
      player.unlockedTitles.push(check.id);
      unlockedAny = true;

      const def = TITLE_DEFINITIONS.find((t) => t.id === check.id);
      if (player.activeTitle === null) {
        player.activeTitle = check.id;
        this.recomputePlayerStats(false);
      }
      pushSound(this.state, 'quest_complete');
      if (def) {
        pushNotice(this.state, `解锁传奇称号【${def.name}】！`, 'gold');
      }
    }

    if (unlockedAny) {
      this.saveGame();
    }
  }

  public claimQuest(questId: string): boolean {
    const quest = this.state.quests.find((q) => q.id === questId);
    const def = QUEST_DEFINITIONS.find((d) => d.id === questId);
    if (!quest || !def || !quest.completed || quest.claimed) return false;

    quest.claimed = true;
    const player = this.state.player;
    player.gold += def.rewardGold;
    grantExpAndCheckLevelUp(this.state, def.rewardExp);

    if (def.rewardMaterial) {
      const { lifeMaterials } = this.ensureLifeState();
      lifeMaterials[def.rewardMaterial.id] =
        (lifeMaterials[def.rewardMaterial.id] ?? 0) + def.rewardMaterial.qty;
    }

    if (def.rewardRarity) {
      const rewardItem = generateEquipment(
        Math.max(player.level, 3),
        def.rewardRarity,
      );
      if (player.inventory.length < INVENTORY_CAPACITY) {
        player.inventory.push(rewardItem);
      } else {
        this.state.loots.push({
          id: nextEngineId('loot'),
          x: player.x + 28,
          y: player.y + 18,
          vx: 40,
          vy: 20,
          age: 0,
          kind: 'equipment',
          item: rewardItem,
        });
      }
      if (def.rewardRarity === 'legendary') {
        player.legendaryDrops += 1;
      }
      pushNotice(
        this.state,
        `领取悬赏「${def.title}」奖励：+${def.rewardGold} 金币，+${def.rewardExp} 经验，获赠「${rewardItem.name}」！`,
        def.rewardRarity === 'legendary' ? 'legendary' : 'gold',
      );
    } else {
      pushNotice(
        this.state,
        `领取悬赏「${def.title}」奖励：+${def.rewardGold} 金币，+${def.rewardExp} 经验！`,
        'gold',
      );
    }

    pushSound(this.state, 'quest_complete');
    this.checkTitleUnlocks();
    this.saveGame({ immediateCloud: true });
    return true;
  }

  public interactNearestNpc(): boolean {
    if (!this.state.started) return false;
    if (this.state.fishing?.active) {
      return this.reelFishing().ok;
    }
    const player = this.state.player;

    let nearestNpc = this.state.npcs[0] ?? null;
    let nearestNpcDist = Number.POSITIVE_INFINITY;
    for (const npc of this.state.npcs) {
      const d = Math.hypot(npc.x - player.x, npc.y - player.y);
      if (d < nearestNpcDist) {
        nearestNpcDist = d;
        nearestNpc = npc;
      }
    }

    if (nearestNpc && nearestNpcDist <= 185) {
      this.openModal(nearestNpc.role);
      return true;
    }

    for (const wp of this.state.waypoints) {
      if (Math.hypot(wp.x - player.x, wp.y - player.y) <= 155) {
        this.openModal('worldmap');
        return true;
      }
    }

    for (const inter of this.state.interactables) {
      if (!inter.opened && Math.hypot(inter.x - player.x, inter.y - player.y) <= 115) {
        return this.activateInteractable(inter);
      }
    }

    return false;
  }

  private spawnRiftWave(tier: number, count: number, minDistFromCenter = 180): void {
    const mobPool = ['goblin', 'wolf', 'skeleton', 'flame_imp'];
    const elitePool = ['necromancer', 'cursed_knight', 'lava_golem'];

    for (let i = 0; i < count; i += 1) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.45;
      const dist =
        minDistFromCenter + Math.random() * (RIFT_ARENA.radius - 110 - minDistFromCenter);
      const ex = RIFT_ARENA.centerX + Math.cos(angle) * dist;
      const ey = RIFT_ARENA.centerY + Math.sin(angle) * dist;
      const isElite = i % 3 === 0;
      const pool = isElite ? elitePool : mobPool;
      const tplId = pool[Math.floor(Math.random() * pool.length)];
      this.state.enemies.push(spawnScaledRiftEnemy(tplId, tier, ex, ey, false));
    }
  }

  public enterRift(tier: number): void {
    if (!this.state.started) return;
    const player = this.state.player;
    const clampedTier = Math.max(
      1,
      Math.min(player.highestRiftTier + 1, Math.floor(tier)),
    );

    if (!this.state.rift.active) {
      this.overworldSnapshot = {
        enemies: this.state.enemies,
        loots: this.state.loots,
        interactables: this.state.interactables,
        currentZone: this.state.currentZone,
      };
    }

    const returnPos =
      this.state.currentZone === 'sanctuary'
        ? { x: player.x, y: player.y }
        : { x: 620, y: 860 };

    this.state.rift = {
      active: true,
      mode: 'rift',
      wave: 0,
      maxWaves: 0,
      tier: clampedTier,
      progress: 0,
      timeLeft: RIFT_ARENA.timeLimitSec,
      maxTime: RIFT_ARENA.timeLimitSec,
      guardianSpawned: false,
      cleared: false,
      failed: false,
      clearTime: 0,
      rank: null,
      returnPos,
    };

    this.state.enemies = [];
    this.state.loots = [];
    this.state.interactables = [];
    this.state.projectiles = [];
    this.state.effects = [];
    this.state.decals = [];
    this.state.selectedTargetId = null;
    this.state.moveTarget = null;
    this.state.activeModal = 'none';

    player.x = RIFT_ARENA.centerX;
    player.y = RIFT_ARENA.centerY + 260;
    player.vx = 0;
    player.vy = 0;
    player.facing = -Math.PI * 0.5;
    this.state.currentZone = 'lavacavern';

    this.spawnRiftWave(clampedTier, 10, 140);

    this.state.effects.push({
      id: nextEngineId('efx'),
      kind: 'teleport',
      x: player.x,
      y: player.y,
      radius: 110,
      color: '#b46bff',
      timer: 0.75,
      maxTimer: 0.75,
      fromPlayer: true,
    });
    spawnParticles(this.state, player.x, player.y, '#c78aff', 24, 150, 5);
    pushSound(this.state, 'teleport');
    this.state.zoneBanner = {
      title: `深渊秘境 · 第 ${clampedTier} 层`,
      subtitle: '限时清剿魔潮，进度 100% 召唤秘境守护者！',
      timer: 3.2,
    };
    pushNotice(
      this.state,
      `踏入深渊秘境第 ${clampedTier} 层！击杀魔潮召唤守护者赢取传奇套装！`,
      'gold',
    );
  }

  public forgeNextWingTier(): { ok: boolean; message: string } {
    const player = this.state.player;
    const nextTierNum = (player.wingTier + 1) as 1 | 2 | 3;
    const def = WING_TIERS.find((w) => w.tier === nextTierNum);
    if (!def) {
      return { ok: false, message: '你的奇迹圣翼已臻至三阶绝世满级！' };
    }
    if (player.wingMaterials.feathers < def.feathersCost) {
      return {
        ok: false,
        message: `洛克之羽不足（需要 ${def.feathersCost}，当前 ${player.wingMaterials.feathers}）！挑战恶魔广场或世界首领可大量获取。`,
      };
    }
    if (player.wingMaterials.mayaGems < def.mayaCost) {
      return {
        ok: false,
        message: `玛雅宝石不足（需要 ${def.mayaCost}，当前 ${player.wingMaterials.mayaGems}）！`,
      };
    }
    if (player.gold < def.goldCost) {
      return {
        ok: false,
        message: `金币不足（需要 ${def.goldCost.toLocaleString()} 金币）。`,
      };
    }

    player.wingMaterials.feathers -= def.feathersCost;
    player.wingMaterials.mayaGems -= def.mayaCost;
    player.gold -= def.goldCost;
    player.wingTier = def.tier;
    this.recomputePlayerStats(false);

    pushSound(this.state, 'level_up');
    spawnParticles(this.state, player.x, player.y, def.color, 34, 175, 5.5);
    spawnFloatingText(this.state, player.x, player.y - 46, `觉醒「${def.name}」！`, def.color, 1.45);
    const msg = `圣翼锻造成功！觉醒 ${def.tier} 阶「${def.name}」（${def.bonusText}）`;
    pushNotice(this.state, msg, 'legendary');
    if (def.tier >= 2) {
      this.broadcastWorldEvent(`恭喜「${player.name}」锻造觉醒 ${def.tier} 阶奇迹圣翼「${def.name}」，光耀圣域！`);
    }
    this.saveGame();
    return { ok: true, message: msg };
  }

  private spawnDemonSquareWave(wave: number): void {
    const playerLv = Math.max(3, this.state.player.level);
    const tier = Math.max(1, Math.round(playerLv / 3));
    const cx = RIFT_ARENA.centerX;
    const cy = RIFT_ARENA.centerY;

    const placeEnemy = (tplId: string, idx: number, total: number, isBoss = false) => {
      const ang = (idx / Math.max(1, total)) * Math.PI * 2 + wave * 0.4;
      const dist = isBoss ? 140 : 190 + (idx % 3) * 55;
      const e = spawnScaledRiftEnemy(
        tplId,
        tier,
        cx + Math.cos(ang) * dist,
        cy + Math.sin(ang) * dist,
        isBoss,
      );
      if (wave === 3) {
        e.name = '黄金宝藏哥布林';
        e.accentColor = '#ffd84d';
        e.bodyColor = '#f5b82e';
      }
      this.state.enemies.push(e);
    };

    if (wave === 1) {
      const pool = ['goblin', 'shadow_wolf', 'goblin', 'shadow_wolf', 'goblin', 'cursed_knight'];
      pool.forEach((tpl, i) => placeEnemy(tpl, i, pool.length));
    } else if (wave === 2) {
      const pool = ['skeleton', 'necromancer', 'skeleton', 'cursed_knight', 'skeleton', 'necromancer', 'cursed_knight'];
      pool.forEach((tpl, i) => placeEnemy(tpl, i, pool.length));
    } else if (wave === 3) {
      const pool = ['goblin', 'goblin', 'goblin', 'goblin', 'goblin', 'goblin'];
      pool.forEach((tpl, i) => placeEnemy(tpl, i, pool.length));
      pushNotice(this.state, '第 3 波「黄金宝藏哥布林群」降临！击杀必爆海量金币与符文宝石！', 'gold');
    } else if (wave === 4) {
      const pool = ['lava_golem', 'demon_mage', 'cursed_knight', 'lava_golem', 'demon_mage', 'cursed_knight', 'demon_mage'];
      pool.forEach((tpl, i) => placeEnemy(tpl, i, pool.length));
    } else {
      placeEnemy('abyss_lord', 0, 1, true);
      placeEnemy('cursed_knight', 1, 3, false);
      placeEnemy('demon_mage', 2, 3, false);
      placeEnemy('lava_golem', 3, 3, false);
      pushSound(this.state, 'boss_roar');
      pushNotice(this.state, '最终第 5 波：赤月深渊领主率领魔军降临恶魔广场！', 'legendary');
    }
  }

  public enterDemonSquare(): void {
    if (!this.state.started) return;
    const player = this.state.player;

    if (!this.state.rift.active) {
      this.overworldSnapshot = {
        enemies: this.state.enemies,
        loots: this.state.loots,
        interactables: this.state.interactables,
        currentZone: this.state.currentZone,
      };
    }

    const returnPos =
      this.state.currentZone === 'sanctuary'
        ? { x: player.x, y: player.y }
        : { x: 620, y: 860 };

    this.state.rift = {
      active: true,
      mode: 'demon_square',
      wave: 1,
      maxWaves: 5,
      tier: Math.max(1, Math.round(player.level / 3)),
      progress: 0,
      timeLeft: 180,
      maxTime: 180,
      guardianSpawned: false,
      cleared: false,
      failed: false,
      clearTime: 0,
      rank: null,
      returnPos,
    };

    this.state.enemies = [];
    this.state.loots = [];
    this.state.interactables = [];
    this.state.projectiles = [];
    this.state.effects = [];
    this.state.decals = [];
    this.state.selectedTargetId = null;
    this.state.moveTarget = null;
    this.state.activeModal = 'none';

    player.x = RIFT_ARENA.centerX;
    player.y = RIFT_ARENA.centerY + 250;
    player.vx = 0;
    player.vy = 0;
    player.facing = -Math.PI * 0.5;
    this.state.currentZone = 'lavacavern';

    this.spawnDemonSquareWave(1);
    pushSound(this.state, 'teleport');
    spawnParticles(this.state, player.x, player.y, '#ff6e42', 26, 150, 5);
    this.state.zoneBanner = {
      title: '恶魔广场 · 赤月血潮',
      subtitle: '抵御 5 波魔潮与黄金哥布林，赢取洛克之羽与玛雅宝石！',
      timer: 3.2,
    };
    pushNotice(this.state, '已进入「恶魔广场」！清剿 5 波魔潮赢取大量圣翼材料与符文宝石！', 'legendary');
  }

  public exitRift(): void {
    if (!this.state.rift.active) return;
    const player = this.state.player;
    const returnPos = this.state.rift.returnPos;

    if (this.overworldSnapshot) {
      this.state.enemies = this.overworldSnapshot.enemies;
      this.state.loots = this.overworldSnapshot.loots;
      this.state.interactables = this.overworldSnapshot.interactables;
      this.overworldSnapshot = null;
    } else {
      this.state.enemies = populateInitialEnemies(
        this.state.camps,
        this.state.obstacles,
      );
      this.state.loots = [];
      this.state.interactables = createInitialInteractables();
    }

    this.state.projectiles = [];
    this.state.effects = [];
    this.state.decals = [];
    this.state.selectedTargetId = null;
    this.state.moveTarget = null;
    this.state.activeModal = 'none';
    this.state.rift = createInactiveRift();

    const safeSanctuaryPos =
      returnPos.x < 1450 && returnPos.y < 1450
        ? returnPos
        : { x: 630, y: 860 };
    player.x = safeSanctuaryPos.x;
    player.y = safeSanctuaryPos.y;
    player.vx = 0;
    player.vy = 0;
    this.state.currentZone = 'sanctuary';

    this.state.effects.push({
      id: nextEngineId('efx'),
      kind: 'teleport',
      x: player.x,
      y: player.y,
      radius: 95,
      color: '#b46bff',
      timer: 0.7,
      maxTimer: 0.7,
      fromPlayer: true,
    });
    spawnParticles(this.state, player.x, player.y, '#c78aff', 20, 140, 4.5);
    pushSound(this.state, 'teleport');
    this.state.zoneBanner = {
      title: ZONES.sanctuary.name,
      subtitle: ZONES.sanctuary.subtitle,
      timer: 2.6,
    };
    this.saveGame();
  }

  public handleWorldClick(worldX: number, worldY: number): void {
    if (!this.state.started || this.state.activeModal !== 'none') return;
    const player = this.state.player;

    // 1. Check clicked ground loot
    for (const loot of this.state.loots) {
      if (Math.hypot(worldX - loot.x, worldY - loot.y) <= 36) {
        if (Math.hypot(player.x - loot.x, player.y - loot.y) <= 210) {
          this.pickupLootById(loot.id);
        } else {
          this.state.moveTarget = { x: loot.x, y: loot.y };
          this.state.selectedTargetId = null;
        }
        return;
      }
    }

    // 1.5. Check clicked unopened chest, shrine, herb or fishing spot
    for (const inter of this.state.interactables) {
      if (inter.opened) continue;
      if (Math.hypot(worldX - inter.x, worldY - inter.y) <= inter.radius + 26) {
        if (inter.kind === 'fishing_spot' && this.state.fishing?.active && this.state.fishing.spotId === inter.id) {
          this.reelFishing();
          return;
        }
        if (Math.hypot(player.x - inter.x, player.y - inter.y) <= 165) {
          this.activateInteractable(inter);
        } else {
          this.state.moveTarget = { x: inter.x, y: inter.y };
          this.state.selectedTargetId = null;
        }
        return;
      }
    }

    // 2. Check clicked NPC
    for (const npc of this.state.npcs) {
      if (Math.hypot(worldX - npc.x, worldY - npc.y) <= npc.radius + 26) {
        if (Math.hypot(player.x - npc.x, player.y - npc.y) <= 240) {
          this.openModal(npc.role);
        } else {
          this.state.moveTarget = { x: npc.x, y: npc.y + 42 };
          this.state.selectedTargetId = null;
        }
        return;
      }
    }

    // 3. Check clicked Waypoint
    for (const wp of this.state.waypoints) {
      if (Math.hypot(worldX - wp.x, worldY - wp.y) <= wp.radius + 24) {
        if (Math.hypot(player.x - wp.x, player.y - wp.y) <= 240) {
          this.openModal('worldmap');
        } else {
          this.state.moveTarget = { x: wp.x, y: wp.y + 48 };
          this.state.selectedTargetId = null;
        }
        return;
      }
    }

    // 4. Check clicked Enemy
    for (const enemy of this.state.enemies) {
      if (enemy.hp <= 0) continue;
      if (Math.hypot(worldX - enemy.x, worldY - enemy.y) <= enemy.radius + 24) {
        this.state.selectedTargetId = enemy.id;
        this.state.moveTarget = null;
        const angle = Math.atan2(enemy.y - player.y, enemy.x - player.x);
        player.facing = angle;
        const cls = HERO_CLASSES[player.classId];
        const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
        if (dist <= cls.attackRange + enemy.radius + 14 && player.basicAttackCd <= 0) {
          performBasicAttack(this.state, angle);
        }
        return;
      }
    }

    // 5. Click ground -> set moveTarget
    this.state.selectedTargetId = null;
    this.state.moveTarget = {
      x: Math.max(player.radius, Math.min(this.state.worldWidth - player.radius, worldX)),
      y: Math.max(player.radius, Math.min(this.state.worldHeight - player.radius, worldY)),
    };
  }

  private getEffectiveMoveSpeed(): number {
    const player = this.state.player;
    let speed = player.stats.moveSpeed;
    if (
      player.hp / Math.max(1, player.stats.maxHp) < 0.35 &&
      hasLegendaryEffect(player, '提升 20% 移速')
    ) {
      speed *= 1.2;
    }
    return speed;
  }

  private movePlayerBy(vx: number, vy: number, dt: number): void {
    const player = this.state.player;
    player.vx = vx;
    player.vy = vy;
    if (Math.abs(vx) > 0.01 || Math.abs(vy) > 0.01) {
      player.facing = Math.atan2(vy, vx);
      const nextX = player.x + vx * dt;
      const nextY = player.y + vy * dt;
      const resolved = this.state.rift.active
        ? clampToRiftArena(nextX, nextY, player.radius)
        : resolveObstacleCollisions(
            nextX,
            nextY,
            player.radius,
            this.state.obstacles,
            this.state.worldWidth,
            this.state.worldHeight,
          );
      player.x = resolved.x;
      player.y = resolved.y;
    }
  }

  private runAutoCombat(dt: number): void {
    const player = this.state.player;
    const cls = HERO_CLASSES[player.classId];

    // Auto potions
    if (player.hp / Math.max(1, player.stats.maxHp) < 0.45 && player.hpPotions > 0) {
      this.useHpPotion();
    }
    if (player.mp / Math.max(1, player.stats.maxMp) < 0.25 && player.mpPotions > 0) {
      this.useMpPotion();
    }

    // Auto pickup nearby loot
    for (const loot of [...this.state.loots]) {
      if (Math.hypot(loot.x - player.x, loot.y - player.y) <= 150) {
        if (loot.kind !== 'equipment' || player.inventory.length < INVENTORY_CAPACITY) {
          this.pickupLootById(loot.id);
        }
      }
    }

    // Find nearest alive enemy
    let target = this.state.selectedTargetId
      ? this.state.enemies.find((e) => e.id === this.state.selectedTargetId && e.hp > 0)
      : undefined;

    if (!target) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (const enemy of this.state.enemies) {
        if (enemy.hp <= 0) continue;
        const d = Math.hypot(enemy.x - player.x, enemy.y - player.y);
        if (d < bestDist) {
          bestDist = d;
          target = enemy;
        }
      }
      if (target) {
        this.state.selectedTargetId = target.id;
      }
    }

    if (!target) {
      player.vx = 0;
      player.vy = 0;
      return;
    }

    const dx = target.x - player.x;
    const dy = target.y - player.y;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const engageRange = cls.attackRange + target.radius;

    if (dist > engageRange * 0.92) {
      const spd = this.getEffectiveMoveSpeed();
      this.movePlayerBy((dx / Math.max(0.001, dist)) * spd, (dy / Math.max(0.001, dist)) * spd, dt);
    } else {
      player.vx = 0;
      player.vy = 0;
      player.facing = angle;
    }

    // Auto cast unlocked ready skills (prefer stronger slots 4->1)
    if (dist <= Math.max(engageRange + 80, 260)) {
      const orderedKeys: Array<'4' | '3' | '2' | '1'> = ['4', '3', '2', '1'];
      for (const key of orderedKeys) {
        const skill = cls.skills.find((s) => s.key === key);
        if (!skill) continue;
        if (player.level < skill.unlockLevel) continue;
        if ((player.skillCooldowns[skill.id] ?? 0) > 0) continue;
        if (player.mp < skill.manaCost) continue;
        if (dist <= skill.range + target.radius) {
          this.castSkill(key);
          break;
        }
      }
    }

    if (dist <= engageRange + 12 && player.basicAttackCd <= 0) {
      performBasicAttack(this.state, angle);
    }
  }

  public update(dt: number, input: InputState): void {
    const clampedDt = Math.max(0, Math.min(dt, 0.05));
    this.state.time += clampedDt;

    // Always tick notices and banners
    for (let i = this.state.notices.length - 1; i >= 0; i -= 1) {
      this.state.notices[i].age += clampedDt;
      if (this.state.notices[i].age > 4.5) {
        this.state.notices.splice(i, 1);
      }
    }
    if (this.state.zoneBanner) {
      this.state.zoneBanner.timer -= clampedDt;
      if (this.state.zoneBanner.timer <= 0) {
        this.state.zoneBanner = null;
      }
    }
    if (this.state.respawnBannerTimer > 0) {
      this.state.respawnBannerTimer = Math.max(0, this.state.respawnBannerTimer - clampedDt);
    }
    if (this.state.screenShake > 0) {
      this.state.screenShake = Math.max(0, this.state.screenShake - clampedDt * 24);
    }

    // Tick persistent combat decals
    for (let i = this.state.decals.length - 1; i >= 0; i -= 1) {
      this.state.decals[i].life -= clampedDt;
      if (this.state.decals[i].life <= 0) {
        this.state.decals.splice(i, 1);
      }
    }

    if (!this.state.started) {
      // Gentle ambient motion on title screen
      updateCombatSystems(this.state, clampedDt);
      return;
    }

    // Brief tactile hitstop freeze frame on heavy crits / elite & boss kills
    if (this.state.hitstopTimer > 0) {
      this.state.hitstopTimer = Math.max(0, this.state.hitstopTimer - clampedDt);
      const particleDt = clampedDt * 0.5;
      for (let i = this.state.particles.length - 1; i >= 0; i -= 1) {
        const p = this.state.particles[i];
        p.life -= particleDt;
        if (p.life <= 0) {
          this.state.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * particleDt;
        p.y += p.vy * particleDt;
        p.alpha = Math.max(0, p.life / p.maxLife);
      }
      return;
    }

    const player = this.state.player;
    const cls = HERO_CLASSES[player.classId];

    // Decrement player timers & skill cooldowns
    if (player.basicAttackCd > 0) player.basicAttackCd = Math.max(0, player.basicAttackCd - clampedDt);
    if (player.hitFlash > 0) player.hitFlash = Math.max(0, player.hitFlash - clampedDt);
    if (player.attackAnim > 0) player.attackAnim = Math.max(0, player.attackAnim - clampedDt);
    if (player.whirlwindTimer > 0) player.whirlwindTimer = Math.max(0, player.whirlwindTimer - clampedDt);
    if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - clampedDt);

    for (const key of Object.keys(player.skillCooldowns)) {
      if (player.skillCooldowns[key] > 0) {
        player.skillCooldowns[key] = Math.max(0, player.skillCooldowns[key] - clampedDt);
      }
    }

    // Tick interactive fishing bite-timing mini-game
    if (this.state.fishing?.active) {
      const sess = this.state.fishing;
      sess.elapsed += clampedDt;
      sess.cursor += sess.dir * sess.speed * clampedDt;
      if (sess.cursor >= 0.98) {
        sess.cursor = 0.98;
        sess.dir = -1;
      } else if (sess.cursor <= 0.02) {
        sess.cursor = 0.02;
        sess.dir = 1;
      }
      const spot = this.state.interactables.find((it) => it.id === sess.spotId);
      if (spot && Math.hypot(spot.x - player.x, spot.y - player.y) > 195) {
        this.cancelFishing();
      } else if (sess.elapsed >= sess.maxDuration) {
        this.reelFishing();
      }
    }

    // Tick active shrine buffs; recompute stats if any expire
    if (player.activeBuffs.length > 0) {
      let expired = false;
      for (let i = player.activeBuffs.length - 1; i >= 0; i -= 1) {
        player.activeBuffs[i].timer -= clampedDt;
        if (player.activeBuffs[i].timer <= 0) {
          player.activeBuffs.splice(i, 1);
          expired = true;
        }
      }
      if (expired) {
        this.recomputePlayerStats(false);
      }
    }

    // Tick kill streak decay timer
    if (player.killStreak > 0) {
      player.killStreakTimer -= clampedDt;
      if (player.killStreakTimer <= 0) {
        player.killStreak = 0;
        player.killStreakTimer = 0;
      }
    }

    // Auto-Potion Engine (respects thresholds & 0.8s cooldown)
    if (this.autoHpPotionCd > 0) this.autoHpPotionCd = Math.max(0, this.autoHpPotionCd - clampedDt);
    if (this.autoMpPotionCd > 0) this.autoMpPotionCd = Math.max(0, this.autoMpPotionCd - clampedDt);
    if (player.hp > 0 && (this.state.rift.active || !ZONES[this.state.currentZone].safeZone)) {
      const hpPct = (player.hp / Math.max(1, player.stats.maxHp)) * 100;
      if (
        player.settings.autoHpPotionThreshold > 0 &&
        player.hpPotions > 0 &&
        this.autoHpPotionCd <= 0 &&
        hpPct <= player.settings.autoHpPotionThreshold
      ) {
        this.useHpPotion();
        this.autoHpPotionCd = 0.8;
      }
      const mpPct = (player.mp / Math.max(1, player.stats.maxMp)) * 100;
      if (
        player.settings.autoMpPotionThreshold > 0 &&
        player.mpPotions > 0 &&
        this.autoMpPotionCd <= 0 &&
        mpPct <= player.settings.autoMpPotionThreshold
      ) {
        this.useMpPotion();
        this.autoMpPotionCd = 0.8;
      }
    }

    // Periodic achievement title unlock checks
    this.titleCheckTimer += clampedDt;
    if (this.titleCheckTimer >= 0.45) {
      this.titleCheckTimer = 0;
      this.checkTitleUnlocks();
    }

    // Player movement & combat controls when no modal blocks input
    if (this.state.activeModal === 'none') {
      const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
      const moveSpeed = this.getEffectiveMoveSpeed();

      if (ix !== 0 || iy !== 0) {
        const len = Math.hypot(ix, iy);
        this.state.moveTarget = null;
        this.movePlayerBy((ix / len) * moveSpeed, (iy / len) * moveSpeed, clampedDt);
      } else if (this.state.moveTarget) {
        const dx = this.state.moveTarget.x - player.x;
        const dy = this.state.moveTarget.y - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= 10) {
          this.state.moveTarget = null;
          player.vx = 0;
          player.vy = 0;
        } else {
          this.movePlayerBy((dx / dist) * moveSpeed, (dy / dist) * moveSpeed, clampedDt);
        }
      } else if (player.autoCombat) {
        this.runAutoCombat(clampedDt);
      } else if (this.state.selectedTargetId) {
        const target = this.state.enemies.find(
          (e) => e.id === this.state.selectedTargetId && e.hp > 0,
        );
        if (!target) {
          this.state.selectedTargetId = null;
          player.vx = 0;
          player.vy = 0;
        } else {
          const dx = target.x - player.x;
          const dy = target.y - player.y;
          const dist = Math.hypot(dx, dy);
          const angle = Math.atan2(dy, dx);
          const range = cls.attackRange + target.radius;
          if (dist > range) {
            this.movePlayerBy((dx / dist) * moveSpeed, (dy / dist) * moveSpeed, clampedDt);
          } else {
            player.vx = 0;
            player.vy = 0;
            player.facing = angle;
            if (player.basicAttackCd <= 0) {
              performBasicAttack(this.state, angle);
            }
          }
        }
      } else {
        player.vx = 0;
        player.vy = 0;
      }

      // Manual mouse hold basic attack
      if (input.mouseDown && !this.state.moveTarget && player.basicAttackCd <= 0) {
        const aimAngle = Math.atan2(
          input.mouseWorldY - player.y,
          input.mouseWorldX - player.x,
        );
        performBasicAttack(this.state, aimAngle);
      }
    } else {
      player.vx = 0;
      player.vy = 0;
    }

    if (this.state.rift.active) {
      // Enforce circular Rift arena bounds & Rift timer / waves
      const clamped = clampToRiftArena(player.x, player.y, player.radius);
      player.x = clamped.x;
      player.y = clamped.y;

      if (player.hp > 0) {
        player.hp = Math.min(player.stats.maxHp, player.hp + player.stats.maxHp * 0.015 * clampedDt);
        player.mp = Math.min(player.stats.maxMp, player.mp + player.stats.maxMp * 0.035 * clampedDt);
      }

      if (!this.state.rift.cleared && !this.state.rift.failed) {
        this.state.rift.timeLeft = Math.max(0, this.state.rift.timeLeft - clampedDt);
        if (this.state.rift.timeLeft <= 0) {
          this.state.rift.failed = true;
          pushNotice(
            this.state,
            this.state.rift.mode === 'demon_square'
              ? '恶魔广场挑战超时！可随时退出返回勇者庇护城。'
              : `深渊秘境第 ${this.state.rift.tier} 层挑战超时！可随时退出返回勇者庇护城。`,
            'danger',
          );
        } else if (this.state.rift.mode === 'demon_square') {
          const curWave = this.state.rift.wave ?? 1;
          const maxWaves = this.state.rift.maxWaves ?? 5;
          if (this.state.enemies.length === 0) {
            // Wave cleared!
            player.wingMaterials.feathers += 1;
            if (curWave === 3) {
              player.gold += 350;
              player.gems.ruby = (player.gems.ruby ?? 0) + 1;
              pushNotice(this.state, '第 3 波黄金哥布林全灭！额外斩获 350 金币 + 1 赤炎红宝石 + 1 洛克之羽！', 'gold');
            }
            if (curWave >= maxWaves) {
              this.state.rift.cleared = true;
              this.state.rift.progress = 100;
              this.state.rift.clearTime = Math.max(
                1,
                Math.round((this.state.rift.maxTime - this.state.rift.timeLeft) * 10) / 10,
              );
              this.state.rift.rank =
                this.state.rift.clearTime <= 75 ? 'S' : this.state.rift.clearTime <= 125 ? 'A' : 'B';
              player.wingMaterials.feathers += 3;
              player.wingMaterials.mayaGems += 2;
              player.gems.shadow_rune = (player.gems.shadow_rune ?? 0) + 1;
              const legReward = generateEquipment(Math.max(4, player.level + 1), 'legendary');
              this.state.loots.push({
                id: nextEngineId('ds_leg'),
                x: RIFT_ARENA.centerX,
                y: RIFT_ARENA.centerY,
                vx: 0,
                vy: 0,
                age: 0,
                kind: 'equipment',
                item: legReward,
              });
              this.state.loots.push({
                id: nextEngineId('ds_gem'),
                x: RIFT_ARENA.centerX + 52,
                y: RIFT_ARENA.centerY + 24,
                vx: 0,
                vy: 0,
                age: 0,
                kind: 'gem',
                gemKind: 'shadow_rune',
              });
              pushSound(this.state, 'level_up');
              pushSound(this.state, 'loot_legendary');
              pushNotice(
                this.state,
                `恶魔广场 5 波血潮通关（评级 ${this.state.rift.rank}）！获得 +3 洛克之羽、+2 玛雅宝石、冥界暗影符文与传奇装备！`,
                'legendary',
              );
              this.saveGame();
            } else {
              const nextWave = curWave + 1;
              this.state.rift.wave = nextWave;
              this.state.rift.progress = Math.round(((nextWave - 1) / maxWaves) * 100);
              this.spawnDemonSquareWave(nextWave);
              pushSound(this.state, 'quest_complete');
              pushNotice(
                this.state,
                `第 ${curWave} 波击破（+1 洛克之羽）！第 ${nextWave}/${maxWaves} 波魔潮来袭！`,
                'gold',
              );
            }
          }
        } else if (
          !this.state.rift.guardianSpawned &&
          this.state.enemies.length < 7
        ) {
          this.spawnRiftWave(this.state.rift.tier, 5, RIFT_ARENA.radius * 0.58);
        }
      }
    } else {
      // Zone transition detection
      const newZone = getZoneAt(player.x, player.y);
      if (newZone !== this.state.currentZone) {
        this.state.currentZone = newZone;
        this.state.zoneBanner = {
          title: ZONES[newZone].name,
          subtitle: ZONES[newZone].subtitle,
          timer: 3.0,
        };
      }

      // Safe zone fast regen vs wilderness gentle regen (only while alive)
      if (player.hp > 0) {
        if (ZONES[this.state.currentZone].safeZone) {
          player.hp = Math.min(player.stats.maxHp, player.hp + player.stats.maxHp * 0.2 * clampedDt);
          player.mp = Math.min(player.stats.maxMp, player.mp + player.stats.maxMp * 0.24 * clampedDt);
        } else {
          player.hp = Math.min(player.stats.maxHp, player.hp + player.stats.maxHp * 0.015 * clampedDt);
          player.mp = Math.min(player.stats.maxMp, player.mp + player.stats.maxMp * 0.035 * clampedDt);
        }
      }

      // Waypoint auto-unlock on proximity
      for (const wp of this.state.waypoints) {
        if (player.unlockedWaypoints.includes(wp.id)) continue;
        if (Math.hypot(player.x - wp.x, player.y - wp.y) <= wp.radius + 78) {
          player.unlockedWaypoints.push(wp.id);
          pushSound(this.state, 'teleport');
          spawnParticles(this.state, wp.x, wp.y, wp.color, 20, 130, 4.5);
          spawnFloatingText(this.state, wp.x, wp.y - 38, `解锁传送阵：${wp.name}`, '#ffe27a', 1.2);
          pushNotice(this.state, `已激活「${wp.name}」传送古阵！按 M 可随时传送。`, 'gold');
          this.saveGame();
        }
      }

      // Auto-trigger unopened chests, shrines & herbs when walking directly onto them (fishing requires explicit cast)
      for (const inter of this.state.interactables) {
        if (inter.opened || inter.kind === 'fishing_spot') continue;
        if (Math.hypot(player.x - inter.x, player.y - inter.y) <= 52) {
          this.activateInteractable(inter);
        }
      }
    }

    // Ground loot bounce physics & gold/potion auto-magnet
    for (let i = this.state.loots.length - 1; i >= 0; i -= 1) {
      const loot = this.state.loots[i];
      loot.age += clampedDt;
      loot.x += loot.vx * clampedDt;
      loot.y += loot.vy * clampedDt;
      loot.vx *= Math.pow(0.02, clampedDt);
      loot.vy *= Math.pow(0.02, clampedDt);
      loot.x = Math.max(24, Math.min(this.state.worldWidth - 24, loot.x));
      loot.y = Math.max(24, Math.min(this.state.worldHeight - 24, loot.y));

      const dist = Math.hypot(player.x - loot.x, player.y - loot.y);
      if (loot.kind === 'gold' && loot.age > 0.22 && dist <= 185) {
        if (dist <= 34) {
          this.pickupLootById(loot.id);
          continue;
        }
        const pull = 360 * clampedDt;
        loot.x += ((player.x - loot.x) / Math.max(1, dist)) * pull;
        loot.y += ((player.y - loot.y) / Math.max(1, dist)) * pull;
      } else if (
        (loot.kind === 'hp_potion' || loot.kind === 'mp_potion' || loot.kind === 'gem') &&
        loot.age > 0.3 &&
        dist <= 56
      ) {
        this.pickupLootById(loot.id);
      }
    }

    // World camps, enemies & combat systems
    const wasRiftCleared = this.state.rift.cleared;
    const prevLevel = player.level;
    updateWorldCampsAndEnemies(
      this.state,
      clampedDt,
      (enemy, dmg) => {
        damagePlayer(this.state, enemy, dmg);
      },
      (enemy) => {
        spawnEnemyProjectile(this.state, enemy);
      },
    );
    updateCombatSystems(this.state, clampedDt);
    if ((!wasRiftCleared && this.state.rift.cleared) || player.level > prevLevel) {
      this.saveGame({ immediateCloud: true });
    }

    // Player death safe respawn in Sanctuary
    if (player.hp <= 0) {
      if (this.state.rift.active) {
        this.state.rift.failed = true;
        player.hp = player.stats.maxHp;
        player.mp = player.stats.maxMp;
        player.invulnTimer = 2.0;
        this.exitRift();
        this.state.respawnBannerTimer = 3.5;
        pushNotice(this.state, '你在深渊秘境中重伤倒下，灵魂已安全传回勇者庇护城并完全恢复！', 'danger');
      } else {
        player.x = SANCTUARY_SPAWN_X;
        player.y = SANCTUARY_SPAWN_Y;
        player.vx = 0;
        player.vy = 0;
        player.hp = player.stats.maxHp;
        player.mp = player.stats.maxMp;
        player.invulnTimer = 2.0;
        this.state.currentZone = 'sanctuary';
        this.state.moveTarget = null;
        this.state.selectedTargetId = null;
        this.state.respawnBannerTimer = 3.5;
        this.state.zoneBanner = {
          title: ZONES.sanctuary.name,
          subtitle: '灵魂重塑 · 生命与法力已完全恢复',
          timer: 3.0,
        };
        this.state.effects.push({
          id: nextEngineId('efx'),
          kind: 'teleport',
          x: player.x,
          y: player.y,
          radius: 100,
          color: '#ffe07d',
          timer: 0.8,
          maxTimer: 0.8,
          fromPlayer: true,
        });
        pushSound(this.state, 'teleport');
        pushNotice(this.state, '你已重伤倒下，灵魂被圣光传送回勇者庇护城并完全恢复！', 'danger');
      }
    }

    // Periodic autosave (fast 3s cadence + immediate on progress)
    this.autosaveTimer += clampedDt;
    if (this.autosaveTimer >= AUTOSAVE_INTERVAL_SEC) {
      this.autosaveTimer = 0;
      this.saveGame();
    }
  }

  public applyQaScene(scene: QaSceneId): void {
    this.qaMode = true;
    const rng = createSeededRng(scene.charCodeAt(0) * 977 + scene.length * 131);

    const equipLoadout = (
      level: number,
      slots: Partial<
        Record<EquipSlot, { rarity: ItemRarity; enhance?: number; setId?: ItemSetId }>
      >,
    ): void => {
      const player = this.state.player;
      player.equipment = {};
      for (const slot of EQUIP_SLOTS) {
        const spec = slots[slot];
        if (!spec) continue;
        let item = generateEquipment(level, spec.rarity, slot, rng, spec.setId);
        const enh = spec.enhance ?? 0;
        for (let i = 0; i < enh; i += 1) {
          const upgraded = enhanceItem(item, () => 0);
          item = upgraded.item;
        }
        player.equipment[slot] = item;
      }
      player.stats = computePlayerStats(player);
      player.hp = player.stats.maxHp;
      player.mp = player.stats.maxMp;
    };

    const setLevel = (level: number): void => {
      const player = this.state.player;
      const cls = HERO_CLASSES[player.classId];
      player.level = level;
      player.exp = Math.round(expForLevel(level) * 0.42);
      player.expToNext = expForLevel(level);
      const gained = Math.max(0, level - 1) * 5;
      player.attrs = { ...cls.baseStats };
      player.attrs[cls.primaryAttr] += Math.round(gained * 0.65);
      player.attrs.vit += Math.round(gained * 0.35);
      player.unspentAttrPoints = 3;
      player.unspentSkillPoints = 3;
      if (player.classId === 'warrior') {
        player.skillTree = { w_blade_1: 2, w_blade_2: 1, w_storm_1: 1 };
      } else if (player.classId === 'mage') {
        player.skillTree = { m_pyro_1: 2, m_pyro_2: 1, m_thunder_1: 1 };
      } else {
        player.skillTree = { s_legion_1: 2, s_legion_2: 1, s_curse_1: 2 };
      }
    };

    switch (scene) {
      case 'title': {
        this.state = this.createWorldState('warrior', false);
        this.state.activeModal = 'none';
        break;
      }

      case 'town': {
        this.state = this.createWorldState('warrior', true, '裂魂战神');
        setLevel(8);
        this.state.player.x = 760;
        this.state.player.y = 795;
        this.state.player.gold = 1860;
        this.state.player.unlockedWaypoints = ['sanctuary', 'darkwood'];
        equipLoadout(8, {
          weapon: { rarity: 'legendary', enhance: 3 },
          helmet: { rarity: 'rare', enhance: 2 },
          armor: { rarity: 'epic', enhance: 2 },
          gloves: { rarity: 'magic' },
          boots: { rarity: 'rare' },
          ring: { rarity: 'magic' },
        });
        this.state.currentZone = 'sanctuary';
        this.state.zoneBanner = null;
        break;
      }

      case 'combat': {
        this.state = this.createWorldState('mage', true, '奥术毁灭者');
        setLevel(10);
        const px = 2360;
        const py = 720;
        this.state.player.x = px;
        this.state.player.y = py;
        this.state.player.facing = 0.15;
        this.state.player.gold = 2450;
        this.state.player.unlockedWaypoints = ['sanctuary', 'darkwood'];
        equipLoadout(10, {
          weapon: { rarity: 'epic', enhance: 4 },
          helmet: { rarity: 'rare' },
          armor: { rarity: 'rare' },
          amulet: { rarity: 'epic' },
          ring: { rarity: 'legendary' },
        });
        const frenzyMeta = SHRINE_META.frenzy;
        this.state.player.activeBuffs = [
          {
            kind: 'frenzy',
            name: frenzyMeta.name,
            description: frenzyMeta.description,
            color: frenzyMeta.color,
            timer: 18,
            maxTimer: frenzyMeta.duration,
          },
        ];
        this.state.player.killStreak = 18;
        this.state.player.killStreakTimer = 5.4;
        this.state.player.bestKillStreak = 18;
        this.state.player.talents = {
          arcane_flow: 3,
          executioner: 2,
          treasure_hunter: 2,
        };
        this.state.player.unspentTalentPoints = 3;
        this.state.player.stats = computePlayerStats(this.state.player);
        this.state.player.hp = Math.round(this.state.player.stats.maxHp * 0.84);
        this.state.player.mp = Math.round(this.state.player.stats.maxMp * 0.72);
        this.state.currentZone = 'darkwood';
        this.state.zoneBanner = null;
        spawnCombatDecal(this.state, 'scorch', px + 205, py + 25, 108);
        spawnCombatDecal(this.state, 'blood', px + 175, py - 35, 34);
        spawnCombatDecal(this.state, 'frost', px + 95, py + 40, 74);

        // Stage unopened shrine & chest nearby for M2 visual QA
        const dwShrine = this.state.interactables.find((i) => i.id === 'shrine_dw_1');
        if (dwShrine) {
          dwShrine.x = px - 125;
          dwShrine.y = py - 88;
          dwShrine.opened = false;
          dwShrine.respawnTimer = 0;
        }
        const dwChest = this.state.interactables.find((i) => i.id === 'chest_dw_1');
        if (dwChest) {
          dwChest.x = px + 62;
          dwChest.y = py - 118;
          dwChest.opened = false;
          dwChest.respawnTimer = 0;
        }

        // Place active darkwood enemies + a molten elite around the battle
        const moltenElite = spawnEnemyFromTemplate('cursed_knight', px + 175, py - 35, 'molten');
        moltenElite.zone = 'darkwood';
        moltenElite.hp = Math.round(moltenElite.maxHp * 0.58);
        moltenElite.hitFlash = 0.14;

        const battleCoords: Array<[string, number, number, number]> = [
          ['goblin', px + 220, py + 38, 0.42],
          ['wolf', px + 148, py + 95, 0.7],
          ['goblin', px + 265, py - 18, 0.65],
          ['wolf', px - 115, py + 78, 0.8],
        ];
        const stagedEnemies = [
          moltenElite,
          ...battleCoords.map(([tplId, ex, ey, hpRatio]) => {
            const e = spawnEnemyFromTemplate(tplId, ex, ey);
            e.hp = Math.round(e.maxHp * hpRatio);
            e.hitFlash = 0.12;
            return e;
          }),
        ];
        this.state.enemies.push(...stagedEnemies);
        this.state.selectedTargetId = stagedEnemies[0].id;

        // Active fireball projectile + lightning bolt + meteor zone
        this.state.projectiles.push({
          id: nextEngineId('qa_proj'),
          fromPlayer: true,
          x: px + 88,
          y: py - 18,
          vx: 480,
          vy: -110,
          radius: 13,
          damage: 2.1,
          color: '#ff6a26',
          glowColor: '#ffe07d',
          life: 0.7,
          maxLife: 1.0,
          pierce: 0,
          hitIds: [],
          splashRadius: 90,
        });
        this.state.effects.push(
          {
            id: nextEngineId('qa_fx'),
            kind: 'lightning_bolt',
            x: px,
            y: py,
            targetX: stagedEnemies[0].x,
            targetY: stagedEnemies[0].y,
            radius: 22,
            color: '#7ab6ff',
            timer: 0.3,
            maxTimer: 0.38,
            fromPlayer: true,
          },
          {
            id: nextEngineId('qa_fx'),
            kind: 'meteor',
            x: px + 205,
            y: py + 25,
            radius: 145,
            color: '#ff421c',
            timer: 3.1,
            maxTimer: 4.0,
            tickTimer: 0.3,
            dps: 1.15,
            fromPlayer: true,
          },
        );
        spawnFloatingText(this.state, stagedEnemies[0].x, stagedEnemies[0].y - 32, '暴击 368', '#ffd447', 1.35);
        spawnFloatingText(this.state, stagedEnemies[1].x, stagedEnemies[1].y - 26, '214', '#ffffff', 1.05);
        spawnParticles(this.state, stagedEnemies[0].x, stagedEnemies[0].y, '#ff9a3c', 18, 120, 4.5);

        // Nearby loot drops
        this.state.loots.push(
          {
            id: nextEngineId('qa_loot'),
            x: px + 85,
            y: py + 95,
            vx: 0,
            vy: 0,
            age: 1.5,
            kind: 'gold',
            amount: 88,
          },
          {
            id: nextEngineId('qa_loot'),
            x: px + 125,
            y: py + 120,
            vx: 0,
            vy: 0,
            age: 1.5,
            kind: 'equipment',
            item: generateEquipment(10, 'rare', 'ring', rng),
          },
        );
        break;
      }

      case 'loot': {
        this.state = this.createWorldState('summoner', true, '冥界契约者');
        setLevel(12);
        const px = 920;
        const py = 2580;
        this.state.player.x = px;
        this.state.player.y = py;
        this.state.player.gold = 3420;
        this.state.player.unlockedWaypoints = ['sanctuary', 'darkwood', 'bonegrave'];
        equipLoadout(12, {
          weapon: { rarity: 'legendary', enhance: 4 },
          armor: { rarity: 'epic', enhance: 2 },
          boots: { rarity: 'rare' },
          ring: { rarity: 'epic' },
        });
        this.state.player.skillTree = {
          s_legion_1: 2,
          s_legion_2: 1,
          s_curse_1: 2,
          s_pact_1: 1,
        };
        this.state.player.unspentSkillPoints = 3;
        this.state.player.stats = computePlayerStats(this.state.player);
        this.state.player.hp = this.state.player.stats.maxHp;
        this.state.player.mp = this.state.player.stats.maxMp;
        this.state.currentZone = 'bonegrave';
        this.state.zoneBanner = null;

        // Dramatic semicircle of all 5 rarities + gold piles + potions
        const rarities: ItemRarity[] = ['common', 'magic', 'rare', 'epic', 'legendary'];
        const slots: EquipSlot[] = ['boots', 'gloves', 'helmet', 'armor', 'weapon'];
        const lootDrops: GroundLoot[] = rarities.map((rarity, i) => {
          const angle = -Math.PI * 0.8 + (i / (rarities.length - 1)) * Math.PI * 0.85;
          return {
            id: nextEngineId('qa_loot'),
            x: Math.round(px + Math.cos(angle) * 145),
            y: Math.round(py + Math.sin(angle) * 105),
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'equipment',
            item: generateEquipment(12, rarity, slots[i], rng),
          };
        });
        lootDrops.push(
          {
            id: nextEngineId('qa_loot'),
            x: px - 95,
            y: py + 72,
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'gold',
            amount: 320,
          },
          {
            id: nextEngineId('qa_loot'),
            x: px + 18,
            y: py + 95,
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'gold',
            amount: 540,
          },
          {
            id: nextEngineId('qa_loot'),
            x: px + 110,
            y: py + 68,
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'hp_potion',
            amount: 2,
          },
        );
        this.state.loots.push(...lootDrops);

        // Summon full undead/infernal legion: wolf + skeleton_guard + infernal_golem
        this.state.summons.push(
          {
            id: nextEngineId('qa_wolf'),
            kind: 'wolf',
            name: '幽冥灵狼',
            x: px - 74,
            y: py + 18,
            facing: 0,
            radius: 18,
            hp: 520,
            maxHp: 520,
            atk: 72,
            attackTimer: 0,
            lifeTimer: 26,
            maxLife: 32,
          },
          {
            id: nextEngineId('qa_skel'),
            kind: 'skeleton_guard',
            name: '白骨卫士',
            x: px + 76,
            y: py + 16,
            facing: 0,
            radius: 20,
            hp: 680,
            maxHp: 680,
            atk: 82,
            attackTimer: 0,
            lifeTimer: 26,
            maxLife: 32,
          },
          {
            id: nextEngineId('qa_golem'),
            kind: 'infernal_golem',
            name: '深渊炎魔',
            x: px - 14,
            y: py - 74,
            facing: Math.PI * 0.5,
            radius: 26,
            hp: 1120,
            maxHp: 1120,
            atk: 126,
            attackTimer: 0,
            lifeTimer: 30,
            maxLife: 35,
          },
        );
        break;
      }

      case 'inventory': {
        this.state = this.createWorldState('warrior', true, '裂魂战神');
        setLevel(12);
        this.state.player.x = 760;
        this.state.player.y = 805;
        this.state.player.gold = 4850;
        this.state.player.kills = 86;
        this.state.player.bossKills = 3;
        this.state.player.legendaryDrops = 4;
        this.state.player.unlockedWaypoints = ['sanctuary', 'darkwood', 'bonegrave'];
        equipLoadout(12, {
          weapon: { rarity: 'legendary', enhance: 5, setId: 'crimson_warlord' },
          helmet: { rarity: 'epic', enhance: 3, setId: 'crimson_warlord' },
          armor: { rarity: 'epic', enhance: 4, setId: 'crimson_warlord' },
          gloves: { rarity: 'rare', enhance: 2 },
          boots: { rarity: 'rare', enhance: 2 },
          amulet: { rarity: 'epic', enhance: 3 },
          ring: { rarity: 'legendary', enhance: 3 },
        });

        const bagSpecs: Array<[ItemRarity, EquipSlot, number, ItemSetId?]> = [
          ['legendary', 'gloves', 13, 'crimson_warlord'],
          ['legendary', 'amulet', 12, 'arcane_tempest'],
          ['epic', 'armor', 12],
          ['epic', 'helmet', 11],
          ['epic', 'ring', 12],
          ['rare', 'weapon', 11],
          ['rare', 'gloves', 10],
          ['rare', 'boots', 10],
          ['rare', 'ring', 11],
          ['magic', 'helmet', 9],
          ['magic', 'armor', 9],
          ['magic', 'boots', 8],
          ['common', 'gloves', 8],
          ['common', 'weapon', 7],
        ];
        this.state.player.inventory = bagSpecs.map(([r, s, lv, setId]) =>
          generateEquipment(lv, r, s, rng, setId),
        );
        if (this.state.player.inventory[0]) {
          this.state.player.inventory[0].locked = true;
        }
        this.state.player.unlockedTitles = [
          'novice_hunter',
          'slaughter_king',
          'boss_slayer',
          'legend_collector',
        ];
        this.state.player.activeTitle = 'boss_slayer';
        this.state.player.stats = computePlayerStats(this.state.player);
        this.state.player.hp = this.state.player.stats.maxHp;
        this.state.player.mp = this.state.player.stats.maxMp;
        this.state.activeModal = 'inventory';
        this.state.currentZone = 'sanctuary';
        this.state.zoneBanner = null;
        break;
      }

      case 'boss': {
        this.state = this.createWorldState('warrior', true, '裂魂战神');
        setLevel(18);
        const bossX = 3840;
        const bossY = 3840;
        this.state.player.x = bossX - 135;
        this.state.player.y = bossY + 38;
        this.state.player.facing = Math.atan2(bossY - this.state.player.y, bossX - this.state.player.x);
        this.state.player.gold = 9600;
        this.state.player.unlockedWaypoints = [
          'sanctuary',
          'darkwood',
          'bonegrave',
          'lavacavern',
        ];
        equipLoadout(18, {
          weapon: { rarity: 'legendary', enhance: 7 },
          helmet: { rarity: 'epic', enhance: 5 },
          armor: { rarity: 'legendary', enhance: 6 },
          gloves: { rarity: 'epic', enhance: 4 },
          boots: { rarity: 'epic', enhance: 4 },
          amulet: { rarity: 'legendary', enhance: 5 },
          ring: { rarity: 'legendary', enhance: 5 },
        });
        this.state.player.talents = {
          brutal_force: 4,
          executioner: 3,
          blood_pact: 3,
          iron_bastion: 3,
        };
        this.state.player.unspentTalentPoints = 3;
        this.state.player.unlockedTitles = [
          'novice_hunter',
          'slaughter_king',
          'boss_slayer',
          'legend_collector',
        ];
        this.state.player.activeTitle = 'boss_slayer';
        this.state.player.stats = computePlayerStats(this.state.player);
        this.state.player.hp = Math.round(this.state.player.stats.maxHp * 0.78);
        this.state.player.mp = Math.round(this.state.player.stats.maxMp * 0.65);
        this.state.currentZone = 'lavacavern';
        this.state.zoneBanner = null;
        spawnCombatDecal(this.state, 'scorch', bossX - 65, bossY + 24, 96);
        spawnCombatDecal(this.state, 'blood', bossX + 18, bossY - 12, 42);

        // Ensure abyss_lord is positioned cleanly at ~66% HP with active telegraph ring
        this.state.enemies = this.state.enemies.filter((e) => e.templateId !== 'abyss_lord');
        const boss = spawnEnemyFromTemplate('abyss_lord', bossX, bossY);
        boss.hp = Math.round(boss.maxHp * 0.66);
        boss.bossPhase = 2;
        boss.hitFlash = 0.14;
        boss.telegraph = {
          x: this.state.player.x + 36,
          y: this.state.player.y - 10,
          radius: 138,
          timer: 0.92,
          maxTimer: 1.5,
        };
        this.state.enemies.push(boss);
        this.state.selectedTargetId = boss.id;
        this.state.player.basicAttackCd = 1.5;
        this.state.player.attackAnim = 0.18;

        this.state.effects.push({
          id: nextEngineId('qa_fx'),
          kind: 'slash_arc',
          x: this.state.player.x,
          y: this.state.player.y,
          angle: this.state.player.facing,
          radius: 145,
          color: '#ff9642',
          timer: 0.25,
          maxTimer: 0.32,
          fromPlayer: true,
        });
        spawnParticles(this.state, boss.x, boss.y, '#ff5e1f', 26, 150, 5.5);
        spawnFloatingText(this.state, boss.x, boss.y - 62, '暴击 892', '#ffd447', 1.45);
        break;
      }

      case 'rift': {
        this.state = this.createWorldState('warrior', true, '赤月战神');
        setLevel(15);
        this.state.player.gold = 8240;
        this.state.player.highestRiftTier = 5;
        this.state.player.unlockedWaypoints = [
          'sanctuary',
          'darkwood',
          'bonegrave',
          'lavacavern',
        ];
        equipLoadout(15, {
          weapon: { rarity: 'legendary', enhance: 6, setId: 'crimson_warlord' },
          helmet: { rarity: 'epic', enhance: 4, setId: 'crimson_warlord' },
          armor: { rarity: 'legendary', enhance: 5, setId: 'crimson_warlord' },
          gloves: { rarity: 'epic', enhance: 4, setId: 'crimson_warlord' },
          boots: { rarity: 'epic', enhance: 3 },
          amulet: { rarity: 'legendary', enhance: 4 },
          ring: { rarity: 'legendary', enhance: 4 },
        });
        this.state.player.unlockedTitles = [
          'novice_hunter',
          'slaughter_king',
          'boss_slayer',
          'legend_collector',
          'rift_conqueror',
        ];
        this.state.player.activeTitle = 'rift_conqueror';
        this.state.player.stats = computePlayerStats(this.state.player);
        this.state.player.hp = Math.round(this.state.player.stats.maxHp * 0.82);
        this.state.player.mp = Math.round(this.state.player.stats.maxMp * 0.74);
        this.state.player.killStreak = 24;
        this.state.player.killStreakTimer = 5.1;
        this.state.player.bestKillStreak = 24;

        const cx = RIFT_ARENA.centerX;
        const cy = RIFT_ARENA.centerY;
        this.state.player.x = cx - 120;
        this.state.player.y = cy + 65;
        this.state.player.facing = Math.atan2(cy - 30 - this.state.player.y, cx + 40 - this.state.player.x);
        this.state.currentZone = 'lavacavern';
        this.state.zoneBanner = null;
        this.state.enemies = [];
        this.state.interactables = [];
        this.state.loots = [];

        this.state.rift = {
          active: true,
          tier: 5,
          progress: 100,
          timeLeft: 128,
          maxTime: RIFT_ARENA.timeLimitSec,
          guardianSpawned: true,
          cleared: false,
          failed: false,
          clearTime: 0,
          rank: null,
          returnPos: { x: 620, y: 860 },
        };

        const guardian = spawnScaledRiftEnemy('abyss_lord', 5, cx + 45, cy - 30, true, rng);
        guardian.hp = Math.round(guardian.maxHp * 0.58);
        guardian.bossPhase = 2;
        guardian.hitFlash = 0.14;
        guardian.telegraph = {
          x: this.state.player.x + 42,
          y: this.state.player.y - 18,
          radius: 132,
          timer: 0.95,
          maxTimer: 1.5,
        };
        this.state.enemies.push(guardian);
        this.state.selectedTargetId = guardian.id;

        this.state.effects.push(
          {
            id: nextEngineId('qa_fx'),
            kind: 'nova',
            x: guardian.x,
            y: guardian.y,
            radius: 110,
            color: '#ff6e42',
            timer: 0.3,
            maxTimer: 0.36,
            fromPlayer: true,
          },
          {
            id: nextEngineId('qa_fx'),
            kind: 'slash_arc',
            x: this.state.player.x,
            y: this.state.player.y,
            angle: this.state.player.facing,
            radius: 145,
            color: '#ff9642',
            timer: 0.24,
            maxTimer: 0.32,
            fromPlayer: true,
          },
        );
        spawnParticles(this.state, guardian.x, guardian.y, '#ff6e42', 26, 150, 5.5);
        spawnFloatingText(this.state, guardian.x, guardian.y - 62, '暴击 1124', '#ffd447', 1.45);

        // Epic & Legendary set loot nearby
        this.state.loots.push(
          {
            id: nextEngineId('qa_loot'),
            x: cx - 195,
            y: cy + 128,
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'equipment',
            item: generateEquipment(16, 'legendary', 'weapon', rng, 'crimson_warlord'),
          },
          {
            id: nextEngineId('qa_loot'),
            x: cx - 140,
            y: cy + 162,
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'equipment',
            item: generateEquipment(16, 'epic', 'helmet', rng, 'arcane_tempest'),
          },
          {
            id: nextEngineId('qa_loot'),
            x: cx - 72,
            y: cy + 150,
            vx: 0,
            vy: 0,
            age: 2.0,
            kind: 'gold',
            amount: 460,
          },
        );
        break;
      }
    }
  }
}
