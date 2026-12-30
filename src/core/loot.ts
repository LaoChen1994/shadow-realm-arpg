import {
  AFFIX_POOL,
  ENEMY_TEMPLATES,
  EQUIP_SLOTS,
  GEM_DEFINITIONS,
  GEM_ORDER,
  HERO_CLASSES,
  ITEM_SETS,
  ITEM_SET_ORDER,
  LEGENDARY_EFFECTS,
  MAX_ENHANCE_LEVEL,
  MAX_LEVEL,
  RARITY_META,
  SLOT_BASE_NAMES,
  SLOT_META,
  SLOT_PREFIXES,
  WING_TIERS,
  ZONES,
} from '../shared/config.ts';
import type {
  ActiveBuff,
  ActiveSetBonus,
  ComputedStats,
  EnemyEntity,
  EquipSlot,
  EquipmentItem,
  GemKind,
  GroundLoot,
  ItemAffix,
  ItemRarity,
  ItemSetId,
  PlayerState,
  StatKey,
  TalentId,
  TitleId,
  WingTier,
  ZoneId,
} from '../shared/types.ts';

let lootUidCounter = 1;

function nextId(prefix: string): string {
  lootUidCounter += 1;
  return `${prefix}_${lootUidCounter}`;
}

const STAT_POWER_WEIGHT: Record<StatKey, number> = {
  atk: 4.2,
  def: 3.2,
  maxHp: 0.45,
  maxMp: 0.3,
  critRate: 9.5,
  critDmg: 2.4,
  lifeSteal: 11.0,
  moveSpeed: 1.4,
  atkSpeed: 6.0,
  cdr: 7.0,
};

function roundStat(value: number, isPercent?: boolean): number {
  if (isPercent) {
    return Math.max(0.5, Math.round(value * 10) / 10);
  }
  return Math.max(1, Math.round(value));
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  const idx = Math.min(arr.length - 1, Math.floor(rng() * arr.length));
  return arr[idx];
}

function rollDefaultRarity(rng: () => number): ItemRarity {
  const r = rng();
  if (r < 0.44) return 'common';
  if (r < 0.74) return 'magic';
  if (r < 0.91) return 'rare';
  if (r < 0.98) return 'epic';
  return 'legendary';
}

export function calculateItemPower(item: EquipmentItem): number {
  let score = item.baseStat.value * STAT_POWER_WEIGHT[item.baseStat.stat];
  for (const affix of item.affixes) {
    score += affix.value * STAT_POWER_WEIGHT[affix.stat];
  }
  if (Array.isArray(item.sockets)) {
    for (const gem of item.sockets) {
      if (!gem) continue;
      const def = GEM_DEFINITIONS[gem];
      if (!def) continue;
      for (const b of def.bonuses) {
        score += b.value * STAT_POWER_WEIGHT[b.stat];
      }
    }
  }
  const rarityBonus = RARITY_META[item.rarity].statMult * 12;
  const enhanceBonus = item.enhanceLevel * 8;
  const legendaryBonus = item.legendaryEffect ? 65 : 0;
  return Math.max(1, Math.round(score + rarityBonus + enhanceBonus + legendaryBonus));
}

function buildBaseStat(
  slot: EquipSlot,
  level: number,
  statMult: number,
  rng: () => number,
): ItemAffix {
  const meta = SLOT_META[slot];
  const variance = 0.92 + rng() * 0.18;
  let raw = 0;
  let isPercent = false;

  switch (slot) {
    case 'weapon':
      raw = (10 + level * 4.2) * statMult * variance;
      break;
    case 'helmet':
      raw = (50 + level * 22) * statMult * variance;
      break;
    case 'armor':
      raw = (7 + level * 2.8) * statMult * variance;
      break;
    case 'gloves':
      raw = (6 + level * 2.4) * statMult * variance;
      break;
    case 'boots':
      raw = (12 + level * 1.4) * statMult * variance;
      break;
    case 'amulet':
      raw = (32 + level * 14) * statMult * variance;
      break;
    case 'ring':
      raw = (3 + level * 0.45) * statMult * variance;
      isPercent = true;
      break;
  }

  return {
    stat: meta.baseStat,
    label: meta.baseLabel,
    value: roundStat(raw, isPercent),
    isPercent: isPercent || undefined,
  };
}

export function generateEquipment(
  level: number,
  forcedRarity?: ItemRarity,
  forcedSlot?: EquipSlot,
  rng: () => number = Math.random,
  forcedSetId?: ItemSetId,
): EquipmentItem {
  const clampedLevel = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
  const rarity = forcedRarity ?? rollDefaultRarity(rng);
  const slot = forcedSlot ?? pick(EQUIP_SLOTS, rng);
  const meta = RARITY_META[rarity];

  const baseStat = buildBaseStat(slot, clampedLevel, meta.statMult, rng);

  const [minAffixes, maxAffixes] = meta.affixCount;
  const affixCount =
    minAffixes + Math.floor(rng() * (maxAffixes - minAffixes + 1));

  const available = [...AFFIX_POOL];
  const affixes: ItemAffix[] = [];

  for (let i = 0; i < affixCount && available.length > 0; i += 1) {
    const idx = Math.min(available.length - 1, Math.floor(rng() * available.length));
    const chosen = available.splice(idx, 1)[0];
    const variance = 0.85 + rng() * 0.3;
    const rawVal = (chosen.base + chosen.perLevel * clampedLevel) * meta.statMult * variance;
    affixes.push({
      stat: chosen.stat,
      label: chosen.label,
      value: roundStat(rawVal, chosen.isPercent),
      isPercent: chosen.isPercent,
    });
  }

  const prefix = pick(SLOT_PREFIXES[rarity], rng);
  const baseName = pick(SLOT_BASE_NAMES[slot], rng);
  const legendaryEffect =
    rarity === 'legendary' ? pick(LEGENDARY_EFFECTS, rng) : undefined;

  let setId: ItemSetId | undefined;
  if (forcedSetId) {
    setId = forcedSetId;
  } else if (rarity === 'legendary') {
    if (rng() < 0.75) {
      setId = pick(ITEM_SET_ORDER, rng);
    }
  } else if (rarity === 'epic') {
    if (rng() < 0.45) {
      setId = pick(ITEM_SET_ORDER, rng);
    }
  }

  const sellPrice = Math.max(
    10,
    Math.round((18 + clampedLevel * 11) * meta.sellMult),
  );

  // Rare: 1 socket, Epic: 1-2 sockets, Legendary: 2 sockets
  let sockets: (GemKind | null)[] | undefined;
  if (rarity === 'rare') {
    sockets = [null];
  } else if (rarity === 'epic') {
    sockets = rng() < 0.55 ? [null, null] : [null];
  } else if (rarity === 'legendary') {
    sockets = [null, null];
  }

  const item: EquipmentItem = {
    id: nextId('eq'),
    name: `${prefix}${baseName}`,
    slot,
    rarity,
    level: clampedLevel,
    enhanceLevel: 0,
    baseStat,
    affixes,
    legendaryEffect,
    setId,
    sockets,
    powerScore: 0,
    sellPrice,
    iconKey: `${slot}_${rarity}`,
  };

  item.powerScore = calculateItemPower(item);
  return item;
}

export function computePlayerStats(
  player: Pick<PlayerState, 'classId' | 'level' | 'attrs' | 'equipment'> & {
    activeBuffs?: ActiveBuff[];
    talents?: Partial<Record<TalentId, number>>;
    skillTree?: Record<string, number>;
    activeTitle?: TitleId | null;
    wingTier?: WingTier;
    equippedPowers?: string[];
    guildLevel?: number;
  },
): ComputedStats {
  const cls = HERO_CLASSES[player.classId];
  const lvlGain = Math.max(0, player.level - 1);
  const { str, agi, int: intel, vit } = player.attrs;
  const primaryVal = player.attrs[cls.primaryAttr];

  let maxHp = cls.baseHp + lvlGain * 26 + vit * 14 + str * 3;
  let maxMp = cls.baseMp + lvlGain * 14 + intel * 10 + (cls.id === 'summoner' ? 20 : 0);
  let atk =
    cls.baseAtk +
    lvlGain * 4.2 +
    primaryVal * 2.2 +
    (cls.primaryAttr !== 'str' ? str * 0.5 : 0);
  let def = cls.baseDef + lvlGain * 1.8 + vit * 1.1 + str * 0.4;
  let critRate = 8 + agi * 0.55 + (cls.id === 'summoner' ? 3 : 0);
  let critDmg = 160 + agi * 1.2 + (cls.id === 'warrior' ? 10 : 0);
  let lifeSteal = 0;
  let moveSpeed = cls.baseMoveSpeed + agi * 0.9;
  let atkSpeed = 100 + agi * 0.6;
  let cdr = 0;
  let skillDmgBonus = 0;
  let legendaryBonus = 0;

  const applyAffix = (affix: ItemAffix): void => {
    switch (affix.stat) {
      case 'atk':
        atk += affix.value;
        break;
      case 'def':
        def += affix.value;
        break;
      case 'maxHp':
        maxHp += affix.value;
        break;
      case 'maxMp':
        maxMp += affix.value;
        break;
      case 'critRate':
        critRate += affix.value;
        break;
      case 'critDmg':
        critDmg += affix.value;
        break;
      case 'lifeSteal':
        lifeSteal += affix.value;
        break;
      case 'moveSpeed':
        moveSpeed += affix.value;
        break;
      case 'atkSpeed':
        atkSpeed += affix.value;
        break;
      case 'cdr':
        cdr += affix.value;
        break;
    }
  };

  const setCounts: Record<ItemSetId, number> = {
    crimson_warlord: 0,
    arcane_tempest: 0,
    shadow_stalker: 0,
  };

  for (const slot of EQUIP_SLOTS) {
    const item = player.equipment[slot];
    if (!item) continue;
    applyAffix(item.baseStat);
    for (const affix of item.affixes) {
      applyAffix(affix);
    }
    if (Array.isArray(item.sockets)) {
      for (const gem of item.sockets) {
        if (!gem) continue;
        const def = GEM_DEFINITIONS[gem];
        if (!def) continue;
        for (const bonus of def.bonuses) {
          applyAffix(bonus);
        }
      }
    }
    if (item.legendaryEffect) {
      legendaryBonus += 65;
    }
    if (item.setId) {
      setCounts[item.setId] += 1;
    }
  }

  const activeSets: ActiveSetBonus[] = ITEM_SET_ORDER.filter((id) => setCounts[id] >= 1)
    .map((id) => ({
      setId: id,
      name: ITEM_SETS[id].name,
      count: setCounts[id],
      has2pc: setCounts[id] >= 2,
      has4pc: setCounts[id] >= 4,
    }))
    .sort((a, b) => b.count - a.count);

  let setPowerBonus = 0;
  let hasArcane2pc = false;
  let hasShadow2pc = false;

  for (const active of activeSets) {
    if (active.setId === 'crimson_warlord') {
      if (active.has2pc) {
        atk *= 1.18;
        critRate += 8;
        setPowerBonus += 95;
      }
      if (active.has4pc) {
        critDmg += 65;
        setPowerBonus += 180;
      }
    } else if (active.setId === 'arcane_tempest') {
      if (active.has2pc) {
        maxMp *= 1.35;
        cdr += 14;
        hasArcane2pc = true;
        setPowerBonus += 95;
      }
      if (active.has4pc) {
        skillDmgBonus += 28;
        setPowerBonus += 180;
      }
    } else if (active.setId === 'shadow_stalker') {
      if (active.has2pc) {
        atkSpeed += 22;
        moveSpeed *= 1.15;
        hasShadow2pc = true;
        setPowerBonus += 95;
      }
      if (active.has4pc) {
        lifeSteal += 8;
        setPowerBonus += 180;
      }
    }
  }

  let hasHaste = false;
  let hasFrenzy = false;
  if (player.activeBuffs) {
    for (const buff of player.activeBuffs) {
      if (buff.timer <= 0) continue;
      if (buff.kind === 'frenzy') hasFrenzy = true;
      if (buff.kind === 'haste') hasHaste = true;
    }
  }

  if (hasFrenzy) {
    atk *= 1.35;
    atkSpeed += 30;
  }

  // Apply Talent Tree ranks
  const t = player.talents;
  let hasArcaneFlow = false;
  let hasTreasureSpeed = false;
  if (t) {
    const brutal = Math.max(0, t.brutal_force ?? 0);
    if (brutal > 0) {
      atk *= 1 + 0.06 * brutal;
      critRate += 2 * brutal;
    }

    const exec = Math.max(0, t.executioner ?? 0);
    if (exec > 0) {
      critDmg += 12 * exec;
    }

    const arcane = Math.max(0, t.arcane_flow ?? 0);
    if (arcane > 0) {
      skillDmgBonus += 7 * arcane;
      cdr += 3 * arcane;
      hasArcaneFlow = true;
    }

    const blood = Math.max(0, t.blood_pact ?? 0);
    if (blood > 0) {
      lifeSteal += 1.6 * blood;
    }

    const bastion = Math.max(0, t.iron_bastion ?? 0);
    if (bastion > 0) {
      maxHp *= 1 + 0.09 * bastion;
      def *= 1 + 0.08 * bastion;
    }

    const hunter = Math.max(0, t.treasure_hunter ?? 0);
    if (hunter > 0) {
      moveSpeed *= 1 + 0.04 * hunter;
      hasTreasureSpeed = true;
    }
  }

  // Apply Class Skill Tree nodes (27 nodes across Warrior / Mage / Summoner)
  const st = player.skillTree;
  let hasSkillTreeCdr = false;
  let hasSkillTreeSpeed = false;
  let hasSkillTreeAtkSpeed = false;
  if (st) {
    const r = (id: string): number => Math.max(0, st[id] ?? 0);

    // Warrior branches
    const wb1 = r('w_blade_1');
    if (wb1 > 0) atk *= 1 + 0.07 * wb1;
    const wb2 = r('w_blade_2');
    if (wb2 > 0) {
      critRate += 4 * wb2;
      skillDmgBonus += 10 * wb2;
    }
    const wb3 = r('w_blade_3');
    if (wb3 > 0) critDmg += 22 * wb3;

    const wba1 = r('w_bastion_1');
    if (wba1 > 0) {
      maxHp *= 1 + 0.1 * wba1;
      def *= 1 + 0.1 * wba1;
    }
    const wba2 = r('w_bastion_2');
    if (wba2 > 0) def *= 1 + 0.08 * wba2;
    const wba3 = r('w_bastion_3');
    if (wba3 > 0) {
      lifeSteal += 2.5 * wba3;
      cdr += 5 * wba3;
      hasSkillTreeCdr = true;
    }

    const ws1 = r('w_storm_1');
    if (ws1 > 0) {
      atkSpeed += 8 * ws1;
      moveSpeed *= 1 + 0.06 * ws1;
      hasSkillTreeAtkSpeed = true;
      hasSkillTreeSpeed = true;
    }
    const ws2 = r('w_storm_2');
    if (ws2 > 0) lifeSteal += 1.5 * ws2;
    const ws3 = r('w_storm_3');
    if (ws3 > 0) {
      atk *= 1 + 0.09 * ws3;
      critRate += 3 * ws3;
    }

    // Mage branches
    const mp1 = r('m_pyro_1');
    if (mp1 > 0) atk *= 1 + 0.08 * mp1;
    const mp2 = r('m_pyro_2');
    if (mp2 > 0) skillDmgBonus += 10 * mp2;
    const mp3 = r('m_pyro_3');
    if (mp3 > 0) critDmg += 24 * mp3;

    const mf1 = r('m_frost_1');
    if (mf1 > 0) {
      maxHp *= 1 + 0.1 * mf1;
      def *= 1 + 0.12 * mf1;
      maxMp *= 1 + 0.12 * mf1;
    }
    const mf2 = r('m_frost_2');
    if (mf2 > 0) critRate += 4 * mf2;
    const mf3 = r('m_frost_3');
    if (mf3 > 0) {
      cdr += 6 * mf3;
      skillDmgBonus += 12 * mf3;
      hasSkillTreeCdr = true;
    }

    const mt1 = r('m_thunder_1');
    if (mt1 > 0) {
      maxMp *= 1 + 0.18 * mt1;
      cdr += 5 * mt1;
      hasSkillTreeCdr = true;
    }
    const mt2 = r('m_thunder_2');
    if (mt2 > 0) {
      atkSpeed += 8 * mt2;
      hasSkillTreeAtkSpeed = true;
    }
    const mt3 = r('m_thunder_3');
    if (mt3 > 0) skillDmgBonus += 15 * mt3;

    // Summoner branches
    const sl1 = r('s_legion_1');
    if (sl1 > 0) atk *= 1 + 0.06 * sl1;
    const sl3 = r('s_legion_3');
    if (sl3 > 0) {
      atkSpeed += 12 * sl3;
      hasSkillTreeAtkSpeed = true;
    }

    const sc1 = r('s_curse_1');
    if (sc1 > 0) atk *= 1 + 0.07 * sc1;
    const sc2 = r('s_curse_2');
    if (sc2 > 0) skillDmgBonus += 10 * sc2;
    const sc3 = r('s_curse_3');
    if (sc3 > 0) {
      critRate += 5 * sc3;
      critDmg += 20 * sc3;
    }

    const sp1 = r('s_pact_1');
    if (sp1 > 0) {
      maxHp *= 1 + 0.1 * sp1;
      def *= 1 + 0.1 * sp1;
      maxMp *= 1 + 0.12 * sp1;
    }
    const sp2 = r('s_pact_2');
    if (sp2 > 0) lifeSteal += 2.5 * sp2;
    const sp3 = r('s_pact_3');
    if (sp3 > 0) {
      cdr += 6 * sp3;
      moveSpeed *= 1 + 0.08 * sp3;
      atk *= 1 + 0.08 * sp3;
      hasSkillTreeCdr = true;
      hasSkillTreeSpeed = true;
    }
  }

  // Apply equipped achievement title bonus
  let hasTitleCdr = false;
  let hasTitleSpeed = false;
  switch (player.activeTitle) {
    case 'novice_hunter':
      atk *= 1.03;
      break;
    case 'slaughter_king':
      critRate += 4;
      break;
    case 'boss_slayer':
      atk *= 1.06;
      maxHp *= 1.06;
      break;
    case 'legend_collector':
      moveSpeed *= 1.06;
      hasTitleSpeed = true;
      break;
    case 'rift_conqueror':
      atk *= 1.08;
      def *= 1.08;
      skillDmgBonus += 8;
      break;
    case 'rich_tycoon':
      def *= 1.08;
      cdr += 5;
      hasTitleCdr = true;
      break;
    case 'master_alchemist':
      maxHp *= 1.05;
      maxMp *= 1.12;
      break;
    case 'grand_angler':
      moveSpeed *= 1.05;
      hasTitleSpeed = true;
      break;
    case 'sanctuary_polymath':
      atk *= 1.06;
      cdr += 4;
      hasTitleCdr = true;
      break;
  }

  // Apply Forged MU Sacred Wing Tier permanent bonuses
  let wingPowerBonus = 0;
  let hasWingSpeed = false;
  let hasWingCdr = false;
  const wingDef = player.wingTier
    ? WING_TIERS.find((w) => w.tier === player.wingTier)
    : undefined;
  if (wingDef) {
    atk *= 1 + wingDef.atkPct / 100;
    maxHp += wingDef.maxHp;
    moveSpeed += wingDef.moveSpeed;
    critRate += wingDef.critRate;
    cdr += wingDef.cdr;
    wingPowerBonus = wingDef.tier * 165;
    hasWingSpeed = true;
    if (wingDef.cdr > 0) hasWingCdr = true;
  }

  // Apply active Kanai's Cube extracted legendary powers
  const activeCubeCount = Array.isArray(player.equippedPowers) ? player.equippedPowers.length : 0;
  if (activeCubeCount > 0) {
    skillDmgBonus += activeCubeCount * 5;
    legendaryBonus += activeCubeCount * 115;
  }

  // Apply Guild Warband Banner permanent combat buff (+2% ATK & +2% MaxHP per Guild Level, Lv.1~10)
  const guildLv = Math.max(0, Math.min(10, Math.round(player.guildLevel ?? 0)));
  let guildPowerBonus = 0;
  if (guildLv > 0) {
    atk *= 1 + 0.02 * guildLv;
    maxHp *= 1 + 0.02 * guildLv;
    guildPowerBonus = guildLv * 90;
  }

  if (hasHaste) {
    moveSpeed *= 1.32;
    cdr = Math.min(60, cdr + 30);
  } else {
    cdr = Math.min(
      hasArcane2pc || hasArcaneFlow || hasTitleCdr || hasSkillTreeCdr || hasWingCdr ? 60 : 50,
      cdr,
    );
  }

  const finalStats: ComputedStats = {
    maxHp: Math.round(maxHp),
    maxMp: Math.round(maxMp),
    atk: Math.round(atk),
    def: Math.round(def),
    critRate: Math.min(85, Math.round(critRate * 10) / 10),
    critDmg: Math.round(critDmg * 10) / 10,
    lifeSteal: Math.min(35, Math.round(lifeSteal * 10) / 10),
    moveSpeed: Math.min(
      hasHaste
        ? 560
        : hasShadow2pc || hasTreasureSpeed || hasTitleSpeed || hasSkillTreeSpeed || hasWingSpeed
          ? 545
          : 440,
      Math.round(moveSpeed),
    ),
    atkSpeed: Math.min(
      hasFrenzy ? 280 : hasShadow2pc || hasSkillTreeAtkSpeed ? 270 : 240,
      Math.round(atkSpeed * 10) / 10,
    ),
    cdr: Math.round(cdr * 10) / 10,
    skillDmgBonus: Math.round(skillDmgBonus * 10) / 10,
    activeSets,
    powerScore: 0,
  };

  finalStats.powerScore = Math.round(
    finalStats.atk * STAT_POWER_WEIGHT.atk +
      finalStats.def * STAT_POWER_WEIGHT.def +
      finalStats.maxHp * STAT_POWER_WEIGHT.maxHp +
      finalStats.maxMp * STAT_POWER_WEIGHT.maxMp +
      finalStats.critRate * STAT_POWER_WEIGHT.critRate +
      (finalStats.critDmg - 100) * STAT_POWER_WEIGHT.critDmg +
      finalStats.lifeSteal * STAT_POWER_WEIGHT.lifeSteal +
      (finalStats.moveSpeed - 180) * STAT_POWER_WEIGHT.moveSpeed +
      (finalStats.atkSpeed - 100) * STAT_POWER_WEIGHT.atkSpeed +
      finalStats.cdr * STAT_POWER_WEIGHT.cdr +
      finalStats.skillDmgBonus * 4 +
      legendaryBonus +
      setPowerBonus +
      wingPowerBonus +
      guildPowerBonus,
  );

  return finalStats;
}

export function getEnhanceCost(item: EquipmentItem): number {
  const rarityMult = RARITY_META[item.rarity].sellMult;
  const levelFactor = 1 + item.level * 0.16;
  const stepFactor = Math.pow(1.48, item.enhanceLevel);
  return Math.max(30, Math.round(35 * levelFactor * stepFactor * (0.7 + rarityMult * 0.22)));
}

export function getEnhanceSuccessRate(item: EquipmentItem): number {
  if (item.enhanceLevel >= MAX_ENHANCE_LEVEL) return 0;
  if (item.enhanceLevel < 3) return 1.0; // +0 -> +1, +1 -> +2, +2 -> +3
  if (item.enhanceLevel < 5) return 0.85; // +3 -> +4, +4 -> +5
  if (item.enhanceLevel < 7) return 0.65; // +5 -> +6, +6 -> +7
  if (item.enhanceLevel < 9) return 0.45; // +7 -> +8, +8 -> +9
  return 0.35; // +9 -> +10
}

function boostAffix(affix: ItemAffix, ratio: number): ItemAffix {
  if (affix.isPercent) {
    const delta = Math.max(0.3, affix.value * ratio);
    return {
      ...affix,
      value: Math.round((affix.value + delta) * 10) / 10,
    };
  }
  const delta = Math.max(1, Math.round(affix.value * ratio));
  return {
    ...affix,
    value: affix.value + delta,
  };
}

export function enhanceItem(
  item: EquipmentItem,
  rng: () => number = Math.random,
): { ok: boolean; item: EquipmentItem } {
  if (item.enhanceLevel >= MAX_ENHANCE_LEVEL) {
    return { ok: false, item };
  }

  const rate = getEnhanceSuccessRate(item);
  const ok = rng() < rate;
  if (!ok) {
    // Never breaks or downgrades item on fail
    return { ok: false, item };
  }

  const cost = getEnhanceCost(item);
  const upgraded: EquipmentItem = {
    ...item,
    enhanceLevel: item.enhanceLevel + 1,
    baseStat: boostAffix(item.baseStat, 0.12),
    affixes: item.affixes.map((affix) => boostAffix(affix, 0.08)),
    sellPrice: Math.round(item.sellPrice * 1.2 + cost * 0.25),
    powerScore: 0,
  };
  upgraded.powerScore = calculateItemPower(upgraded);

  return { ok: true, item: upgraded };
}

export function reforgeItemAffixes(
  item: EquipmentItem,
  rng: () => number = Math.random,
): EquipmentItem {
  const meta = RARITY_META[item.rarity];
  const [minAffixes, maxAffixes] = meta.affixCount;
  const affixCount =
    minAffixes + Math.floor(rng() * (maxAffixes - minAffixes + 1));

  const available = [...AFFIX_POOL];
  const newAffixes: ItemAffix[] = [];

  for (let i = 0; i < affixCount && available.length > 0; i += 1) {
    const idx = Math.min(available.length - 1, Math.floor(rng() * available.length));
    const chosen = available.splice(idx, 1)[0];
    const variance = 0.85 + rng() * 0.34;
    const rawVal = (chosen.base + chosen.perLevel * item.level) * meta.statMult * variance;
    let affix: ItemAffix = {
      stat: chosen.stat,
      label: chosen.label,
      value: roundStat(rawVal, chosen.isPercent),
      isPercent: chosen.isPercent,
    };
    for (let e = 0; e < item.enhanceLevel; e += 1) {
      affix = boostAffix(affix, 0.08);
    }
    newAffixes.push(affix);
  }

  const baseSell = Math.max(10, Math.round((18 + item.level * 11) * meta.sellMult));
  const enhancedSell = Math.round(baseSell * Math.pow(1.22, item.enhanceLevel));

  const reforged: EquipmentItem = {
    ...item,
    affixes: newAffixes,
    sellPrice: Math.max(item.sellPrice, enhancedSell),
    powerScore: 0,
  };
  reforged.powerScore = calculateItemPower(reforged);
  return reforged;
}

function makeLootDrop(
  x: number,
  y: number,
  kind: GroundLoot['kind'],
  rng: () => number,
  extra?: { amount?: number; item?: EquipmentItem; gemKind?: GemKind },
): GroundLoot {
  const angle = rng() * Math.PI * 2;
  const speed = 75 + rng() * 95;
  return {
    id: nextId('loot'),
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    age: 0,
    kind,
    amount: extra?.amount,
    item: extra?.item,
    gemKind: extra?.gemKind,
  };
}

function rollGemKind(tier: 'normal' | 'elite' | 'boss', rng: () => number): GemKind {
  const r = rng();
  if (tier === 'boss') {
    if (r < 0.35) return 'shadow_rune';
    return pick(['ruby', 'sapphire', 'emerald'] as const, rng);
  }
  if (tier === 'elite') {
    if (r < 0.22) return 'shadow_rune';
    return pick(['ruby', 'sapphire', 'emerald'] as const, rng);
  }
  if (r < 0.1) return 'shadow_rune';
  return pick(['ruby', 'sapphire', 'emerald'] as const, rng);
}

function rollTierEquipmentRarity(
  tier: EnemyEntity['tier'],
  rng: () => number,
  luckBoost = 0,
): ItemRarity {
  const r = Math.min(0.9999, rng() + luckBoost);
  if (tier === 'boss') {
    if (r < 0.35) return 'rare';
    if (r < 0.72) return 'epic';
    return 'legendary';
  }
  if (tier === 'elite') {
    if (r < 0.12) return 'magic';
    if (r < 0.54) return 'rare';
    if (r < 0.86) return 'epic';
    return 'legendary';
  }
  if (r < 0.45) return 'common';
  if (r < 0.78) return 'magic';
  if (r < 0.94) return 'rare';
  if (r < 0.99) return 'epic';
  return 'legendary';
}

export function rollMonsterDrops(
  enemy: EnemyEntity,
  rng: () => number = Math.random,
  fortuneBonus = false,
  goldBonusRatio = 0,
): GroundLoot[] {
  const drops: GroundLoot[] = [];
  const tpl = ENEMY_TEMPLATES[enemy.templateId];
  const goldMin = tpl ? tpl.goldMin : 12 + enemy.level * 5;
  const goldMax = tpl ? tpl.goldMax : 24 + enemy.level * 10;
  const goldMult =
    (fortuneBonus ? 1.6 : 1.0) *
    (enemy.eliteModifier ? 1.2 : 1.0) *
    (1 + Math.max(0, goldBonusRatio));
  const luckBoost = (fortuneBonus ? 0.16 : 0) + (enemy.eliteModifier ? 0.08 : 0);
  const totalGold = Math.round((goldMin + rng() * (goldMax - goldMin)) * goldMult);

  if (enemy.tier === 'boss') {
    // High gold split across 3 satisfying piles
    const piles = 3;
    for (let i = 0; i < piles; i += 1) {
      const part = Math.max(25, Math.round((totalGold / piles) * (0.85 + rng() * 0.3)));
      drops.push(makeLootDrop(enemy.x, enemy.y, 'gold', rng, { amount: part }));
    }

    // Guaranteed potions
    drops.push(makeLootDrop(enemy.x, enemy.y, 'hp_potion', rng, { amount: 2 }));
    drops.push(makeLootDrop(enemy.x, enemy.y, 'mp_potion', rng, { amount: 1 }));

    // 2-3 equipment items with guaranteed Epic or Legendary
    const equipCount = fortuneBonus || rng() < 0.5 ? 3 : 2;
    const guaranteedRarity: ItemRarity =
      rng() < (fortuneBonus ? 0.65 : 0.48) ? 'legendary' : 'epic';
    drops.push(
      makeLootDrop(enemy.x, enemy.y, 'equipment', rng, {
        item: generateEquipment(enemy.level + 1, guaranteedRarity, undefined, rng),
      }),
    );

    for (let i = 1; i < equipCount; i += 1) {
      const rarity = rollTierEquipmentRarity('boss', rng, luckBoost);
      drops.push(
        makeLootDrop(enemy.x, enemy.y, 'equipment', rng, {
          item: generateEquipment(enemy.level, rarity, undefined, rng),
        }),
      );
    }

    // Guaranteed 1-2 Rune Gems from world bosses
    const gemCount = fortuneBonus || rng() < 0.45 ? 2 : 1;
    for (let g = 0; g < gemCount; g += 1) {
      drops.push(makeLootDrop(enemy.x, enemy.y, 'gem', rng, { gemKind: rollGemKind('boss', rng) }));
    }

    return drops;
  }

  if (enemy.tier === 'elite') {
    // Generous gold (2 piles)
    const part1 = Math.max(15, Math.round(totalGold * 0.55));
    const part2 = Math.max(15, totalGold - part1);
    drops.push(makeLootDrop(enemy.x, enemy.y, 'gold', rng, { amount: part1 }));
    drops.push(makeLootDrop(enemy.x, enemy.y, 'gold', rng, { amount: part2 }));

    // High chance of potion
    if (rng() < 0.65) {
      const potKind = rng() < 0.6 ? 'hp_potion' : 'mp_potion';
      drops.push(makeLootDrop(enemy.x, enemy.y, potKind, rng, { amount: 1 }));
    }

    // Guaranteed 1 equipment (high chance Rare/Epic/Legendary) + extra chance of 2nd
    const firstRarity = rollTierEquipmentRarity('elite', rng, luckBoost);
    drops.push(
      makeLootDrop(enemy.x, enemy.y, 'equipment', rng, {
        item: generateEquipment(enemy.level, firstRarity, undefined, rng),
      }),
    );

    if (rng() < (fortuneBonus || enemy.eliteModifier ? 0.55 : 0.35)) {
      const secondRarity = rollTierEquipmentRarity('elite', rng, luckBoost);
      drops.push(
        makeLootDrop(enemy.x, enemy.y, 'equipment', rng, {
          item: generateEquipment(enemy.level, secondRarity, undefined, rng),
        }),
      );
    }

    if (rng() < (fortuneBonus ? 0.48 : 0.32)) {
      drops.push(makeLootDrop(enemy.x, enemy.y, 'gem', rng, { gemKind: rollGemKind('elite', rng) }));
    }

    return drops;
  }

  // Normal monster: gold + decent chance of potion/equipment
  drops.push(makeLootDrop(enemy.x, enemy.y, 'gold', rng, { amount: Math.max(5, totalGold) }));

  if (rng() < 0.28) {
    const potKind = rng() < 0.62 ? 'hp_potion' : 'mp_potion';
    drops.push(makeLootDrop(enemy.x, enemy.y, potKind, rng, { amount: 1 }));
  }

  if (rng() < (fortuneBonus ? 0.65 : 0.44)) {
    const rarity = rollTierEquipmentRarity('normal', rng, luckBoost);
    drops.push(
      makeLootDrop(enemy.x, enemy.y, 'equipment', rng, {
        item: generateEquipment(enemy.level, rarity, undefined, rng),
      }),
    );
  }

  if (rng() < (fortuneBonus ? 0.14 : 0.08)) {
    drops.push(makeLootDrop(enemy.x, enemy.y, 'gem', rng, { gemKind: rollGemKind('normal', rng) }));
  }

  return drops;
}

export function rollChestDrops(
  zone: ZoneId,
  x: number,
  y: number,
  fortuneBonus = false,
  rng: () => number = Math.random,
): GroundLoot[] {
  const drops: GroundLoot[] = [];
  const zoneCfg = ZONES[zone];
  const zoneLevel =
    zone === 'sanctuary'
      ? 3
      : Math.max(2, Math.round((zoneCfg.minLevel + zoneCfg.maxLevel) / 2));

  // 2-3 gold piles
  const goldPiles = rng() < 0.5 ? 2 : 3;
  const goldMult = fortuneBonus ? 1.6 : 1.0;
  for (let i = 0; i < goldPiles; i += 1) {
    const amount = Math.round((28 + zoneLevel * 18) * (0.8 + rng() * 0.45) * goldMult);
    drops.push(makeLootDrop(x, y, 'gold', rng, { amount }));
  }

  // Potions
  drops.push(makeLootDrop(x, y, 'hp_potion', rng, { amount: 1 }));
  if (rng() < 0.65) {
    drops.push(makeLootDrop(x, y, 'mp_potion', rng, { amount: 1 }));
  }

  // 1-2 high-quality equipment items
  const equipCount = fortuneBonus || rng() < 0.55 ? 2 : 1;
  const luckBoost = fortuneBonus ? 0.2 : 0.05;
  for (let i = 0; i < equipCount; i += 1) {
    const r = Math.min(0.9999, rng() + luckBoost);
    const rarity: ItemRarity =
      r < 0.12 ? 'magic' : r < 0.52 ? 'rare' : r < 0.86 ? 'epic' : 'legendary';
    drops.push(
      makeLootDrop(x, y, 'equipment', rng, {
        item: generateEquipment(zoneLevel + 1, rarity, undefined, rng),
      }),
    );
  }

  if (rng() < (fortuneBonus ? 0.7 : 0.45)) {
    drops.push(makeLootDrop(x, y, 'gem', rng, { gemKind: rollGemKind('elite', rng) }));
  }

  return drops;
}

export function rollRiftGuardianDrops(
  tier: number,
  x: number,
  y: number,
  rng: () => number = Math.random,
): GroundLoot[] {
  const drops: GroundLoot[] = [];
  const safeTier = Math.max(1, Math.floor(tier));
  const itemLevel = Math.min(MAX_LEVEL, 6 + safeTier * 2);

  // 4 generous gold piles (Diablo-style loot fountain)
  for (let i = 0; i < 4; i += 1) {
    const amount = Math.round((110 + safeTier * 75) * (0.85 + rng() * 0.35));
    drops.push(makeLootDrop(x, y, 'gold', rng, { amount }));
  }

  // Potions
  drops.push(makeLootDrop(x, y, 'hp_potion', rng, { amount: 2 }));
  drops.push(makeLootDrop(x, y, 'mp_potion', rng, { amount: 1 }));

  // 3-4 equipment items with guaranteed Legendary Set piece + guaranteed Epic/Legendary
  const equipCount = rng() < 0.55 ? 4 : 3;
  const guaranteedSetId = pick(ITEM_SET_ORDER, rng);
  drops.push(
    makeLootDrop(x, y, 'equipment', rng, {
      item: generateEquipment(itemLevel, 'legendary', undefined, rng, guaranteedSetId),
    }),
  );

  for (let i = 1; i < equipCount; i += 1) {
    const rarity: ItemRarity = rng() < 0.45 ? 'legendary' : 'epic';
    drops.push(
      makeLootDrop(x, y, 'equipment', rng, {
        item: generateEquipment(itemLevel, rarity, undefined, rng),
      }),
    );
  }

  // Rift Guardians always drop 2 Rune Gems
  drops.push(makeLootDrop(x, y, 'gem', rng, { gemKind: rollGemKind('boss', rng) }));
  drops.push(makeLootDrop(x, y, 'gem', rng, { gemKind: pick(GEM_ORDER, rng) }));

  return drops;
}
