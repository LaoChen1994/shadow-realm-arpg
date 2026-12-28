import { describe, expect, it } from 'vitest';
import {
  EQUIP_SLOTS,
  HERO_CLASSES,
  INITIAL_NPCS,
  MAX_ENHANCE_LEVEL,
  QUEST_DEFINITIONS,
  RARITY_META,
  RARITY_ORDER,
  SHRINE_META,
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
} from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';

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
  it('casts all 12 class skills across Warrior, Mage, and Ranger cleanly', () => {
    const classIds: Array<'warrior' | 'mage' | 'ranger'> = ['warrior', 'mage', 'ranger'];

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

      if (classId === 'ranger') {
        expect(state.summons.length).toBe(2);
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
    engine.startNewGame('ranger');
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

  it('stages all 6 deterministic QA scenes properly', () => {
    const engine = new GameEngine();
    const scenes: QaSceneId[] = ['title', 'town', 'combat', 'loot', 'inventory', 'boss'];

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
      }

      if (scene === 'loot') {
        expect(st.currentZone).toBe('bonegrave');
        expect(st.player.classId).toBe('ranger');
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
      }

      if (scene === 'boss') {
        expect(st.currentZone).toBe('lavacavern');
        expect(st.player.level).toBe(18);
        const boss = st.enemies.find((e) => e.templateId === 'abyss_lord');
        expect(boss).toBeDefined();
        expect(boss!.hp / boss!.maxHp).toBeGreaterThan(0.55);
        expect(boss!.hp / boss!.maxHp).toBeLessThan(0.7);
        expect(boss!.telegraph).toBeDefined();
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
