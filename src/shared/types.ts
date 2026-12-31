export type HeroClassId = 'warrior' | 'mage' | 'summoner';

export type SummonKind = 'wolf' | 'skeleton_guard' | 'infernal_golem';

export type SkillBranchId =
  | 'w_blade'
  | 'w_bastion'
  | 'w_storm'
  | 'm_pyro'
  | 'm_frost'
  | 'm_thunder'
  | 's_legion'
  | 's_curse'
  | 's_pact';

export interface StoryState {
  chapterIndex: number;
  progress: number;
  completedAll: boolean;
}

export type ZoneId = 'sanctuary' | 'darkwood' | 'bonegrave' | 'lavacavern';

export type ItemRarity = 'common' | 'magic' | 'rare' | 'epic' | 'legendary';

export type GemKind = 'ruby' | 'sapphire' | 'emerald' | 'shadow_rune';

export type WingTier = 0 | 1 | 2 | 3;

export interface WingMaterialBag {
  feathers: number;
  mayaGems: number;
}

export interface WingTierDefinition {
  tier: 1 | 2 | 3;
  name: string;
  subtitle: string;
  color: string;
  feathersCost: number;
  mayaCost: number;
  goldCost: number;
  atkPct: number;
  maxHp: number;
  moveSpeed: number;
  critRate: number;
  cdr: number;
  bonusText: string;
}

export interface GemDefinition {
  id: GemKind;
  name: string;
  glyph: string;
  color: string;
  glow: string;
  desc: string;
  bonuses: ItemAffix[];
}

export type EquipSlot =
  | 'weapon'
  | 'helmet'
  | 'armor'
  | 'gloves'
  | 'boots'
  | 'amulet'
  | 'ring';

export type StatKey =
  | 'atk'
  | 'def'
  | 'maxHp'
  | 'maxMp'
  | 'critRate'
  | 'critDmg'
  | 'lifeSteal'
  | 'moveSpeed'
  | 'atkSpeed'
  | 'cdr';

export type PrimaryAttrKey = 'str' | 'agi' | 'int' | 'vit';

export type EnemyTier = 'normal' | 'elite' | 'boss';

export type EliteModifier = 'frenzied' | 'vampiric' | 'swift' | 'fortified' | 'molten';

export type ShrineKind = 'frenzy' | 'haste' | 'fortune';

export interface ActiveBuff {
  kind: ShrineKind;
  name: string;
  description: string;
  color: string;
  timer: number;
  maxTimer: number;
}

export type LifeMaterialId =
  | 'moonleaf'
  | 'emerald_moss'
  | 'ghost_orchid'
  | 'dragon_bloom'
  | 'silver_trout'
  | 'jade_koi'
  | 'abyss_eel'
  | 'crimson_arowana';

export interface LifeMaterialDefinition {
  id: LifeMaterialId;
  name: string;
  kind: 'herb' | 'fish';
  rarity: ItemRarity;
  zone: ZoneId;
  color: string;
  desc: string;
}

export interface LifeSkillsState {
  herbalismLv: number;
  herbalismXp: number;
  fishingLv: number;
  fishingXp: number;
  alchemyLv: number;
  alchemyXp: number;
}

export interface LifeStats {
  herbsGathered: number;
  fishCaught: number;
  potionsBrewed: number;
  maxEnhanceReached: number;
  rareFishCaught: number;
}

export type AlchemyRecipeId =
  | 'elixir_vitality'
  | 'elixir_mana'
  | 'elixir_fury'
  | 'elixir_iron'
  | 'dish_koi_soup'
  | 'elixir_dragon';

export interface AlchemyRecipeDefinition {
  id: AlchemyRecipeId;
  name: string;
  kind: 'potion' | 'elixir' | 'dish';
  color: string;
  desc: string;
  ingredients: Array<{ id: LifeMaterialId; qty: number }>;
  goldCost: number;
  alchemyXp: number;
  hpPotionsGain?: number;
  mpPotionsGain?: number;
  buffKind?: ShrineKind;
  buffName?: string;
  buffDesc?: string;
  buffDuration?: number;
  fullRestore?: boolean;
}

export type AchievementCategory = 'combat' | 'exploration' | 'gear' | 'life';

export type TavernMealId = 'darkmoon_ale' | 'roasted_venison' | 'golden_seafood_stew';

export interface TavernMealDefinition {
  id: TavernMealId;
  name: string;
  subtitle: string;
  desc: string;
  goldCost: number;
  color: string;
  buffKind: ShrineKind;
  buffName: string;
  buffDesc: string;
  buffDuration: number;
  restoreHp: boolean;
  restoreMp: boolean;
}

export interface TavernBountyState {
  id: string;
  title: string;
  description: string;
  kind: 'kill_any' | 'kill_zone' | 'gather_herb' | 'catch_fish';
  targetZone?: ZoneId;
  requiredCount: number;
  progress: number;
  rewardGold: number;
  rewardExp: number;
  rewardRarity: ItemRarity;
  rewardMaterial?: { id: LifeMaterialId; qty: number };
  completed: boolean;
  completedCount: number;
}

export interface FishingSessionState {
  active: boolean;
  spotId: string;
  spotName: string;
  zone: ZoneId;
  cursor: number;
  dir: 1 | -1;
  speed: number;
  sweetStart: number;
  sweetEnd: number;
  perfectStart: number;
  perfectEnd: number;
  elapsed: number;
  maxDuration: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  points: number;
  target: number;
  metric:
    | 'kills'
    | 'boss_kills'
    | 'best_streak'
    | 'waypoints'
    | 'story_chapter'
    | 'rift_tier'
    | 'gold'
    | 'legendaries'
    | 'max_enhance'
    | 'herbs_gathered'
    | 'fish_caught'
    | 'potions_brewed'
    | 'side_quests_claimed';
  rewardGold: number;
  rewardExp: number;
  rewardRarity?: ItemRarity;
  rewardTitle?: TitleId;
  rewardMaterial?: { id: LifeMaterialId; qty: number };
}

export interface WorldInteractable {
  id: string;
  kind: 'chest' | 'shrine' | 'herb' | 'fishing_spot';
  shrineKind?: ShrineKind;
  herbMaterial?: LifeMaterialId;
  zone: ZoneId;
  name: string;
  x: number;
  y: number;
  radius: number;
  opened: boolean;
  respawnTimer: number;
  respawnDelay: number;
}

export type QaSceneId = 'title' | 'town' | 'combat' | 'loot' | 'inventory' | 'boss' | 'rift';

export type ItemSetId = 'crimson_warlord' | 'arcane_tempest' | 'shadow_stalker';

export type TalentId =
  | 'brutal_force'
  | 'executioner'
  | 'arcane_flow'
  | 'blood_pact'
  | 'iron_bastion'
  | 'treasure_hunter';

export type TitleId =
  | 'novice_hunter'
  | 'slaughter_king'
  | 'boss_slayer'
  | 'legend_collector'
  | 'rift_conqueror'
  | 'rich_tycoon'
  | 'master_alchemist'
  | 'grand_angler'
  | 'sanctuary_polymath';

export interface PlayerSettings {
  autoHpPotionThreshold: number; // 0 = off, or 35 / 50 / 65 (%)
  autoMpPotionThreshold: number; // 0 = off, or 30 / 50 (%)
  autoSalvageRarity: 'none' | 'common' | 'magic';
  compactDamageText: boolean;
  enableBloom?: boolean;
  enableTouchControls?: boolean;
}

export interface CombatDecal {
  id: string;
  kind: 'scorch' | 'blood' | 'frost';
  x: number;
  y: number;
  radius: number;
  angle: number;
  life: number;
  maxLife: number;
}

export interface ActiveSetBonus {
  setId: ItemSetId;
  name: string;
  count: number;
  has2pc: boolean;
  has4pc: boolean;
}

export interface RiftState {
  active: boolean;
  mode?: 'rift' | 'demon_square';
  wave?: number;
  maxWaves?: number;
  tier: number;
  progress: number;
  timeLeft: number;
  maxTime: number;
  guardianSpawned: boolean;
  cleared: boolean;
  failed: boolean;
  clearTime: number;
  rank: 'S' | 'A' | 'B' | null;
  returnPos: Vec2;
}

export type SoundEvent =
  | 'slash'
  | 'fireball'
  | 'lightning'
  | 'arrow'
  | 'hit'
  | 'crit'
  | 'loot_coin'
  | 'loot_rare'
  | 'loot_legendary'
  | 'level_up'
  | 'potion'
  | 'enhance_ok'
  | 'enhance_fail'
  | 'teleport'
  | 'quest_complete'
  | 'boss_roar';

export interface Vec2 {
  x: number;
  y: number;
}

export interface ItemAffix {
  stat: StatKey;
  label: string;
  value: number;
  isPercent?: boolean;
}

export interface EquipmentItem {
  id: string;
  name: string;
  slot: EquipSlot;
  rarity: ItemRarity;
  level: number;
  enhanceLevel: number;
  baseStat: ItemAffix;
  affixes: ItemAffix[];
  legendaryEffect?: string;
  setId?: ItemSetId;
  sockets?: (GemKind | null)[];
  locked?: boolean;
  powerScore: number;
  sellPrice: number;
  iconKey: string;
}

export interface GroundLoot {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  kind: 'gold' | 'hp_potion' | 'mp_potion' | 'equipment' | 'gem';
  amount?: number;
  item?: EquipmentItem;
  gemKind?: GemKind;
}

export interface SkillDefinition {
  id: string;
  key: '1' | '2' | '3' | '4';
  name: string;
  description: string;
  manaCost: number;
  cooldown: number;
  range: number;
  damageMultiplier: number;
  kind: 'melee_arc' | 'dash' | 'projectile' | 'nova' | 'lightning' | 'aoe_zone' | 'whirlwind' | 'summon' | 'multishot';
  color: string;
  accentColor: string;
  radius?: number;
  duration?: number;
  unlockLevel: number;
  iconGlyph: string;
}

export interface HeroClassConfig {
  id: HeroClassId;
  name: string;
  title: string;
  description: string;
  accentColor: string;
  primaryAttr: PrimaryAttrKey;
  baseStats: Record<PrimaryAttrKey, number>;
  baseHp: number;
  baseMp: number;
  baseAtk: number;
  baseDef: number;
  baseMoveSpeed: number;
  attackRange: number;
  attackCooldown: number;
  skills: SkillDefinition[];
}

export interface ComputedStats {
  maxHp: number;
  maxMp: number;
  atk: number;
  def: number;
  critRate: number;
  critDmg: number;
  lifeSteal: number;
  moveSpeed: number;
  atkSpeed: number;
  cdr: number;
  skillDmgBonus: number;
  activeSets: ActiveSetBonus[];
  powerScore: number;
}

export interface PlayerState {
  name: string;
  classId: HeroClassId;
  level: number;
  exp: number;
  expToNext: number;
  gold: number;
  hpPotions: number;
  mpPotions: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  radius: number;
  hp: number;
  mp: number;
  attrs: Record<PrimaryAttrKey, number>;
  unspentAttrPoints: number;
  talents: Partial<Record<TalentId, number>>;
  unspentTalentPoints: number;
  skillTree: Record<string, number>;
  unspentSkillPoints: number;
  equipment: Partial<Record<EquipSlot, EquipmentItem>>;
  inventory: EquipmentItem[];
  gems: Record<GemKind, number>;
  wingTier: WingTier;
  wingMaterials: WingMaterialBag;
  extractedPowers: string[];
  equippedPowers: string[];
  skillCooldowns: Record<string, number>;
  basicAttackCd: number;
  hitFlash: number;
  attackAnim: number;
  whirlwindTimer: number;
  invulnTimer: number;
  autoCombat: boolean;
  stats: ComputedStats;
  kills: number;
  bossKills: number;
  legendaryDrops: number;
  unlockedWaypoints: ZoneId[];
  activeBuffs: ActiveBuff[];
  killStreak: number;
  killStreakTimer: number;
  bestKillStreak: number;
  highestRiftTier: number;
  unlockedTitles: TitleId[];
  activeTitle: TitleId | null;
  guildLevel?: number;
  guildTag?: string | null;
  lifeMaterials?: Record<LifeMaterialId, number>;
  lifeSkills?: LifeSkillsState;
  lifeStats?: LifeStats;
  claimedAchievements?: string[];
  tavernBounty?: TavernBountyState | null;
  settings: PlayerSettings;
}

export interface EnemyTemplate {
  id: string;
  name: string;
  zone: ZoneId;
  tier: EnemyTier;
  level: number;
  maxHp: number;
  atk: number;
  def: number;
  moveSpeed: number;
  attackRange: number;
  attackCooldown: number;
  aggroRange: number;
  radius: number;
  expReward: number;
  goldMin: number;
  goldMax: number;
  bodyColor: string;
  accentColor: string;
  shape: 'goblin' | 'wolf' | 'treant' | 'skeleton' | 'necromancer' | 'knight' | 'bonelord' | 'imp' | 'golem' | 'abysslord';
  ranged?: boolean;
}

export interface EnemyEntity {
  id: string;
  templateId: string;
  name: string;
  zone: ZoneId;
  tier: EnemyTier;
  level: number;
  x: number;
  y: number;
  spawnX: number;
  spawnY: number;
  vx: number;
  vy: number;
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  moveSpeed: number;
  attackRange: number;
  attackCooldown: number;
  aggroRange: number;
  attackTimer: number;
  specialTimer: number;
  hitFlash: number;
  slowTimer: number;
  poisonTimer: number;
  poisonDps: number;
  stunTimer: number;
  bodyColor: string;
  accentColor: string;
  shape: EnemyTemplate['shape'];
  ranged: boolean;
  eliteModifier?: EliteModifier;
  bossPhase: number;
  telegraph?: {
    x: number;
    y: number;
    radius: number;
    timer: number;
    maxTimer: number;
  };
}

export interface SummonEntity {
  id: string;
  kind: SummonKind;
  name: string;
  x: number;
  y: number;
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  atk: number;
  attackTimer: number;
  lifeTimer: number;
  maxLife: number;
}

export interface ProjectileEntity {
  id: string;
  fromPlayer: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  color: string;
  glowColor: string;
  life: number;
  maxLife: number;
  pierce: number;
  hitIds: string[];
  splashRadius?: number;
  applySlow?: number;
  applyPoison?: number;
}

export interface GroundEffect {
  id: string;
  kind: 'meteor' | 'poison_cloud' | 'nova' | 'slash_arc' | 'lightning_bolt' | 'level_up' | 'teleport' | 'boss_slam';
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  angle?: number;
  radius: number;
  color: string;
  timer: number;
  maxTimer: number;
  tickTimer?: number;
  dps?: number;
  fromPlayer: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  id: string;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

export interface NpcEntity {
  id: string;
  name: string;
  role: 'blacksmith' | 'merchant' | 'bounty' | 'rift' | 'tavern';
  title: string;
  x: number;
  y: number;
  radius: number;
  color: string;
  greeting: string;
}

export interface WaypointEntity {
  id: ZoneId;
  name: string;
  x: number;
  y: number;
  radius: number;
  color: string;
}

export interface WorldObstacle {
  id: string;
  x: number;
  y: number;
  radius: number;
  kind: 'pillar' | 'tree' | 'rock' | 'ruin' | 'torch' | 'lava_vent';
  zone: ZoneId;
  blocksMovement: boolean;
}

export interface ZoneConfig {
  id: ZoneId;
  name: string;
  subtitle: string;
  minLevel: number;
  maxLevel: number;
  safeZone: boolean;
  bounds: { x: number; y: number; w: number; h: number };
  groundTint: string;
  ambientColor: string;
  ambientAlpha: number;
  waypoint: Vec2;
}

export interface QuestDefinition {
  id: string;
  title: string;
  description: string;
  category?: 'bounty' | 'side';
  actionKind?: 'gather_herb' | 'catch_fish' | 'brew_alchemy' | 'gather_ghost_orchid' | 'catch_rare_fish';
  targetZone?: ZoneId;
  targetTemplateId?: string;
  targetTier?: EnemyTier;
  requiredCount: number;
  rewardGold: number;
  rewardExp: number;
  rewardRarity?: ItemRarity;
  rewardMaterial?: { id: LifeMaterialId; qty: number };
}

export interface QuestProgress {
  id: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

export interface SpawnCamp {
  id: string;
  zone: ZoneId;
  x: number;
  y: number;
  radius: number;
  templateIds: string[];
  maxCount: number;
  respawnDelay: number;
  respawnTimer: number;
  bossCamp?: boolean;
}

export interface ToastNotice {
  id: string;
  text: string;
  tone: 'info' | 'gold' | 'legendary' | 'danger' | 'level';
  age: number;
}

export type ActiveModal = 'none' | 'inventory' | 'character' | 'skilltree' | 'story' | 'blacksmith' | 'merchant' | 'bounty' | 'worldmap' | 'rift' | 'settings' | 'leaderboard' | 'market' | 'worldboss' | 'guild' | 'alchemy' | 'achievements' | 'tavern';

export interface CloudSaveSummary {
  heroName: string;
  classId: HeroClassId;
  level: number;
  powerScore: number;
  highestRiftTier: number;
  kills: number;
  updatedAt: number;
}

export interface AccountState {
  status: 'guest' | 'authenticated' | 'offline';
  username: string | null;
  userId: string | null;
  cloudSyncedAt: number | null;
  cloudSyncing: boolean;
  /** True when gameplay state changed since the last confirmed cloud upload */
  cloudDirty?: boolean;
  hasCloudSave: boolean;
  cloudSaveSummary: CloudSaveSummary | null;
  lastAuthError: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
  powerScore: number;
  highestRiftTier: number;
  updatedAt: number;
}

export interface CharacterSlotSummary {
  slotId: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
  powerScore: number;
  highestRiftTier: number;
  zone: ZoneId;
  updatedAt: number;
}

export interface StoredCharacterSlot {
  slotId: string;
  payload: Omit<SavePayload, 'roster' | 'sharedStash'>;
  powerScore: number;
  updatedAt: number;
}

export interface LeaderboardInspectProfile {
  username: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
  powerScore: number;
  highestRiftTier: number;
  kills: number;
  bossKills: number;
  activeTitle: TitleId | null;
  equipment: Partial<Record<EquipSlot, EquipmentItem>>;
  skillTree: Record<string, number>;
  talents: Partial<Record<TalentId, number>>;
  updatedAt: number;
}

export interface MarketListing {
  id: string;
  sellerUserId: string;
  sellerUsername: string;
  sellerHeroName: string;
  item: EquipmentItem;
  price: number;
  createdAt: number;
}

export interface OnlineHeroPresence {
  sessionId: string;
  username: string | null;
  heroName: string;
  classId: HeroClassId;
  level: number;
  wingTier: WingTier;
  activeTitle: TitleId | null;
  zone: ZoneId;
  x: number;
  y: number;
  facing: number;
  updatedAt: number;
}

export interface WorldChatMessage {
  id: string;
  kind: 'chat' | 'broadcast';
  senderName: string;
  classId?: HeroClassId;
  text: string;
  createdAt: number;
}

export interface WorldBossDamageRank {
  rank: number;
  actorId: string;
  heroName: string;
  classId: HeroClassId;
  totalDamage: number;
  hits: number;
}

export interface WorldBossState {
  cycle: number;
  name: string;
  title: string;
  level: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  slainBy: string | null;
  respawnAt: number | null;
  rankings: WorldBossDamageRank[];
  myDamage: number;
  myRank: number | null;
  canClaimReward: boolean;
  rewardClaimed: boolean;
}

export interface GuildMember {
  userId: string;
  username: string;
  heroName: string;
  classId: HeroClassId;
  level: number;
  role: 'leader' | 'member';
  contribution: number;
  joinedAt: number;
}

export interface GuildInfo {
  id: string;
  name: string;
  tag: string;
  notice: string;
  level: number;
  exp: number;
  expToNext: number;
  leaderUsername: string;
  memberCount: number;
  maxMembers: number;
  members: GuildMember[];
  createdAt: number;
}

export interface WorldState {
  started: boolean;
  time: number;
  worldWidth: number;
  worldHeight: number;
  currentZone: ZoneId;
  rift: RiftState;
  story: StoryState;
  account: AccountState;
  leaderboard: LeaderboardEntry[];
  inspectedHero: LeaderboardInspectProfile | null;
  marketListings: MarketListing[];
  marketPendingGold: number;
  onlineHeroes: OnlineHeroPresence[];
  onlineCount: number;
  worldChat: WorldChatMessage[];
  worldBoss: WorldBossState | null;
  myGuild: GuildInfo | null;
  guilds: GuildInfo[];
  activeSlotId: string | null;
  characterSlots: CharacterSlotSummary[];
  sharedStash: EquipmentItem[];
  player: PlayerState;
  enemies: EnemyEntity[];
  summons: SummonEntity[];
  projectiles: ProjectileEntity[];
  effects: GroundEffect[];
  decals: CombatDecal[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  loots: GroundLoot[];
  npcs: NpcEntity[];
  waypoints: WaypointEntity[];
  obstacles: WorldObstacle[];
  interactables: WorldInteractable[];
  fishing: FishingSessionState | null;
  camps: SpawnCamp[];
  quests: QuestProgress[];
  notices: ToastNotice[];
  activeModal: ActiveModal;
  selectedTargetId: string | null;
  moveTarget: Vec2 | null;
  screenShake: number;
  hitstopTimer: number;
  soundQueue: SoundEvent[];
  respawnBannerTimer: number;
  zoneBanner: { title: string; subtitle: string; timer: number } | null;
}

export interface SavePayload {
  version: 1;
  savedAt: number;
  /** Owning cloud account userId (prevents cross-account local cache leakage on shared browsers) */
  accountUserId?: string | null;
  slotId?: string;
  player: Omit<PlayerState, 'stats' | 'hitFlash' | 'attackAnim' | 'whirlwindTimer' | 'invulnTimer' | 'vx' | 'vy'>;
  quests: QuestProgress[];
  story?: StoryState;
  sharedStash?: EquipmentItem[];
  roster?: Record<string, StoredCharacterSlot>;
}

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  mouseWorldX: number;
  mouseWorldY: number;
  mouseDown: boolean;
}

export interface GameActions {
  startNewGame: (classId: HeroClassId, heroName?: string) => void;
  continueSavedGame: () => boolean;
  hasSavedGame: () => boolean;
  castSkill: (slotKey: '1' | '2' | '3' | '4') => void;
  useHpPotion: () => void;
  useMpPotion: () => void;
  pickupNearbyLoot: () => void;
  pickupLootById: (lootId: string) => void;
  toggleAutoCombat: () => void;
  teleportToZone: (zoneId: ZoneId) => void;
  openModal: (modal: ActiveModal) => void;
  closeModal: () => void;
  equipItem: (itemId: string) => void;
  unequipSlot: (slot: EquipSlot) => void;
  sellItem: (itemId: string) => void;
  toggleLockItem: (itemId: string) => boolean;
  sortInventory: () => void;
  salvageLowRarity: (maxRarity: 'common' | 'magic' | 'rare') => { count: number; gold: number };
  enhanceEquipped: (slot: EquipSlot) => { ok: boolean; message: string };
  reforgeEquipped: (slot: EquipSlot) => { ok: boolean; message: string };
  socketGem: (slot: EquipSlot, socketIndex: number, gem: GemKind) => { ok: boolean; message: string };
  unsocketGem: (slot: EquipSlot, socketIndex: number) => { ok: boolean; message: string };
  extractLegendaryPower: (itemId: string) => { ok: boolean; message: string };
  toggleKanaiPower: (effect: string) => { ok: boolean; message: string };
  buyPotion: (kind: 'hp' | 'mp', qty: number) => boolean;
  allocateAttr: (attr: PrimaryAttrKey) => boolean;
  upgradeTalent: (talentId: TalentId) => boolean;
  resetTalents: () => boolean;
  upgradeSkillNode: (nodeId: string) => boolean;
  resetSkillTree: () => boolean;
  exportSkillBuildCode: () => string;
  importSkillBuildCode: (code: string) => { ok: boolean; message: string };
  openStoryDialog: () => void;
  advanceStory: () => boolean;
  equipTitle: (titleId: TitleId | null) => boolean;
  updateSettings: (patch: Partial<PlayerSettings>) => void;
  claimQuest: (questId: string) => boolean;
  brewAlchemyRecipe: (recipeId: AlchemyRecipeId) => { ok: boolean; message: string };
  claimAchievement: (achievementId: string) => { ok: boolean; message: string };
  reelFishing: () => { ok: boolean; quality?: 'perfect' | 'great' | 'normal'; fishName?: string; message: string };
  cancelFishing: () => void;
  buyTavernMeal: (mealId: TavernMealId) => { ok: boolean; message: string };
  claimTavernBounty: () => { ok: boolean; message: string };
  rerollTavernBounty: () => { ok: boolean; message: string };
  interactNearestNpc: () => boolean;
  enterRift: (tier: number) => void;
  enterDemonSquare: () => void;
  exitRift: () => void;
  forgeNextWingTier: () => { ok: boolean; message: string };
  registerAccount: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAccount: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutAccount: () => Promise<void>;
  syncCloudSaveNow: () => Promise<boolean>;
  refreshLeaderboard: () => Promise<LeaderboardEntry[]>;
  inspectLeaderboardHero: (username: string) => Promise<LeaderboardInspectProfile | null>;
  clearInspectedHero: () => void;
  refreshMarket: () => Promise<void>;
  listItemOnMarket: (itemId: string, price: number) => Promise<{ ok: boolean; message: string }>;
  buyMarketListing: (listingId: string) => Promise<{ ok: boolean; message: string }>;
  cancelMarketListing: (listingId: string) => Promise<{ ok: boolean; message: string }>;
  claimMarketGold: () => Promise<{ ok: boolean; amount: number; message: string }>;
  sendWorldChat: (text: string) => Promise<boolean>;
  refreshWorldBoss: () => Promise<void>;
  attackWorldBoss: () => Promise<{ ok: boolean; damage?: number; crit?: boolean; killingBlow?: boolean; message: string }>;
  claimWorldBossReward: () => Promise<{ ok: boolean; message: string }>;
  refreshGuilds: () => Promise<void>;
  createGuild: (name: string, tag: string, notice: string) => Promise<{ ok: boolean; message: string }>;
  joinGuild: (guildId: string) => Promise<{ ok: boolean; message: string }>;
  leaveGuild: () => Promise<{ ok: boolean; message: string }>;
  donateGuild: () => Promise<{ ok: boolean; leveledUp?: boolean; message: string }>;
  selectCharacterSlot: (slotId: string) => boolean;
  createCharacterInSlot: (slotId: string, classId: HeroClassId, heroName?: string) => void;
  deleteCharacterSlot: (slotId: string) => boolean;
  returnToCharacterSelect: () => void;
  depositToStash: (itemId: string) => boolean;
  withdrawFromStash: (itemId: string) => boolean;
  resetSaveAndReturnTitle: () => void;
  toggleMute: () => boolean;
  isMuted: () => boolean;
}
