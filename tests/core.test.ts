import { describe, expect, it } from 'vitest';
import {
  EQUIP_SLOTS,
  HERO_CLASSES,
  INITIAL_NPCS,
  ITEM_SET_ORDER,
  MAX_ENHANCE_LEVEL,
  QUEST_DEFINITIONS,
  RARITY_META,
  RARITY_ORDER,
  RIFT_ARENA,
  SHRINE_META,
  SKILL_TREE_RESET_COST,
  STORY_CHAPTERS,
  TALENT_RESET_COST,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONES,
  getReforgeCost,
} from '../src/shared/config.ts';
import type { InputState, QaSceneId } from '../src/shared/types.ts';
import {
  calculateItemPower,
  computePlayerStats,
  enhanceItem,
  generateEquipment,
  getEnhanceCost,
  getEnhanceSuccessRate,
  reforgeItemAffixes,
  rollChestDrops,
  rollMonsterDrops,
  rollRiftGuardianDrops,
} from '../src/core/loot.ts';
import {
  createInitialCamps,
  createInitialInteractables,
  generateWorldObstacles,
  resolveObstacleCollisions,
  spawnEnemyFromTemplate,
  updateWorldCampsAndEnemies,
} from '../src/core/world.ts';
import {
  damageEnemy,
  damagePlayer,
  grantExpAndCheckLevelUp,
  hasLegendaryEffect,
  spawnCombatDecal,
  spawnEnemyProjectile,
  spawnFloatingText,
} from '../src/core/combat.ts';
import {
  CLOUD_CRITICAL_DEBOUNCE_MS,
  CLOUD_SYNC_INTERVAL_MS,
  GameEngine,
  countClaimableAchievements,
  reconcileLocalAndCloudSave,
} from '../src/core/engine.ts';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IDLE_INPUT: InputState = {
  up: false,
  down: false,
  left: false,
  right: false,
  mouseWorldX: 0,
  mouseWorldY: 0,
  mouseDown: false,
};

describe('Loot, Equipment & Stats System', () => {
  it('scales equipment power and affixes strictly across rarities and levels', () => {
    const avgPowerByRarity: Record<string, number> = {};
    for (const rarity of RARITY_ORDER) {
      const rng = makeSeededRng(1000 + RARITY_ORDER.indexOf(rarity) * 77);
      let total = 0;
      for (let i = 0; i < 20; i += 1) {
        const item = generateEquipment(10, rarity, 'weapon', rng);
        expect(item.rarity).toBe(rarity);
        expect(item.slot).toBe('weapon');
        expect(item.level).toBe(10);
        expect(item.affixes.length).toBeGreaterThanOrEqual(RARITY_META[rarity].affixCount[0]);
        expect(item.affixes.length).toBeLessThanOrEqual(RARITY_META[rarity].affixCount[1]);
        expect(item.powerScore).toBe(calculateItemPower(item));
        if (rarity === 'legendary') {
          expect(item.legendaryEffect).toBeTruthy();
        } else {
          expect(item.legendaryEffect).toBeUndefined();
        }
        total += item.powerScore;
      }
      avgPowerByRarity[rarity] = total / 20;
    }

    expect(avgPowerByRarity.magic).toBeGreaterThan(avgPowerByRarity.common);
    expect(avgPowerByRarity.rare).toBeGreaterThan(avgPowerByRarity.magic);
    expect(avgPowerByRarity.epic).toBeGreaterThan(avgPowerByRarity.rare);
    expect(avgPowerByRarity.legendary).toBeGreaterThan(avgPowerByRarity.epic);

    const lowLv = generateEquipment(2, 'rare', 'armor', makeSeededRng(42));
    const highLv = generateEquipment(20, 'rare', 'armor', makeSeededRng(42));
    expect(highLv.powerScore).toBeGreaterThan(lowLv.powerScore);
  });

  it('computes player stats accurately and updates on equip/unequip', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '测试战士');
    const state = engine.getState();

    // Starter kit check
    expect(state.player.equipment.weapon).toBeDefined();
    expect(state.player.equipment.armor).toBeDefined();
    expect(state.player.hpPotions).toBe(5);
    expect(state.player.mpPotions).toBe(5);
    expect(state.player.gold).toBe(120);

    const baseStats = computePlayerStats(state.player);
    expect(state.player.stats.powerScore).toBe(baseStats.powerScore);

    const legendaryWeapon = generateEquipment(15, 'legendary', 'weapon', makeSeededRng(7));
    state.player.inventory.push(legendaryWeapon);
    const oldWeaponId = state.player.equipment.weapon!.id;

    engine.equipItem(legendaryWeapon.id);
    expect(state.player.equipment.weapon?.id).toBe(legendaryWeapon.id);
    expect(state.player.inventory.some((i) => i.id === oldWeaponId)).toBe(true);
    expect(state.player.stats.atk).toBeGreaterThan(baseStats.atk);
    expect(state.player.stats.powerScore).toBeGreaterThan(baseStats.powerScore);

    const powerWithWeapon = state.player.stats.powerScore;
    engine.unequipSlot('weapon');
    expect(state.player.equipment.weapon).toBeUndefined();
    expect(state.player.stats.powerScore).toBeLessThan(powerWithWeapon);
  });

  it('handles blacksmith enhancement success rates, upgrades, failure safety, and salvage', () => {
    const sword = generateEquipment(10, 'epic', 'weapon', makeSeededRng(99));
    expect(getEnhanceSuccessRate(sword)).toBe(1.0);
    expect(getEnhanceCost(sword)).toBeGreaterThan(0);

    // Guaranteed success for +0 -> +1
    const okRes = enhanceItem(sword, () => 0.99);
    expect(okRes.ok).toBe(true);
    expect(okRes.item.enhanceLevel).toBe(1);
    expect(okRes.item.baseStat.value).toBeGreaterThan(sword.baseStat.value);
    expect(okRes.item.powerScore).toBeGreaterThan(sword.powerScore);
    expect(okRes.item.sellPrice).toBeGreaterThan(sword.sellPrice);
    // Original object untouched
    expect(sword.enhanceLevel).toBe(0);

    // Push to +4 where success rate is 0.85, test failure does not break or downgrade
    let cur = sword;
    for (let i = 0; i < 4; i += 1) {
      cur = enhanceItem(cur, () => 0).item;
    }
    expect(cur.enhanceLevel).toBe(4);
    expect(getEnhanceSuccessRate(cur)).toBe(0.85);

    const failRes = enhanceItem(cur, () => 0.95);
    expect(failRes.ok).toBe(false);
    expect(failRes.item.enhanceLevel).toBe(4);
    expect(failRes.item.powerScore).toBe(cur.powerScore);

    // Max enhance level check
    for (let i = cur.enhanceLevel; i < MAX_ENHANCE_LEVEL; i += 1) {
      cur = enhanceItem(cur, () => 0).item;
    }
    expect(cur.enhanceLevel).toBe(MAX_ENHANCE_LEVEL);
    expect(getEnhanceSuccessRate(cur)).toBe(0);
    expect(enhanceItem(cur, () => 0).ok).toBe(false);

    // Engine enhanceEquipped & salvageLowRarity
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    st.player.gold = 5000;
    const enhResult = engine.enhanceEquipped('weapon');
    expect(enhResult.ok).toBe(true);
    expect(st.player.equipment.weapon?.enhanceLevel).toBe(1);

    st.player.inventory.push(
      generateEquipment(5, 'common', 'boots', makeSeededRng(1)),
      generateEquipment(5, 'magic', 'helmet', makeSeededRng(2)),
      generateEquipment(5, 'epic', 'ring', makeSeededRng(3)),
    );
    const goldBeforeSalvage = st.player.gold;
    const salvaged = engine.salvageLowRarity('magic');
    expect(salvaged.count).toBe(2);
    expect(salvaged.gold).toBeGreaterThan(0);
    expect(st.player.gold).toBe(goldBeforeSalvage + salvaged.gold);
    expect(st.player.inventory.length).toBe(1);
    expect(st.player.inventory[0].rarity).toBe('epic');
  });

  it('rolls monster and boss drop tables with guaranteed Epic/Legendary for bosses', () => {
    const boss = spawnEnemyFromTemplate('abyss_lord', 3840, 3860);
    for (let seed = 1; seed <= 25; seed += 1) {
      const drops = rollMonsterDrops(boss, makeSeededRng(seed * 31));
      const golds = drops.filter((d) => d.kind === 'gold');
      const potions = drops.filter((d) => d.kind === 'hp_potion' || d.kind === 'mp_potion');
      const equips = drops.filter((d) => d.kind === 'equipment' && d.item);

      expect(golds.length).toBeGreaterThanOrEqual(2);
      expect(potions.length).toBeGreaterThanOrEqual(2);
      expect(equips.length).toBeGreaterThanOrEqual(2);
      expect(equips.length).toBeLessThanOrEqual(3);
      expect(
        equips.some(
          (e) => e.item?.rarity === 'epic' || e.item?.rarity === 'legendary',
        ),
      ).toBe(true);
    }

    const elite = spawnEnemyFromTemplate('cursed_knight', 960, 3180);
    const eliteDrops = rollMonsterDrops(elite, makeSeededRng(555));
    expect(eliteDrops.some((d) => d.kind === 'gold')).toBe(true);
    expect(eliteDrops.some((d) => d.kind === 'equipment')).toBe(true);

    const normal = spawnEnemyFromTemplate('goblin', 1900, 600);
    const normalDrops = rollMonsterDrops(normal, makeSeededRng(12));
    expect(normalDrops.some((d) => d.kind === 'gold')).toBe(true);
  });
});

describe('World Layout, Collisions & Boss Telegraph AI', () => {
  it('generates deterministic obstacles without blocking NPCs, waypoints, or boss arenas', () => {
    const obsA = generateWorldObstacles();
    const obsB = generateWorldObstacles();
    expect(obsA.length).toBeGreaterThan(100);
    expect(obsA).toEqual(obsB);

    for (const npc of INITIAL_NPCS) {
      for (const obs of obsA) {
        if (!obs.blocksMovement) continue;
        expect(Math.hypot(obs.x - npc.x, obs.y - npc.y)).toBeGreaterThan(obs.radius + npc.radius + 40);
      }
    }

    for (const zId of Object.keys(ZONES) as Array<keyof typeof ZONES>) {
      const wp = ZONES[zId].waypoint;
      for (const obs of obsA) {
        if (!obs.blocksMovement) continue;
        expect(Math.hypot(obs.x - wp.x, obs.y - wp.y)).toBeGreaterThan(obs.radius + 60);
      }
    }

    const camps = createInitialCamps();
    expect(camps.length).toBeGreaterThanOrEqual(15);

    // Collision resolution pushes entities out of blocking obstacles & clamps world bounds
    const blocker = obsA.find((o) => o.blocksMovement)!;
    const pushed = resolveObstacleCollisions(
      blocker.x + 1,
      blocker.y,
      20,
      obsA,
      WORLD_WIDTH,
      WORLD_HEIGHT,
    );
    expect(Math.hypot(pushed.x - blocker.x, pushed.y - blocker.y)).toBeGreaterThanOrEqual(
      blocker.radius + 19.5,
    );

    const clamped = resolveObstacleCollisions(-50, WORLD_HEIGHT + 80, 20, obsA, WORLD_WIDTH, WORLD_HEIGHT);
    expect(clamped.x).toBeGreaterThanOrEqual(20);
    expect(clamped.y).toBeLessThanOrEqual(WORLD_HEIGHT - 20);
  });

  it('executes boss multi-phase transitions and telegraph slam explosion', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const state = engine.getState();

    // Move warrior to Lava Cavern near a spawned Abyss Lord
    state.player.x = 3740;
    state.player.y = 3860;
    state.currentZone = 'lavacavern';
    state.enemies = [spawnEnemyFromTemplate('abyss_lord', 3840, 3860)];
    const boss = state.enemies[0];
    boss.hp = Math.round(boss.maxHp * 0.5); // triggers phase 2
    boss.specialTimer = 0;

    let slamDamageTaken = 0;
    updateWorldCampsAndEnemies(
      state,
      0.05,
      (_e, dmg) => {
        slamDamageTaken += dmg;
      },
      () => {},
    );
    expect(boss.bossPhase).toBe(2);
    expect(boss.telegraph).toBeDefined();

    // Tick until telegraph explodes while player stays inside telegraph ring
    const maxTimer = boss.telegraph!.maxTimer;
    for (let t = 0; t < maxTimer + 0.2; t += 0.05) {
      updateWorldCampsAndEnemies(
        state,
        0.05,
        (_e, dmg) => {
          slamDamageTaken += dmg;
        },
        () => {},
      );
    }

    expect(boss.telegraph).toBeUndefined();
    expect(slamDamageTaken).toBeGreaterThan(0);
    expect(state.effects.some((efx) => efx.kind === 'boss_slam')).toBe(true);
  });
});

describe('Combat, Skills, Leveling, Quests & Waypoints', () => {
  it('casts all 12 class skills across Warrior, Mage, and Summoner cleanly', () => {
    const classIds: Array<'warrior' | 'mage' | 'summoner'> = ['warrior', 'mage', 'summoner'];

    for (const classId of classIds) {
      const engine = new GameEngine();
      engine.startNewGame(classId);
      const state = engine.getState();

      // Level up to 6 so all 4 skills are unlocked
      grantExpAndCheckLevelUp(state, 5000);
      expect(state.player.level).toBeGreaterThanOrEqual(5);

      // Position in Darkwood next to target enemies
      state.player.x = 2200;
      state.player.y = 760;
      state.currentZone = 'darkwood';
      const target1 = spawnEnemyFromTemplate('wolf', 2280, 760);
      const target2 = spawnEnemyFromTemplate('goblin', 2310, 790);
      state.enemies = [target1, target2];
      state.selectedTargetId = target1.id;

      for (const slotKey of ['1', '2', '3', '4'] as const) {
        state.player.mp = state.player.stats.maxMp;
        const skill = HERO_CLASSES[classId].skills.find((s) => s.key === slotKey)!;
        engine.castSkill(slotKey);
        expect(state.player.skillCooldowns[skill.id]).toBeGreaterThan(0);
        expect(state.player.mp).toBeLessThan(state.player.stats.maxMp);
      }

      if (classId === 'summoner') {
        expect(state.summons.length).toBe(3);
        expect(state.summons.some((s) => s.kind === 'wolf')).toBe(true);
        expect(state.summons.some((s) => s.kind === 'skeleton_guard')).toBe(true);
        expect(state.summons.some((s) => s.kind === 'infernal_golem')).toBe(true);
      }
      if (classId === 'warrior') {
        expect(state.player.whirlwindTimer).toBeGreaterThan(0);
      }

      // Tick combat systems without error
      for (let i = 0; i < 10; i += 1) {
        engine.update(0.05, IDLE_INPUT);
      }
    }
  });

  it('handles leveling up, attribute allocation, quest progression, and claiming rewards', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage');
    const state = engine.getState();

    // Level up and allocate attributes
    grantExpAndCheckLevelUp(state, state.player.expToNext + 10);
    expect(state.player.level).toBe(2);
    expect(state.player.unspentAttrPoints).toBe(5);

    const prevAtk = state.player.stats.atk;
    expect(engine.allocateAttr('int')).toBe(true);
    expect(state.player.unspentAttrPoints).toBe(4);
    expect(state.player.stats.atk).toBeGreaterThan(prevAtk);

    // Complete q_darkwood_cleanse by killing 8 darkwood goblins
    const questDef = QUEST_DEFINITIONS.find((q) => q.id === 'q_darkwood_cleanse')!;
    state.enemies = [];
    for (let i = 0; i < questDef.requiredCount; i += 1) {
      const g = spawnEnemyFromTemplate('goblin', 2100 + i * 20, 760);
      g.hp = 1;
      state.enemies.push(g);
      damageEnemy(state, g, 5, { rng: makeSeededRng(10 + i) });
    }

    const qProgress = state.quests.find((q) => q.id === 'q_darkwood_cleanse')!;
    expect(qProgress.completed).toBe(true);
    expect(qProgress.claimed).toBe(false);

    const goldBefore = state.player.gold;
    const bagBefore = state.player.inventory.length;
    expect(engine.claimQuest('q_darkwood_cleanse')).toBe(true);
    expect(qProgress.claimed).toBe(true);
    expect(state.player.gold).toBe(goldBefore + questDef.rewardGold);
    expect(state.player.inventory.length).toBe(bagBefore + 1);
    expect(state.player.inventory[state.player.inventory.length - 1].rarity).toBe(
      questDef.rewardRarity,
    );
    // Double claim prevented
    expect(engine.claimQuest('q_darkwood_cleanse')).toBe(false);
  });

  it('unlocks waypoints on proximity and teleports between unlocked zones', () => {
    const engine = new GameEngine();
    engine.startNewGame('summoner');
    const state = engine.getState();

    expect(state.player.unlockedWaypoints).toEqual(['sanctuary']);

    // Cannot teleport to locked zone
    engine.teleportToZone('darkwood');
    expect(state.currentZone).toBe('sanctuary');

    // Walk near Darkwood waypoint -> auto-unlocks
    state.player.x = ZONES.darkwood.waypoint.x + 20;
    state.player.y = ZONES.darkwood.waypoint.y + 20;
    engine.update(0.05, IDLE_INPUT);

    expect(state.player.unlockedWaypoints).toContain('darkwood');
    expect(state.currentZone).toBe('darkwood');

    // Teleport back to sanctuary, then back to darkwood
    engine.teleportToZone('sanctuary');
    expect(state.currentZone).toBe('sanctuary');

    engine.teleportToZone('darkwood');
    expect(state.currentZone).toBe('darkwood');
    expect(Math.hypot(state.player.x - ZONES.darkwood.waypoint.x, state.player.y - ZONES.darkwood.waypoint.y)).toBeLessThan(120);
  });

  it('supports potions, death safe respawn in Sanctuary, and sound queue draining', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const state = engine.getState();

    // Buy potions
    expect(engine.buyPotion('hp', 2)).toBe(true);
    expect(state.player.hpPotions).toBe(7);

    // Use HP/MP potions
    state.player.hp = 40;
    state.player.mp = 10;
    engine.useHpPotion();
    engine.useMpPotion();
    expect(state.player.hp).toBeGreaterThan(40);
    expect(state.player.mp).toBeGreaterThan(10);

    // Lethal damage outside Sanctuary triggers safe respawn in Sanctuary
    state.player.x = 2400;
    state.player.y = 700;
    state.currentZone = 'darkwood';
    const killer = spawnEnemyFromTemplate('abyss_lord', 2420, 700);
    damagePlayer(state, killer, 99999);
    expect(state.player.hp).toBe(0);

    engine.update(0.05, IDLE_INPUT);
    expect(state.currentZone).toBe('sanctuary');
    expect(state.player.hp).toBe(state.player.stats.maxHp);
    expect(state.player.mp).toBe(state.player.stats.maxMp);
    expect(state.respawnBannerTimer).toBeGreaterThan(0);

    const sounds = engine.drainSoundQueue();
    expect(sounds.length).toBeGreaterThan(0);
    expect(engine.drainSoundQueue()).toEqual([]);
  });

  it('handles world clicks (loot, NPC, enemy, ground) and auto-combat AI', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const state = engine.getState();

    // Click nearby blacksmith NPC -> opens blacksmith modal
    const blacksmith = state.npcs.find((n) => n.role === 'blacksmith')!;
    state.player.x = blacksmith.x + 60;
    state.player.y = blacksmith.y + 40;
    engine.handleWorldClick(blacksmith.x, blacksmith.y);
    expect(state.activeModal).toBe('blacksmith');
    engine.closeModal();
    expect(state.activeModal).toBe('none');

    // Click ground -> sets moveTarget
    engine.handleWorldClick(state.player.x + 120, state.player.y);
    expect(state.moveTarget).not.toBeNull();

    // Click nearby gold loot -> picks up
    const goldBefore = state.player.gold;
    state.loots.push({
      id: 'test_gold_1',
      x: state.player.x + 30,
      y: state.player.y,
      vx: 0,
      vy: 0,
      age: 1,
      kind: 'gold',
      amount: 75,
    });
    engine.handleWorldClick(state.player.x + 30, state.player.y);
    expect(state.player.gold).toBe(goldBefore + 75);

    // Move to Darkwood and test auto-combat engages & damages nearby enemy
    state.player.x = 2200;
    state.player.y = 760;
    state.currentZone = 'darkwood';
    state.moveTarget = null;
    const foe = spawnEnemyFromTemplate('goblin', 2260, 760);
    state.enemies = [foe];
    const startHp = foe.hp;
    engine.toggleAutoCombat();
    expect(state.player.autoCombat).toBe(true);
    for (let i = 0; i < 15; i += 1) {
      engine.update(0.05, IDLE_INPUT);
    }
    expect(state.enemies.length === 0 || foe.hp < startHp).toBe(true);
  });
});

describe('Save/Load Persistence & All 6 QA Scenes', () => {
  it('round-trips save data cleanly and resets on request', () => {
    const engine1 = new GameEngine();
    engine1.resetSaveAndReturnTitle();
    expect(engine1.hasSavedGame()).toBe(false);

    engine1.startNewGame('mage', '星辰法神');
    const s1 = engine1.getState();
    s1.player.gold = 2345;
    s1.player.unlockedWaypoints.push('darkwood');
    grantExpAndCheckLevelUp(s1, 300);
    engine1.saveGame();

    expect(engine1.hasSavedGame()).toBe(true);

    const engine2 = new GameEngine();
    expect(engine2.hasSavedGame()).toBe(true);
    expect(engine2.continueSavedGame()).toBe(true);

    const s2 = engine2.getState();
    expect(s2.started).toBe(true);
    expect(s2.player.classId).toBe('mage');
    expect(s2.player.name).toBe('星辰法神');
    expect(s2.player.gold).toBe(2345);
    expect(s2.player.level).toBe(s1.player.level);
    expect(s2.player.unlockedWaypoints).toContain('darkwood');

    engine2.resetSaveAndReturnTitle();
    expect(engine2.hasSavedGame()).toBe(false);
    expect(engine2.getState().started).toBe(false);
  });

  it('stages all 7 deterministic QA scenes properly', () => {
    const engine = new GameEngine();
    const scenes: QaSceneId[] = ['title', 'town', 'combat', 'loot', 'inventory', 'boss', 'rift'];

    for (const scene of scenes) {
      engine.applyQaScene(scene);
      const st = engine.getState();

      if (scene === 'title') {
        expect(st.started).toBe(false);
        expect(st.activeModal).toBe('none');
      } else {
        expect(st.started).toBe(true);
      }

      if (scene === 'town') {
        expect(st.currentZone).toBe('sanctuary');
        expect(st.player.level).toBe(8);
        expect(st.player.classId).toBe('warrior');
      }

      if (scene === 'combat') {
        expect(st.currentZone).toBe('darkwood');
        expect(st.player.classId).toBe('mage');
        expect(st.effects.length).toBeGreaterThanOrEqual(2);
        expect(st.projectiles.length).toBeGreaterThanOrEqual(1);
        expect(st.floatingTexts.length).toBeGreaterThanOrEqual(2);
        expect(st.player.activeBuffs.some((b) => b.kind === 'frenzy')).toBe(true);
        expect(st.player.killStreak).toBe(18);
        expect(st.enemies.some((e) => e.eliteModifier === 'molten')).toBe(true);
        expect(st.interactables.some((i) => i.id === 'shrine_dw_1' && !i.opened)).toBe(true);
        expect(st.interactables.some((i) => i.id === 'chest_dw_1' && !i.opened)).toBe(true);
        expect(st.decals.length).toBeGreaterThanOrEqual(2);
        expect(st.player.unspentTalentPoints).toBe(3);
      }

      if (scene === 'loot') {
        expect(st.currentZone).toBe('bonegrave');
        expect(st.player.classId).toBe('summoner');
        expect(st.summons.some((s) => s.kind === 'wolf')).toBe(true);
        expect(st.summons.some((s) => s.kind === 'skeleton_guard')).toBe(true);
        expect(st.summons.some((s) => s.kind === 'infernal_golem')).toBe(true);
        const eqRarities = new Set(
          st.loots
            .filter((l) => l.kind === 'equipment' && l.item)
            .map((l) => l.item!.rarity),
        );
        expect(eqRarities.size).toBe(5);
      }

      if (scene === 'inventory') {
        expect(st.activeModal).toBe('inventory');
        for (const slot of EQUIP_SLOTS) {
          expect(st.player.equipment[slot]).toBeDefined();
        }
        expect(st.player.equipment.weapon?.rarity).toBe('legendary');
        expect(st.player.equipment.weapon?.enhanceLevel).toBe(5);
        expect(st.player.inventory.length).toBe(14);
        const cwSet = st.player.stats.activeSets.find((s) => s.setId === 'crimson_warlord');
        expect(cwSet?.count).toBeGreaterThanOrEqual(3);
        expect(cwSet?.has2pc).toBe(true);
        expect(st.player.inventory.some((i) => i.setId === 'crimson_warlord')).toBe(true);
        expect(st.player.inventory.some((i) => i.locked === true)).toBe(true);
        expect(st.player.unlockedTitles.length).toBeGreaterThanOrEqual(4);
        expect(st.player.activeTitle).toBe('boss_slayer');
      }

      if (scene === 'boss') {
        expect(st.currentZone).toBe('lavacavern');
        expect(st.player.level).toBe(18);
        const boss = st.enemies.find((e) => e.templateId === 'abyss_lord');
        expect(boss).toBeDefined();
        expect(boss!.hp / boss!.maxHp).toBeGreaterThan(0.55);
        expect(boss!.hp / boss!.maxHp).toBeLessThan(0.7);
        expect(boss!.telegraph).toBeDefined();
        expect(st.decals.length).toBeGreaterThanOrEqual(2);
        expect(st.player.unspentTalentPoints).toBe(3);
      }

      if (scene === 'rift') {
        expect(st.rift.active).toBe(true);
        expect(st.rift.tier).toBe(5);
        expect(st.rift.progress).toBe(100);
        expect(st.rift.guardianSpawned).toBe(true);
        expect(st.rift.timeLeft).toBe(128);
        expect(st.player.level).toBe(15);
        const cwSet = st.player.stats.activeSets.find((s) => s.setId === 'crimson_warlord');
        expect(cwSet?.count).toBe(4);
        expect(cwSet?.has4pc).toBe(true);
        const guardian = st.enemies.find((e) => e.tier === 'boss');
        expect(guardian).toBeDefined();
        expect(guardian!.hp / guardian!.maxHp).toBeGreaterThan(0.5);
        expect(guardian!.hp / guardian!.maxHp).toBeLessThan(0.66);
        expect(st.player.activeTitle).toBe('rift_conqueror');
      }
    }
  });
});

describe('M2: Reforge, Shrines, Chests, Kill Streaks & Elite Modifiers', () => {
  it('reforges item affixes cleanly via reforgeItemAffixes and engine.reforgeEquipped', () => {
    let leg = generateEquipment(12, 'legendary', 'weapon', makeSeededRng(101));
    leg = enhanceItem(leg, () => 0).item;
    leg = enhanceItem(leg, () => 0).item;

    const reforged = reforgeItemAffixes(leg, makeSeededRng(999));
    expect(reforged.id).toBe(leg.id);
    expect(reforged.name).toBe(leg.name);
    expect(reforged.slot).toBe(leg.slot);
    expect(reforged.rarity).toBe('legendary');
    expect(reforged.level).toBe(leg.level);
    expect(reforged.enhanceLevel).toBe(2);
    expect(reforged.baseStat).toEqual(leg.baseStat);
    expect(reforged.legendaryEffect).toBe(leg.legendaryEffect);
    expect(reforged.affixes.length).toBe(4);
    expect(reforged.powerScore).toBe(calculateItemPower(reforged));

    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    st.player.equipment.weapon = leg;
    st.player.gold = 2000;
    const cost = getReforgeCost(leg.level, leg.rarity);

    const res = engine.reforgeEquipped('weapon');
    expect(res.ok).toBe(true);
    expect(st.player.gold).toBe(2000 - cost);
    expect(st.player.equipment.weapon?.id).toBe(leg.id);
    expect(st.player.equipment.weapon?.enhanceLevel).toBe(2);
  });

  it('activates shrines & chests, applies buff stat boosts, expires buffs, and respawns interactables', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();

    expect(st.interactables.length).toBe(createInitialInteractables().length);

    // Chest drop verification
    const chestDrops = rollChestDrops('bonegrave', 1000, 2200, true, makeSeededRng(42));
    expect(chestDrops.filter((d) => d.kind === 'gold').length).toBeGreaterThanOrEqual(2);
    expect(chestDrops.some((d) => d.kind === 'equipment')).toBe(true);

    // Walk onto frenzy shrine -> activates buff & boosts atk + atkSpeed
    const baseAtk = st.player.stats.atk;
    const baseAtkSpeed = st.player.stats.atkSpeed;
    const shrine = st.interactables.find((i) => i.shrineKind === 'frenzy')!;
    st.player.x = shrine.x;
    st.player.y = shrine.y;
    engine.update(0.05, IDLE_INPUT);

    expect(shrine.opened).toBe(true);
    expect(st.player.activeBuffs.some((b) => b.kind === 'frenzy')).toBe(true);
    expect(st.player.stats.atk).toBeGreaterThan(baseAtk);
    expect(st.player.stats.atkSpeed).toBeGreaterThanOrEqual(baseAtkSpeed + 29);

    // Haste buff boosts moveSpeed & CDR
    const hasteShrine = st.interactables.find((i) => i.shrineKind === 'haste')!;
    const speedBeforeHaste = st.player.stats.moveSpeed;
    st.player.x = hasteShrine.x;
    st.player.y = hasteShrine.y;
    engine.update(0.05, IDLE_INPUT);
    expect(st.player.stats.moveSpeed).toBeGreaterThan(speedBeforeHaste);
    expect(st.player.stats.cdr).toBeGreaterThanOrEqual(30);

    // Open chest by clicking when nearby
    const chest = st.interactables.find((i) => i.kind === 'chest')!;
    st.player.x = chest.x + 30;
    st.player.y = chest.y;
    const lootsBefore = st.loots.length;
    engine.handleWorldClick(chest.x, chest.y);
    expect(chest.opened).toBe(true);
    expect(st.loots.length).toBeGreaterThan(lootsBefore);

    // Buff expiration recomputes stats back down
    for (const buff of st.player.activeBuffs) {
      buff.timer = 0.02;
    }
    engine.update(0.05, IDLE_INPUT);
    expect(st.player.activeBuffs.length).toBe(0);
    expect(st.player.stats.atk).toBe(baseAtk);

    // Respawn interactable once timer reaches 0
    chest.respawnTimer = 0.02;
    updateWorldCampsAndEnemies(st, 0.05, () => {}, () => {});
    expect(chest.opened).toBe(false);

    // Fortune buff increases monster gold drops
    const gob = spawnEnemyFromTemplate('goblin', 2000, 600);
    const normalGold = rollMonsterDrops(gob, makeSeededRng(77), false)
      .filter((d) => d.kind === 'gold')
      .reduce((acc, d) => acc + (d.amount ?? 0), 0);
    const fortuneGold = rollMonsterDrops(gob, makeSeededRng(77), true)
      .filter((d) => d.kind === 'gold')
      .reduce((acc, d) => acc + (d.amount ?? 0), 0);
    expect(fortuneGold).toBeGreaterThan(normalGold);
    expect(SHRINE_META.fortune.duration).toBeGreaterThan(0);
  });

  it('tracks kill streak milestones and decays streak when timer expires', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage');
    const st = engine.getState();

    st.enemies = [];
    for (let i = 0; i < 5; i += 1) {
      const g = spawnEnemyFromTemplate('goblin', 2100 + i * 15, 760);
      g.hp = 1;
      st.enemies.push(g);
      damageEnemy(st, g, 4, { rng: makeSeededRng(50 + i) });
    }

    expect(st.player.killStreak).toBe(5);
    expect(st.player.bestKillStreak).toBe(5);
    expect(st.player.killStreakTimer).toBe(6.0);
    expect(st.notices.some((n) => n.text.includes('连斩 x5'))).toBe(true);

    // Decay streak to 0 after timer elapses
    st.player.killStreakTimer = 0.02;
    engine.update(0.05, IDLE_INPUT);
    expect(st.player.killStreak).toBe(0);
    expect(st.player.bestKillStreak).toBe(5);
  });

  it('applies elite modifiers (fortified, vampiric, molten) accurately', () => {
    const baseKnight = spawnEnemyFromTemplate('cursed_knight', 1000, 2600, 'molten');
    const fortifiedKnight = spawnEnemyFromTemplate('cursed_knight', 1000, 2600, 'fortified');
    expect(fortifiedKnight.eliteModifier).toBe('fortified');
    expect(fortifiedKnight.maxHp).toBeGreaterThan(baseKnight.maxHp);
    expect(fortifiedKnight.def).toBeGreaterThan(baseKnight.def);

    // Normal & boss do not get eliteModifier
    expect(spawnEnemyFromTemplate('goblin', 2000, 600).eliteModifier).toBeUndefined();
    expect(spawnEnemyFromTemplate('abyss_lord', 3840, 3860).eliteModifier).toBeUndefined();

    // Molten death triggers fiery boss_slam explosion & hurts adjacent player
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    grantExpAndCheckLevelUp(st, 3000);
    st.player.x = 2200;
    st.player.y = 760;
    st.currentZone = 'darkwood';
    const hpBeforeBlast = st.player.hp;

    const molten = spawnEnemyFromTemplate('cursed_knight', 2240, 760, 'molten');
    molten.hp = 1;
    st.enemies = [molten];
    damageEnemy(st, molten, 5, { rng: makeSeededRng(123) });

    expect(st.effects.some((efx) => efx.kind === 'boss_slam')).toBe(true);
    expect(st.player.hp).toBeLessThan(hpBeforeBlast);

    // Vampiric elite heals when hitting player
    const vamp = spawnEnemyFromTemplate('cursed_knight', 2240, 760, 'vampiric');
    vamp.hp = Math.round(vamp.maxHp * 0.5);
    vamp.attackTimer = 0;
    const vampHpBefore = vamp.hp;
    st.enemies = [vamp];

    updateWorldCampsAndEnemies(
      st,
      0.05,
      (e, dmg) => {
        damagePlayer(st, e, dmg);
      },
      () => {},
    );
    expect(vamp.hp).toBeGreaterThan(vampHpBefore);
  });

  it('persists progress immediately on loot pickup and autosaves within 3.5s without rollback', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '存盘测试');
    const st = engine.getState();
    st.player.kills = 6;
    grantExpAndCheckLevelUp(st, 220);

    const drop = generateEquipment(4, 'rare', 'weapon', makeSeededRng(77));
    st.loots.push({
      id: 'loot_save_check',
      x: st.player.x + 12,
      y: st.player.y,
      vx: 0,
      vy: 0,
      age: 1,
      kind: 'equipment',
      item: drop,
    });
    engine.pickupLootById('loot_save_check');

    const reloaded = new GameEngine();
    expect(reloaded.continueSavedGame()).toBe(true);
    expect(reloaded.getState().player.kills).toBe(6);
    expect(reloaded.getState().player.level).toBeGreaterThanOrEqual(2);
    expect(reloaded.getState().player.inventory.some((it) => it.id === drop.id)).toBe(true);

    // Entering QA scene and saving must NOT overwrite the player's real save
    reloaded.applyQaScene('inventory');
    reloaded.saveGame();
    const afterQa = new GameEngine();
    expect(afterQa.continueSavedGame()).toBe(true);
    expect(afterQa.getState().player.name).toBe('存盘测试');
    expect(afterQa.getState().player.kills).toBe(6);
  });
});

describe('M5: Equipment Sets & Endless Rift', () => {
  it('generates set items, preserves setId on reforge, and applies 2pc/4pc bonuses across all 3 sets', () => {
    const rng = makeSeededRng(2026);
    const forced = generateEquipment(15, 'legendary', 'weapon', rng, 'crimson_warlord');
    expect(forced.setId).toBe('crimson_warlord');

    const reforged = reforgeItemAffixes(forced, makeSeededRng(888));
    expect(reforged.setId).toBe('crimson_warlord');

    // Epic & Legendary naturally roll set pieces
    let legSetHits = 0;
    for (let i = 0; i < 40; i += 1) {
      const it = generateEquipment(14, 'legendary', undefined, rng);
      if (it.setId) {
        expect(ITEM_SET_ORDER).toContain(it.setId);
        legSetHits += 1;
      }
    }
    expect(legSetHits).toBeGreaterThan(15);

    // Compare 0pc vs 2pc vs 4pc for each set using identical items with/without setId
    const slots = ['weapon', 'helmet', 'armor', 'gloves'] as const;
    for (const setId of ITEM_SET_ORDER) {
      const baseEq: Record<string, ReturnType<typeof generateEquipment>> = {};
      const twoPcEq: Record<string, ReturnType<typeof generateEquipment>> = {};
      const fourPcEq: Record<string, ReturnType<typeof generateEquipment>> = {};

      for (let i = 0; i < slots.length; i += 1) {
        const item = generateEquipment(12, 'epic', slots[i], makeSeededRng(300 + i));
        baseEq[slots[i]] = { ...item, setId: undefined };
        twoPcEq[slots[i]] = { ...item, setId: i < 2 ? setId : undefined };
        fourPcEq[slots[i]] = { ...item, setId };
      }

      const attrs = { str: 20, agi: 20, int: 20, vit: 20 };
      const s0 = computePlayerStats({ classId: 'warrior', level: 12, attrs, equipment: baseEq });
      const s2 = computePlayerStats({ classId: 'warrior', level: 12, attrs, equipment: twoPcEq });
      const s4 = computePlayerStats({ classId: 'warrior', level: 12, attrs, equipment: fourPcEq });

      expect(s0.activeSets.length).toBe(0);
      expect(s2.activeSets[0]).toMatchObject({ setId, count: 2, has2pc: true, has4pc: false });
      expect(s4.activeSets[0]).toMatchObject({ setId, count: 4, has2pc: true, has4pc: true });
      expect(s2.powerScore).toBeGreaterThan(s0.powerScore);
      expect(s4.powerScore).toBeGreaterThan(s2.powerScore);

      if (setId === 'crimson_warlord') {
        expect(s2.atk).toBeGreaterThan(s0.atk);
        expect(s2.critRate).toBeGreaterThanOrEqual(s0.critRate + 8);
        expect(s4.critDmg).toBeGreaterThanOrEqual(s2.critDmg + 65);
      } else if (setId === 'arcane_tempest') {
        expect(s2.maxMp).toBeGreaterThan(s0.maxMp);
        expect(s2.cdr).toBeGreaterThan(s0.cdr);
        expect(s4.skillDmgBonus).toBe(28);
      } else if (setId === 'shadow_stalker') {
        expect(s2.atkSpeed).toBeGreaterThan(s0.atkSpeed);
        expect(s2.moveSpeed).toBeGreaterThan(s0.moveSpeed);
        expect(s4.lifeSteal).toBeGreaterThanOrEqual(s2.lifeSteal + 8);
      }
    }
  });

  it('triggers 4pc active procs (crimson crit nova, arcane MP restore, shadow streak bonus)', () => {
    // Crimson Warlord 4pc crit nova damages neighboring enemy
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    const eqSlots = ['weapon', 'helmet', 'armor', 'gloves'] as const;
    for (let i = 0; i < eqSlots.length; i += 1) {
      st.player.equipment[eqSlots[i]] = generateEquipment(
        14,
        'legendary',
        eqSlots[i],
        makeSeededRng(400 + i),
        'crimson_warlord',
      );
    }
    st.player.stats = computePlayerStats(st.player);

    const primary = spawnEnemyFromTemplate('goblin', 2200, 760);
    const neighbor = spawnEnemyFromTemplate('goblin', 2245, 760);
    st.enemies = [primary, neighbor];
    const neighborHpBefore = neighbor.hp;
    damageEnemy(st, primary, 1.0, { bonusCritRate: 100, rng: () => 0 });
    expect(neighbor.hp).toBeLessThan(neighborHpBefore);
    expect(st.effects.some((e) => e.kind === 'nova' && e.color === '#ff6e42')).toBe(true);

    // Arcane Tempest 4pc restores 4% maxMp on skill cast
    const mageEngine = new GameEngine();
    mageEngine.startNewGame('mage');
    const mst = mageEngine.getState();
    for (let i = 0; i < eqSlots.length; i += 1) {
      mst.player.equipment[eqSlots[i]] = generateEquipment(
        14,
        'legendary',
        eqSlots[i],
        makeSeededRng(500 + i),
        'arcane_tempest',
      );
    }
    mst.player.stats = computePlayerStats(mst.player);
    const startMp = Math.round(mst.player.stats.maxMp * 0.5);
    mst.player.mp = startMp;
    const fireball = HERO_CLASSES.mage.skills[0];
    mageEngine.castSkill('1');
    const expectedMp =
      startMp -
      fireball.manaCost +
      Math.max(4, Math.round(mst.player.stats.maxMp * 0.04));
    expect(mst.player.mp).toBe(expectedMp);
  });

  it('runs complete Endless Rift loop: enter -> progress 100% -> Guardian -> clear -> legendary set drops -> exit', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '秘境勇士');
    const st = engine.getState();

    // Clicking npc_rift opens rift modal
    const riftNpc = st.npcs.find((n) => n.id === 'npc_rift')!;
    expect(riftNpc).toBeDefined();
    st.player.x = riftNpc.x + 50;
    st.player.y = riftNpc.y;
    engine.handleWorldClick(riftNpc.x, riftNpc.y);
    expect(st.activeModal).toBe('rift');

    const overworldEnemyCount = st.enemies.length;
    expect(overworldEnemyCount).toBeGreaterThan(10);

    // Enter Tier 1 Rift (clamping higher tiers to highestRiftTier + 1 = 1)
    engine.enterRift(5);
    expect(st.rift.active).toBe(true);
    expect(st.rift.tier).toBe(1);
    expect(st.rift.progress).toBe(0);
    expect(st.rift.guardianSpawned).toBe(false);
    expect(st.activeModal).toBe('none');
    expect(st.enemies.length).toBeGreaterThanOrEqual(8);

    // Player is kept inside circular Rift arena bounds
    st.player.x = RIFT_ARENA.centerX + RIFT_ARENA.radius + 300;
    st.player.y = RIFT_ARENA.centerY;
    engine.update(0.05, IDLE_INPUT);
    expect(
      Math.hypot(st.player.x - RIFT_ARENA.centerX, st.player.y - RIFT_ARENA.centerY),
    ).toBeLessThanOrEqual(RIFT_ARENA.radius - st.player.radius + 0.5);

    // Kill rift mobs until progress hits 100% and spawns Rift Guardian
    let safety = 0;
    while (!st.rift.guardianSpawned && safety < 25) {
      safety += 1;
      if (st.enemies.length === 0) {
        engine.update(0.05, IDLE_INPUT);
      }
      const foe = st.enemies[0];
      if (!foe) break;
      foe.hp = 1;
      damageEnemy(st, foe, 5, { rng: makeSeededRng(700 + safety) });
    }

    expect(st.rift.progress).toBe(100);
    expect(st.rift.guardianSpawned).toBe(true);
    const guardian = st.enemies.find((e) => e.tier === 'boss');
    expect(guardian).toBeDefined();
    expect(guardian!.name).toContain('第1层 秘境守护者');

    // Kill Rift Guardian -> clears rift, assigns rank, updates highestRiftTier, drops Legendary Set piece
    st.loots = [];
    guardian!.hp = 1;
    damageEnemy(st, guardian!, 10, { rng: makeSeededRng(999) });

    expect(st.rift.cleared).toBe(true);
    expect(['S', 'A', 'B']).toContain(st.rift.rank);
    expect(st.player.highestRiftTier).toBe(1);
    const legSetDrops = st.loots.filter(
      (l) => l.kind === 'equipment' && l.item?.rarity === 'legendary' && Boolean(l.item.setId),
    );
    expect(legSetDrops.length).toBeGreaterThanOrEqual(1);

    // Verify rollRiftGuardianDrops directly across tiers
    const directDrops = rollRiftGuardianDrops(6, 2200, 2200, makeSeededRng(42));
    expect(directDrops.filter((d) => d.kind === 'gold').length).toBe(4);
    expect(
      directDrops.some(
        (d) => d.kind === 'equipment' && d.item?.rarity === 'legendary' && Boolean(d.item.setId),
      ),
    ).toBe(true);

    // Exit Rift -> restores open world & returns player to Sanctuary
    engine.exitRift();
    expect(st.rift.active).toBe(false);
    expect(st.currentZone).toBe('sanctuary');
    expect(st.enemies.length).toBe(overworldEnemyCount);
  });
});

describe('M6: Talent Tree, Combat Juice (Decals & Hitstop) & Boss Fan Barrage', () => {
  it('upgrades all 6 talents with accurate stat scaling, grants points on level up, and resets talents for gold', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();

    // New character starts with 1 unspent talent point
    expect(st.player.unspentTalentPoints).toBe(1);

    // Leveling up grants +1 talent point per level
    grantExpAndCheckLevelUp(st, 6000);
    expect(st.player.unspentTalentPoints).toBeGreaterThanOrEqual(6);

    const baseStats = { ...st.player.stats };

    expect(engine.upgradeTalent('brutal_force')).toBe(true);
    expect(st.player.stats.atk).toBeGreaterThan(baseStats.atk);
    expect(st.player.stats.critRate).toBeGreaterThanOrEqual(baseStats.critRate + 2);

    const afterBrutal = { ...st.player.stats };
    expect(engine.upgradeTalent('executioner')).toBe(true);
    expect(st.player.stats.critDmg).toBeGreaterThanOrEqual(afterBrutal.critDmg + 12);

    const afterExec = { ...st.player.stats };
    expect(engine.upgradeTalent('arcane_flow')).toBe(true);
    expect(st.player.stats.skillDmgBonus).toBe(afterExec.skillDmgBonus + 7);
    expect(st.player.stats.cdr).toBeGreaterThanOrEqual(afterExec.cdr + 3);

    const afterArcane = { ...st.player.stats };
    expect(engine.upgradeTalent('blood_pact')).toBe(true);
    expect(st.player.stats.lifeSteal).toBeGreaterThanOrEqual(afterArcane.lifeSteal + 1.5);

    const afterBlood = { ...st.player.stats };
    expect(engine.upgradeTalent('iron_bastion')).toBe(true);
    expect(st.player.stats.maxHp).toBeGreaterThan(afterBlood.maxHp);
    expect(st.player.stats.def).toBeGreaterThan(afterBlood.def);

    const afterBastion = { ...st.player.stats };
    expect(engine.upgradeTalent('treasure_hunter')).toBe(true);
    expect(st.player.stats.moveSpeed).toBeGreaterThan(afterBastion.moveSpeed);

    // Insufficient gold prevents reset
    st.player.gold = TALENT_RESET_COST - 10;
    expect(engine.resetTalents()).toBe(false);

    // Sufficient gold deducts cost, refunds all 6 spent points, and restores base stats
    const unspentBeforeReset = st.player.unspentTalentPoints;
    st.player.gold = TALENT_RESET_COST + 100;
    expect(engine.resetTalents()).toBe(true);
    expect(st.player.gold).toBe(100);
    expect(st.player.unspentTalentPoints).toBe(unspentBeforeReset + 6);
    expect(Object.keys(st.player.talents).length).toBe(0);
    expect(st.player.stats.atk).toBe(baseStats.atk);
  });

  it('applies executioner low-HP damage bonus and blood_pact kill heal', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    st.player.talents = { executioner: 5, blood_pact: 4 };
    st.player.stats = computePlayerStats(st.player);

    // Compare damage on high-HP vs low-HP (<40%) identical targets
    const highHpEnemy = spawnEnemyFromTemplate('lava_golem', 2200, 760, 'molten');
    const lowHpEnemy = spawnEnemyFromTemplate('lava_golem', 2250, 760, 'molten');
    lowHpEnemy.hp = Math.round(lowHpEnemy.maxHp * 0.3);
    st.enemies = [highHpEnemy, lowHpEnemy];

    const resHigh = damageEnemy(st, highHpEnemy, 1.0, { rng: () => 0.99 });
    const resLow = damageEnemy(st, lowHpEnemy, 1.0, { rng: () => 0.99 });
    expect(resLow.damage).toBeGreaterThan(resHigh.damage);

    // Blood pact heals on kill
    st.player.hp = Math.round(st.player.stats.maxHp * 0.4);
    const hpBeforeKill = st.player.hp;
    const victim = spawnEnemyFromTemplate('goblin', 2210, 760);
    victim.hp = 1;
    st.enemies = [victim];
    damageEnemy(st, victim, 3.0, { rng: () => 0.99 });
    expect(st.player.hp).toBeGreaterThan(hpBeforeKill);
  });

  it('triggers hitstop freeze frames and spawns/caps/decays combat decals', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage');
    const st = engine.getState();
    st.player.x = 2200;
    st.player.y = 760;
    st.currentZone = 'darkwood';

    // Heavy crit against boss triggers hitstop & blood decal
    const boss = spawnEnemyFromTemplate('treant_boss', 2260, 760);
    st.enemies = [boss];
    damageEnemy(st, boss, 1.0, { bonusCritRate: 100, rng: () => 0 });
    expect(st.hitstopTimer).toBeGreaterThanOrEqual(0.03);
    expect(st.decals.some((d) => d.kind === 'blood')).toBe(true);

    // During hitstop, player position freezes while hitstopTimer counts down
    const pxBefore = st.player.x;
    engine.update(0.02, { ...IDLE_INPUT, right: true });
    expect(st.player.x).toBe(pxBefore);
    expect(st.hitstopTimer).toBeLessThan(0.032);

    // Frost nova spawns frost decal, cap enforced at 42
    engine.castSkill('2');
    expect(st.decals.some((d) => d.kind === 'frost')).toBe(true);
    for (let i = 0; i < 50; i += 1) {
      spawnCombatDecal(st, 'scorch', 2200 + i, 760, 24);
    }
    expect(st.decals.length).toBeLessThanOrEqual(42);

    // Expiring decals get removed during update
    for (const d of st.decals) {
      d.life = 0.01;
    }
    st.hitstopTimer = 0;
    engine.update(0.05, IDLE_INPUT);
    expect(st.decals.length).toBe(0);
  });

  it('fires a 3-way fireball fan barrage during Boss Phase 2+', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    st.player.x = 3620;
    st.player.y = 3860;
    st.currentZone = 'lavacavern';

    const boss = spawnEnemyFromTemplate('abyss_lord', 3840, 3860);
    boss.hp = Math.round(boss.maxHp * 0.5);
    boss.bossPhase = 2;
    boss.attackTimer = 0;
    boss.specialTimer = 5.0; // avoid telegraph so fan barrage fires cleanly
    st.enemies = [boss];
    st.projectiles = [];

    updateWorldCampsAndEnemies(
      st,
      0.05,
      () => {},
      (e) => {
        spawnEnemyProjectile(st, e);
      },
    );

    const enemyProjs = st.projectiles.filter((p) => !p.fromPlayer);
    expect(enemyProjs.length).toBe(3);
    // Verify 3 distinct fan directions
    const angles = enemyProjs.map((p) => Math.atan2(p.vy, p.vx)).sort((a, b) => a - b);
    expect(angles[1] - angles[0]).toBeGreaterThan(0.3);
    expect(angles[2] - angles[1]).toBeGreaterThan(0.3);
  });
});

describe('M7: Auto-Potions, Auto-Salvage, Item Lock, Inventory Sort & Achievement Titles', () => {
  it('triggers auto HP/MP potions at configured thresholds with cooldown protection', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage');
    const st = engine.getState();

    // Move to Darkwood (non-safe zone)
    st.player.x = 2200;
    st.player.y = 760;
    st.currentZone = 'darkwood';
    st.enemies = [];

    engine.updateSettings({ autoHpPotionThreshold: 50, autoMpPotionThreshold: 40 });
    st.player.hpPotions = 3;
    st.player.mpPotions = 3;
    st.player.hp = Math.round(st.player.stats.maxHp * 0.35);
    st.player.mp = Math.round(st.player.stats.maxMp * 0.2);

    engine.update(0.05, IDLE_INPUT);
    expect(st.player.hpPotions).toBe(2);
    expect(st.player.mpPotions).toBe(2);

    // Immediate next frame should NOT spam a second potion due to 0.8s cooldown
    st.player.hp = Math.round(st.player.stats.maxHp * 0.2);
    engine.update(0.05, IDLE_INPUT);
    expect(st.player.hpPotions).toBe(2);

    // Disabling threshold (0) prevents auto-drink
    engine.updateSettings({ autoHpPotionThreshold: 0 });
    for (let i = 0; i < 20; i += 1) {
      engine.update(0.05, IDLE_INPUT);
    }
    expect(st.player.hpPotions).toBe(2);
  });

  it('auto-salvages low-rarity non-set drops on pickup while preserving set, locked, and higher-rarity gear', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();
    engine.updateSettings({ autoSalvageRarity: 'magic' });

    const magicItem = generateEquipment(5, 'magic', 'boots', makeSeededRng(11));
    const rareItem = generateEquipment(5, 'rare', 'helmet', makeSeededRng(12));
    const setMagic = generateEquipment(5, 'magic', 'gloves', makeSeededRng(13), 'crimson_warlord');
    const lockedCommon = generateEquipment(5, 'common', 'weapon', makeSeededRng(14));
    lockedCommon.locked = true;

    const goldStart = st.player.gold;
    st.loots.push(
      { id: 'l_magic', x: st.player.x, y: st.player.y, vx: 0, vy: 0, age: 1, kind: 'equipment', item: magicItem },
      { id: 'l_rare', x: st.player.x, y: st.player.y, vx: 0, vy: 0, age: 1, kind: 'equipment', item: rareItem },
      { id: 'l_set', x: st.player.x, y: st.player.y, vx: 0, vy: 0, age: 1, kind: 'equipment', item: setMagic },
      { id: 'l_locked', x: st.player.x, y: st.player.y, vx: 0, vy: 0, age: 1, kind: 'equipment', item: lockedCommon },
    );

    engine.pickupLootById('l_magic');
    engine.pickupLootById('l_rare');
    engine.pickupLootById('l_set');
    engine.pickupLootById('l_locked');

    expect(st.player.gold).toBe(goldStart + magicItem.sellPrice);
    expect(st.player.inventory.some((i) => i.id === magicItem.id)).toBe(false);
    expect(st.player.inventory.some((i) => i.id === rareItem.id)).toBe(true);
    expect(st.player.inventory.some((i) => i.id === setMagic.id)).toBe(true);
    expect(st.player.inventory.some((i) => i.id === lockedCommon.id)).toBe(true);
  });

  it('locks items against sell/salvage, preserves lock on reforge, sorts inventory, and filters compact floating texts', () => {
    const engine = new GameEngine();
    engine.startNewGame('summoner');
    const st = engine.getState();

    const commonLocked = generateEquipment(6, 'common', 'boots', makeSeededRng(21));
    const commonOpen = generateEquipment(6, 'common', 'gloves', makeSeededRng(22));
    const epicPlain = generateEquipment(8, 'epic', 'helmet', makeSeededRng(23));
    epicPlain.setId = undefined;
    const epicSet = generateEquipment(8, 'epic', 'armor', makeSeededRng(24), 'shadow_stalker');
    const legOpen = generateEquipment(10, 'legendary', 'weapon', makeSeededRng(25));

    st.player.inventory = [commonOpen, epicPlain, commonLocked, legOpen, epicSet];

    // Toggle lock on commonLocked
    expect(engine.toggleLockItem(commonLocked.id)).toBe(true);
    expect(commonLocked.locked).toBe(true);

    // Reforge preserves locked flag
    const reforged = reforgeItemAffixes(commonLocked, makeSeededRng(99));
    expect(reforged.locked).toBe(true);

    // sellItem refuses locked item
    const goldBeforeSell = st.player.gold;
    engine.sellItem(commonLocked.id);
    expect(st.player.gold).toBe(goldBeforeSell);
    expect(st.player.inventory.some((i) => i.id === commonLocked.id)).toBe(true);

    // salvageLowRarity skips locked item but salvages unlocked common
    const salv = engine.salvageLowRarity('common');
    expect(salv.count).toBe(1);
    expect(st.player.inventory.some((i) => i.id === commonLocked.id)).toBe(true);
    expect(st.player.inventory.some((i) => i.id === commonOpen.id)).toBe(false);

    // sortInventory orders: locked -> rarity desc -> setId -> powerScore desc
    engine.sortInventory();
    expect(st.player.inventory[0].id).toBe(commonLocked.id);
    expect(st.player.inventory[1].id).toBe(legOpen.id);
    expect(st.player.inventory[2].id).toBe(epicSet.id);
    expect(st.player.inventory[3].id).toBe(epicPlain.id);

    // Compact damage text suppresses minor white damage & tiny gold, keeps crits & level-ups
    engine.updateSettings({ compactDamageText: true });
    st.floatingTexts = [];
    spawnFloatingText(st, 100, 100, '42', '#ffffff', 1.0);
    spawnFloatingText(st, 100, 100, '+12 金币', '#ffd859', 0.95);
    spawnFloatingText(st, 100, 100, '暴击 420', '#ffd447', 1.3);
    spawnFloatingText(st, 100, 100, '+50 金币', '#ffd859', 0.95);
    expect(st.floatingTexts.length).toBe(2);
    expect(st.floatingTexts.some((t) => t.text === '暴击 420')).toBe(true);
    expect(st.floatingTexts.some((t) => t.text === '+50 金币')).toBe(true);
  });

  it('auto-unlocks achievement titles and applies permanent stat bonuses on equipTitle', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();

    expect(st.player.unlockedTitles).toEqual([]);
    expect(st.player.activeTitle).toBeNull();
    expect(engine.equipTitle('rift_conqueror')).toBe(false);

    const baseStats = { ...st.player.stats };

    // Satisfy all 6 title conditions
    st.player.kills = 12;
    st.player.bestKillStreak = 22;
    st.player.bossKills = 1;
    st.player.legendaryDrops = 3;
    st.player.highestRiftTier = 3;
    st.player.gold = 3500;

    // Advance update past 0.45s title check cadence
    for (let i = 0; i < 12; i += 1) {
      engine.update(0.05, IDLE_INPUT);
    }

    expect(st.player.unlockedTitles).toEqual(
      expect.arrayContaining([
        'novice_hunter',
        'slaughter_king',
        'boss_slayer',
        'legend_collector',
        'rift_conqueror',
        'rich_tycoon',
      ]),
    );
    // First unlocked title auto-equipped
    expect(st.player.activeTitle).toBe('novice_hunter');

    // Equip rift_conqueror -> boosts atk (+8%), def (+8%), skillDmgBonus (+8)
    expect(engine.equipTitle('rift_conqueror')).toBe(true);
    expect(st.player.stats.atk).toBeGreaterThan(baseStats.atk);
    expect(st.player.stats.def).toBeGreaterThan(baseStats.def);
    expect(st.player.stats.skillDmgBonus).toBe(baseStats.skillDmgBonus + 8);

    // Equip rich_tycoon -> boosts def (+8%) and cdr (+5)
    expect(engine.equipTitle('rich_tycoon')).toBe(true);
    expect(st.player.stats.cdr).toBeGreaterThanOrEqual(baseStats.cdr + 5);

    // Unequip title restores base stats
    expect(engine.equipTitle(null)).toBe(true);
    expect(st.player.activeTitle).toBeNull();
    expect(st.player.stats.atk).toBe(baseStats.atk);
    expect(st.player.stats.skillDmgBonus).toBe(baseStats.skillDmgBonus);
  });
});

describe('V2 Loop 1: Summoner Legion, Class Skill Tree, 6-Chapter Story & Legacy Migration', () => {
  it('supports multi-kind summons (wolf, skeleton_guard, infernal_golem), s_legion_2 cap, infernal splash & s_pact_2 heal', () => {
    const engine = new GameEngine();
    engine.startNewGame('summoner', '冥界契约者');
    const st = engine.getState();

    grantExpAndCheckLevelUp(st, 6000);
    st.player.x = 2200;
    st.player.y = 760;
    st.currentZone = 'darkwood';
    st.enemies = [];

    // Default cap = 3 (s_legion_2 = 0): casting s_skeletons twice caps at 3
    engine.castSkill('2');
    expect(st.summons.length).toBe(2);
    st.player.skillCooldowns.s_skeletons = 0;
    st.player.mp = st.player.stats.maxMp;
    engine.castSkill('2');
    expect(st.summons.length).toBe(3);

    // Invest s_legion_1 -> s_legion_2 (rank 2 -> cap = 5) and cast again
    expect(engine.upgradeSkillNode('s_legion_1')).toBe(true);
    expect(engine.upgradeSkillNode('s_legion_2')).toBe(true);
    expect(engine.upgradeSkillNode('s_legion_2')).toBe(true);
    st.player.skillCooldowns.s_skeletons = 0;
    st.player.mp = st.player.stats.maxMp;
    engine.castSkill('2');
    expect(st.summons.length).toBe(5);

    // Cast s_infernal -> spawns infernal_golem
    st.player.mp = st.player.stats.maxMp;
    engine.castSkill('4');
    const golem = st.summons.find((s) => s.kind === 'infernal_golem');
    expect(golem).toBeDefined();
    expect(golem!.radius).toBe(26);

    // Invest s_pact_1 -> s_pact_2, test infernal AoE flame splash & summon hit healing
    expect(engine.upgradeSkillNode('s_pact_1')).toBe(true);
    expect(engine.upgradeSkillNode('s_pact_2')).toBe(true);
    st.player.hp = Math.round(st.player.stats.maxHp * 0.5);
    const hpBefore = st.player.hp;

    const primary = spawnEnemyFromTemplate('lava_golem', golem!.x + 30, golem!.y, 'molten');
    const splashPeer = spawnEnemyFromTemplate('lava_golem', golem!.x + 75, golem!.y, 'molten');
    st.enemies = [primary, splashPeer];
    const splashHpBefore = splashPeer.hp;
    golem!.attackTimer = 0;

    engine.update(0.05, IDLE_INPUT);
    expect(splashPeer.hp).toBeLessThan(splashHpBefore);
    expect(st.player.hp).toBeGreaterThan(hpBefore);
  });

  it('enforces Skill Tree prerequisites, applies stat scaling, grants level-up points, and resets for gold', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior');
    const st = engine.getState();

    // Starts with 2 unspent skill points
    expect(st.player.unspentSkillPoints).toBe(2);

    // Cannot invest Tier 2 before Tier 1 >= 1, and cannot invest another class's node
    expect(engine.upgradeSkillNode('w_blade_2')).toBe(false);
    expect(engine.upgradeSkillNode('m_pyro_1')).toBe(false);

    const baseAtk = st.player.stats.atk;
    expect(engine.upgradeSkillNode('w_blade_1')).toBe(true);
    expect(st.player.stats.atk).toBeGreaterThan(baseAtk);

    // Now Tier 2 unlocks!
    const critBefore = st.player.stats.critRate;
    expect(engine.upgradeSkillNode('w_blade_2')).toBe(true);
    expect(st.player.stats.critRate).toBeGreaterThanOrEqual(critBefore + 4);
    expect(st.player.unspentSkillPoints).toBe(0);

    // Leveling up grants +1 unspentSkillPoints
    grantExpAndCheckLevelUp(st, st.player.expToNext + 5);
    expect(st.player.unspentSkillPoints).toBe(1);

    // Resetting skill tree requires SKILL_TREE_RESET_COST gold and refunds invested points
    st.player.gold = SKILL_TREE_RESET_COST - 10;
    expect(engine.resetSkillTree()).toBe(false);

    st.player.gold = SKILL_TREE_RESET_COST + 50;
    expect(engine.resetSkillTree()).toBe(true);
    expect(st.player.gold).toBe(50);
    expect(Object.keys(st.player.skillTree).length).toBe(0);
    expect(st.player.unspentSkillPoints).toBe(3);
  });

  it('progresses through all 6 Main Story chapters with rewards and completion flag', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage');
    const st = engine.getState();

    // Chapter 1 (talk_npc) starts ready to claim
    engine.openStoryDialog();
    expect(st.activeModal).toBe('story');
    expect(st.story.chapterIndex).toBe(0);
    expect(st.story.progress).toBe(1);

    const goldBeforeCh1 = st.player.gold;
    expect(engine.advanceStory()).toBe(true);
    expect(st.player.gold).toBe(goldBeforeCh1 + STORY_CHAPTERS[0].rewardGold);
    expect(st.story.chapterIndex).toBe(1);
    expect(st.story.progress).toBe(0);

    // Cannot advance Chapter 2 before killing 6 darkwood monsters
    expect(engine.advanceStory()).toBe(false);

    // Complete Chapters 2..8 via kills, rift clear, and final talk & advanceStory
    for (let ch = 1; ch < STORY_CHAPTERS.length; ch += 1) {
      const def = STORY_CHAPTERS[ch];
      if (def.kind === 'clear_rift') {
        st.player.highestRiftTier = 1;
        st.story.progress = def.requiredCount;
      } else if (def.kind !== 'talk_npc') {
        st.enemies = [];
        for (let k = 0; k < def.requiredCount; k += 1) {
          const tpl =
            def.kind === 'kill_boss'
              ? def.targetTemplateId!
              : def.targetZone === 'bonegrave'
                ? 'skeleton'
                : 'goblin';
          const foe = spawnEnemyFromTemplate(tpl, 2200 + k * 10, 760);
          foe.hp = 1;
          st.enemies.push(foe);
          damageEnemy(st, foe, 10, { rng: makeSeededRng(800 + ch * 20 + k) });
        }
      }
      expect(st.story.progress).toBe(def.requiredCount);
      expect(engine.advanceStory()).toBe(true);
    }

    expect(st.story.completedAll).toBe(true);
    expect(engine.advanceStory()).toBe(false);
  });

  it('migrates legacy ranger saves cleanly into summoner with skillTree & story defaults', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '旧版游侠');
    engine.saveGame();

    // Inject a legacy 'ranger' save payload via globalThis.localStorage if present, or test via engine's storage
    const mockStore = new Map<string, string>();
    const prevLs = (globalThis as { localStorage?: Storage }).localStorage;
    const legacyPayload = {
      version: 1,
      savedAt: Date.now(),
      player: {
        ...engine.getState().player,
        classId: 'ranger',
        level: 7,
        skillTree: undefined,
        unspentSkillPoints: undefined,
      },
      quests: [],
    };
    mockStore.set('shadow_realm_arpg_save_v1', JSON.stringify(legacyPayload));
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mockStore.get(k) ?? null,
        setItem: (k: string, v: string) => mockStore.set(k, v),
        removeItem: (k: string) => mockStore.delete(k),
      },
    });

    try {
      const migrated = new GameEngine();
      expect(migrated.continueSavedGame()).toBe(true);
      const st = migrated.getState();
      expect(st.player.classId).toBe('summoner');
      expect(st.player.name).toBe('旧版游侠');
      expect(st.player.unspentSkillPoints).toBeGreaterThanOrEqual(2);
      expect(st.story.chapterIndex).toBe(0);
      expect(st.story.progress).toBe(1);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevLs,
      });
    }
  });
});

describe('V3-M1: Multi-Character Slots & 24-Slot Account Shared Stash', () => {
  it('supports creating multiple heroes across slots and transferring gear via shared stash', () => {
    const engine = new GameEngine();
    engine.resetSaveAndReturnTitle();

    // 1. Create Warrior in slot_1 and give him a legendary Mage staff
    engine.createCharacterInSlot('slot_1', 'warrior', '赤月狂战');
    const legendaryStaff = generateEquipment(10, 'legendary', 'weapon', makeSeededRng(909));
    legendaryStaff.name = '跨职业测试法杖';
    engine.getState().player.inventory.push(legendaryStaff);
    expect(engine.depositToStash(legendaryStaff.id)).toBe(true);
    expect(engine.getState().sharedStash.some((it) => it.id === legendaryStaff.id)).toBe(true);
    expect(engine.getState().player.inventory.some((it) => it.id === legendaryStaff.id)).toBe(false);

    // 2. Return to character hall & create Summoner in slot_2
    engine.returnToCharacterSelect();
    expect(engine.getState().started).toBe(false);
    expect(engine.getState().characterSlots.length).toBe(1);

    engine.createCharacterInSlot('slot_2', 'summoner', '冥界召唤师');
    expect(engine.getState().characterSlots.length).toBe(2);
    expect(engine.getState().sharedStash.some((it) => it.id === legendaryStaff.id)).toBe(true);

    // 3. Withdraw legendary staff on Summoner & verify persistence after engine reload
    expect(engine.withdrawFromStash(legendaryStaff.id)).toBe(true);
    expect(engine.getState().sharedStash.length).toBe(0);
    expect(engine.getState().player.inventory.some((it) => it.id === legendaryStaff.id)).toBe(true);

    const reloaded = new GameEngine();
    expect(reloaded.getState().characterSlots.length).toBe(2);
    expect(reloaded.selectCharacterSlot('slot_1')).toBe(true);
    expect(reloaded.getState().player.name).toBe('赤月狂战');
    expect(reloaded.selectCharacterSlot('slot_2')).toBe(true);
    expect(reloaded.getState().player.name).toBe('冥界召唤师');
    expect(reloaded.getState().player.inventory.some((it) => it.id === legendaryStaff.id)).toBe(true);

    // 4. Delete slot_1 -> slot_2 remains intact
    expect(reloaded.deleteCharacterSlot('slot_1')).toBe(true);
    expect(reloaded.getState().characterSlots.length).toBe(1);
    expect(reloaded.getState().characterSlots[0].slotId).toBe('slot_2');
  });
});

describe('V3-M2: Rune Gem Drops & Equipment Socketing', () => {
  it('rolls sockets on rare/epic/legendary gear, drops gems from bosses, and sockets/unsockets cleanly', () => {
    const rng = makeSeededRng(4242);
    const common = generateEquipment(5, 'common', 'weapon', rng);
    const rare = generateEquipment(8, 'rare', 'weapon', rng);
    const leg = generateEquipment(14, 'legendary', 'weapon', rng);

    expect(common.sockets).toBeUndefined();
    expect(rare.sockets?.length).toBe(1);
    expect(leg.sockets?.length).toBe(2);

    // Boss drops always include at least 1 Rune Gem
    const boss = spawnEnemyFromTemplate('abyss_lord', 3840, 3860);
    const bossDrops = rollMonsterDrops(boss, makeSeededRng(77));
    const gemDrop = bossDrops.find((d) => d.kind === 'gem' && d.gemKind);
    expect(gemDrop).toBeTruthy();

    // Socketing boosts item powerScore & player stats; unsocketing returns gem losslessly
    const engine = new GameEngine();
    engine.startNewGame('warrior', '宝石工匠');
    const st = engine.getState();
    st.player.equipment.weapon = leg;
    st.player.gems.ruby = 2;
    st.player.gems.shadow_rune = 1;
    const basePower = leg.powerScore;
    const baseAtk = computePlayerStats(st.player).atk;

    const sock1 = engine.socketGem('weapon', 0, 'ruby');
    expect(sock1.ok).toBe(true);
    expect(st.player.gems.ruby).toBe(1);
    expect(st.player.equipment.weapon!.powerScore).toBeGreaterThan(basePower);
    expect(st.player.stats.atk).toBeGreaterThan(baseAtk);

    const sock2 = engine.socketGem('weapon', 1, 'shadow_rune');
    expect(sock2.ok).toBe(true);
    expect(st.player.gems.shadow_rune).toBe(0);

    // Reforge preserves socketed gems!
    st.player.gold = 5000;
    const reforgeRes = engine.reforgeEquipped('weapon');
    expect(reforgeRes.ok).toBe(true);
    expect(st.player.equipment.weapon!.sockets).toEqual(['ruby', 'shadow_rune']);

    // Unsocket returns gem to pouch cleanly
    const unsock = engine.unsocketGem('weapon', 0);
    expect(unsock.ok).toBe(true);
    expect(st.player.gems.ruby).toBe(2);
    expect(st.player.equipment.weapon!.sockets).toEqual([null, 'shadow_rune']);
  });
});

describe('V3-M3: MU 3-Tier Wing Forging & Demon Square 5-Wave Survival', () => {
  it('forges wings from Tier 0 -> 1 -> 2 -> 3 with scaling combat bonuses and material costs', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage', '圣翼大法');
    const st = engine.getState();
    const baseAtk = st.player.stats.atk;
    const baseSpeed = st.player.stats.moveSpeed;

    st.player.gold = 10000;
    st.player.wingMaterials = { feathers: 25, mayaGems: 12 };

    const t1 = engine.forgeNextWingTier();
    expect(t1.ok).toBe(true);
    expect(st.player.wingTier).toBe(1);
    expect(st.player.stats.atk).toBeGreaterThan(baseAtk);

    const t2 = engine.forgeNextWingTier();
    expect(t2.ok).toBe(true);
    expect(st.player.wingTier).toBe(2);

    const t3 = engine.forgeNextWingTier();
    expect(t3.ok).toBe(true);
    expect(st.player.wingTier).toBe(3);
    expect(st.player.stats.moveSpeed).toBeGreaterThan(baseSpeed);
    expect(st.player.stats.cdr).toBeGreaterThanOrEqual(6);

    // Already maxed at Tier 3
    const t4 = engine.forgeNextWingTier();
    expect(t4.ok).toBe(false);
  });

  it('progresses through all 5 Demon Square waves and awards wing materials, rune gem and legendary loot', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '广场战神');
    const st = engine.getState();
    const feathersBefore = st.player.wingMaterials.feathers;
    const mayaBefore = st.player.wingMaterials.mayaGems;

    engine.enterDemonSquare();
    expect(st.rift.active).toBe(true);
    expect(st.rift.mode).toBe('demon_square');
    expect(st.rift.wave).toBe(1);
    expect(st.enemies.length).toBeGreaterThan(0);

    // Clear Waves 1 -> 5
    for (let w = 1; w <= 5; w++) {
      expect(st.rift.wave).toBe(w);
      st.enemies = [];
      engine.update(0.05, IDLE_INPUT);
    }

    expect(st.rift.cleared).toBe(true);
    expect(st.rift.rank).toBe('S');
    expect(st.player.wingMaterials.feathers).toBe(feathersBefore + 8); // 5 per wave + 3 clear bonus
    expect(st.player.wingMaterials.mayaGems).toBe(mayaBefore + 2);
    expect(st.loots.some((l) => l.kind === 'equipment' && l.item?.rarity === 'legendary')).toBe(true);
    expect(st.loots.some((l) => l.kind === 'gem' && l.gemKind === 'shadow_rune')).toBe(true);
  });
});

describe('V4-M1: Skill Tree Build Code Export & Import', () => {
  it('exports and re-imports valid class build codes while rejecting mismatched class codes', () => {
    const engine = new GameEngine();
    engine.startNewGame('summoner', '流派大师');
    const st = engine.getState();
    st.player.unspentSkillPoints = 6;
    expect(engine.upgradeSkillNode('s_legion_1')).toBe(true);
    expect(engine.upgradeSkillNode('s_legion_1')).toBe(true);
    expect(engine.upgradeSkillNode('s_legion_2')).toBe(true);

    const code = engine.exportSkillBuildCode();
    expect(code).toBe('SRB1:summoner:s_legion_1=2,s_legion_2=1');

    // Reset and re-import on fresh Summoner
    const fresh = new GameEngine();
    fresh.startNewGame('summoner', '抄作业玩家');
    fresh.getState().player.unspentSkillPoints = 5;
    const okRes = fresh.importSkillBuildCode(code);
    expect(okRes.ok).toBe(true);
    expect(fresh.getState().player.skillTree.s_legion_1).toBe(2);
    expect(fresh.getState().player.skillTree.s_legion_2).toBe(1);
    expect(fresh.getState().player.unspentSkillPoints).toBe(2);

    // Reject importing Summoner build code on Warrior
    const war = new GameEngine();
    war.startNewGame('warrior', '狂战');
    const badRes = war.importSkillBuildCode(code);
    expect(badRes.ok).toBe(false);
  });
});

describe('V4-M2: Kanai Cube Legendary Power Extraction', () => {
  it('extracts legendary powers permanently, enforces max 2 active slots, and activates combat checks', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage', '魔盒大法');
    const st = engine.getState();
    st.player.gold = 3000;

    const leg1 = generateEquipment(12, 'legendary', 'weapon', makeSeededRng(111));
    leg1.legendaryEffect = '【传奇特效】击杀怪物时所有技能冷却缩短 0.6 秒';
    const leg2 = generateEquipment(12, 'legendary', 'ring', makeSeededRng(222));
    leg2.legendaryEffect = '【传奇特效】暴击时回复 5% 最大法力并额外追加伤害';
    const leg3 = generateEquipment(12, 'legendary', 'amulet', makeSeededRng(333));
    leg3.legendaryEffect = '【传奇特效】对精英与首领伤害提升 20%';
    st.player.inventory.push(leg1, leg2, leg3);

    const powerBefore = st.player.stats.powerScore;
    expect(engine.extractLegendaryPower(leg1.id).ok).toBe(true);
    expect(st.player.extractedPowers).toContain(leg1.legendaryEffect);
    expect(st.player.equippedPowers).toContain(leg1.legendaryEffect);
    expect(hasLegendaryEffect(st.player, '冷却缩短')).toBe(true);
    expect(st.player.stats.powerScore).toBeGreaterThan(powerBefore);

    expect(engine.extractLegendaryPower(leg2.id).ok).toBe(true);
    expect(st.player.equippedPowers.length).toBe(2);

    // 3rd extracted power goes to library (not auto-equipped because 2 slots full)
    expect(engine.extractLegendaryPower(leg3.id).ok).toBe(true);
    expect(st.player.extractedPowers.length).toBe(3);
    expect(st.player.equippedPowers.length).toBe(2);
    expect(engine.toggleKanaiPower(leg3.legendaryEffect).ok).toBe(false);

    // Unequip 1st, then equip 3rd
    expect(engine.toggleKanaiPower(leg1.legendaryEffect).ok).toBe(true);
    expect(engine.toggleKanaiPower(leg3.legendaryEffect).ok).toBe(true);
    expect(hasLegendaryEffect(st.player, '精英与首领')).toBe(true);
  });
});

describe('V5-M2: Guild Banner Combat Buff', () => {
  it('scales hero ATK, MaxHP (+2% per Guild Level), and powerScore accurately', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '战盟先锋');
    const st = engine.getState();

    const base = computePlayerStats({ ...st.player, guildLevel: 0 });
    const lv5 = computePlayerStats({ ...st.player, guildLevel: 5 });
    const lv10 = computePlayerStats({ ...st.player, guildLevel: 10 });

    expect(lv5.atk).toBeGreaterThan(base.atk);
    expect(lv5.maxHp).toBeGreaterThan(base.maxHp);
    expect(lv10.atk).toBeGreaterThan(lv5.atk);
    expect(lv10.maxHp).toBeGreaterThan(lv5.maxHp);
    expect(lv10.powerScore).toBeGreaterThan(base.powerScore + 850);
  });
});

describe('Cloud Save Throttling & Close-Retention Guard', () => {
  it('enforces 60s periodic cloud sync throttle, dirty-checks idle ticks, and toggles beforeunload retention cleanly', async () => {
    expect(CLOUD_SYNC_INTERVAL_MS).toBe(60_000);
    expect(CLOUD_CRITICAL_DEBOUNCE_MS).toBe(800);

    const engine = new GameEngine();
    // Title screen (not started) must NOT prompt before unload
    expect(engine.shouldPromptBeforeUnload()).toBe(false);

    engine.startNewGame('warrior', '存档测试员');
    // Freshly started character saved on creation -> clean until progress happens
    expect(engine.shouldPromptBeforeUnload()).toBe(false);

    // Standing idle with repeated 3s autosaves must NOT mark dirty
    engine.saveGame();
    expect(engine.shouldPromptBeforeUnload()).toBe(false);

    // Making real gameplay progress (gaining gold/kills) activates close retention guard
    const st = engine.getState();
    st.player.gold += 350;
    st.player.kills += 3;
    engine.saveGame();
    expect(engine.shouldPromptBeforeUnload()).toBe(true);

    // Clicking manual Save clears close retention guard & posts feedback notice
    const saved = await engine.syncCloudSaveNow(true);
    expect(saved).toBe(true);
    expect(engine.shouldPromptBeforeUnload()).toBe(false);
    expect(st.notices.some((n) => n.text.includes('放心关闭页面'))).toBe(true);

    // QA mode must never block page unload
    engine.applyQaScene('town');
    expect(engine.shouldPromptBeforeUnload()).toBe(false);
  });

  it('reconciles local offline cache against cloud save on login/reconnect with account isolation and multi-slot merge', () => {
    const baseEngine = new GameEngine();
    baseEngine.startNewGame('warrior', '本地战士');
    const st = baseEngine.getState();
    st.player.level = 12;
    st.player.kills = 85;
    st.player.gold = 4200;

    const makePayload = (
      savedAt: number,
      userId: string | null,
      level: number,
      kills: number,
      slotId = 'slot_1',
      heroName = '本地战士',
    ) => {
      const p = { ...st.player, name: heroName, level, kills };
      const single = {
        version: 1 as const,
        savedAt,
        accountUserId: userId,
        slotId,
        player: p,
        quests: st.quests,
        story: st.story,
      };
      return {
        ...single,
        sharedStash: [],
        roster: {
          [slotId]: { slotId, payload: single, powerScore: level * 100, updatedAt: savedAt },
        },
      };
    };

    const tOld = 1_700_000_000_000;
    const tNew = tOld + 45_000;

    // 1. Local cache is newer than cloud -> prefers local and marks shouldPushToCloud = true
    const localNewer = makePayload(tNew, 'user_A', 14, 120);
    const cloudOlder = makePayload(tOld, 'user_A', 12, 85);
    const r1 = reconcileLocalAndCloudSave(
      localNewer,
      { payload: cloudOlder, summary: { heroName: '本地战士', classId: 'warrior', level: 12, powerScore: 1200, highestRiftTier: 0, kills: 85, updatedAt: tOld }, updatedAt: tOld },
      'user_A',
    );
    expect(r1.source).toBe('local');
    expect(r1.shouldPushToCloud).toBe(true);
    expect(r1.payload?.player.level).toBe(14);
    expect(r1.payload?.player.kills).toBe(120);

    // 2. Cloud is newer than local -> downloads cloud without pushing
    const r2 = reconcileLocalAndCloudSave(
      cloudOlder,
      { payload: localNewer, summary: { heroName: '本地战士', classId: 'warrior', level: 14, powerScore: 1400, highestRiftTier: 0, kills: 120, updatedAt: tNew }, updatedAt: tNew },
      'user_A',
    );
    expect(r2.source).toBe('cloud');
    expect(r2.shouldPushToCloud).toBe(false);
    expect(r2.payload?.player.level).toBe(14);

    // 3. Multi-slot merge: local has newer slot_1 while cloud has another device's slot_2 -> preserves BOTH!
    const cloudWithSlot2 = makePayload(tOld, 'user_A', 10, 50, 'slot_2', '云端法师');
    const r3 = reconcileLocalAndCloudSave(
      localNewer,
      { payload: cloudWithSlot2, summary: { heroName: '云端法师', classId: 'warrior', level: 10, powerScore: 1000, highestRiftTier: 0, kills: 50, updatedAt: tOld }, updatedAt: tOld },
      'user_A',
    );
    expect(r3.source).toBe('merged');
    expect(r3.shouldPushToCloud).toBe(true);
    expect(Object.keys(r3.payload?.roster ?? {}).sort()).toEqual(['slot_1', 'slot_2']);

    // 4. Account isolation: local cache belonging to user_B must NEVER merge into user_A
    const otherUserLocal = makePayload(tNew + 99_000, 'user_B', 99, 9999);
    const r4 = reconcileLocalAndCloudSave(
      otherUserLocal,
      { payload: cloudOlder, summary: { heroName: '本地战士', classId: 'warrior', level: 12, powerScore: 1200, highestRiftTier: 0, kills: 85, updatedAt: tOld }, updatedAt: tOld },
      'user_A',
    );
    expect(r4.source).toBe('cloud');
    expect(r4.shouldPushToCloud).toBe(false);
    expect(r4.payload?.player.level).toBe(12);
  });

  it('supports V11 herbalism, fishing, alchemy brewing, side quests, and achievements', () => {
    const engine = new GameEngine();
    engine.startNewGame('mage', '炼金旅者');
    const st = engine.getState();

    // 1. Gather a wild herb in Darkwood via interactNearestNpc
    const herb = st.interactables.find((i) => i.kind === 'herb' && i.herbMaterial === 'moonleaf');
    expect(herb).toBeDefined();
    st.player.x = herb!.x;
    st.player.y = herb!.y;
    expect(engine.interactNearestNpc()).toBe(true);
    expect(herb!.opened).toBe(true);
    expect(st.player.lifeMaterials?.moonleaf ?? 0).toBeGreaterThanOrEqual(1);
    expect(st.player.lifeStats?.herbsGathered).toBe(1);
    expect(st.quests.find((q) => q.id === 'sq_herbal_gather')?.progress).toBe(1);

    // 2. Fish at Sanctuary Jade Pond Pier (V12 interactive cast -> reel)
    const fishSpot = st.interactables.find((i) => i.kind === 'fishing_spot');
    expect(fishSpot).toBeDefined();
    st.player.x = fishSpot!.x;
    st.player.y = fishSpot!.y;
    expect(engine.interactNearestNpc()).toBe(true);
    expect(st.fishing?.active).toBe(true);
    expect(engine.interactNearestNpc()).toBe(true);
    expect(st.fishing).toBeNull();
    expect(st.player.lifeStats?.fishCaught).toBeGreaterThanOrEqual(1);
    expect(st.quests.find((q) => q.id === 'sq_lake_fishing')?.progress).toBeGreaterThanOrEqual(1);

    // 3. Brew Vitality Elixir in Alchemy Workshop -> gains HP potions + completes sq_first_alchemy
    st.player.gold = 500;
    st.player.lifeMaterials!.moonleaf = 4;
    const prevHpPots = st.player.hpPotions;
    const brewRes = engine.brewAlchemyRecipe('elixir_vitality');
    expect(brewRes.ok).toBe(true);
    expect(st.player.hpPotions).toBe(prevHpPots + 3);
    expect(st.player.lifeStats?.potionsBrewed).toBe(1);
    const alcQuest = st.quests.find((q) => q.id === 'sq_first_alchemy');
    expect(alcQuest?.completed).toBe(true);
    expect(engine.claimQuest('sq_first_alchemy')).toBe(true);

    // 4. Achievement progression & single-claim guard
    st.player.kills = 12;
    expect(countClaimableAchievements(st)).toBeGreaterThanOrEqual(1);
    const goldBefore = st.player.gold;
    const achRes = engine.claimAchievement('ach_slay_10');
    expect(achRes.ok).toBe(true);
    expect(st.player.gold).toBeGreaterThan(goldBefore);
    expect(engine.claimAchievement('ach_slay_10').ok).toBe(false);
    expect(STORY_CHAPTERS.length).toBe(8);
  });

  it('supports V12 interactive bite-timing fishing mini-game (perfect double rare catch & cancel)', () => {
    const engine = new GameEngine();
    engine.startNewGame('warrior', '垂钓宗师');
    const st = engine.getState();
    const idleInput = {
      up: false,
      down: false,
      left: false,
      right: false,
      mouseWorldX: 0,
      mouseWorldY: 0,
      mouseDown: false,
    };

    const fishSpot = st.interactables.find((i) => i.kind === 'fishing_spot');
    expect(fishSpot).toBeDefined();
    st.player.x = fishSpot!.x;
    st.player.y = fishSpot!.y;

    // Start cast -> cursor oscillates on engine.update
    expect(engine.interactNearestNpc()).toBe(true);
    expect(st.fishing?.active).toBe(true);
    const startCursor = st.fishing!.cursor;
    engine.update(0.05, idleInput);
    expect(st.fishing!.cursor).not.toBe(startCursor);

    // Land cursor squarely inside the golden perfect zone -> ×2 rare fish & 2× XP
    st.fishing!.cursor = (st.fishing!.perfectStart + st.fishing!.perfectEnd) * 0.5;
    const res = engine.reelFishing();
    expect(res.ok).toBe(true);
    expect(res.quality).toBe('perfect');
    expect(st.fishing).toBeNull();
    expect(fishSpot!.opened).toBe(true);
    expect(st.player.lifeStats?.fishCaught).toBe(2);
    expect(st.player.lifeStats?.rareFishCaught).toBe(2);
    expect(st.player.lifeSkills?.fishingXp ?? 0).toBeGreaterThanOrEqual(0);

    // Reset spot, cast again, then walk far away -> cancels cleanly without consuming spot
    fishSpot!.opened = false;
    fishSpot!.respawnTimer = 0;
    expect(engine.interactNearestNpc()).toBe(true);
    expect(st.fishing?.active).toBe(true);
    st.player.x = fishSpot!.x + 260;
    engine.update(0.05, idleInput);
    expect(st.fishing).toBeNull();
    expect(fishSpot!.opened).toBe(false);
  });

  it('supports V12 Tavern Innkeeper NPC meals, 180s buffs, and repeatable rotating bounties', () => {
    const engine = new GameEngine();
    engine.startNewGame('summoner', '暗月酒客');
    const st = engine.getState();

    // 1. Tavern NPC exists and opens tavern modal when nearby
    const tavernNpc = st.npcs.find((n) => n.role === 'tavern');
    expect(tavernNpc).toBeDefined();
    st.player.x = tavernNpc!.x;
    st.player.y = tavernNpc!.y;
    expect(engine.interactNearestNpc()).toBe(true);
    expect(st.activeModal).toBe('tavern');
    expect(st.player.tavernBounty).toBeDefined();

    // 2. Buy Tavern Meal -> restores HP/MP & applies 180s Frenzy buff
    st.player.gold = 1000;
    st.player.hp = 20;
    const baseAtk = st.player.stats.atk;
    const mealRes = engine.buyTavernMeal('roasted_venison');
    expect(mealRes.ok).toBe(true);
    expect(st.player.hp).toBe(st.player.stats.maxHp);
    expect(st.player.activeBuffs.some((b) => b.kind === 'frenzy' && b.timer >= 179)).toBe(true);
    expect(st.player.stats.atk).toBeGreaterThan(baseAtk);

    // 3. Reroll bounty switches contract for 50g
    const oldTitle = st.player.tavernBounty!.title;
    const rerollRes = engine.rerollTavernBounty();
    expect(rerollRes.ok).toBe(true);
    expect(st.player.tavernBounty!.title).not.toBe(oldTitle);

    // 4. Complete & claim repeatable bounty -> grants gold/exp/gear and rolls next cycle
    st.player.tavernBounty!.progress = st.player.tavernBounty!.requiredCount;
    st.player.tavernBounty!.completed = true;
    const goldBefore = st.player.gold;
    const bagBefore = st.player.inventory.length;
    const claimRes = engine.claimTavernBounty();
    expect(claimRes.ok).toBe(true);
    expect(st.player.gold).toBeGreaterThan(goldBefore);
    expect(st.player.inventory.length).toBe(bagBefore + 1);
    expect(st.player.tavernBounty!.completedCount).toBe(1);
    expect(st.player.tavernBounty!.completed).toBe(false);
  });
});
