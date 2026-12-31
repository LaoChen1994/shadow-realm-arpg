import type {
  AchievementDefinition,
  AlchemyRecipeDefinition,
  EliteModifier,
  EnemyTemplate,
  EquipSlot,
  GemDefinition,
  GemKind,
  HeroClassConfig,
  HeroClassId,
  ItemRarity,
  ItemSetId,
  LifeMaterialDefinition,
  LifeMaterialId,
  NpcEntity,
  PlayerSettings,
  QuestDefinition,
  ShrineKind,
  SkillBranchId,
  SpawnCamp,
  StatKey,
  TalentId,
  TavernMealDefinition,
  TitleId,
  WorldInteractable,
  WingMaterialBag,
  WingTierDefinition,
  ZoneConfig,
  ZoneId,
} from './types.ts';

export const WORLD_WIDTH = 4400;
export const WORLD_HEIGHT = 4400;
export const INVENTORY_CAPACITY = 36;
export const SHARED_STASH_CAPACITY = 24;
export const MAX_CHARACTER_SLOTS = 4;
export const KANAI_EXTRACT_COST = 500;
export const MAX_KANAI_POWERS = 2;
export const MAX_LEVEL = 30;
export const MAX_ENHANCE_LEVEL = 10;
export const HP_POTION_COST = 35;
export const MP_POTION_COST = 30;

export const RARITY_ORDER: ItemRarity[] = ['common', 'magic', 'rare', 'epic', 'legendary'];

export const GEM_ORDER: GemKind[] = ['ruby', 'sapphire', 'emerald', 'shadow_rune'];

export const DEFAULT_PLAYER_GEMS: Record<GemKind, number> = {
  ruby: 1,
  sapphire: 0,
  emerald: 1,
  shadow_rune: 0,
};

export const DEFAULT_WING_MATERIALS: WingMaterialBag = {
  feathers: 3,
  mayaGems: 1,
};

export const WING_TIERS: WingTierDefinition[] = [
  {
    tier: 1,
    name: '精灵圣光翼',
    subtitle: '一阶奇迹羽翼',
    color: '#6ce2ff',
    feathersCost: 3,
    mayaCost: 1,
    goldCost: 300,
    atkPct: 6,
    maxHp: 120,
    moveSpeed: 16,
    critRate: 0,
    cdr: 0,
    bonusText: '全攻击 +6% · 生命 +120 · 移速 +16',
  },
  {
    tier: 2,
    name: '炽天使双翼',
    subtitle: '二阶传说巨翼',
    color: '#ffd45e',
    feathersCost: 6,
    mayaCost: 3,
    goldCost: 1200,
    atkPct: 14,
    maxHp: 320,
    moveSpeed: 32,
    critRate: 4,
    cdr: 0,
    bonusText: '全攻击 +14% · 生命 +320 · 移速 +32 · 暴击 +4%',
  },
  {
    tier: 3,
    name: '赤月炽天使六翼',
    subtitle: '三阶绝世神翼（6翼赤金光轮）',
    color: '#ff6e4a',
    feathersCost: 12,
    mayaCost: 6,
    goldCost: 3600,
    atkPct: 24,
    maxHp: 680,
    moveSpeed: 48,
    critRate: 8,
    cdr: 6,
    bonusText: '全攻击 +24% · 生命 +680 · 移速 +48 · 暴击 +8% · 冷却缩减 +6%',
  },
];

export const GEM_DEFINITIONS: Record<GemKind, GemDefinition> = {
  ruby: {
    id: 'ruby',
    name: '赤炎红宝石',
    glyph: '炎',
    color: '#ff5d52',
    glow: 'rgba(255, 93, 82, 0.55)',
    desc: '攻击力 +24，暴击伤害 +18%',
    bonuses: [
      { stat: 'atk', label: '攻击力', value: 24, isPercent: false },
      { stat: 'critDmg', label: '暴击伤害', value: 18, isPercent: true },
    ],
  },
  sapphire: {
    id: 'sapphire',
    name: '秘法蓝宝石',
    glyph: '蓝',
    color: '#53aaff',
    glow: 'rgba(83, 170, 255, 0.55)',
    desc: '冷却缩减 +6%，法力上限 +120',
    bonuses: [
      { stat: 'cdr', label: '冷却缩减', value: 6, isPercent: true },
      { stat: 'maxMp', label: '法力上限', value: 120, isPercent: false },
    ],
  },
  emerald: {
    id: 'emerald',
    name: '噬魂翡翠',
    glyph: '翠',
    color: '#48e692',
    glow: 'rgba(72, 230, 146, 0.55)',
    desc: '生命上限 +220，生命偷取 +3%',
    bonuses: [
      { stat: 'maxHp', label: '生命上限', value: 220, isPercent: false },
      { stat: 'lifeSteal', label: '生命偷取', value: 3, isPercent: true },
    ],
  },
  shadow_rune: {
    id: 'shadow_rune',
    name: '冥界暗影符文',
    glyph: '冥',
    color: '#ce7dff',
    glow: 'rgba(206, 125, 255, 0.62)',
    desc: '攻击力 +18，暴击率 +5%，移动速度 +14',
    bonuses: [
      { stat: 'atk', label: '攻击力', value: 18, isPercent: false },
      { stat: 'critRate', label: '暴击率', value: 5, isPercent: true },
      { stat: 'moveSpeed', label: '移动速度', value: 14, isPercent: false },
    ],
  },
};

export const RARITY_META: Record<
  ItemRarity,
  {
    label: string;
    color: string;
    glow: string;
    bg: string;
    statMult: number;
    affixCount: [number, number];
    beamHeight: number;
    sellMult: number;
  }
> = {
  common: {
    label: '普通',
    color: '#d8dde6',
    glow: 'rgba(216, 221, 230, 0.35)',
    bg: 'rgba(62, 68, 82, 0.45)',
    statMult: 1.0,
    affixCount: [0, 1],
    beamHeight: 0,
    sellMult: 1,
  },
  magic: {
    label: '魔法',
    color: '#5ba8ff',
    glow: 'rgba(91, 168, 255, 0.55)',
    bg: 'rgba(28, 64, 128, 0.45)',
    statMult: 1.28,
    affixCount: [1, 2],
    beamHeight: 54,
    sellMult: 2,
  },
  rare: {
    label: '稀有',
    color: '#f5d04c',
    glow: 'rgba(245, 208, 76, 0.65)',
    bg: 'rgba(116, 86, 16, 0.48)',
    statMult: 1.62,
    affixCount: [2, 3],
    beamHeight: 86,
    sellMult: 4,
  },
  epic: {
    label: '史诗',
    color: '#c678ff',
    glow: 'rgba(198, 120, 255, 0.78)',
    bg: 'rgba(84, 34, 124, 0.52)',
    statMult: 2.05,
    affixCount: [3, 4],
    beamHeight: 132,
    sellMult: 8,
  },
  legendary: {
    label: '传奇暗金',
    color: '#ff8a24',
    glow: 'rgba(255, 138, 36, 0.95)',
    bg: 'rgba(128, 48, 10, 0.62)',
    statMult: 2.65,
    affixCount: [4, 4],
    beamHeight: 220,
    sellMult: 18,
  },
};

export const SLOT_META: Record<
  EquipSlot,
  { label: string; iconGlyph: string; baseStat: StatKey; baseLabel: string }
> = {
  weapon: { label: '武器', iconGlyph: '剑', baseStat: 'atk', baseLabel: '攻击力' },
  helmet: { label: '头盔', iconGlyph: '盔', baseStat: 'maxHp', baseLabel: '生命上限' },
  armor: { label: '铠甲', iconGlyph: '甲', baseStat: 'def', baseLabel: '防御力' },
  gloves: { label: '护手', iconGlyph: '手', baseStat: 'atk', baseLabel: '攻击力' },
  boots: { label: '战靴', iconGlyph: '靴', baseStat: 'moveSpeed', baseLabel: '移动速度' },
  amulet: { label: '项链', iconGlyph: '链', baseStat: 'maxMp', baseLabel: '法力上限' },
  ring: { label: '戒指', iconGlyph: '戒', baseStat: 'critRate', baseLabel: '暴击率' },
};

export const EQUIP_SLOTS: EquipSlot[] = [
  'weapon',
  'helmet',
  'armor',
  'gloves',
  'boots',
  'amulet',
  'ring',
];

export const HERO_CLASSES: Record<HeroClassId, HeroClassConfig> = {
  warrior: {
    id: 'warrior',
    name: '狂战士',
    title: '裂魂战神',
    description: '高血重甲近战霸主，半月顺劈、烈火重击与旋风斩横扫千军。',
    accentColor: '#e85d3f',
    primaryAttr: 'str',
    baseStats: { str: 14, agi: 8, int: 5, vit: 14 },
    baseHp: 220,
    baseMp: 90,
    baseAtk: 24,
    baseDef: 12,
    baseMoveSpeed: 235,
    attackRange: 86,
    attackCooldown: 0.56,
    skills: [
      {
        id: 'w_crescent',
        key: '1',
        name: '半月斩',
        description: '挥出炽烈弧形剑气，重创前方扇形内所有敌人。',
        manaCost: 14,
        cooldown: 3.0,
        range: 145,
        damageMultiplier: 1.85,
        kind: 'melee_arc',
        color: '#ff9642',
        accentColor: '#ffe09c',
        radius: 145,
        unlockLevel: 1,
        iconGlyph: '斩',
      },
      {
        id: 'w_charge',
        key: '2',
        name: '野蛮冲撞',
        description: '朝目标方向猛烈冲锋，撞飞沿途怪物并造成短暂眩晕。',
        manaCost: 18,
        cooldown: 5.5,
        range: 280,
        damageMultiplier: 1.65,
        kind: 'dash',
        color: '#f2573c',
        accentColor: '#ffb184',
        radius: 85,
        unlockLevel: 1,
        iconGlyph: '冲',
      },
      {
        id: 'w_flame',
        key: '3',
        name: '烈火剑法',
        description: '凝聚狂暴烈焰重劈，对范围敌人造成毁灭性暴击伤害。',
        manaCost: 26,
        cooldown: 6.5,
        range: 160,
        damageMultiplier: 3.1,
        kind: 'nova',
        color: '#ff481f',
        accentColor: '#ffd466',
        radius: 130,
        unlockLevel: 3,
        iconGlyph: '烈',
      },
      {
        id: 'w_whirlwind',
        key: '4',
        name: '旋风斩',
        description: '化作钢铁风暴持续高速旋转，3.5 秒内不断收割周围敌人。',
        manaCost: 34,
        cooldown: 10.0,
        range: 135,
        damageMultiplier: 0.85,
        kind: 'whirlwind',
        color: '#ffbe4d',
        accentColor: '#fff2c2',
        radius: 135,
        duration: 3.5,
        unlockLevel: 5,
        iconGlyph: '旋',
      },
    ],
  },
  mage: {
    id: 'mage',
    name: '烈焰法师',
    title: '奥术毁灭者',
    description: '远程元素主宰，雷电术与流星火雨瞬间清空整片怪物巢穴。',
    accentColor: '#4da8ff',
    primaryAttr: 'int',
    baseStats: { str: 5, agi: 8, int: 16, vit: 9 },
    baseHp: 155,
    baseMp: 180,
    baseAtk: 28,
    baseDef: 7,
    baseMoveSpeed: 228,
    attackRange: 340,
    attackCooldown: 0.62,
    skills: [
      {
        id: 'm_fireball',
        key: '1',
        name: '爆裂火球',
        description: '发射高温火球，命中后剧烈爆炸灼伤周围目标。',
        manaCost: 16,
        cooldown: 2.2,
        range: 420,
        damageMultiplier: 2.1,
        kind: 'projectile',
        color: '#ff6a26',
        accentColor: '#ffe07d',
        radius: 90,
        unlockLevel: 1,
        iconGlyph: '火',
      },
      {
        id: 'm_frostnova',
        key: '2',
        name: '冰霜新星',
        description: '释放极寒冲击波，冻结并大幅减速周围所有敌人。',
        manaCost: 22,
        cooldown: 6.0,
        range: 195,
        damageMultiplier: 1.5,
        kind: 'nova',
        color: '#5ed3ff',
        accentColor: '#dcf7ff',
        radius: 195,
        unlockLevel: 1,
        iconGlyph: '冰',
      },
      {
        id: 'm_lightning',
        key: '3',
        name: '雷电术',
        description: '召唤天雷精准劈击目标及附近最多 3 名敌人。',
        manaCost: 26,
        cooldown: 4.5,
        range: 400,
        damageMultiplier: 2.85,
        kind: 'lightning',
        color: '#7ab6ff',
        accentColor: '#eef6ff',
        radius: 160,
        unlockLevel: 3,
        iconGlyph: '雷',
      },
      {
        id: 'm_meteor',
        key: '4',
        name: '流星火雨',
        description: '在目标区域降下持续 4 秒的陨石火海，造成毁灭性范围伤害。',
        manaCost: 42,
        cooldown: 11.0,
        range: 420,
        damageMultiplier: 1.15,
        kind: 'aoe_zone',
        color: '#ff421c',
        accentColor: '#ffcc5c',
        radius: 175,
        duration: 4.0,
        unlockLevel: 5,
        iconGlyph: '陨',
      },
    ],
  },
  summoner: {
    id: 'summoner',
    name: '暗影召唤师',
    title: '冥界契约者',
    description: '融合传奇道士与暗黑死灵精髓，驾驭灵狼、白骨卫士与深渊炎魔军团横扫圣域。',
    accentColor: '#3dd68c',
    primaryAttr: 'int',
    baseStats: { str: 6, agi: 9, int: 16, vit: 11 },
    baseHp: 175,
    baseMp: 170,
    baseAtk: 24,
    baseDef: 9,
    baseMoveSpeed: 242,
    attackRange: 335,
    attackCooldown: 0.54,
    skills: [
      {
        id: 's_soulbolt',
        key: '1',
        name: '灵魂箭矢',
        description: '发射穿透冥界魂箭，命中可激发召唤物协同集火。',
        manaCost: 14,
        cooldown: 2.2,
        range: 410,
        damageMultiplier: 1.7,
        kind: 'multishot',
        color: '#4de89b',
        accentColor: '#d9fff0',
        radius: 26,
        unlockLevel: 1,
        iconGlyph: '魂',
      },
      {
        id: 's_skeletons',
        key: '2',
        name: '亡灵契约',
        description: '召唤幽冥灵狼与白骨卫士协同作战，抗伤撕咬敌人。',
        manaCost: 22,
        cooldown: 8.5,
        range: 220,
        damageMultiplier: 1.0,
        kind: 'summon',
        color: '#63ffd1',
        accentColor: '#d9fff3',
        duration: 32,
        unlockLevel: 1,
        iconGlyph: '召',
      },
      {
        id: 's_blight',
        key: '3',
        name: '蚀骨毒雾',
        description: '引爆大范围腐化毒瘴，持续 5 秒腐蚀并虚弱区域内敌人。',
        manaCost: 24,
        cooldown: 6.5,
        range: 380,
        damageMultiplier: 0.95,
        kind: 'aoe_zone',
        color: '#46d14d',
        accentColor: '#c3ff99',
        radius: 160,
        duration: 5.0,
        unlockLevel: 3,
        iconGlyph: '毒',
      },
      {
        id: 's_infernal',
        key: '4',
        name: '炎魔降临',
        description: '撕裂深渊召唤巨型深渊炎魔石像，高血重拳横扫群魔！',
        manaCost: 38,
        cooldown: 14.0,
        range: 240,
        damageMultiplier: 1.4,
        kind: 'summon',
        color: '#ff7b2e',
        accentColor: '#ffe099',
        duration: 35,
        unlockLevel: 5,
        iconGlyph: '魔',
      },
    ],
  },
};

export const ZONES: Record<ZoneId, ZoneConfig> = {
  sanctuary: {
    id: 'sanctuary',
    name: '勇者庇护城',
    subtitle: '安全区主城 · 铁匠铺与圣域古阵',
    minLevel: 1,
    maxLevel: 30,
    safeZone: true,
    bounds: { x: 0, y: 0, w: 1500, h: 1500 },
    groundTint: '#2b2824',
    ambientColor: '#ffb35c',
    ambientAlpha: 0.08,
    waypoint: { x: 760, y: 740 },
  },
  darkwood: {
    id: 'darkwood',
    name: '翡翠古林',
    subtitle: 'Lv.1 - Lv.7 · 腐化树海与哥布林营地',
    minLevel: 1,
    maxLevel: 7,
    safeZone: false,
    bounds: { x: 1500, y: 0, w: 2900, h: 2000 },
    groundTint: '#1b261d',
    ambientColor: '#58b878',
    ambientAlpha: 0.08,
    waypoint: { x: 1960, y: 760 },
  },
  bonegrave: {
    id: 'bonegrave',
    name: '幽冥矿洞',
    subtitle: 'Lv.7 - Lv.14 · 地下矿道与白骨王座',
    minLevel: 7,
    maxLevel: 14,
    safeZone: false,
    bounds: { x: 0, y: 1500, w: 2100, h: 2900 },
    groundTint: '#20212b',
    ambientColor: '#7682e8',
    ambientAlpha: 0.11,
    waypoint: { x: 820, y: 2150 },
  },
  lavacavern: {
    id: 'lavacavern',
    name: '赤月熔岩魔窟',
    subtitle: 'Lv.14 - Lv.25 · 火山峡谷与深渊领主',
    minLevel: 14,
    maxLevel: 25,
    safeZone: false,
    bounds: { x: 2100, y: 2000, w: 2300, h: 2400 },
    groundTint: '#2b1815',
    ambientColor: '#ff5226',
    ambientAlpha: 0.13,
    waypoint: { x: 2640, y: 2560 },
  },
};

export const ZONE_ORDER: ZoneId[] = ['sanctuary', 'darkwood', 'bonegrave', 'lavacavern'];

export const INITIAL_NPCS: NpcEntity[] = [
  {
    id: 'npc_blacksmith',
    name: '铁匠·赫拉德',
    role: 'blacksmith',
    title: '强化 / 回收装备',
    x: 560,
    y: 620,
    radius: 26,
    color: '#e88b3a',
    greeting: '好钢需千锤百炼！把低阶装备交给我回收，或让我强化你的神兵。',
  },
  {
    id: 'npc_merchant',
    name: '药剂师·阿卡拉',
    role: 'merchant',
    title: '红蓝药水补给',
    x: 960,
    y: 620,
    radius: 26,
    color: '#4eb8e8',
    greeting: '踏入荒野前备足生命与法力药水，活着才能带回传奇暗金！',
  },
  {
    id: 'npc_bounty',
    name: '悬赏官·凯恩',
    role: 'bounty',
    title: '讨伐悬赏任务',
    x: 760,
    y: 500,
    radius: 26,
    color: '#e6c85c',
    greeting: '暗影正在蔓延，完成讨伐悬赏可领取丰厚金币、经验与必爆神装！',
  },
  {
    id: 'npc_rift',
    name: '深渊秘境石碑',
    role: 'rift',
    title: '无尽冲层 · 必爆套装',
    x: 560,
    y: 860,
    radius: 28,
    color: '#b46bff',
    greeting: '奈非天大秘境之门已开启！限时清剿魔潮，斩杀秘境守护者赢取传奇套装！',
  },
  {
    id: 'npc_tavern',
    name: '酒馆老板娘·莉莉丝',
    role: 'tavern',
    title: '热餐增益 · 无限悬赏',
    x: 488,
    y: 978,
    radius: 26,
    color: '#f5a642',
    greeting: '欢迎光临暗月旅店！来一杯暖胃黑麦酒或热腾腾的烩汤，顺便看看今晚新的冒险者悬赏令吧。',
  },
];

export const TAVERN_MEALS: TavernMealDefinition[] = [
  {
    id: 'darkmoon_ale',
    name: '暗月黑麦酒',
    subtitle: '瞬间回满红蓝 · 180 秒极速状态',
    desc: '暗月旅店招牌精酿，饮下后瞬间补满生命与法力，并获得长达 3 分钟的移速、攻速与冷却加速！',
    goldCost: 120,
    color: '#5ec8ff',
    buffKind: 'haste',
    buffName: '暗月微醺·极速',
    buffDesc: '移速+32% · 攻速+35% · 冷却-28%',
    buffDuration: 180,
    restoreHp: true,
    restoreMp: true,
  },
  {
    id: 'roasted_venison',
    name: '炭烤森林鹿排',
    subtitle: '瞬间回满生命 · 180 秒狂暴战意',
    desc: '以翡翠古林鲜肉配迷迭香碳烤而成，大幅提升攻击与暴击率，是讨伐世界首领前的最佳硬菜。',
    goldCost: 180,
    color: '#ff6e40',
    buffKind: 'frenzy',
    buffName: '饱腹战意·狂暴',
    buffDesc: '攻击力+35% · 暴击率+20%',
    buffDuration: 180,
    restoreHp: true,
    restoreMp: false,
  },
  {
    id: 'golden_seafood_stew',
    name: '黄金海鲜烩汤',
    subtitle: '瞬间回满红蓝 · 180 秒鸿运寻宝',
    desc: '用翡翠池锦鲤与秘制香料慢火熬制，金币、经验与传奇装备爆率全面飙升！',
    goldCost: 220,
    color: '#ffd454',
    buffKind: 'fortune',
    buffName: '丰饶鸿运·寻宝',
    buffDesc: '金币与经验+50% · 传奇爆率提升',
    buffDuration: 180,
    restoreHp: true,
    restoreMp: true,
  },
];

export const TAVERN_RUMORS: string[] = [
  '“翡翠池码头每天都有老钓手甩竿——瞄准金色咬钩中心【完美提竿】，据说能一次钓起两条稀世赤鳞龙鱼，甚至捞出沉底金币袋！”',
  '“腐化树王与白骨领主在重锤砸地前，脚下会浮现不断扩散的血红预警法阵，盯紧扩散光环边缘及时走位，就能无伤反打！”',
  '“把采来的月光草与翡翠锦鲤拿到炼金工坊 [L] 熬成锦鲤秘汤，再去深渊秘境 [R] 冲层，刷装效率翻倍！”',
  '“暗影魔窟深处的熔岩祭坛藏着龙血花，凑齐两株就能炼制传说级的龙血狂战秘药！”',
];

export const ENEMY_TEMPLATES: Record<string, EnemyTemplate> = {
  goblin: {
    id: 'goblin',
    name: '暗林哥布林',
    zone: 'darkwood',
    tier: 'normal',
    level: 2,
    maxHp: 95,
    atk: 12,
    def: 3,
    moveSpeed: 128,
    attackRange: 54,
    attackCooldown: 1.15,
    aggroRange: 300,
    radius: 19,
    expReward: 28,
    goldMin: 12,
    goldMax: 24,
    bodyColor: '#569c49',
    accentColor: '#d4b855',
    shape: 'goblin',
  },
  wolf: {
    id: 'wolf',
    name: '腐化幽狼',
    zone: 'darkwood',
    tier: 'normal',
    level: 4,
    maxHp: 145,
    atk: 17,
    def: 5,
    moveSpeed: 162,
    attackRange: 58,
    attackCooldown: 0.95,
    aggroRange: 340,
    radius: 21,
    expReward: 42,
    goldMin: 18,
    goldMax: 34,
    bodyColor: '#4c5769',
    accentColor: '#91ffb3',
    shape: 'wolf',
  },
  treant_boss: {
    id: 'treant_boss',
    name: '腐朽古树王',
    zone: 'darkwood',
    tier: 'boss',
    level: 7,
    maxHp: 980,
    atk: 34,
    def: 14,
    moveSpeed: 98,
    attackRange: 92,
    attackCooldown: 1.45,
    aggroRange: 400,
    radius: 40,
    expReward: 280,
    goldMin: 180,
    goldMax: 320,
    bodyColor: '#4e3c2b',
    accentColor: '#66ff7a',
    shape: 'treant',
  },
  skeleton: {
    id: 'skeleton',
    name: '荒骨剑士',
    zone: 'bonegrave',
    tier: 'normal',
    level: 8,
    maxHp: 260,
    atk: 28,
    def: 10,
    moveSpeed: 132,
    attackRange: 62,
    attackCooldown: 1.05,
    aggroRange: 330,
    radius: 21,
    expReward: 78,
    goldMin: 35,
    goldMax: 65,
    bodyColor: '#d9d4c7',
    accentColor: '#6e8bff',
    shape: 'skeleton',
  },
  necromancer: {
    id: 'necromancer',
    name: '冥火死灵师',
    zone: 'bonegrave',
    tier: 'elite',
    level: 10,
    maxHp: 460,
    atk: 38,
    def: 12,
    moveSpeed: 112,
    attackRange: 270,
    attackCooldown: 1.55,
    aggroRange: 380,
    radius: 25,
    expReward: 155,
    goldMin: 80,
    goldMax: 140,
    bodyColor: '#443269',
    accentColor: '#b366ff',
    shape: 'necromancer',
    ranged: true,
  },
  cursed_knight: {
    id: 'cursed_knight',
    name: '诅咒黑骑士',
    zone: 'bonegrave',
    tier: 'elite',
    level: 11,
    maxHp: 560,
    atk: 42,
    def: 18,
    moveSpeed: 140,
    attackRange: 72,
    attackCooldown: 1.1,
    aggroRange: 360,
    radius: 26,
    expReward: 185,
    goldMin: 95,
    goldMax: 165,
    bodyColor: '#2e3447',
    accentColor: '#69b8ff',
    shape: 'knight',
  },
  bone_lord: {
    id: 'bone_lord',
    name: '白骨领主·李奥瑞克',
    zone: 'bonegrave',
    tier: 'boss',
    level: 14,
    maxHp: 2450,
    atk: 64,
    def: 26,
    moveSpeed: 118,
    attackRange: 104,
    attackCooldown: 1.35,
    aggroRange: 440,
    radius: 44,
    expReward: 680,
    goldMin: 420,
    goldMax: 680,
    bodyColor: '#e5dfc8',
    accentColor: '#7a6bff',
    shape: 'bonelord',
  },
  flame_imp: {
    id: 'flame_imp',
    name: '炼狱火魔',
    zone: 'lavacavern',
    tier: 'normal',
    level: 15,
    maxHp: 580,
    atk: 54,
    def: 18,
    moveSpeed: 152,
    attackRange: 240,
    attackCooldown: 1.35,
    aggroRange: 360,
    radius: 22,
    expReward: 185,
    goldMin: 90,
    goldMax: 155,
    bodyColor: '#b83223',
    accentColor: '#ffae3d',
    shape: 'imp',
    ranged: true,
  },
  lava_golem: {
    id: 'lava_golem',
    name: '黑曜熔岩傀儡',
    zone: 'lavacavern',
    tier: 'elite',
    level: 17,
    maxHp: 1180,
    atk: 74,
    def: 34,
    moveSpeed: 105,
    attackRange: 80,
    attackCooldown: 1.45,
    aggroRange: 360,
    radius: 31,
    expReward: 340,
    goldMin: 180,
    goldMax: 300,
    bodyColor: '#3a2b2b',
    accentColor: '#ff5d1f',
    shape: 'golem',
  },
  abyss_lord: {
    id: 'abyss_lord',
    name: '深渊领主·迪亚波罗',
    zone: 'lavacavern',
    tier: 'boss',
    level: 20,
    maxHp: 7800,
    atk: 108,
    def: 42,
    moveSpeed: 130,
    attackRange: 118,
    attackCooldown: 1.25,
    aggroRange: 500,
    radius: 50,
    expReward: 1650,
    goldMin: 980,
    goldMax: 1600,
    bodyColor: '#691518',
    accentColor: '#ff771c',
    shape: 'abysslord',
  },
};

export const INITIAL_CAMPS: Omit<SpawnCamp, 'respawnTimer'>[] = [
  // Darkwood (Lv.1-7)
  { id: 'camp_dw_1', zone: 'darkwood', x: 1880, y: 520, radius: 190, templateIds: ['goblin'], maxCount: 4, respawnDelay: 12 },
  { id: 'camp_dw_2', zone: 'darkwood', x: 2380, y: 660, radius: 220, templateIds: ['goblin', 'wolf'], maxCount: 5, respawnDelay: 13 },
  { id: 'camp_dw_3', zone: 'darkwood', x: 2150, y: 1280, radius: 220, templateIds: ['wolf', 'goblin'], maxCount: 5, respawnDelay: 13 },
  { id: 'camp_dw_4', zone: 'darkwood', x: 3050, y: 980, radius: 240, templateIds: ['wolf'], maxCount: 5, respawnDelay: 14 },
  { id: 'camp_dw_5', zone: 'darkwood', x: 3560, y: 1480, radius: 230, templateIds: ['goblin', 'wolf'], maxCount: 5, respawnDelay: 14 },
  { id: 'camp_dw_boss', zone: 'darkwood', x: 3720, y: 620, radius: 130, templateIds: ['treant_boss'], maxCount: 1, respawnDelay: 40, bossCamp: true },

  // Bonegrave (Lv.7-14)
  { id: 'camp_bg_1', zone: 'bonegrave', x: 640, y: 2560, radius: 210, templateIds: ['skeleton'], maxCount: 5, respawnDelay: 14 },
  { id: 'camp_bg_2', zone: 'bonegrave', x: 1360, y: 2480, radius: 230, templateIds: ['skeleton', 'necromancer'], maxCount: 5, respawnDelay: 15 },
  { id: 'camp_bg_3', zone: 'bonegrave', x: 960, y: 3180, radius: 240, templateIds: ['skeleton', 'cursed_knight'], maxCount: 5, respawnDelay: 15 },
  { id: 'camp_bg_4', zone: 'bonegrave', x: 1620, y: 3420, radius: 230, templateIds: ['necromancer', 'cursed_knight'], maxCount: 4, respawnDelay: 16 },
  { id: 'camp_bg_boss', zone: 'bonegrave', x: 640, y: 3860, radius: 140, templateIds: ['bone_lord'], maxCount: 1, respawnDelay: 50, bossCamp: true },

  // Lava Cavern (Lv.14-25)
  { id: 'camp_lc_1', zone: 'lavacavern', x: 2520, y: 3040, radius: 220, templateIds: ['flame_imp'], maxCount: 5, respawnDelay: 15 },
  { id: 'camp_lc_2', zone: 'lavacavern', x: 3240, y: 2740, radius: 230, templateIds: ['flame_imp', 'lava_golem'], maxCount: 5, respawnDelay: 16 },
  { id: 'camp_lc_3', zone: 'lavacavern', x: 3020, y: 3680, radius: 240, templateIds: ['lava_golem', 'flame_imp'], maxCount: 5, respawnDelay: 17 },
  { id: 'camp_lc_4', zone: 'lavacavern', x: 3820, y: 3060, radius: 230, templateIds: ['lava_golem'], maxCount: 4, respawnDelay: 18 },
  { id: 'camp_lc_boss', zone: 'lavacavern', x: 3840, y: 3860, radius: 150, templateIds: ['abyss_lord'], maxCount: 1, respawnDelay: 65, bossCamp: true },
];

export const QUEST_DEFINITIONS: QuestDefinition[] = [
  {
    id: 'q_darkwood_cleanse',
    title: '清理翡翠古林',
    description: '在翡翠古林击杀 8 只魔化怪物，守护城郊安全。',
    targetZone: 'darkwood',
    requiredCount: 8,
    rewardGold: 220,
    rewardExp: 180,
    rewardRarity: 'rare',
  },
  {
    id: 'q_treant_boss',
    title: '讨伐腐朽古树王',
    description: '深入翡翠古林东北深处，斩杀区域头目「腐朽古树王」。',
    targetTemplateId: 'treant_boss',
    requiredCount: 1,
    rewardGold: 520,
    rewardExp: 420,
    rewardRarity: 'epic',
  },
  {
    id: 'q_bonegrave_purge',
    title: '清剿幽冥矿洞',
    description: '深入幽冥矿洞击杀 10 名亡灵守卫。',
    targetZone: 'bonegrave',
    requiredCount: 10,
    rewardGold: 780,
    rewardExp: 650,
    rewardRarity: 'epic',
  },
  {
    id: 'q_bone_lord',
    title: '矿洞弑王之战',
    description: '在幽冥矿洞最深处击败「白骨领主·李奥瑞克」。',
    targetTemplateId: 'bone_lord',
    requiredCount: 1,
    rewardGold: 1500,
    rewardExp: 1200,
    rewardRarity: 'legendary',
  },
  {
    id: 'q_abyss_lord',
    title: '终结深渊领主',
    description: '踏入赤月熔岩魔窟深处，击溃终极魔王「深渊领主·迪亚波罗」。',
    category: 'bounty',
    targetTemplateId: 'abyss_lord',
    requiredCount: 1,
    rewardGold: 4200,
    rewardExp: 3200,
    rewardRarity: 'legendary',
  },
  // ── V11 支线任务：采药、垂钓与炼金委托 ──
  {
    id: 'sq_herbal_gather',
    title: '[支线] 阿卡拉的草药委托',
    description: '在翡翠古林、幽冥矿洞或熔岩魔窟采集任意 3 株野生灵草（靠近按 F 或点击采集）。',
    category: 'side',
    actionKind: 'gather_herb',
    requiredCount: 3,
    rewardGold: 360,
    rewardExp: 290,
    rewardRarity: 'rare',
    rewardMaterial: { id: 'moonleaf', qty: 2 },
  },
  {
    id: 'sq_lake_fishing',
    title: '[支线] 湖畔垂钓闲趣',
    description: '前往庇护城东南「圣域翡翠池码头」或野外渔点垂钓，成功钓起 3 条鱼。',
    category: 'side',
    actionKind: 'catch_fish',
    requiredCount: 3,
    rewardGold: 420,
    rewardExp: 340,
    rewardRarity: 'rare',
    rewardMaterial: { id: 'silver_trout', qty: 2 },
  },
  {
    id: 'sq_first_alchemy',
    title: '[支线] 初试暗影炼金术',
    description: '打开炼金工坊（快捷键 L 或找药剂师阿卡拉），使用草药或渔获炼制 1 次秘药或料理。',
    category: 'side',
    actionKind: 'brew_alchemy',
    requiredCount: 1,
    rewardGold: 520,
    rewardExp: 440,
    rewardRarity: 'epic',
    rewardMaterial: { id: 'emerald_moss', qty: 2 },
  },
  {
    id: 'sq_mine_orchid',
    title: '[支线] 幽冥深处的鬼兰',
    description: '深入城南「幽冥矿洞」，采集 2 株生长在晶矿旁的珍稀「幽冥鬼兰」。',
    category: 'side',
    actionKind: 'gather_ghost_orchid',
    requiredCount: 2,
    rewardGold: 980,
    rewardExp: 780,
    rewardRarity: 'epic',
    rewardMaterial: { id: 'dragon_bloom', qty: 1 },
  },
  {
    id: 'sq_crimson_fish',
    title: '[支线] 传说的赤月渔获',
    description: '在秘境水域垂钓，钓起 1 条稀有鱼获（翡翠锦鲤/幽冥暗鳗/赤月龙鱼）以证明垂钓大师之名！',
    category: 'side',
    actionKind: 'catch_rare_fish',
    requiredCount: 1,
    rewardGold: 1800,
    rewardExp: 1450,
    rewardRarity: 'legendary',
    rewardMaterial: { id: 'crimson_arowana', qty: 1 },
  },
];

export const SLOT_PREFIXES: Record<ItemRarity, string[]> = {
  common: ['粗糙的', '铁制', '磨损的', '精钢'],
  magic: ['附魔的', '微光', '猎手', '秘银'],
  rare: ['嗜血', '风暴', '炽炎', '暗影', '霸者'],
  epic: ['弑神', '裁决', '深渊', '星陨', '龙脊'],
  legendary: ['屠龙', '不朽', '末日', '圣光', '赤月'],
};

export const SLOT_BASE_NAMES: Record<EquipSlot, string[]> = {
  weapon: ['裁决之刃', '噬魂法杖', '追风长弓', '屠龙宝刀', '裂魂重剑'],
  helmet: ['暗影战盔', '圣殿王冠', '嗜血兜帽', '黑曜面甲'],
  armor: ['天魔神甲', '法神披风', '幽冥皮甲', '龙鳞胸甲'],
  gloves: ['圣战护手', '奥术手套', '影舞护腕', '泰坦铁拳'],
  boots: ['疾风战靴', '踏火长靴', '幽步软靴', '不朽重靴'],
  amulet: ['记忆项链', '灵魂坠饰', '血月吊坠', '星辰护符'],
  ring: ['麻痹魔戒', '复活之戒', '火焰指环', '暗影圣戒'],
};

export const LEGENDARY_EFFECTS: string[] = [
  '【传奇特效】暴击时回复 4% 最大生命值并触发烈焰冲击',
  '【传奇特效】击杀怪物时所有技能冷却缩短 0.6 秒',
  '【传奇特效】对精英与首领造成的伤害额外提升 18%',
  '【传奇特效】攻击附带赤月斩击，额外造成 15% 真实伤害',
  '【传奇特效】生命低于 35% 时获得护盾并提升 20% 移速',
];

export const AFFIX_POOL: Array<{
  stat: StatKey;
  label: string;
  base: number;
  perLevel: number;
  isPercent?: boolean;
}> = [
  { stat: 'atk', label: '攻击力', base: 4, perLevel: 1.8 },
  { stat: 'def', label: '防御力', base: 3, perLevel: 1.2 },
  { stat: 'maxHp', label: '生命上限', base: 24, perLevel: 9.5 },
  { stat: 'maxMp', label: '法力上限', base: 14, perLevel: 5.5 },
  { stat: 'critRate', label: '暴击率', base: 2, perLevel: 0.35, isPercent: true },
  { stat: 'critDmg', label: '暴击伤害', base: 8, perLevel: 1.4, isPercent: true },
  { stat: 'lifeSteal', label: '生命偷取', base: 1.5, perLevel: 0.25, isPercent: true },
  { stat: 'moveSpeed', label: '移动速度', base: 6, perLevel: 0.9 },
  { stat: 'atkSpeed', label: '攻击速度', base: 3, perLevel: 0.45, isPercent: true },
  { stat: 'cdr', label: '冷却缩减', base: 2.5, perLevel: 0.35, isPercent: true },
];

export function expForLevel(level: number): number {
  return Math.floor(90 * Math.pow(level, 1.55) + level * 45);
}

export function getZoneAt(x: number, y: number): ZoneId {
  if (x < 1500 && y < 1500) return 'sanctuary';
  if (y < 2000 && x >= 1500) return 'darkwood';
  if (x < 2100 && y >= 1500) return 'bonegrave';
  return 'lavacavern';
}

export const ELITE_MODIFIER_META: Record<
  EliteModifier,
  { label: string; color: string; description: string }
> = {
  frenzied: { label: '狂暴', color: '#ff6347', description: '攻击速度与伤害大幅提升' },
  vampiric: { label: '嗜血', color: '#e84393', description: '攻击附带生命汲取' },
  swift: { label: '迅捷', color: '#45d9ff', description: '移动速度极快' },
  fortified: { label: '坚韧', color: '#f5c542', description: '生命上限与护甲大幅强化' },
  molten: { label: '炽焰', color: '#ff8a1f', description: '死亡时引爆烈焰冲击波' },
};

export const SHRINE_META: Record<
  ShrineKind,
  { name: string; description: string; color: string; duration: number }
> = {
  frenzy: {
    name: '狂暴神坛',
    description: '攻击力 +35%，攻击速度 +30%',
    color: '#ff5c38',
    duration: 24,
  },
  haste: {
    name: '疾风神坛',
    description: '移动速度 +32%，冷却缩减 +30%',
    color: '#4de0ff',
    duration: 24,
  },
  fortune: {
    name: '寻宝神坛',
    description: '金币与高品质爆率大幅提升',
    color: '#ffd24d',
    duration: 30,
  },
};

export const INITIAL_INTERACTABLES: Omit<WorldInteractable, 'opened' | 'respawnTimer'>[] = [
  // Darkwood
  { id: 'chest_dw_1', kind: 'chest', zone: 'darkwood', name: '翡翠古林宝箱', x: 2560, y: 420, radius: 24, respawnDelay: 45 },
  { id: 'chest_dw_2', kind: 'chest', zone: 'darkwood', name: '古树藏宝箱', x: 3320, y: 1280, radius: 24, respawnDelay: 50 },
  { id: 'shrine_dw_1', kind: 'shrine', shrineKind: 'frenzy', zone: 'darkwood', name: '狂暴神坛', x: 2680, y: 1020, radius: 26, respawnDelay: 55 },
  // Bonegrave
  { id: 'chest_bg_1', kind: 'chest', zone: 'bonegrave', name: '亡灵祭坛宝箱', x: 1480, y: 2120, radius: 24, respawnDelay: 50 },
  { id: 'chest_bg_2', kind: 'chest', zone: 'bonegrave', name: '王座圣物箱', x: 1180, y: 3680, radius: 24, respawnDelay: 55 },
  { id: 'shrine_bg_1', kind: 'shrine', shrineKind: 'haste', zone: 'bonegrave', name: '疾风神坛', x: 540, y: 3040, radius: 26, respawnDelay: 55 },
  // Lava Cavern
  { id: 'chest_lc_1', kind: 'chest', zone: 'lavacavern', name: '黑曜魔窟宝箱', x: 3420, y: 2320, radius: 24, respawnDelay: 55 },
  { id: 'chest_lc_2', kind: 'chest', zone: 'lavacavern', name: '深渊宝藏箱', x: 2560, y: 3820, radius: 24, respawnDelay: 60 },
  { id: 'shrine_lc_1', kind: 'shrine', shrineKind: 'fortune', zone: 'lavacavern', name: '寻宝神坛', x: 3360, y: 3320, radius: 26, respawnDelay: 60 },
  // ── V11 野外草药采集点 (Herbalism Nodes) ──
  { id: 'herb_dw_1', kind: 'herb', herbMaterial: 'moonleaf', zone: 'darkwood', name: '月光草丛', x: 1620, y: 690, radius: 24, respawnDelay: 18 },
  { id: 'herb_dw_2', kind: 'herb', herbMaterial: 'moonleaf', zone: 'darkwood', name: '月光草丛', x: 2150, y: 590, radius: 24, respawnDelay: 18 },
  { id: 'herb_dw_3', kind: 'herb', herbMaterial: 'emerald_moss', zone: 'darkwood', name: '翡翠灵苔', x: 2840, y: 680, radius: 24, respawnDelay: 22 },
  { id: 'herb_dw_4', kind: 'herb', herbMaterial: 'emerald_moss', zone: 'darkwood', name: '翡翠灵苔', x: 3120, y: 1020, radius: 24, respawnDelay: 22 },
  { id: 'herb_dw_5', kind: 'herb', herbMaterial: 'moonleaf', zone: 'darkwood', name: '月光草丛', x: 1960, y: 1180, radius: 24, respawnDelay: 18 },
  { id: 'herb_bg_1', kind: 'herb', herbMaterial: 'ghost_orchid', zone: 'bonegrave', name: '幽冥鬼兰', x: 640, y: 1920, radius: 24, respawnDelay: 25 },
  { id: 'herb_bg_2', kind: 'herb', herbMaterial: 'ghost_orchid', zone: 'bonegrave', name: '幽冥鬼兰', x: 1120, y: 2420, radius: 24, respawnDelay: 25 },
  { id: 'herb_bg_3', kind: 'herb', herbMaterial: 'ghost_orchid', zone: 'bonegrave', name: '幽冥鬼兰', x: 760, y: 3320, radius: 24, respawnDelay: 25 },
  { id: 'herb_bg_4', kind: 'herb', herbMaterial: 'emerald_moss', zone: 'bonegrave', name: '翡翠灵苔', x: 1460, y: 2740, radius: 24, respawnDelay: 22 },
  { id: 'herb_lc_1', kind: 'herb', herbMaterial: 'dragon_bloom', zone: 'lavacavern', name: '赤炎龙血草', x: 2580, y: 2620, radius: 24, respawnDelay: 28 },
  { id: 'herb_lc_2', kind: 'herb', herbMaterial: 'dragon_bloom', zone: 'lavacavern', name: '赤炎龙血草', x: 3180, y: 2920, radius: 24, respawnDelay: 28 },
  { id: 'herb_lc_3', kind: 'herb', herbMaterial: 'dragon_bloom', zone: 'lavacavern', name: '赤炎龙血草', x: 3480, y: 3640, radius: 24, respawnDelay: 28 },
  // ── V11 圣域与野外垂钓点 (Scenic Fishing Spots) ──
  { id: 'fish_sanctuary_1', kind: 'fishing_spot', zone: 'sanctuary', name: '圣域翡翠池码头', x: 1060, y: 1025, radius: 34, respawnDelay: 5 },
  { id: 'fish_darkwood_1', kind: 'fishing_spot', zone: 'darkwood', name: '翡翠古林溪畔渔点', x: 2340, y: 980, radius: 34, respawnDelay: 6 },
  { id: 'fish_bonegrave_1', kind: 'fishing_spot', zone: 'bonegrave', name: '幽冥地下暗河渔点', x: 1080, y: 2680, radius: 34, respawnDelay: 7 },
];

export function getReforgeCost(level: number, rarity: ItemRarity): number {
  const rarityMult =
    rarity === 'legendary' ? 2.4 : rarity === 'epic' ? 1.7 : rarity === 'rare' ? 1.25 : 1.0;
  return Math.floor((35 + level * 14) * rarityMult);
}

export const RIFT_ARENA = {
  centerX: 2200,
  centerY: 2200,
  radius: 740,
  timeLimitSec: 180,
};

export interface ItemSetDefinition {
  id: ItemSetId;
  name: string;
  color: string;
  preferredClass: HeroClassId;
  bonus2Label: string;
  bonus4Label: string;
}

export const ITEM_SET_ORDER: ItemSetId[] = [
  'crimson_warlord',
  'arcane_tempest',
  'shadow_stalker',
];

export const ITEM_SETS: Record<ItemSetId, ItemSetDefinition> = {
  crimson_warlord: {
    id: 'crimson_warlord',
    name: '赤月战神套',
    color: '#ff6e42',
    preferredClass: 'warrior',
    bonus2Label: '(2件) 攻击力 +18%，暴击率 +8%',
    bonus4Label: '(4件) 暴击伤害 +65%，暴击触发炽焰新星',
  },
  arcane_tempest: {
    id: 'arcane_tempest',
    name: '冰火奥术套',
    color: '#5ec4ff',
    preferredClass: 'mage',
    bonus2Label: '(2件) 法力上限 +35%，冷却缩减 +14%',
    bonus4Label: '(4件) 技能伤害 +28%，施法回复 4% 最大法力',
  },
  shadow_stalker: {
    id: 'shadow_stalker',
    name: '冥界契约套',
    color: '#4de89b',
    preferredClass: 'summoner',
    bonus2Label: '(2件) 召唤与本体攻速 +22%，移动速度 +15%',
    bonus4Label: '(4件) 生命偷取 +8%，连斩经验与掉宝大幅提升',
  },
};

export interface TalentDefinition {
  id: TalentId;
  name: string;
  glyph: string;
  category: 'offense' | 'defense' | 'utility';
  maxRank: number;
  color: string;
  summaryPerRank: string;
}

export const TALENT_DEFINITIONS: TalentDefinition[] = [
  {
    id: 'brutal_force',
    name: '狂怒利刃',
    glyph: '刃',
    category: 'offense',
    maxRank: 5,
    color: '#ff6e42',
    summaryPerRank: '每级：攻击力 +6%，暴击率 +2%',
  },
  {
    id: 'executioner',
    name: '死神处决',
    glyph: '斩',
    category: 'offense',
    maxRank: 5,
    color: '#ff425e',
    summaryPerRank: '每级：暴击伤害 +12%，对低血量目标额外增伤 +8%',
  },
  {
    id: 'arcane_flow',
    name: '奥术涌流',
    glyph: '法',
    category: 'offense',
    maxRank: 5,
    color: '#5ec4ff',
    summaryPerRank: '每级：技能伤害 +7%，冷却缩减 +3%',
  },
  {
    id: 'blood_pact',
    name: '嗜血契约',
    glyph: '血',
    category: 'defense',
    maxRank: 5,
    color: '#e8437f',
    summaryPerRank: '每级：生命偷取 +1.6%，击杀回复 2% 生命',
  },
  {
    id: 'iron_bastion',
    name: '不屈铁壁',
    glyph: '壁',
    category: 'defense',
    maxRank: 5,
    color: '#f5c542',
    summaryPerRank: '每级：最大生命 +9%，防御力 +8%',
  },
  {
    id: 'treasure_hunter',
    name: '传奇寻宝',
    glyph: '宝',
    category: 'utility',
    maxRank: 5,
    color: '#4de89b',
    summaryPerRank: '每级：移速 +4%，金币与高阶装备掉率显著提升',
  },
];

export const TALENT_RESET_COST = 180;

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  autoHpPotionThreshold: 40,
  autoMpPotionThreshold: 30,
  autoSalvageRarity: 'none',
  compactDamageText: false,
  enableBloom: false,
  enableTouchControls: false,
};

export interface TitleDefinition {
  id: TitleId;
  name: string;
  color: string;
  conditionText: string;
  bonusText: string;
}

export const TITLE_DEFINITIONS: TitleDefinition[] = [
  {
    id: 'novice_hunter',
    name: '初出茅庐',
    color: '#9ad4ff',
    conditionText: '累计击杀 10 只怪物',
    bonusText: '攻击力 +3%',
  },
  {
    id: 'slaughter_king',
    name: '无双战神',
    color: '#ff9642',
    conditionText: '单次达成 20 连斩',
    bonusText: '暴击率 +4%',
  },
  {
    id: 'boss_slayer',
    name: '弑王屠龙者',
    color: '#ff5268',
    conditionText: '斩杀任意 1 位世界首领',
    bonusText: '攻击力 +6%，最大生命 +6%',
  },
  {
    id: 'legend_collector',
    name: '天命欧皇',
    color: '#ffd24d',
    conditionText: '累计爆出 3 件传奇暗金装备',
    bonusText: '移动速度 +6%，掉宝品质提升',
  },
  {
    id: 'rift_conqueror',
    name: '深渊征服者',
    color: '#c678ff',
    conditionText: '通关深渊秘境第 3 层',
    bonusText: '全攻防 +8%，技能伤害 +8%',
  },
  {
    id: 'rich_tycoon',
    name: '圣域大亨',
    color: '#4de89b',
    conditionText: '持有金币达到 3,000',
    bonusText: '防御力 +8%，冷却缩减 +5%',
  },
  {
    id: 'master_alchemist',
    name: '炼金大宗师',
    color: '#52e8b8',
    conditionText: '通过炼金工坊炼制 3 次秘药或鱼汤料理',
    bonusText: '最大生命 +5%，法力上限 +12%',
  },
  {
    id: 'grand_angler',
    name: '圣域垂钓王',
    color: '#5ecbff',
    conditionText: '累计垂钓 5 条鱼获',
    bonusText: '移动速度 +5%，金币与掉宝运提升',
  },
  {
    id: 'sanctuary_polymath',
    name: '圣域全才',
    color: '#ffe07d',
    conditionText: '完成至少 3 个生活支线委托',
    bonusText: '全属性攻击 +6%，冷却缩减 +4%',
  },
];

export interface SkillTreeNodeDefinition {
  id: string;
  classId: HeroClassId;
  branchId: SkillBranchId;
  branchName: string;
  tier: 1 | 2 | 3;
  name: string;
  glyph: string;
  maxRank: number;
  requires?: string;
  color: string;
  summaryPerRank: string;
}

export const SKILL_TREE_RESET_COST = 160;

export const SKILL_TREE_NODES: SkillTreeNodeDefinition[] = [
  // === 狂战士 3 大流派分支 (9 节点) ===
  { id: 'w_blade_1', classId: 'warrior', branchId: 'w_blade', branchName: '赤月剑道', tier: 1, name: '半月扩展', glyph: '斩', maxRank: 3, color: '#ff6e42', summaryPerRank: '攻击力 +7%，半月斩范围额外扩大 +12%' },
  { id: 'w_blade_2', classId: 'warrior', branchId: 'w_blade', branchName: '赤月剑道', tier: 2, name: '烈火炽燃', glyph: '烈', maxRank: 3, requires: 'w_blade_1', color: '#ff522e', summaryPerRank: '暴击率 +4%，技能伤害 +10%' },
  { id: 'w_blade_3', classId: 'warrior', branchId: 'w_blade', branchName: '赤月剑道', tier: 3, name: '屠龙裁决', glyph: '诛', maxRank: 3, requires: 'w_blade_2', color: '#ff8a24', summaryPerRank: '暴击伤害 +22%，对精英与首领增伤 +10%' },

  { id: 'w_bastion_1', classId: 'warrior', branchId: 'w_bastion', branchName: '钢铁壁垒', tier: 1, name: '重甲精炼', glyph: '甲', maxRank: 3, color: '#f5c542', summaryPerRank: '最大生命 +10%，防御力 +10%' },
  { id: 'w_bastion_2', classId: 'warrior', branchId: 'w_bastion', branchName: '钢铁壁垒', tier: 2, name: '冲撞护体', glyph: '盾', maxRank: 3, requires: 'w_bastion_1', color: '#e8b339', summaryPerRank: '野蛮冲撞命中回复 5% 最大生命，防御 +8%' },
  { id: 'w_bastion_3', classId: 'warrior', branchId: 'w_bastion', branchName: '钢铁壁垒', tier: 3, name: '战神不屈', glyph: '霸', maxRank: 3, requires: 'w_bastion_2', color: '#ffd966', summaryPerRank: '生命偷取 +2.5%，冷却缩减 +5%' },

  { id: 'w_storm_1', classId: 'warrior', branchId: 'w_storm', branchName: '风暴战神', tier: 1, name: '狂风步法', glyph: '风', maxRank: 3, color: '#ff9642', summaryPerRank: '攻击速度 +8%，移动速度 +6%' },
  { id: 'w_storm_2', classId: 'warrior', branchId: 'w_storm', branchName: '风暴战神', tier: 2, name: '嗜血旋风', glyph: '旋', maxRank: 3, requires: 'w_storm_1', color: '#ff7042', summaryPerRank: '旋风斩伤害 +14%，攻击附带 +1.5% 吸血' },
  { id: 'w_storm_3', classId: 'warrior', branchId: 'w_storm', branchName: '风暴战神', tier: 3, name: '无尽战意', glyph: '狂', maxRank: 3, requires: 'w_storm_2', color: '#ffb84d', summaryPerRank: '攻击力 +9%，暴击率 +3%，击杀缩减全冷却' },

  // === 烈焰法师 3 大流派分支 (9 节点) ===
  { id: 'm_pyro_1', classId: 'mage', branchId: 'm_pyro', branchName: '炽炎毁灭', tier: 1, name: '爆燃火球', glyph: '火', maxRank: 3, color: '#ff6a26', summaryPerRank: '攻击力 +8%，爆裂火球溅射范围 +15%' },
  { id: 'm_pyro_2', classId: 'mage', branchId: 'm_pyro', branchName: '炽炎毁灭', tier: 2, name: '三联炎弹', glyph: '爆', maxRank: 3, requires: 'm_pyro_1', color: '#ff481f', summaryPerRank: '爆裂火球额外分裂侧翼火弹，技能伤害 +10%' },
  { id: 'm_pyro_3', classId: 'mage', branchId: 'm_pyro', branchName: '炽炎毁灭', tier: 3, name: '灭世天陨', glyph: '陨', maxRank: 3, requires: 'm_pyro_2', color: '#ff9438', summaryPerRank: '暴击伤害 +24%，流星火雨伤害大幅增强' },

  { id: 'm_frost_1', classId: 'mage', branchId: 'm_frost', branchName: '极寒掌控', tier: 1, name: '寒冰屏障', glyph: '冰', maxRank: 3, color: '#5ed3ff', summaryPerRank: '最大生命 +10%，防御力 +12%，法力上限 +12%' },
  { id: 'm_frost_2', classId: 'mage', branchId: 'm_frost', branchName: '极寒掌控', tier: 2, name: '深度冻结', glyph: '霜', maxRank: 3, requires: 'm_frost_1', color: '#45b8ff', summaryPerRank: '对减速敌人造成伤害 +12%，暴击率 +4%' },
  { id: 'm_frost_3', classId: 'mage', branchId: 'm_frost', branchName: '极寒掌控', tier: 3, name: '绝对零度', glyph: '寒', maxRank: 3, requires: 'm_frost_2', color: '#8ae8ff', summaryPerRank: '冷却缩减 +6%，技能伤害 +12%' },

  { id: 'm_thunder_1', classId: 'mage', branchId: 'm_thunder', branchName: '雷霆圣尊', tier: 1, name: '奥术涌动', glyph: '涌', maxRank: 3, color: '#7ab6ff', summaryPerRank: '法力上限 +18%，冷却缩减 +5%' },
  { id: 'm_thunder_2', classId: 'mage', branchId: 'm_thunder', branchName: '雷霆圣尊', tier: 2, name: '连锁天雷', glyph: '雷', maxRank: 3, requires: 'm_thunder_1', color: '#9c7aff', summaryPerRank: '雷电术额外劈击 +1 名目标，攻击速度 +8%' },
  { id: 'm_thunder_3', classId: 'mage', branchId: 'm_thunder', branchName: '雷霆圣尊', tier: 3, name: '法神降临', glyph: '尊', maxRank: 3, requires: 'm_thunder_2', color: '#c699ff', summaryPerRank: '技能伤害 +15%，施法额外回复 3% 最大法力' },

  // === 暗影召唤师 3 大流派分支 (9 节点) ===
  { id: 's_legion_1', classId: 'summoner', branchId: 's_legion', branchName: '亡灵军团', tier: 1, name: '统御强化', glyph: '军', maxRank: 3, color: '#4de89b', summaryPerRank: '召唤物攻击力与生命上限 +22%，本体攻击 +6%' },
  { id: 's_legion_2', classId: 'summoner', branchId: 's_legion', branchName: '亡灵军团', tier: 2, name: '契约扩容', glyph: '召', maxRank: 3, requires: 's_legion_1', color: '#63ffd1', summaryPerRank: '亡灵契约召唤上限 +1，持续时间延长 +8 秒' },
  { id: 's_legion_3', classId: 'summoner', branchId: 's_legion', branchName: '亡灵军团', tier: 3, name: '冥界君主', glyph: '魔', maxRank: 3, requires: 's_legion_2', color: '#ff8a3d', summaryPerRank: '深渊炎魔伤害与范围大幅提升，攻击速度 +12%' },

  { id: 's_curse_1', classId: 'summoner', branchId: 's_curse', branchName: '蚀骨诅咒', tier: 1, name: '魂箭分裂', glyph: '魂', maxRank: 3, color: '#9b6bff', summaryPerRank: '攻击力 +7%，灵魂箭矢射出额外魂弹' },
  { id: 's_curse_2', classId: 'summoner', branchId: 's_curse', branchName: '蚀骨诅咒', tier: 2, name: '腐化剧毒', glyph: '毒', maxRank: 3, requires: 's_curse_1', color: '#46d14d', summaryPerRank: '蚀骨毒雾伤害与范围 +15%，技能伤害 +10%' },
  { id: 's_curse_3', classId: 'summoner', branchId: 's_curse', branchName: '蚀骨诅咒', tier: 3, name: '灵魂爆裂', glyph: '爆', maxRank: 3, requires: 's_curse_2', color: '#c678ff', summaryPerRank: '暴击率 +5%，暴击伤害 +20%，击杀触发暗影震爆' },

  { id: 's_pact_1', classId: 'summoner', branchId: 's_pact', branchName: '灵魂共鸣', tier: 1, name: '灵脉护佑', glyph: '护', maxRank: 3, color: '#5ec4ff', summaryPerRank: '最大生命 +10%，防御力 +10%，法力上限 +12%' },
  { id: 's_pact_2', classId: 'summoner', branchId: 's_pact', branchName: '灵魂共鸣', tier: 2, name: '血魂虹吸', glyph: '吸', maxRank: 3, requires: 's_pact_1', color: '#e8437f', summaryPerRank: '生命偷取 +2.5%，召唤物命中为主角回复生命' },
  { id: 's_pact_3', classId: 'summoner', branchId: 's_pact', branchName: '灵魂共鸣', tier: 3, name: '永生契约', glyph: '契', maxRank: 3, requires: 's_pact_2', color: '#ffd24d', summaryPerRank: '冷却缩减 +6%，移速 +8%，攻击力 +8%' },
];

export interface StoryChapterDefinition {
  id: string;
  chapterNum: number;
  title: string;
  speakerName: string;
  speakerTitle: string;
  dialogLines: string[];
  objectiveText: string;
  kind: 'talk_npc' | 'kill_zone' | 'kill_boss' | 'clear_rift';
  targetZone?: ZoneId;
  targetTemplateId?: string;
  requiredCount: number;
  rewardGold: number;
  rewardExp: number;
  rewardRarity?: ItemRarity;
  rewardPotions?: number;
}

export const STORY_CHAPTERS: StoryChapterDefinition[] = [
  {
    id: 'ch1_awakening',
    chapterNum: 1,
    title: '第一章 · 暗影苏醒',
    speakerName: '圣域导师·凯恩',
    speakerTitle: '庇护城守望者',
    dialogLines: [
      '勇者，欢迎来到「勇者庇护城」。赤月血蚀降临后，城外的翡翠古林与地下幽冥矿洞已被深渊魔气侵蚀。',
      '城内的铁匠赫拉德可为你强化与洗练神兵，药剂师阿卡拉备好了红蓝药水。整装完毕后，向东踏入翡翠古林，击退逼近城门的魔物吧！',
    ],
    objectiveText: '与圣域导师·凯恩完成出征对话，领取新手补给',
    kind: 'talk_npc',
    requiredCount: 1,
    rewardGold: 120,
    rewardExp: 110,
    rewardRarity: 'magic',
  },
  {
    id: 'ch2_emerald_crisis',
    chapterNum: 2,
    title: '第二章 · 翡翠危机',
    speakerName: '圣域导师·凯恩',
    speakerTitle: '庇护城守望者',
    dialogLines: [
      '斥候来报，东面的「翡翠古林」涌现出大批暗林哥布林与腐化幽狼，林间道路已被封锁。',
      '请深入翡翠古林击杀 6 只魔化生物，并顺路激活古林传送古阵，为后续反攻打通补给线！',
    ],
    objectiveText: '在翡翠古林击杀 6 只魔化怪物',
    kind: 'kill_zone',
    targetZone: 'darkwood',
    requiredCount: 6,
    rewardGold: 260,
    rewardExp: 240,
    rewardRarity: 'rare',
  },
  {
    id: 'ch3_rotten_heart',
    chapterNum: 3,
    title: '第三章 · 腐朽之心',
    speakerName: '铁匠·赫拉德',
    speakerTitle: '庇护城神匠',
    dialogLines: [
      '干得漂亮！但古林东北祭坛深处沉睡的「腐朽古树王」已经彻底狂暴，正是它源源不断释放腐化孢子。',
      '去斩杀这头古林霸主吧！记得点亮技能树（快捷键 K），带上我的锻造祝愿凯旋！',
    ],
    objectiveText: '在翡翠古林东北深处斩杀「腐朽古树王」',
    kind: 'kill_boss',
    targetZone: 'darkwood',
    targetTemplateId: 'treant_boss',
    requiredCount: 1,
    rewardGold: 580,
    rewardExp: 480,
    rewardRarity: 'epic',
  },
  {
    id: 'ch4_undead_mine',
    chapterNum: 4,
    title: '第四章 · 矿洞亡影',
    speakerName: '药剂师·阿卡拉',
    speakerTitle: '庇护城秘术师',
    dialogLines: [
      '古林危机暂缓，但城南的「幽冥矿洞」传来了令人窒息的死灵低语——昔日的矿工与守卫全化作了荒骨剑士与冥火死灵师。',
      '踏入城南幽冥矿洞清剿 8 名亡灵怪物，探明矿脉深处的异变！',
    ],
    objectiveText: '深入幽冥矿洞清剿 8 名亡灵怪物',
    kind: 'kill_zone',
    targetZone: 'bonegrave',
    requiredCount: 8,
    rewardGold: 860,
    rewardExp: 760,
    rewardRarity: 'epic',
  },
  {
    id: 'ch5_skeleton_throne',
    chapterNum: 5,
    title: '第五章 · 骷髅王座',
    speakerName: '圣域导师·凯恩',
    speakerTitle: '庇护城守望者',
    dialogLines: [
      '幽冥矿洞最南端的地下王座上，「白骨领主·李奥瑞克」再度苏醒，麾下死灵军团正准备冲击庇护城南门。',
      '必须先发制人击败李奥瑞克，封印亡灵矿脉，方能开启通往赤月熔岩魔窟的终极之路！',
    ],
    objectiveText: '在幽冥矿洞深处击败「白骨领主·李奥瑞克」',
    kind: 'kill_boss',
    targetZone: 'bonegrave',
    targetTemplateId: 'bone_lord',
    requiredCount: 1,
    rewardGold: 1650,
    rewardExp: 1380,
    rewardRarity: 'legendary',
  },
  {
    id: 'ch6_abyss_reckoning',
    chapterNum: 6,
    title: '第六章 · 终结赤月',
    speakerName: '圣域导师·凯恩',
    speakerTitle: '庇护城守望者',
    dialogLines: [
      '一切灾厄的源头就在东南方的「赤月熔岩魔窟」深处——恐怖魔王「深渊领主·迪亚波罗」正于火山祭坛重塑肉身。',
      '勇者，穿上你的传奇套装，带好阿卡拉的炼金合剂，踏破熔岩魔窟彻底终结深渊领主！',
    ],
    objectiveText: '踏入赤月熔岩魔窟斩杀「深渊领主·迪亚波罗」',
    kind: 'kill_boss',
    targetZone: 'lavacavern',
    targetTemplateId: 'abyss_lord',
    requiredCount: 1,
    rewardGold: 4500,
    rewardExp: 3500,
    rewardRarity: 'legendary',
    rewardPotions: 5,
  },
  {
    id: 'ch7_rift_trial',
    chapterNum: 7,
    title: '第七章 · 裂隙余烬',
    speakerName: '药剂师·阿卡拉',
    speakerTitle: '庇护城秘术师',
    dialogLines: [
      '迪亚波罗虽已陨落，但他崩碎的魔核撕开了广场西侧「深渊秘境石碑」的位面封印，异界魔潮正试图倒灌圣域。',
      '请踏入深渊秘境（快捷键 R）并至少通关第 1 层，将逸散的秘境魔力彻底收束！',
    ],
    objectiveText: '开启并通关深渊秘境第 1 层（或更高层数）',
    kind: 'clear_rift',
    requiredCount: 1,
    rewardGold: 5200,
    rewardExp: 4200,
    rewardRarity: 'legendary',
    rewardPotions: 6,
  },
  {
    id: 'ch8_sanctuary_guardian',
    chapterNum: 8,
    title: '第八章 · 遗忘圣域的守望者',
    speakerName: '圣域导师·凯恩',
    speakerTitle: '庇护城守望者',
    dialogLines: [
      '从翡翠古林的枯木低语，到幽冥矿洞的森冷王座，再到赤月魔窟与无尽裂隙——你的英名早已响彻庇护城的每一座钟楼与酒馆。',
      '收下圣域最高荣誉嘉奖吧！今后无论深渊秘境冲层、全服冰霜魔龙讨伐，还是湖畔垂钓炼金，整片遗忘圣域都任你纵横！',
    ],
    objectiveText: '与圣域导师·凯恩对话，接受遗忘圣域最高荣耀封赏',
    kind: 'talk_npc',
    requiredCount: 1,
    rewardGold: 8800,
    rewardExp: 6000,
    rewardRarity: 'legendary',
    rewardPotions: 10,
  },
];

// ============================================================================
// V11 LIFE SKILLS: HERBALISM, FISHING & ALCHEMY
// ============================================================================
export const LIFE_MATERIAL_ORDER: LifeMaterialId[] = [
  'moonleaf',
  'emerald_moss',
  'ghost_orchid',
  'dragon_bloom',
  'silver_trout',
  'jade_koi',
  'abyss_eel',
  'crimson_arowana',
];

export const LIFE_MATERIALS: Record<LifeMaterialId, LifeMaterialDefinition> = {
  moonleaf: {
    id: 'moonleaf',
    name: '月光草',
    kind: 'herb',
    rarity: 'magic',
    zone: 'darkwood',
    color: '#76e8ff',
    desc: '翡翠古林月华滋养的草药，常用于炼制高纯度生命与法力药剂。',
  },
  emerald_moss: {
    id: 'emerald_moss',
    name: '翡翠灵苔',
    kind: 'herb',
    rarity: 'rare',
    zone: 'darkwood',
    color: '#4ef29b',
    desc: '附生于古林巨树根脉的翠绿灵苔，蕴含充沛生机与自然抗性。',
  },
  ghost_orchid: {
    id: 'ghost_orchid',
    name: '幽冥鬼兰',
    kind: 'herb',
    rarity: 'epic',
    zone: 'bonegrave',
    color: '#b87dff',
    desc: '幽冥矿洞紫晶旁盛开的冷艳冥兰，炼制高阶护体与魔抗秘药的主材。',
  },
  dragon_bloom: {
    id: 'dragon_bloom',
    name: '赤炎龙血草',
    kind: 'herb',
    rarity: 'legendary',
    zone: 'lavacavern',
    color: '#ff6c38',
    desc: '盛开于赤月熔岩裂隙边缘的炙热灵草，可激发出狂暴的赤月战意。',
  },
  silver_trout: {
    id: 'silver_trout',
    name: '银鳞鳟鱼',
    kind: 'fish',
    rarity: 'magic',
    zone: 'sanctuary',
    color: '#9ad4ff',
    desc: '圣域翡翠池常见的鲜美河鱼，熬制冒险鲜汤的基础食材。',
  },
  jade_koi: {
    id: 'jade_koi',
    name: '翡翠锦鲤',
    kind: 'fish',
    rarity: 'rare',
    zone: 'darkwood',
    color: '#4de89b',
    desc: '通体碧玉流光的祥瑞锦鲤，烹制成鲜汤可显著提升打宝幸运。',
  },
  abyss_eel: {
    id: 'abyss_eel',
    name: '幽冥暗鳗',
    kind: 'fish',
    rarity: 'epic',
    zone: 'bonegrave',
    color: '#a970ff',
    desc: '栖息于矿洞地下暗河的稀有电光暗鳗，蕴含惊人的奥术活力。',
  },
  crimson_arowana: {
    id: 'crimson_arowana',
    name: '赤月龙鱼',
    kind: 'fish',
    rarity: 'legendary',
    zone: 'sanctuary',
    color: '#ff9642',
    desc: '极其稀有的传说级赤鳞龙鱼，是炼制终极「赤月龙血神药」的至宝！',
  },
};

export const ALCHEMY_RECIPES: AlchemyRecipeDefinition[] = [
  {
    id: 'elixir_vitality',
    name: '强效生命秘药',
    kind: 'potion',
    color: '#ff5268',
    desc: '提炼月光草精华：立即获得 3 瓶生命药水，并瞬间回复满生命值。',
    ingredients: [{ id: 'moonleaf', qty: 2 }],
    goldCost: 40,
    alchemyXp: 25,
    hpPotionsGain: 3,
    fullRestore: true,
  },
  {
    id: 'elixir_mana',
    name: '奥术源泉药剂',
    kind: 'potion',
    color: '#52b8ff',
    desc: '融合月光草与翡翠灵苔：立即获得 3 瓶法力药水，并激活 90 秒神速回蓝增益。',
    ingredients: [
      { id: 'moonleaf', qty: 1 },
      { id: 'emerald_moss', qty: 1 },
    ],
    goldCost: 55,
    alchemyXp: 30,
    mpPotionsGain: 3,
    buffKind: 'haste',
    buffName: '奥术源泉',
    buffDesc: '移速 +25%，攻速 +30%，冷却大幅缩减',
    buffDuration: 90,
  },
  {
    id: 'elixir_fury',
    name: '狂暴赤月合剂',
    kind: 'elixir',
    color: '#ff6c38',
    desc: '以龙血草与翡翠灵苔淬炼：激活 120 秒狂暴战意（攻击 +35%、暴击率 +20%）。',
    ingredients: [
      { id: 'emerald_moss', qty: 2 },
      { id: 'dragon_bloom', qty: 1 },
    ],
    goldCost: 120,
    alchemyXp: 55,
    buffKind: 'frenzy',
    buffName: '狂暴赤月合剂',
    buffDesc: '攻击力 +35%，暴击率 +20%',
    buffDuration: 120,
  },
  {
    id: 'elixir_iron',
    name: '幽兰疾影秘药',
    kind: 'elixir',
    color: '#b87dff',
    desc: '幽冥鬼兰与暗鳗精粹调配：获得 2 瓶红蓝药水，并激活 120 秒疾风冷却增益。',
    ingredients: [
      { id: 'ghost_orchid', qty: 2 },
      { id: 'abyss_eel', qty: 1 },
    ],
    goldCost: 140,
    alchemyXp: 65,
    hpPotionsGain: 2,
    mpPotionsGain: 2,
    buffKind: 'haste',
    buffName: '幽兰疾影秘药',
    buffDesc: '移速 +25%，攻速 +30%，冷却缩减 +30%',
    buffDuration: 120,
  },
  {
    id: 'dish_koi_soup',
    name: '翡翠锦鲤鲜汤',
    kind: 'dish',
    color: '#ffd24d',
    desc: '暗月旅店秘制鲜鱼汤：激活 180 秒寻宝幸运增益（金币与经验 +50%，神装爆率翻倍）。',
    ingredients: [
      { id: 'silver_trout', qty: 2 },
      { id: 'jade_koi', qty: 1 },
    ],
    goldCost: 90,
    alchemyXp: 50,
    buffKind: 'fortune',
    buffName: '翡翠锦鲤鲜汤',
    buffDesc: '金币与经验 +50%，掉宝品质大幅提升',
    buffDuration: 180,
    fullRestore: true,
  },
  {
    id: 'elixir_dragon',
    name: '赤月龙血神药',
    kind: 'elixir',
    color: '#ff9642',
    desc: '传说级炼金至宝：立即回满红蓝、各赠 4 瓶药水，并激活 180 秒狂暴神威！',
    ingredients: [
      { id: 'dragon_bloom', qty: 2 },
      { id: 'ghost_orchid', qty: 1 },
      { id: 'crimson_arowana', qty: 1 },
    ],
    goldCost: 300,
    alchemyXp: 120,
    hpPotionsGain: 4,
    mpPotionsGain: 4,
    buffKind: 'frenzy',
    buffName: '赤月龙血神威',
    buffDesc: '攻击力 +35%，暴击率 +20%（持续 3 分钟）',
    buffDuration: 180,
    fullRestore: true,
  },
];

// ============================================================================
// V11 ACHIEVEMENT SYSTEM (15 CATEGORIZED ACHIEVEMENTS WITH CLAIMABLE REWARDS)
// ============================================================================
export const ACHIEVEMENT_DEFINITIONS: AchievementDefinition[] = [
  // Combat
  {
    id: 'ach_slay_10',
    title: '圣域试剑',
    description: '累计击杀 10 只野外或秘境怪物。',
    category: 'combat',
    points: 10,
    target: 10,
    metric: 'kills',
    rewardGold: 220,
    rewardExp: 180,
    rewardMaterial: { id: 'moonleaf', qty: 2 },
  },
  {
    id: 'ach_slay_100',
    title: '百魔斩灭',
    description: '累计击杀 100 只魔物，威震翡翠古林与幽冥矿洞。',
    category: 'combat',
    points: 25,
    target: 100,
    metric: 'kills',
    rewardGold: 850,
    rewardExp: 650,
    rewardRarity: 'epic',
  },
  {
    id: 'ach_slay_500',
    title: '暗影死神',
    description: '累计击杀 500 只魔物，令深渊军团闻风丧胆。',
    category: 'combat',
    points: 50,
    target: 500,
    metric: 'kills',
    rewardGold: 2800,
    rewardExp: 2200,
    rewardRarity: 'legendary',
  },
  {
    id: 'ach_boss_1',
    title: '首领终结者',
    description: '成功斩杀任意 1 位世界首领。',
    category: 'combat',
    points: 30,
    target: 1,
    metric: 'boss_kills',
    rewardGold: 900,
    rewardExp: 720,
    rewardRarity: 'epic',
  },
  {
    id: 'ach_streak_20',
    title: '无双连斩',
    description: '单次战斗达成 20 连斩。',
    category: 'combat',
    points: 25,
    target: 20,
    metric: 'best_streak',
    rewardGold: 750,
    rewardExp: 580,
    rewardRarity: 'rare',
  },
  // Exploration & Story
  {
    id: 'ach_waypoints_all',
    title: '圣域漫游者',
    description: '点亮遗忘圣域全部 4 座传送古阵。',
    category: 'exploration',
    points: 25,
    target: 4,
    metric: 'waypoints',
    rewardGold: 800,
    rewardExp: 600,
    rewardRarity: 'epic',
  },
  {
    id: 'ach_story_4',
    title: '编年史见证者',
    description: '推进主线剧情至少到达第 4 章。',
    category: 'exploration',
    points: 30,
    target: 4,
    metric: 'story_chapter',
    rewardGold: 1100,
    rewardExp: 900,
    rewardRarity: 'epic',
  },
  {
    id: 'ach_rift_3',
    title: '深渊裂隙征服者',
    description: '成功通关深渊秘境第 3 层。',
    category: 'exploration',
    points: 45,
    target: 3,
    metric: 'rift_tier',
    rewardGold: 2400,
    rewardExp: 1800,
    rewardRarity: 'legendary',
  },
  // Gear & Wealth
  {
    id: 'ach_gold_5000',
    title: '庇护城巨富',
    description: '随身持有金币达到 5,000。',
    category: 'gear',
    points: 20,
    target: 5000,
    metric: 'gold',
    rewardGold: 600,
    rewardExp: 450,
    rewardRarity: 'rare',
  },
  {
    id: 'ach_legend_3',
    title: '暗金收藏家',
    description: '累计获得 3 件传奇暗金品质装备。',
    category: 'gear',
    points: 35,
    target: 3,
    metric: 'legendaries',
    rewardGold: 1600,
    rewardExp: 1200,
    rewardRarity: 'legendary',
  },
  {
    id: 'ach_enhance_5',
    title: '神匠传人',
    description: '将任意一件已穿戴装备强化至 +5 或更高。',
    category: 'gear',
    points: 30,
    target: 5,
    metric: 'max_enhance',
    rewardGold: 1200,
    rewardExp: 950,
    rewardRarity: 'epic',
  },
  // Life Skills
  {
    id: 'ach_herbs_5',
    title: '百草行者',
    description: '在野外累计采集 5 株灵草。',
    category: 'life',
    points: 20,
    target: 5,
    metric: 'herbs_gathered',
    rewardGold: 550,
    rewardExp: 420,
    rewardRarity: 'rare',
    rewardMaterial: { id: 'emerald_moss', qty: 2 },
  },
  {
    id: 'ach_fish_5',
    title: '圣域垂钓王',
    description: '在圣域翡翠池或野外渔点累计钓起 5 条鱼。',
    category: 'life',
    points: 25,
    target: 5,
    metric: 'fish_caught',
    rewardGold: 680,
    rewardExp: 520,
    rewardRarity: 'epic',
    rewardTitle: 'grand_angler',
  },
  {
    id: 'ach_brew_3',
    title: '炼金大宗师',
    description: '通过炼金工坊累计炼制 3 次秘药或鲜鱼料理。',
    category: 'life',
    points: 30,
    target: 3,
    metric: 'potions_brewed',
    rewardGold: 950,
    rewardExp: 780,
    rewardRarity: 'epic',
    rewardTitle: 'master_alchemist',
  },
  {
    id: 'ach_side_3',
    title: '圣域全才',
    description: '完成并领取至少 3 个生活支线委托。',
    category: 'life',
    points: 40,
    target: 3,
    metric: 'side_quests_claimed',
    rewardGold: 1800,
    rewardExp: 1400,
    rewardRarity: 'legendary',
    rewardTitle: 'sanctuary_polymath',
  },
];
