import {
  EQUIP_SLOTS,
  HERO_CLASSES,
  MAX_LEVEL,
  QUEST_DEFINITIONS,
  RIFT_ARENA,
  STORY_CHAPTERS,
  ZONES,
  expForLevel,
} from '../shared/config.ts';
import type {
  CombatDecal,
  EnemyEntity,
  ItemSetId,
  PlayerState,
  SkillDefinition,
  SoundEvent,
  SummonKind,
  ToastNotice,
  WorldState,
} from '../shared/types.ts';
import {
  computePlayerStats,
  rollMonsterDrops,
  rollRiftGuardianDrops,
} from './loot.ts';
import {
  clampToRiftArena,
  resolveObstacleCollisions,
  spawnScaledRiftEnemy,
} from './world.ts';

function getSkillRank(player: Pick<PlayerState, 'skillTree'>, nodeId: string): number {
  return Math.max(0, player.skillTree?.[nodeId] ?? 0);
}

function hasActiveSetPieces(
  player: Pick<PlayerState, 'stats'>,
  setId: ItemSetId,
  pieces: 2 | 4,
): boolean {
  const found = player.stats.activeSets.find((s) => s.setId === setId);
  if (!found) return false;
  return pieces === 4 ? found.has4pc : found.has2pc;
}

let combatUidCounter = 1;

function nextId(prefix: string): string {
  combatUidCounter += 1;
  return `${prefix}_${combatUidCounter}`;
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function pushSound(state: WorldState, sound: SoundEvent): void {
  if (state.soundQueue.length < 24) {
    state.soundQueue.push(sound);
  }
}

export function pushNotice(
  state: WorldState,
  text: string,
  tone: ToastNotice['tone'] = 'info',
): void {
  state.notices.unshift({
    id: nextId('notice'),
    text,
    tone,
    age: 0,
  });
  if (state.notices.length > 6) {
    state.notices.length = 6;
  }
}

export function spawnFloatingText(
  state: WorldState,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 1,
): void {
  // Compact damage text filter: suppress minor non-crit white/pink numbers & tiny gold pickups (<25g)
  if (state.player.settings?.compactDamageText) {
    if (scale <= 1.02 && (color === '#ffffff' || color === '#ffd6d6')) {
      return;
    }
    const goldMatch = /^\+(\d+)\s*金币$/.exec(text);
    if (goldMatch && Number(goldMatch[1]) < 25) {
      return;
    }
  }

  // Nudge vertically & slightly horizontally to avoid stacking overlapping numbers
  let nx = x + ((state.floatingTexts.length % 5) - 2) * 8;
  let ny = y;
  for (let i = state.floatingTexts.length - 1; i >= Math.max(0, state.floatingTexts.length - 12); i -= 1) {
    const other = state.floatingTexts[i];
    if (Math.abs(other.x - nx) < 58 && Math.abs(other.y - ny) < 20) {
      ny = other.y - 21;
    }
  }
  state.floatingTexts.push({
    id: nextId('ft'),
    x: nx,
    y: ny,
    vy: -44,
    text,
    color,
    scale,
    life: 0.92,
    maxLife: 0.92,
  });
  if (state.floatingTexts.length > 48) {
    state.floatingTexts.shift();
  }
}

export function spawnParticles(
  state: WorldState,
  x: number,
  y: number,
  color: string,
  count: number,
  speed = 110,
  size = 4,
): void {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const spd = speed * (0.35 + Math.random() * 0.85);
    const maxLife = 0.28 + Math.random() * 0.32;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      size: size * (0.7 + Math.random() * 0.6),
      color,
      alpha: 1,
      life: maxLife,
      maxLife,
    });
  }
  if (state.particles.length > 340) {
    state.particles.splice(0, state.particles.length - 340);
  }
}

export function spawnCombatDecal(
  state: WorldState,
  kind: CombatDecal['kind'],
  x: number,
  y: number,
  radius: number,
): void {
  const maxLife = 7 + Math.random() * 3;
  state.decals.push({
    id: nextId('decal'),
    kind,
    x,
    y,
    radius,
    angle: Math.random() * Math.PI * 2,
    life: maxLife,
    maxLife,
  });
  if (state.decals.length > 42) {
    state.decals.shift();
  }
}

export function hasLegendaryEffect(
  player: Pick<PlayerState, 'equipment'> & { equippedPowers?: string[] },
  keyword: string,
): boolean {
  if (Array.isArray(player.equippedPowers)) {
    for (const power of player.equippedPowers) {
      if (power && power.includes(keyword)) {
        return true;
      }
    }
  }
  for (const slot of EQUIP_SLOTS) {
    const item = player.equipment[slot];
    if (item?.legendaryEffect && item.legendaryEffect.includes(keyword)) {
      return true;
    }
  }
  return false;
}

export function grantExpAndCheckLevelUp(state: WorldState, expAmount: number): number {
  const player = state.player;
  if (expAmount <= 0 || player.level >= MAX_LEVEL) return 0;

  player.exp += Math.round(expAmount);
  let levelsGained = 0;

  while (player.level < MAX_LEVEL && player.exp >= player.expToNext) {
    player.exp -= player.expToNext;
    player.level += 1;
    player.expToNext = expForLevel(player.level);
    player.unspentAttrPoints += 5;
    player.unspentTalentPoints += 1;
    player.unspentSkillPoints += 1;
    levelsGained += 1;

    player.stats = computePlayerStats(player);
    player.hp = player.stats.maxHp;
    player.mp = player.stats.maxMp;

    pushSound(state, 'level_up');
    state.effects.push({
      id: nextId('efx'),
      kind: 'level_up',
      x: player.x,
      y: player.y,
      radius: 110,
      color: '#ffd966',
      timer: 0.9,
      maxTimer: 0.9,
      fromPlayer: true,
    });
    spawnParticles(state, player.x, player.y, '#ffd966', 24, 150, 5);
    spawnFloatingText(
      state,
      player.x,
      player.y - 42,
      `升级! Lv.${player.level}`,
      '#ffe169',
      1.45,
    );
    pushNotice(
      state,
      `恭喜升至 Lv.${player.level}！获得 5 点可分配属性点，生命与法力已回满。`,
      'level',
    );
  }

  return levelsGained;
}

export function advanceQuestProgressOnKill(state: WorldState, enemy: EnemyEntity): void {
  for (const questState of state.quests) {
    if (questState.completed || questState.claimed) continue;
    const def = QUEST_DEFINITIONS.find((q) => q.id === questState.id);
    if (!def) continue;

    if (def.targetZone && def.targetZone !== enemy.zone) continue;
    if (def.targetTemplateId && def.targetTemplateId !== enemy.templateId) continue;
    if (def.targetTier && def.targetTier !== enemy.tier) continue;

    questState.progress = Math.min(def.requiredCount, questState.progress + 1);
    if (questState.progress >= def.requiredCount) {
      questState.completed = true;
      pushSound(state, 'quest_complete');
      pushNotice(
        state,
        `悬赏任务「${def.title}」已完成！前往悬赏官·凯恩处领取奖励。`,
        'gold',
      );
    }
  }
}

export function handleEnemyDeath(
  state: WorldState,
  enemy: EnemyEntity,
  rng: () => number = Math.random,
): void {
  const idx = state.enemies.findIndex((e) => e.id === enemy.id);
  if (idx === -1) return;
  state.enemies.splice(idx, 1);

  if (state.selectedTargetId === enemy.id) {
    state.selectedTargetId = null;
  }

  const player = state.player;
  player.kills += 1;
  if (enemy.tier === 'boss') {
    player.bossKills += 1;
  }

  // Advance repeatable Tavern Bounty if matching
  const tb = player.tavernBounty;
  if (tb && !tb.completed) {
    if (tb.kind === 'kill_any' || (tb.kind === 'kill_zone' && tb.targetZone === enemy.zone)) {
      tb.progress = Math.min(tb.requiredCount, tb.progress + 1);
      if (tb.progress >= tb.requiredCount) {
        tb.completed = true;
        pushNotice(state, `酒馆悬赏「${tb.title}」已完成！回暗月旅店找莉莉丝领奖！`, 'gold');
        pushSound(state, 'quest_complete');
      }
    }
  }

  // Kill streak tracking & milestone rewards
  player.killStreak += 1;
  player.killStreakTimer = 6.0;
  if (player.killStreak > player.bestKillStreak) {
    player.bestKillStreak = player.killStreak;
  }

  const streakMilestones: Record<number, number> = {
    5: 1,
    15: 2.5,
    30: 5,
    50: 8,
  };
  const hasShadow4pc = hasActiveSetPieces(player, 'shadow_stalker', 4);
  const milestoneFactor = streakMilestones[player.killStreak];
  if (milestoneFactor) {
    const streakMult = hasShadow4pc ? 2 : 1;
    const bonusExp = Math.round(player.level * 12 * milestoneFactor * streakMult);
    grantExpAndCheckLevelUp(state, bonusExp);
    spawnFloatingText(
      state,
      player.x,
      player.y - 52,
      `连斩 x${player.killStreak}！屠戮奖励`,
      '#ffd94d',
      1.35,
    );
    spawnParticles(state, player.x, player.y, '#ffd94d', 16, 145, 4.5);
    pushNotice(
      state,
      `连斩 x${player.killStreak}！触发屠戮奖励，额外获得 +${bonusExp} 经验！`,
      'gold',
    );
  }

  // Legendary effect & w_storm_3: reduce all skill cooldowns on kill
  const storm3Rank = getSkillRank(player, 'w_storm_3');
  const killCdr = (hasLegendaryEffect(player, '冷却缩短') ? 0.6 : 0) + storm3Rank * 0.3;
  if (killCdr > 0) {
    for (const key of Object.keys(player.skillCooldowns)) {
      player.skillCooldowns[key] = Math.max(0, player.skillCooldowns[key] - killCdr);
    }
  }

  // Skill Tree s_curse_3: trigger shadow nova explosion on kill
  const curse3Rank = getSkillRank(player, 's_curse_3');
  if (curse3Rank > 0) {
    const novaRadius = 120;
    state.effects.push({
      id: nextId('efx'),
      kind: 'nova',
      x: enemy.x,
      y: enemy.y,
      radius: novaRadius,
      color: '#b86bff',
      timer: 0.35,
      maxTimer: 0.35,
      fromPlayer: true,
    });
    spawnParticles(state, enemy.x, enemy.y, '#c678ff', 14, 150, 4.5);
    for (const other of [...state.enemies]) {
      if (other.hp <= 0) continue;
      if (Math.hypot(other.x - enemy.x, other.y - enemy.y) <= novaRadius + other.radius) {
        damageEnemy(state, other, 0.55 * curse3Rank, { skipSetProc: true, rng });
      }
    }
  }

  const expReward = Math.round(
    enemy.tier === 'boss'
      ? 240 + enemy.level * 55
      : enemy.tier === 'elite'
        ? 95 + enemy.level * 18
        : 22 + enemy.level * 9,
  );
  // Prefer exact template reward if available via level scaling fallback
  const tplExp =
    enemy.templateId === 'goblin'
      ? 28
      : enemy.templateId === 'wolf'
        ? 42
        : enemy.templateId === 'treant_boss'
          ? 280
          : enemy.templateId === 'skeleton'
            ? 78
            : enemy.templateId === 'necromancer'
              ? 155
              : enemy.templateId === 'cursed_knight'
                ? 185
                : enemy.templateId === 'bone_lord'
                  ? 680
                  : enemy.templateId === 'flame_imp'
                    ? 185
                    : enemy.templateId === 'lava_golem'
                      ? 340
                      : enemy.templateId === 'abyss_lord'
                        ? 1650
                        : expReward;

  grantExpAndCheckLevelUp(state, tplExp);
  advanceQuestProgressOnKill(state, enemy);

  // Main Story progress tracking
  if (!state.story.completedAll) {
    const chapter = STORY_CHAPTERS[state.story.chapterIndex];
    if (chapter && state.story.progress < chapter.requiredCount) {
      let matched = false;
      if (chapter.kind === 'kill_zone' && enemy.zone === chapter.targetZone) {
        matched = true;
      } else if (chapter.kind === 'kill_boss' && enemy.templateId === chapter.targetTemplateId) {
        matched = true;
      }
      if (matched) {
        state.story.progress = Math.min(chapter.requiredCount, state.story.progress + 1);
        if (state.story.progress >= chapter.requiredCount) {
          pushSound(state, 'quest_complete');
          pushNotice(
            state,
            `主线「${chapter.title}」目标已达成！打开主线剧情领取奖励！`,
            'gold',
          );
        }
      }
    }
  }

  // Blood decal on monster death + tactile hitstop on elite/boss kills
  spawnCombatDecal(
    state,
    'blood',
    enemy.x,
    enemy.y,
    enemy.tier === 'boss' ? 46 : enemy.tier === 'elite' ? 32 : 22,
  );
  if (enemy.tier === 'elite' || enemy.tier === 'boss') {
    state.hitstopTimer = Math.max(state.hitstopTimer, 0.032);
  }

  // Talent: blood_pact kill heal (maxHp * 2% * rank)
  const bloodPactRank = Math.max(0, player.talents?.blood_pact ?? 0);
  if (bloodPactRank > 0 && player.hp > 0 && player.hp < player.stats.maxHp) {
    const heal = Math.max(2, Math.round(player.stats.maxHp * 0.02 * bloodPactRank));
    const actualHeal = Math.min(player.stats.maxHp - player.hp, heal);
    if (actualHeal > 0) {
      player.hp += actualHeal;
      if (actualHeal >= 6) {
        spawnFloatingText(
          state,
          player.x,
          player.y - player.radius - 18,
          `+${actualHeal}`,
          '#5cff88',
          0.95,
        );
      }
    }
  }

  // Molten elite death explosion
  if (enemy.eliteModifier === 'molten') {
    const blastRadius = 115;
    state.effects.push({
      id: nextId('efx'),
      kind: 'boss_slam',
      x: enemy.x,
      y: enemy.y,
      radius: blastRadius,
      color: '#ff8a1f',
      timer: 0.55,
      maxTimer: 0.55,
      fromPlayer: false,
    });
    spawnCombatDecal(state, 'scorch', enemy.x, enemy.y, blastRadius * 0.65);
    spawnParticles(state, enemy.x, enemy.y, '#ff771c', 22, 165, 5.5);
    state.screenShake = Math.max(state.screenShake, 5);
    pushSound(state, 'fireball');

    const distToPlayer = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    if (distToPlayer <= blastRadius + player.radius) {
      damagePlayer(state, enemy, Math.max(8, Math.round(enemy.atk * 0.75)));
    }
  }

  // Drop MU Wing Forging Materials (洛克之羽 / 玛雅宝石) from Elites & Bosses
  if (player.wingMaterials) {
    if (enemy.tier === 'boss') {
      player.wingMaterials.feathers += 2;
      player.wingMaterials.mayaGems += 1;
      spawnFloatingText(state, enemy.x, enemy.y - 54, '+2 洛克之羽 · +1 玛雅宝石', '#ffd96b', 1.2);
    } else if (enemy.tier === 'elite') {
      if (rng() < 0.38) {
        player.wingMaterials.feathers += 1;
        spawnFloatingText(state, enemy.x, enemy.y - 46, '+1 洛克之羽', '#7be8ff', 1.05);
      }
      if (rng() < 0.16) {
        player.wingMaterials.mayaGems += 1;
        spawnFloatingText(state, enemy.x, enemy.y - 62, '+1 玛雅宝石', '#ffad5c', 1.05);
      }
    }
  }

  // Endless Rift progression & Rift Guardian showdown (Demon Square waves handled in engine.ts)
  if (state.rift.active && state.rift.mode !== 'demon_square' && !state.rift.cleared && !state.rift.failed) {
    if (enemy.tier === 'boss') {
      state.rift.cleared = true;
      state.rift.clearTime = Math.max(
        1,
        Math.round((state.rift.maxTime - state.rift.timeLeft) * 10) / 10,
      );
      state.rift.rank =
        state.rift.clearTime <= 65 ? 'S' : state.rift.clearTime <= 115 ? 'A' : 'B';
      player.highestRiftTier = Math.max(player.highestRiftTier, state.rift.tier);

      const guardianDrops = rollRiftGuardianDrops(
        state.rift.tier,
        enemy.x,
        enemy.y,
        rng,
      );
      for (const drop of guardianDrops) {
        state.loots.push(drop);
        if (drop.kind === 'equipment' && drop.item?.rarity === 'legendary') {
          player.legendaryDrops += 1;
        }
      }

      spawnParticles(state, enemy.x, enemy.y, '#ff9c38', 38, 185, 6);
      spawnFloatingText(
        state,
        enemy.x,
        enemy.y - 42,
        `秘境通关！评级 ${state.rift.rank}`,
        '#ffe066',
        1.5,
      );
      pushSound(state, 'level_up');
      pushSound(state, 'loot_legendary');
      state.screenShake = Math.max(state.screenShake, 12);
      pushNotice(
        state,
        `恭喜通关深渊秘境第 ${state.rift.tier} 层（评级 ${state.rift.rank}）！秘境守护者爆出传奇套装！`,
        'legendary',
      );
      return;
    }

    const progressGain = enemy.tier === 'elite' ? 18 : 8;
    state.rift.progress = Math.min(100, state.rift.progress + progressGain);
    if (state.rift.progress >= 100 && !state.rift.guardianSpawned) {
      state.rift.guardianSpawned = true;
      state.enemies = state.enemies.filter((e) => e.tier === 'boss');
      const bossPool = ['treant_boss', 'bone_lord', 'abyss_lord'];
      const bossTpl = bossPool[(state.rift.tier - 1) % bossPool.length];
      const guardian = spawnScaledRiftEnemy(
        bossTpl,
        state.rift.tier,
        RIFT_ARENA.centerX,
        RIFT_ARENA.centerY - 120,
        true,
        rng,
      );
      state.enemies.push(guardian);
      state.selectedTargetId = guardian.id;
      pushSound(state, 'boss_roar');
      state.screenShake = Math.max(state.screenShake, 14);
      spawnParticles(state, guardian.x, guardian.y, '#ff4d24', 32, 180, 6);
      pushNotice(
        state,
        `秘境进度 100%！「${guardian.name}」已降临竞技场！`,
        'danger',
      );
    }
  }

  const treasureRank = Math.max(0, player.talents?.treasure_hunter ?? 0);
  const fortuneBonus =
    hasShadow4pc ||
    treasureRank >= 2 ||
    player.activeTitle === 'legend_collector' ||
    player.activeBuffs.some((b) => b.kind === 'fortune' && b.timer > 0);
  const drops = rollMonsterDrops(enemy, rng, fortuneBonus, treasureRank * 0.12);
  let hasLegendary = false;
  let hasHighRarity = false;

  for (const drop of drops) {
    state.loots.push(drop);
    if (drop.kind === 'equipment' && drop.item) {
      if (drop.item.rarity === 'legendary') {
        hasLegendary = true;
        player.legendaryDrops += 1;
      } else if (drop.item.rarity === 'epic' || drop.item.rarity === 'rare') {
        hasHighRarity = true;
      }
    }
  }

  spawnParticles(state, enemy.x, enemy.y, enemy.accentColor, enemy.tier === 'boss' ? 32 : 14, 140, 5);
  spawnFloatingText(state, enemy.x, enemy.y - 26, `+${tplExp} EXP`, '#b5d6ff', 0.9);

  if (hasLegendary) {
    pushSound(state, 'loot_legendary');
    state.screenShake = Math.max(state.screenShake, 0.3);
    pushNotice(state, `天降神光！「${enemy.name}」爆出了传奇暗金装备！`, 'legendary');
  } else if (hasHighRarity) {
    pushSound(state, 'loot_rare');
  }

  if (enemy.tier === 'boss') {
    pushNotice(state, `首领「${enemy.name}」已被斩杀！满地战利品等你拾取！`, 'gold');
  }
}

export interface DamageEnemyOptions {
  bonusCritRate?: number;
  knockback?: number;
  slowDuration?: number;
  stunDuration?: number;
  poisonDuration?: number;
  poisonDps?: number;
  fromSummon?: boolean;
  sourceAtk?: number;
  skipSetProc?: boolean;
  rng?: () => number;
}

export function damageEnemy(
  state: WorldState,
  enemy: EnemyEntity,
  multiplier: number,
  opts: DamageEnemyOptions = {},
): { damage: number; isCrit: boolean; killed: boolean } {
  if (enemy.hp <= 0) {
    return { damage: 0, isCrit: false, killed: false };
  }

  const rng = opts.rng ?? Math.random;
  const player = state.player;
  const baseAtk = opts.sourceAtk ?? player.stats.atk;

  let raw = baseAtk * multiplier * (0.94 + rng() * 0.12);

  // Legendary effect: +18% damage vs elites & bosses
  if (
    !opts.fromSummon &&
    (enemy.tier === 'elite' || enemy.tier === 'boss') &&
    hasLegendaryEffect(player, '精英与首领')
  ) {
    raw *= 1.18;
  }

  // Skill Tree w_blade_3: +10% * rank bonus damage vs elites & bosses
  const blade3Rank = getSkillRank(player, 'w_blade_3');
  if (!opts.fromSummon && blade3Rank > 0 && (enemy.tier === 'elite' || enemy.tier === 'boss')) {
    raw *= 1 + 0.1 * blade3Rank;
  }

  // Skill Tree m_frost_2: +12% * rank bonus damage vs slowed targets
  const frost2Rank = getSkillRank(player, 'm_frost_2');
  if (!opts.fromSummon && frost2Rank > 0 && enemy.slowTimer > 0) {
    raw *= 1 + 0.12 * frost2Rank;
  }

  // Talent: executioner deals +8% * rank damage to targets below 40% HP
  const execRank = Math.max(0, player.talents?.executioner ?? 0);
  if (!opts.fromSummon && execRank > 0 && enemy.hp / Math.max(1, enemy.maxHp) < 0.4) {
    raw *= 1 + 0.08 * execRank;
  }

  const critChance =
    (opts.fromSummon ? 12 : player.stats.critRate + (opts.bonusCritRate ?? 0)) / 100;
  const isCrit = rng() < critChance;
  if (isCrit) {
    raw *= (opts.fromSummon ? 150 : player.stats.critDmg) / 100;
  }

  // Armor mitigation
  let finalDmg = Math.max(1, Math.round(raw * (100 / (100 + enemy.def * 2.4))));

  // Legendary effect: +15% true damage on hit
  if (!opts.fromSummon && hasLegendaryEffect(player, '真实伤害')) {
    finalDmg += Math.max(1, Math.round(raw * 0.15));
  }

  enemy.hp = Math.max(0, enemy.hp - finalDmg);
  enemy.hitFlash = 0.16;

  // Apply knockback
  if (opts.knockback && opts.knockback > 0 && enemy.hp > 0) {
    const kbScale = enemy.tier === 'boss' ? 0.2 : enemy.tier === 'elite' ? 0.55 : 1.0;
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const d = Math.max(0.001, Math.hypot(dx, dy));
    const nx = enemy.x + (dx / d) * opts.knockback * kbScale;
    const ny = enemy.y + (dy / d) * opts.knockback * kbScale;
    const resolved = state.rift.active
      ? clampToRiftArena(nx, ny, enemy.radius)
      : resolveObstacleCollisions(
          nx,
          ny,
          enemy.radius,
          state.obstacles,
          state.worldWidth,
          state.worldHeight,
        );
    enemy.x = resolved.x;
    enemy.y = resolved.y;
  }

  // Status effects
  if (opts.slowDuration && opts.slowDuration > 0) {
    enemy.slowTimer = Math.max(enemy.slowTimer, opts.slowDuration);
  }
  if (opts.stunDuration && opts.stunDuration > 0) {
    const stunScale = enemy.tier === 'boss' ? 0.35 : 1;
    enemy.stunTimer = Math.max(enemy.stunTimer, opts.stunDuration * stunScale);
  }
  if (opts.poisonDuration && opts.poisonDuration > 0 && opts.poisonDps) {
    enemy.poisonTimer = Math.max(enemy.poisonTimer, opts.poisonDuration);
    enemy.poisonDps = Math.max(enemy.poisonDps, opts.poisonDps);
  }

  // Lifesteal & Legendary crit heal
  if (!opts.fromSummon) {
    if (player.stats.lifeSteal > 0) {
      const heal = Math.round(finalDmg * (player.stats.lifeSteal / 100));
      if (heal > 0) {
        player.hp = Math.min(player.stats.maxHp, player.hp + heal);
      }
    }
    if (isCrit && hasLegendaryEffect(player, '暴击时回复')) {
      const critHeal = Math.max(4, Math.round(player.stats.maxHp * 0.04));
      player.hp = Math.min(player.stats.maxHp, player.hp + critHeal);
      spawnParticles(state, enemy.x, enemy.y, '#ff7326', 8, 120, 4);
    }

    // Crimson Warlord 4pc: fiery nova burst on crit
    if (
      isCrit &&
      !opts.skipSetProc &&
      hasActiveSetPieces(player, 'crimson_warlord', 4)
    ) {
      const novaRadius = 110;
      state.effects.push({
        id: nextId('efx'),
        kind: 'nova',
        x: enemy.x,
        y: enemy.y,
        radius: novaRadius,
        color: '#ff6e42',
        timer: 0.34,
        maxTimer: 0.34,
        fromPlayer: true,
      });
      spawnParticles(state, enemy.x, enemy.y, '#ff7b36', 14, 150, 4.5);
      for (const other of [...state.enemies]) {
        if (other.id === enemy.id || other.hp <= 0) continue;
        if (Math.hypot(other.x - enemy.x, other.y - enemy.y) <= novaRadius + other.radius) {
          damageEnemy(state, other, 0.45, { skipSetProc: true, rng });
        }
      }
    }
  }

  // Feedback: floating text, particles, audio
  spawnFloatingText(
    state,
    enemy.x + (rng() - 0.5) * 18,
    enemy.y - enemy.radius - 6,
    isCrit ? `暴击 ${finalDmg}` : `${finalDmg}`,
    isCrit ? '#ffd447' : opts.fromSummon ? '#7effd4' : '#ffffff',
    isCrit ? 1.3 : 1.0,
  );
  spawnParticles(
    state,
    enemy.x,
    enemy.y,
    isCrit ? '#ffcc44' : '#ff6b4a',
    isCrit ? 9 : 5,
    120,
    isCrit ? 4.5 : 3.5,
  );
  pushSound(state, isCrit ? 'crit' : 'hit');
  if (isCrit) {
    state.screenShake = Math.max(state.screenShake, enemy.tier === 'boss' ? 4.5 : 2.5);
    spawnCombatDecal(state, 'blood', enemy.x, enemy.y, 16 + Math.min(18, enemy.radius * 0.45));
    if (enemy.tier === 'elite' || enemy.tier === 'boss') {
      state.hitstopTimer = Math.max(state.hitstopTimer, 0.032);
    }
  }

  let killed = false;
  if (enemy.hp <= 0) {
    killed = true;
    handleEnemyDeath(state, enemy, rng);
  }

  return { damage: finalDmg, isCrit, killed };
}

export function damagePlayer(
  state: WorldState,
  _enemy: EnemyEntity,
  rawDmg: number,
): number {
  const player = state.player;
  if ((!state.rift.active && ZONES[state.currentZone].safeZone) || player.invulnTimer > 0 || player.hp <= 0) {
    return 0;
  }

  let mitigated = Math.max(
    1,
    Math.round(rawDmg * (100 / (100 + player.stats.def * 2.2))),
  );

  // Legendary low-HP shield effect
  if (
    player.hp / Math.max(1, player.stats.maxHp) < 0.35 &&
    hasLegendaryEffect(player, '获得护盾')
  ) {
    mitigated = Math.max(1, Math.round(mitigated * 0.75));
  }

  player.hp = Math.max(0, player.hp - mitigated);
  player.hitFlash = 0.22;
  state.screenShake = Math.max(state.screenShake, 0.15);

  spawnFloatingText(
    state,
    player.x,
    player.y - player.radius - 10,
    `-${mitigated}`,
    '#ff4d4d',
    1.1,
  );
  spawnParticles(state, player.x, player.y, '#ff3b3b', 7, 100, 4);
  pushSound(state, 'hit');

  return mitigated;
}

export function performBasicAttack(state: WorldState, targetAngle: number): void {
  const player = state.player;
  const cls = HERO_CLASSES[player.classId];

  player.facing = targetAngle;
  player.attackAnim = 0.24;
  player.basicAttackCd = cls.attackCooldown / Math.max(0.5, player.stats.atkSpeed / 100);

  if (player.classId === 'warrior') {
    const arcRange = cls.attackRange + 34;
    state.effects.push({
      id: nextId('efx'),
      kind: 'slash_arc',
      x: player.x,
      y: player.y,
      angle: targetAngle,
      radius: arcRange,
      color: '#ff9b4a',
      timer: 0.22,
      maxTimer: 0.22,
      fromPlayer: true,
    });
    pushSound(state, 'slash');

    const snapshot = [...state.enemies];
    for (const enemy of snapshot) {
      if (enemy.hp <= 0) continue;
      const dx = enemy.x - player.x;
      const dy = enemy.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= arcRange + enemy.radius) {
        const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - targetAngle));
        if (diff <= 1.25 || dist <= enemy.radius + player.radius + 18) {
          damageEnemy(state, enemy, 1.0, { knockback: 18 });
        }
      }
    }
    return;
  }

  const isMage = player.classId === 'mage';
  const speed = isMage ? 610 : 720;
  const life = cls.attackRange / speed + 0.16;

  state.projectiles.push({
    id: nextId('proj'),
    fromPlayer: true,
    x: player.x + Math.cos(targetAngle) * (player.radius + 8),
    y: player.y + Math.sin(targetAngle) * (player.radius + 8),
    vx: Math.cos(targetAngle) * speed,
    vy: Math.sin(targetAngle) * speed,
    radius: isMage ? 9 : 6,
    damage: 1.0,
    color: isMage ? '#6cb8ff' : '#70f0aa',
    glowColor: isMage ? '#bfe2ff' : '#d6ffea',
    life,
    maxLife: life,
    pierce: 0,
    hitIds: [],
  });
  pushSound(state, isMage ? 'fireball' : 'arrow');
}

export function spawnEnemyProjectile(state: WorldState, enemy: EnemyEntity): void {
  const baseAngle = Math.atan2(state.player.y - enemy.y, state.player.x - enemy.x);

  // Boss Phase 2+ fires a blazing 3-way fan barrage (±22°)
  if (enemy.tier === 'boss' && enemy.bossPhase >= 2) {
    const spreadRad = (22 * Math.PI) / 180;
    const angles = [baseAngle - spreadRad, baseAngle, baseAngle + spreadRad];
    const speed = 310;
    for (const angle of angles) {
      state.projectiles.push({
        id: nextId('eproj'),
        fromPlayer: false,
        x: enemy.x + Math.cos(angle) * (enemy.radius + 8),
        y: enemy.y + Math.sin(angle) * (enemy.radius + 8),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 10,
        damage: Math.round(enemy.atk * 0.85),
        color: '#ff6624',
        glowColor: '#ffd257',
        life: 1.9,
        maxLife: 1.9,
        pierce: 0,
        hitIds: [],
      });
    }
    pushSound(state, 'fireball');
    return;
  }

  const speed = 340;
  state.projectiles.push({
    id: nextId('eproj'),
    fromPlayer: false,
    x: enemy.x + Math.cos(baseAngle) * (enemy.radius + 6),
    y: enemy.y + Math.sin(baseAngle) * (enemy.radius + 6),
    vx: Math.cos(baseAngle) * speed,
    vy: Math.sin(baseAngle) * speed,
    radius: 8,
    damage: enemy.atk,
    color: enemy.accentColor,
    glowColor: '#ff7043',
    life: 1.6,
    maxLife: 1.6,
    pierce: 0,
    hitIds: [],
  });
  pushSound(state, 'fireball');
}

export function executeSkill(
  state: WorldState,
  skill: SkillDefinition,
  targetX: number,
  targetY: number,
): void {
  const player = state.player;
  const angle = Math.atan2(targetY - player.y, targetX - player.x);
  player.facing = angle;
  player.attackAnim = 0.28;

  const skillDmgScale = 1 + (player.stats.skillDmgBonus ?? 0) / 100;
  const effectiveMult = skill.damageMultiplier * skillDmgScale;

  // Arcane Tempest 4pc & m_thunder_3: restore maxMp on skill cast
  if (hasActiveSetPieces(player, 'arcane_tempest', 4)) {
    const mpRestore = Math.max(4, Math.round(player.stats.maxMp * 0.04));
    player.mp = Math.min(player.stats.maxMp, player.mp + mpRestore);
    spawnParticles(state, player.x, player.y, '#5ec4ff', 6, 80, 3.5);
  }
  const thunder3Rank = getSkillRank(player, 'm_thunder_3');
  if (thunder3Rank > 0) {
    const mpRestore = Math.max(3, Math.round(player.stats.maxMp * 0.03 * thunder3Rank));
    player.mp = Math.min(player.stats.maxMp, player.mp + mpRestore);
    spawnParticles(state, player.x, player.y, '#b099ff', 6, 85, 3.5);
  }

  switch (skill.kind) {
    case 'melee_arc': {
      const blade1Rank = getSkillRank(player, 'w_blade_1');
      const r = (skill.radius ?? skill.range) * (1 + 0.12 * blade1Rank);
      state.effects.push({
        id: nextId('efx'),
        kind: 'slash_arc',
        x: player.x,
        y: player.y,
        angle,
        radius: r,
        color: skill.color,
        timer: 0.32,
        maxTimer: 0.32,
        fromPlayer: true,
      });
      pushSound(state, 'slash');
      spawnParticles(
        state,
        player.x + Math.cos(angle) * 55,
        player.y + Math.sin(angle) * 55,
        skill.accentColor,
        14,
        150,
        4.5,
      );

      for (const enemy of [...state.enemies]) {
        if (enemy.hp <= 0) continue;
        const dx = enemy.x - player.x;
        const dy = enemy.y - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= r + enemy.radius) {
          const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - angle));
          if (diff <= 1.35 || dist <= enemy.radius + 35) {
            damageEnemy(state, enemy, effectiveMult, { knockback: 32 });
          }
        }
      }
      break;
    }

    case 'dash': {
      const distRequested = Math.hypot(targetX - player.x, targetY - player.y);
      const dashDist = Math.min(skill.range, Math.max(120, distRequested));
      const steps = 6;
      const hitRadius = skill.radius ?? 85;
      const hitSet = new Set<string>();
      const isCharge = skill.id === 'w_charge';

      for (let step = 1; step <= steps; step += 1) {
        const nx = player.x + (Math.cos(angle) * dashDist) / steps;
        const ny = player.y + (Math.sin(angle) * dashDist) / steps;
        const resolved = state.rift.active
          ? clampToRiftArena(nx, ny, player.radius)
          : resolveObstacleCollisions(
              nx,
              ny,
              player.radius,
              state.obstacles,
              state.worldWidth,
              state.worldHeight,
            );
        player.x = resolved.x;
        player.y = resolved.y;

        spawnParticles(state, player.x, player.y, skill.color, 4, 80, 4);

        for (const enemy of [...state.enemies]) {
          if (enemy.hp <= 0 || hitSet.has(enemy.id)) continue;
          if (Math.hypot(enemy.x - player.x, enemy.y - player.y) <= hitRadius + enemy.radius) {
            hitSet.add(enemy.id);
            damageEnemy(state, enemy, effectiveMult, {
              knockback: isCharge ? 55 : 22,
              stunDuration: isCharge ? 1.25 : 0,
            });
          }
        }
      }

      // Skill Tree w_bastion_2: w_charge heals 5% * rank maxHp on hit
      const bastion2Rank = getSkillRank(player, 'w_bastion_2');
      if (isCharge && bastion2Rank > 0 && hitSet.size > 0 && player.hp > 0) {
        const heal = Math.max(5, Math.round(player.stats.maxHp * 0.05 * bastion2Rank));
        player.hp = Math.min(player.stats.maxHp, player.hp + heal);
        spawnFloatingText(state, player.x, player.y - 34, `+${heal}`, '#5cff88', 1.05);
      }

      state.effects.push({
        id: nextId('efx'),
        kind: 'slash_arc',
        x: player.x,
        y: player.y,
        angle,
        radius: hitRadius + 20,
        color: skill.color,
        timer: 0.28,
        maxTimer: 0.28,
        fromPlayer: true,
      });
      pushSound(state, 'slash');
      state.screenShake = Math.max(state.screenShake, 0.16);
      break;
    }

    case 'projectile': {
      const speed = 560;
      const life = skill.range / speed + 0.2;
      const pyro1Rank = getSkillRank(player, 'm_pyro_1');
      const pyro2Rank = getSkillRank(player, 'm_pyro_2');
      const splashRadius = (skill.radius ?? 90) * (1 + 0.15 * pyro1Rank);

      const fireAngles =
        pyro2Rank > 0 ? [angle, angle - 0.24, angle + 0.24] : [angle];

      for (let i = 0; i < fireAngles.length; i += 1) {
        const a = fireAngles[i];
        const isMain = i === 0;
        state.projectiles.push({
          id: nextId('proj'),
          fromPlayer: true,
          x: player.x + Math.cos(a) * (player.radius + 10),
          y: player.y + Math.sin(a) * (player.radius + 10),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          radius: isMain ? 13 : 10,
          damage: isMain ? effectiveMult : effectiveMult * (0.55 + 0.12 * pyro2Rank),
          color: skill.color,
          glowColor: skill.accentColor,
          life,
          maxLife: life,
          pierce: 0,
          hitIds: [],
          splashRadius: isMain ? splashRadius : splashRadius * 0.72,
        });
      }
      pushSound(state, 'fireball');
      break;
    }

    case 'nova': {
      const r = skill.radius ?? 160;
      const isFrost = skill.id === 'm_frostnova';
      const isFlame = skill.id === 'w_flame';

      state.effects.push({
        id: nextId('efx'),
        kind: 'nova',
        x: player.x,
        y: player.y,
        radius: r,
        color: skill.color,
        timer: 0.45,
        maxTimer: 0.45,
        fromPlayer: true,
      });
      if (isFrost) {
        spawnCombatDecal(state, 'frost', player.x, player.y, r * 0.72);
      } else if (isFlame) {
        spawnCombatDecal(state, 'scorch', player.x, player.y, r * 0.72);
      }
      spawnParticles(state, player.x, player.y, skill.accentColor, 24, 190, 5);
      pushSound(state, isFrost ? 'lightning' : 'fireball');
      state.screenShake = Math.max(state.screenShake, isFlame ? 0.24 : 0.16);

      for (const enemy of [...state.enemies]) {
        if (enemy.hp <= 0) continue;
        if (Math.hypot(enemy.x - player.x, enemy.y - player.y) <= r + enemy.radius) {
          damageEnemy(state, enemy, effectiveMult, {
            bonusCritRate: isFlame ? 35 : 0,
            knockback: isFlame ? 42 : 20,
            slowDuration: isFrost ? 4.2 : 0,
            stunDuration: isFrost ? 0.75 : 0,
          });
        }
      }
      break;
    }

    case 'lightning': {
      // Find primary target near (targetX, targetY) within range
      let primary: EnemyEntity | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const enemy of state.enemies) {
        if (enemy.hp <= 0) continue;
        const distFromPlayer = Math.hypot(enemy.x - player.x, enemy.y - player.y);
        if (distFromPlayer > skill.range + enemy.radius) continue;
        const distToAim = Math.hypot(enemy.x - targetX, enemy.y - targetY);
        if (distToAim < bestDist) {
          bestDist = distToAim;
          primary = enemy;
        }
      }

      pushSound(state, 'lightning');
      state.screenShake = Math.max(state.screenShake, 0.18);

      if (!primary) {
        const clampedDist = Math.min(skill.range, Math.hypot(targetX - player.x, targetY - player.y));
        const endX = player.x + Math.cos(angle) * clampedDist;
        const endY = player.y + Math.sin(angle) * clampedDist;
        state.effects.push({
          id: nextId('efx'),
          kind: 'lightning_bolt',
          x: player.x,
          y: player.y,
          targetX: endX,
          targetY: endY,
          radius: 18,
          color: skill.color,
          timer: 0.35,
          maxTimer: 0.35,
          fromPlayer: true,
        });
        spawnParticles(state, endX, endY, skill.accentColor, 12, 140, 4);
        break;
      }

      const chainTargets: EnemyEntity[] = [primary];
      const chainRadius = skill.radius ?? 160;
      const maxChainTargets = 4 + getSkillRank(player, 'm_thunder_2');
      for (const enemy of state.enemies) {
        if (chainTargets.length >= maxChainTargets) break;
        if (enemy.id === primary.id || enemy.hp <= 0) continue;
        if (Math.hypot(enemy.x - primary.x, enemy.y - primary.y) <= chainRadius) {
          chainTargets.push(enemy);
        }
      }

      let fromX = player.x;
      let fromY = player.y;
      for (let i = 0; i < chainTargets.length; i += 1) {
        const target = chainTargets[i];
        state.effects.push({
          id: nextId('efx'),
          kind: 'lightning_bolt',
          x: fromX,
          y: fromY,
          targetX: target.x,
          targetY: target.y,
          radius: 22,
          color: skill.color,
          timer: 0.38,
          maxTimer: 0.38,
          fromPlayer: true,
        });
        spawnParticles(state, target.x, target.y, skill.accentColor, 12, 150, 4);
        const mult = i === 0 ? effectiveMult : effectiveMult * 0.72;
        fromX = target.x;
        fromY = target.y;
        damageEnemy(state, target, mult, { stunDuration: 0.35 });
      }
      break;
    }

    case 'aoe_zone': {
      const dist = Math.hypot(targetX - player.x, targetY - player.y);
      const clampedDist = Math.min(skill.range, dist);
      const zx = player.x + Math.cos(angle) * clampedDist;
      const zy = player.y + Math.sin(angle) * clampedDist;
      const isPoison = skill.id === 's_blight';
      const curse2Rank = getSkillRank(player, 's_curse_2');
      const pyro3Rank = getSkillRank(player, 'm_pyro_3');
      const radius =
        (skill.radius ?? 160) * (isPoison ? 1 + 0.15 * curse2Rank : 1);
      const zoneMult =
        effectiveMult *
        (isPoison ? 1 + 0.15 * curse2Rank : 1 + 0.2 * pyro3Rank);
      const duration = skill.duration ?? 4.0;

      state.effects.push({
        id: nextId('efx'),
        kind: isPoison ? 'poison_cloud' : 'meteor',
        x: zx,
        y: zy,
        radius,
        color: skill.color,
        timer: duration,
        maxTimer: duration,
        tickTimer: 0.45,
        dps: zoneMult,
        fromPlayer: true,
      });
      if (!isPoison) {
        spawnCombatDecal(state, 'scorch', zx, zy, radius * 0.78);
      }

      pushSound(state, isPoison ? 'arrow' : 'fireball');
      spawnParticles(state, zx, zy, skill.accentColor, 20, 160, 5);
      state.screenShake = Math.max(state.screenShake, isPoison ? 0.1 : 0.22);

      // Immediate impact burst
      for (const enemy of [...state.enemies]) {
        if (enemy.hp <= 0) continue;
        if (Math.hypot(enemy.x - zx, enemy.y - zy) <= radius + enemy.radius) {
          damageEnemy(state, enemy, zoneMult, {
            poisonDuration: isPoison ? 4.0 : 0,
            poisonDps: isPoison ? Math.max(6, Math.round(player.stats.atk * 0.35)) : 0,
          });
        }
      }
      break;
    }

    case 'whirlwind': {
      const duration = skill.duration ?? 3.5;
      const storm2Rank = getSkillRank(player, 'w_storm_2');
      player.whirlwindTimer = duration;
      triggerWhirlwindPulse(
        state,
        skill.radius ?? 135,
        effectiveMult * (1 + 0.14 * storm2Rank),
      );
      break;
    }

    case 'summon': {
      const legion1 = getSkillRank(player, 's_legion_1');
      const legion2 = getSkillRank(player, 's_legion_2');
      const legion3 = getSkillRank(player, 's_legion_3');
      const statScale = 1 + 0.22 * legion1;
      const maxLife = (skill.duration ?? 32) + legion2 * 8;
      const summonCap = 3 + legion2;

      const spawnOne = (
        kind: SummonKind,
        name: string,
        radius: number,
        hpRatio: number,
        atkRatio: number,
        offsetAngle: number,
        distFromPlayer: number,
      ): void => {
        const sx = player.x + Math.cos(offsetAngle) * distFromPlayer;
        const sy = player.y + Math.sin(offsetAngle) * distFromPlayer;
        const resolved = state.rift.active
          ? clampToRiftArena(sx, sy, radius)
          : resolveObstacleCollisions(
              sx,
              sy,
              radius,
              state.obstacles,
              state.worldWidth,
              state.worldHeight,
            );
        const sHp = Math.round(player.stats.maxHp * hpRatio * statScale);
        state.summons.push({
          id: nextId(kind),
          kind,
          name,
          x: resolved.x,
          y: resolved.y,
          facing: angle,
          radius,
          hp: sHp,
          maxHp: sHp,
          atk: Math.max(14, Math.round(player.stats.atk * atkRatio * statScale)),
          attackTimer: 0.2,
          lifeTimer: maxLife,
          maxLife,
        });
        spawnParticles(state, resolved.x, resolved.y, skill.color, 16, 130, 5);
      };

      if (skill.id === 's_infernal') {
        // Replace existing infernal golem while keeping wolf/skeleton legion
        state.summons = state.summons.filter((s) => s.kind !== 'infernal_golem');
        while (state.summons.length >= summonCap) {
          state.summons.shift();
        }
        spawnOne(
          'infernal_golem',
          '深渊炎魔',
          26,
          1.45,
          1.15 * (1 + 0.22 * legion3),
          angle,
          72,
        );
        pushSound(state, 'boss_roar');
        state.screenShake = Math.max(state.screenShake, 4);
        pushNotice(state, '深渊裂开！召唤出「深渊炎魔」横扫群魔！', 'gold');
      } else {
        // s_skeletons: summon 1 wolf + 1 skeleton_guard, respecting summonCap = 3 + s_legion_2
        spawnOne('wolf', '幽冥灵狼', 18, 0.85, 0.72, angle - 0.85, 58);
        spawnOne('skeleton_guard', '白骨卫士', 20, 1.1, 0.8, angle + 0.85, 58);
        while (state.summons.length > summonCap) {
          const evictIdx = state.summons.findIndex((s) => s.kind !== 'infernal_golem');
          state.summons.splice(evictIdx >= 0 ? evictIdx : 0, 1);
        }
        pushSound(state, 'teleport');
        pushNotice(
          state,
          `亡灵契约生效！灵狼与白骨卫士降临（当前军团 ${state.summons.length}/${summonCap}）！`,
          'info',
        );
      }
      break;
    }

    case 'multishot': {
      const curse1Rank = getSkillRank(player, 's_curse_1');
      const count = 3 + curse1Rank;
      const spread = 0.22 + (count - 1) * 0.08;
      const speed = 720;
      const life = skill.range / speed + 0.16;

      for (let i = 0; i < count; i += 1) {
        const offset = count === 1 ? 0 : ((i / (count - 1)) - 0.5) * spread;
        const a = angle + offset;
        state.projectiles.push({
          id: nextId('proj'),
          fromPlayer: true,
          x: player.x + Math.cos(a) * (player.radius + 8),
          y: player.y + Math.sin(a) * (player.radius + 8),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          radius: 7,
          damage: effectiveMult,
          color: skill.color,
          glowColor: skill.accentColor,
          life,
          maxLife: life,
          pierce: 2,
          hitIds: [],
        });
      }
      pushSound(state, 'arrow');
      break;
    }
  }
}

let whirlwindTickAccum = 0;

function triggerWhirlwindPulse(state: WorldState, radius: number, mult: number): void {
  const player = state.player;
  state.effects.push({
    id: nextId('efx'),
    kind: 'slash_arc',
    x: player.x,
    y: player.y,
    angle: state.time * 14,
    radius,
    color: '#ffbe4d',
    timer: 0.22,
    maxTimer: 0.22,
    fromPlayer: true,
  });
  pushSound(state, 'slash');
  spawnParticles(state, player.x, player.y, '#ffd875', 8, 160, 4);

  for (const enemy of [...state.enemies]) {
    if (enemy.hp <= 0) continue;
    if (Math.hypot(enemy.x - player.x, enemy.y - player.y) <= radius + enemy.radius) {
      damageEnemy(state, enemy, mult, { knockback: 14 });
    }
  }
}

export function updateCombatSystems(state: WorldState, dt: number): void {
  const player = state.player;

  // 1. Whirlwind continuous spinning slashes
  if (player.whirlwindTimer > 0) {
    whirlwindTickAccum += dt;
    if (whirlwindTickAccum >= 0.32) {
      whirlwindTickAccum -= 0.32;
      const storm2Rank = getSkillRank(player, 'w_storm_2');
      const wwMult =
        0.85 * (1 + (player.stats.skillDmgBonus ?? 0) / 100) * (1 + 0.14 * storm2Rank);
      triggerWhirlwindPulse(state, 135, wwMult);
    }
  } else {
    whirlwindTickAccum = 0;
  }

  // 2. Summons AI & attacks
  for (let i = state.summons.length - 1; i >= 0; i -= 1) {
    const summon = state.summons[i];
    summon.lifeTimer -= dt;
    if (summon.attackTimer > 0) summon.attackTimer = Math.max(0, summon.attackTimer - dt);

    if (summon.lifeTimer <= 0 || summon.hp <= 0) {
      spawnParticles(state, summon.x, summon.y, '#63ffd1', 10, 90, 4);
      state.summons.splice(i, 1);
      continue;
    }

    // Find nearest enemy within 440px of player or summon
    let target: EnemyEntity | null = null;
    let bestDist = 440;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      const d = Math.hypot(enemy.x - summon.x, enemy.y - summon.y);
      if (d < bestDist) {
        bestDist = d;
        target = enemy;
      }
    }

    if (target) {
      const dx = target.x - summon.x;
      const dy = target.y - summon.y;
      const dist = Math.max(0.001, Math.hypot(dx, dy));
      summon.facing = Math.atan2(dy, dx);

      if (dist > summon.radius + target.radius + 14) {
        const speed = 265;
        const resolved = resolveObstacleCollisions(
          summon.x + (dx / dist) * speed * dt,
          summon.y + (dy / dist) * speed * dt,
          summon.radius,
          state.obstacles,
          state.worldWidth,
          state.worldHeight,
        );
        summon.x = resolved.x;
        summon.y = resolved.y;
      } else if (summon.attackTimer <= 0) {
        summon.attackTimer = summon.kind === 'infernal_golem' ? 0.92 : 0.72;
        damageEnemy(state, target, 1.0, {
          fromSummon: true,
          sourceAtk: summon.atk,
          knockback: summon.kind === 'infernal_golem' ? 24 : 10,
        });

        // Infernal Golem melee hits unleash AoE flame splash damage + fiery particles
        if (summon.kind === 'infernal_golem') {
          const legion3Rank = getSkillRank(player, 's_legion_3');
          const splashRadius = 92 + legion3Rank * 18;
          state.effects.push({
            id: nextId('efx'),
            kind: 'nova',
            x: target.x,
            y: target.y,
            radius: splashRadius,
            color: '#ff7b2e',
            timer: 0.3,
            maxTimer: 0.3,
            fromPlayer: true,
          });
          spawnParticles(state, target.x, target.y, '#ff8b38', 12, 145, 5);
          for (const other of [...state.enemies]) {
            if (other.id === target.id || other.hp <= 0) continue;
            if (Math.hypot(other.x - target.x, other.y - target.y) <= splashRadius + other.radius) {
              damageEnemy(state, other, 0.72, {
                fromSummon: true,
                sourceAtk: summon.atk,
                knockback: 14,
              });
            }
          }
        }

        // Skill Tree s_pact_2: summon hits heal the Summoner for 1.5% * rank maxHp
        const pact2Rank = getSkillRank(player, 's_pact_2');
        if (pact2Rank > 0 && player.hp > 0 && player.hp < player.stats.maxHp) {
          const heal = Math.max(2, Math.round(player.stats.maxHp * 0.015 * pact2Rank));
          player.hp = Math.min(player.stats.maxHp, player.hp + heal);
        }
      }
    } else {
      // Orbit/follow player smoothly
      const side = i === 0 ? -1 : 1;
      const anchorX = player.x + Math.cos(player.facing + side * 1.4) * 58;
      const anchorY = player.y + Math.sin(player.facing + side * 1.4) * 58;
      const dx = anchorX - summon.x;
      const dy = anchorY - summon.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) {
        summon.facing = Math.atan2(dy, dx);
        const speed = Math.min(280, dist * 4.5);
        const resolved = resolveObstacleCollisions(
          summon.x + (dx / dist) * speed * dt,
          summon.y + (dy / dist) * speed * dt,
          summon.radius,
          state.obstacles,
          state.worldWidth,
          state.worldHeight,
        );
        summon.x = resolved.x;
        summon.y = resolved.y;
      }
    }
  }

  // 3. Projectiles
  for (let i = state.projectiles.length - 1; i >= 0; i -= 1) {
    const proj = state.projectiles[i];
    proj.life -= dt;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;

    if (
      proj.life <= 0 ||
      proj.x < 0 ||
      proj.y < 0 ||
      proj.x > state.worldWidth ||
      proj.y > state.worldHeight
    ) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Check obstacle collision (skipped inside open circular Rift arena)
    let blocked = false;
    if (!state.rift.active) {
      for (const obs of state.obstacles) {
        if (!obs.blocksMovement) continue;
        if (Math.hypot(proj.x - obs.x, proj.y - obs.y) <= proj.radius + obs.radius * 0.85) {
          blocked = true;
          break;
        }
      }
    } else if (
      Math.hypot(proj.x - RIFT_ARENA.centerX, proj.y - RIFT_ARENA.centerY) >
      RIFT_ARENA.radius
    ) {
      blocked = true;
    }
    if (blocked) {
      spawnParticles(state, proj.x, proj.y, proj.color, 6, 90, 3.5);
      state.projectiles.splice(i, 1);
      continue;
    }

    if (proj.fromPlayer) {
      let consumed = false;
      for (const enemy of [...state.enemies]) {
        if (enemy.hp <= 0 || proj.hitIds.includes(enemy.id)) continue;
        if (Math.hypot(proj.x - enemy.x, proj.y - enemy.y) <= proj.radius + enemy.radius) {
          proj.hitIds.push(enemy.id);

          if (proj.splashRadius && proj.splashRadius > 0) {
            state.effects.push({
              id: nextId('efx'),
              kind: 'nova',
              x: proj.x,
              y: proj.y,
              radius: proj.splashRadius,
              color: proj.color,
              timer: 0.34,
              maxTimer: 0.34,
              fromPlayer: true,
            });
            spawnParticles(state, proj.x, proj.y, proj.glowColor, 16, 165, 5);
            for (const splashTarget of [...state.enemies]) {
              if (splashTarget.hp <= 0) continue;
              if (
                Math.hypot(splashTarget.x - proj.x, splashTarget.y - proj.y) <=
                proj.splashRadius + splashTarget.radius
              ) {
                const mult = splashTarget.id === enemy.id ? proj.damage : proj.damage * 0.72;
                damageEnemy(state, splashTarget, mult, {
                  knockback: 22,
                  slowDuration: proj.applySlow,
                  poisonDuration: proj.applyPoison,
                });
              }
            }
            consumed = true;
            break;
          } else {
            damageEnemy(state, enemy, proj.damage, {
              knockback: 14,
              slowDuration: proj.applySlow,
              poisonDuration: proj.applyPoison,
            });
            if (proj.pierce > 0) {
              proj.pierce -= 1;
            } else {
              consumed = true;
              break;
            }
          }
        }
      }
      if (consumed) {
        state.projectiles.splice(i, 1);
      }
    } else {
      // Enemy projectile hitting player or summons
      let consumed = false;
      if (Math.hypot(proj.x - player.x, proj.y - player.y) <= proj.radius + player.radius) {
        const dummySource: EnemyEntity = {
          id: 'proj_src',
          templateId: 'flame_imp',
          name: '敌方弹幕',
          zone: state.currentZone,
          tier: 'normal',
          level: player.level,
          x: proj.x,
          y: proj.y,
          spawnX: proj.x,
          spawnY: proj.y,
          vx: 0,
          vy: 0,
          facing: 0,
          radius: proj.radius,
          hp: 1,
          maxHp: 1,
          atk: proj.damage,
          def: 0,
          moveSpeed: 0,
          attackRange: 0,
          attackCooldown: 1,
          aggroRange: 0,
          attackTimer: 0,
          specialTimer: 0,
          hitFlash: 0,
          slowTimer: 0,
          poisonTimer: 0,
          poisonDps: 0,
          stunTimer: 0,
          bodyColor: proj.color,
          accentColor: proj.glowColor,
          shape: 'imp',
          ranged: true,
          bossPhase: 1,
        };
        damagePlayer(state, dummySource, proj.damage);
        consumed = true;
      } else {
        for (const summon of state.summons) {
          if (summon.hp <= 0) continue;
          if (Math.hypot(proj.x - summon.x, proj.y - summon.y) <= proj.radius + summon.radius) {
            summon.hp = Math.max(0, summon.hp - Math.round(proj.damage * 0.85));
            spawnParticles(state, summon.x, summon.y, proj.color, 6, 90, 3.5);
            consumed = true;
            break;
          }
        }
      }
      if (consumed) {
        state.projectiles.splice(i, 1);
      }
    }
  }

  // 4. Ground Effects (meteor / poison_cloud ticking + visuals)
  for (let i = state.effects.length - 1; i >= 0; i -= 1) {
    const fx = state.effects[i];
    fx.timer -= dt;

    if (fx.fromPlayer && (fx.kind === 'meteor' || fx.kind === 'poison_cloud') && fx.dps) {
      fx.tickTimer = (fx.tickTimer ?? 0.45) - dt;
      if (fx.tickTimer <= 0) {
        fx.tickTimer = 0.45;
        const isPoison = fx.kind === 'poison_cloud';
        spawnParticles(
          state,
          fx.x + (Math.random() - 0.5) * fx.radius,
          fx.y + (Math.random() - 0.5) * fx.radius,
          fx.color,
          isPoison ? 5 : 8,
          isPoison ? 55 : 130,
          isPoison ? 5 : 4.5,
        );

        for (const enemy of [...state.enemies]) {
          if (enemy.hp <= 0) continue;
          if (Math.hypot(enemy.x - fx.x, enemy.y - fx.y) <= fx.radius + enemy.radius) {
            damageEnemy(state, enemy, fx.dps * 0.58, {
              poisonDuration: isPoison ? 3.5 : 0,
              poisonDps: isPoison ? Math.max(6, Math.round(player.stats.atk * 0.3)) : 0,
            });
          }
        }
      }
    }

    if (fx.timer <= 0) {
      state.effects.splice(i, 1);
    }
  }

  // 5. Sweep any enemies killed by poison DoT
  for (const enemy of [...state.enemies]) {
    if (enemy.hp <= 0) {
      handleEnemyDeath(state, enemy);
    }
  }

  // 6. Particles
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.15, dt);
    p.vy *= Math.pow(0.15, dt);
    p.alpha = Math.max(0, p.life / p.maxLife);
  }

  // 7. Floating texts
  for (let i = state.floatingTexts.length - 1; i >= 0; i -= 1) {
    const ft = state.floatingTexts[i];
    ft.life -= dt;
    if (ft.life <= 0) {
      state.floatingTexts.splice(i, 1);
      continue;
    }
    ft.y += ft.vy * dt;
    ft.vy *= Math.pow(0.35, dt);
  }
}
