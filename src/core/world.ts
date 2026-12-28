import {
  ENEMY_TEMPLATES,
  INITIAL_CAMPS,
  INITIAL_INTERACTABLES,
  INITIAL_NPCS,
  RIFT_ARENA,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZONES,
  ZONE_ORDER,
  getZoneAt,
} from '../shared/config.ts';
import type {
  EliteModifier,
  EnemyEntity,
  SpawnCamp,
  Vec2,
  WorldInteractable,
  WorldObstacle,
  WorldState,
  ZoneId,
} from '../shared/types.ts';

const ELITE_MODIFIERS: readonly EliteModifier[] = [
  'frenzied',
  'vampiric',
  'swift',
  'fortified',
  'molten',
];

let enemyUidCounter = 1;
let worldFxCounter = 1;

function nextEnemyId(): string {
  enemyUidCounter += 1;
  return `enemy_${enemyUidCounter}`;
}

function nextFxId(prefix: string): string {
  worldFxCounter += 1;
  return `${prefix}_${worldFxCounter}`;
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

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 0.0001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(px - cx, py - cy);
}

const ROAD_SEGMENTS: Array<[number, number, number, number, number]> = [
  // Sanctuary hub -> Darkwood waypoint
  [760, 740, 1960, 760, 165],
  // Sanctuary hub -> Bonegrave waypoint
  [760, 740, 820, 2150, 165],
  // Darkwood waypoint -> Darkwood Boss arena
  [1960, 760, 3050, 980, 145],
  [3050, 980, 3720, 620, 155],
  // Darkwood -> Lava Cavern waypoint
  [1960, 760, 2640, 2560, 160],
  // Bonegrave waypoint -> Lava Cavern waypoint
  [820, 2150, 2640, 2560, 160],
  // Bonegrave waypoint -> Bone Lord throne
  [820, 2150, 960, 3180, 150],
  [960, 3180, 640, 3860, 160],
  // Lava Cavern waypoint -> Abyss Lord arena
  [2640, 2560, 3240, 2740, 150],
  [3240, 2740, 3840, 3860, 165],
];

function isClearForObstacle(x: number, y: number, radius: number): boolean {
  if (x < 90 || y < 90 || x > WORLD_WIDTH - 90 || y > WORLD_HEIGHT - 90) {
    return false;
  }

  // Keep Sanctuary central plaza spacious around NPCs & waypoint
  if (Math.hypot(x - 760, y - 700) < 340 + radius) {
    return false;
  }

  // Keep NPCs clear
  for (const npc of INITIAL_NPCS) {
    if (Math.hypot(x - npc.x, y - npc.y) < 145 + radius) {
      return false;
    }
  }

  // Keep Waypoints clear
  for (const zId of ZONE_ORDER) {
    const wp = ZONES[zId].waypoint;
    if (Math.hypot(x - wp.x, y - wp.y) < 175 + radius) {
      return false;
    }
  }

  // Keep Spawn Camps and Boss Arenas spacious
  for (const camp of INITIAL_CAMPS) {
    const clearance = camp.bossCamp ? 275 : Math.max(170, camp.radius * 0.85);
    if (Math.hypot(x - camp.x, y - camp.y) < clearance + radius) {
      return false;
    }
  }

  // Keep Shrines & Treasure Chests clear
  for (const inter of INITIAL_INTERACTABLES) {
    if (Math.hypot(x - inter.x, y - inter.y) < 115 + radius) {
      return false;
    }
  }

  // Keep main roads unblocked
  for (const [ax, ay, bx, by, halfWidth] of ROAD_SEGMENTS) {
    if (pointToSegmentDist(x, y, ax, ay, bx, by) < halfWidth + radius) {
      return false;
    }
  }

  return true;
}

export function generateWorldObstacles(): WorldObstacle[] {
  const obstacles: WorldObstacle[] = [];
  let obsId = 1;
  const add = (
    x: number,
    y: number,
    radius: number,
    kind: WorldObstacle['kind'],
    zone: ZoneId,
    blocksMovement: boolean,
  ): void => {
    obstacles.push({
      id: `obs_${obsId++}`,
      x,
      y,
      radius,
      kind,
      zone,
      blocksMovement,
    });
  };

  // 1. Hand-crafted Sanctuary courtyard architecture & warm torches
  const courtyardPillars: Array<[number, number]> = [
    [420, 420],
    [1100, 420],
    [420, 960],
    [1100, 960],
    [320, 680],
    [1200, 520],
    [1200, 960],
    [520, 1140],
    [1020, 1140],
    // East Gate framing Darkwood road
    [1440, 560],
    [1440, 940],
    // South Gate framing Bonegrave road
    [600, 1440],
    [980, 1440],
  ];
  for (const [x, y] of courtyardPillars) {
    add(x, y, 28, 'pillar', 'sanctuary', true);
  }

  const courtyardTorches: Array<[number, number]> = [
    [660, 640],
    [860, 640],
    [660, 840],
    [860, 840],
    [500, 540],
    [1020, 540],
    [1360, 600],
    [1360, 900],
    [640, 1360],
    [940, 1360],
  ];
  for (const [x, y] of courtyardTorches) {
    add(x, y, 14, 'torch', 'sanctuary', false);
  }

  // Sanctuary outer decorative trees/ruins
  const sanctuaryOuter: Array<[number, number, WorldObstacle['kind'], number]> = [
    [180, 220, 'tree', 34],
    [260, 320, 'rock', 26],
    [1260, 220, 'tree', 36],
    [1350, 340, 'rock', 28],
    [220, 1180, 'ruin', 34],
    [340, 1320, 'tree', 34],
    [1240, 1280, 'ruin', 36],
  ];
  for (const [x, y, kind, radius] of sanctuaryOuter) {
    add(x, y, radius, kind, 'sanctuary', true);
  }

  // 2. Deterministic procedural placement across wilderness zones
  const rng = createSeededRng(20260419);

  const tryScatter = (
    zone: ZoneId,
    count: number,
    kinds: Array<{ kind: WorldObstacle['kind']; radius: [number, number]; blocks: boolean }>,
  ): void => {
    const bounds = ZONES[zone].bounds;
    let placed = 0;
    let attempts = 0;

    while (placed < count && attempts < count * 14) {
      attempts += 1;
      const x = bounds.x + 110 + rng() * (bounds.w - 220);
      const y = bounds.y + 110 + rng() * (bounds.h - 220);
      if (getZoneAt(x, y) !== zone) continue;

      const pickSpec = kinds[Math.floor(rng() * kinds.length)];
      const radius =
        pickSpec.radius[0] + rng() * (pickSpec.radius[1] - pickSpec.radius[0]);

      if (!isClearForObstacle(x, y, radius)) continue;

      let overlaps = false;
      for (const existing of obstacles) {
        if (Math.hypot(x - existing.x, y - existing.y) < radius + existing.radius + 54) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      add(Math.round(x), Math.round(y), Math.round(radius), pickSpec.kind, zone, pickSpec.blocks);
      placed += 1;
    }
  };

  // Darkwood: ancient gnarled trees, mossy boulders, occasional ruin & lantern torch
  tryScatter('darkwood', 64, [
    { kind: 'tree', radius: [30, 44], blocks: true },
    { kind: 'tree', radius: [28, 40], blocks: true },
    { kind: 'rock', radius: [24, 36], blocks: true },
    { kind: 'ruin', radius: [30, 40], blocks: true },
    { kind: 'torch', radius: [14, 16], blocks: false },
  ]);

  // Bonegrave: crypt pillars, shattered ruins, graveyard rocks & eerie torches
  tryScatter('bonegrave', 58, [
    { kind: 'pillar', radius: [24, 34], blocks: true },
    { kind: 'ruin', radius: [30, 44], blocks: true },
    { kind: 'rock', radius: [24, 34], blocks: true },
    { kind: 'torch', radius: [14, 16], blocks: false },
  ]);

  // Lava Cavern: jagged obsidian rocks, blackened pillars & glowing lava vents
  tryScatter('lavacavern', 56, [
    { kind: 'rock', radius: [26, 40], blocks: true },
    { kind: 'pillar', radius: [26, 36], blocks: true },
    { kind: 'lava_vent', radius: [22, 32], blocks: false },
    { kind: 'lava_vent', radius: [20, 28], blocks: false },
  ]);

  // Scenic ring of non-blocking torches/vents framing Boss Arenas
  const bossRings: Array<{
    cx: number;
    cy: number;
    r: number;
    kind: WorldObstacle['kind'];
    zone: ZoneId;
  }> = [
    { cx: 3720, cy: 620, r: 230, kind: 'torch', zone: 'darkwood' },
    { cx: 640, cy: 3860, r: 245, kind: 'torch', zone: 'bonegrave' },
    { cx: 3840, cy: 3860, r: 265, kind: 'lava_vent', zone: 'lavacavern' },
  ];

  for (const ring of bossRings) {
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const rx = Math.round(ring.cx + Math.cos(a) * ring.r);
      const ry = Math.round(ring.cy + Math.sin(a) * ring.r);
      add(rx, ry, 18, ring.kind, ring.zone, false);
    }
  }

  return obstacles;
}

export function createInitialCamps(): SpawnCamp[] {
  return INITIAL_CAMPS.map((camp) => ({
    ...camp,
    templateIds: [...camp.templateIds],
    respawnTimer: 0,
  }));
}

export function createInitialInteractables(): WorldInteractable[] {
  return INITIAL_INTERACTABLES.map((item) => ({
    ...item,
    opened: false,
    respawnTimer: 0,
  }));
}

export function spawnEnemyFromTemplate(
  templateId: string,
  x: number,
  y: number,
  forcedModifier?: EliteModifier,
  rng: () => number = Math.random,
): EnemyEntity {
  const tpl = ENEMY_TEMPLATES[templateId] ?? ENEMY_TEMPLATES.goblin;
  let maxHp = tpl.maxHp;
  let atk = tpl.atk;
  let def = tpl.def;
  let moveSpeed = tpl.moveSpeed;
  let attackCooldown = tpl.attackCooldown;
  let eliteModifier: EliteModifier | undefined;

  if (tpl.tier === 'elite') {
    eliteModifier =
      forcedModifier ??
      ELITE_MODIFIERS[Math.min(ELITE_MODIFIERS.length - 1, Math.floor(rng() * ELITE_MODIFIERS.length))];

    if (eliteModifier === 'frenzied') {
      atk = Math.round(atk * 1.2);
      attackCooldown = Math.max(0.45, Math.round(attackCooldown * 0.72 * 100) / 100);
    } else if (eliteModifier === 'swift') {
      moveSpeed = Math.round(moveSpeed * 1.32);
    } else if (eliteModifier === 'fortified') {
      maxHp = Math.round(maxHp * 1.35);
      def = Math.round(def * 1.4);
    }
  }

  return {
    id: nextEnemyId(),
    templateId: tpl.id,
    name: tpl.name,
    zone: tpl.zone,
    tier: tpl.tier,
    level: tpl.level,
    x,
    y,
    spawnX: x,
    spawnY: y,
    vx: 0,
    vy: 0,
    facing: Math.PI * 0.5,
    radius: tpl.radius,
    hp: maxHp,
    maxHp,
    atk,
    def,
    moveSpeed,
    attackRange: tpl.attackRange,
    attackCooldown,
    aggroRange: tpl.aggroRange,
    attackTimer: 0.4,
    specialTimer: tpl.tier === 'boss' ? 3.5 : 6.0,
    hitFlash: 0,
    slowTimer: 0,
    poisonTimer: 0,
    poisonDps: 0,
    stunTimer: 0,
    bodyColor: tpl.bodyColor,
    accentColor: tpl.accentColor,
    shape: tpl.shape,
    ranged: Boolean(tpl.ranged),
    eliteModifier,
    bossPhase: 1,
  };
}

export function resolveObstacleCollisions(
  x: number,
  y: number,
  radius: number,
  obstacles: WorldObstacle[],
  worldWidth: number,
  worldHeight: number,
): Vec2 {
  let rx = Math.max(radius, Math.min(worldWidth - radius, x));
  let ry = Math.max(radius, Math.min(worldHeight - radius, y));

  for (let pass = 0; pass < 2; pass += 1) {
    for (const obs of obstacles) {
      if (!obs.blocksMovement) continue;
      const dx = rx - obs.x;
      const dy = ry - obs.y;
      const minDist = radius + obs.radius;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = minDist - dist;
          rx += (dx / dist) * push;
          ry += (dy / dist) * push;
        } else {
          rx += minDist;
        }
      }
    }
    rx = Math.max(radius, Math.min(worldWidth - radius, rx));
    ry = Math.max(radius, Math.min(worldHeight - radius, ry));
  }

  return { x: rx, y: ry };
}

function findSpawnPosition(
  camp: SpawnCamp,
  radius: number,
  obstacles: WorldObstacle[],
  rng: () => number,
): Vec2 {
  if (camp.bossCamp) {
    return resolveObstacleCollisions(
      camp.x,
      camp.y,
      radius,
      obstacles,
      WORLD_WIDTH,
      WORLD_HEIGHT,
    );
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const angle = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * camp.radius;
    const tx = camp.x + Math.cos(angle) * dist;
    const ty = camp.y + Math.sin(angle) * dist;
    if (getZoneAt(tx, ty) === 'sanctuary') continue;
    return resolveObstacleCollisions(tx, ty, radius, obstacles, WORLD_WIDTH, WORLD_HEIGHT);
  }

  return resolveObstacleCollisions(camp.x, camp.y, radius, obstacles, WORLD_WIDTH, WORLD_HEIGHT);
}

export function populateInitialEnemies(
  camps: SpawnCamp[],
  obstacles: WorldObstacle[],
  rng: () => number = createSeededRng(998123),
): EnemyEntity[] {
  const enemies: EnemyEntity[] = [];
  for (const camp of camps) {
    for (let i = 0; i < camp.maxCount; i += 1) {
      const tplId = camp.templateIds[i % camp.templateIds.length];
      const tpl = ENEMY_TEMPLATES[tplId] ?? ENEMY_TEMPLATES.goblin;
      const pos = findSpawnPosition(camp, tpl.radius, obstacles, rng);
      enemies.push(spawnEnemyFromTemplate(tplId, pos.x, pos.y, undefined, rng));
    }
  }
  return enemies;
}

function preventSanctuaryEntry(pos: Vec2, fallbackX: number, fallbackY: number): Vec2 {
  if (pos.x < 1510 && pos.y < 1510) {
    return { x: Math.max(fallbackX, pos.x >= 1490 ? 1515 : fallbackX), y: Math.max(fallbackY, pos.y >= 1490 ? 1515 : fallbackY) };
  }
  return pos;
}

export function clampToRiftArena(x: number, y: number, radius: number): Vec2 {
  const dx = x - RIFT_ARENA.centerX;
  const dy = y - RIFT_ARENA.centerY;
  const maxDist = Math.max(20, RIFT_ARENA.radius - radius);
  const dist = Math.hypot(dx, dy);
  if (dist <= maxDist) {
    return { x, y };
  }
  const scale = maxDist / Math.max(0.0001, dist);
  return {
    x: RIFT_ARENA.centerX + dx * scale,
    y: RIFT_ARENA.centerY + dy * scale,
  };
}

export function spawnScaledRiftEnemy(
  templateId: string,
  tier: number,
  x: number,
  y: number,
  isGuardian = false,
  rng: () => number = Math.random,
): EnemyEntity {
  const safeTier = Math.max(1, Math.floor(tier));
  const pos = clampToRiftArena(x, y, isGuardian ? 46 : 24);
  const enemy = spawnEnemyFromTemplate(templateId, pos.x, pos.y, undefined, rng);
  const level = Math.min(30, 5 + safeTier * 2);

  enemy.level = level;
  enemy.aggroRange = Math.max(enemy.aggroRange, 950);

  if (isGuardian) {
    enemy.tier = 'boss';
    enemy.eliteModifier = undefined;
    enemy.name = `第${safeTier}层 秘境守护者·${enemy.name}`;
    enemy.maxHp = Math.round(980 + safeTier * 620);
    enemy.hp = enemy.maxHp;
    enemy.atk = Math.round(34 + safeTier * 14);
    enemy.def = Math.round(14 + safeTier * 5);
    enemy.specialTimer = 2.8;
  } else {
    const isElite = enemy.tier === 'elite';
    let maxHp = Math.round((135 + safeTier * 78) * (isElite ? 2.15 : 1));
    let atk = Math.round((16 + safeTier * 8) * (isElite ? 1.35 : 1));
    let def = Math.round(6 + safeTier * 3.2);

    if (enemy.eliteModifier === 'fortified') {
      maxHp = Math.round(maxHp * 1.35);
      def = Math.round(def * 1.4);
    } else if (enemy.eliteModifier === 'frenzied') {
      atk = Math.round(atk * 1.2);
    }

    enemy.maxHp = maxHp;
    enemy.hp = maxHp;
    enemy.atk = atk;
    enemy.def = def;
  }

  return enemy;
}

export function updateWorldCampsAndEnemies(
  state: WorldState,
  dt: number,
  onEnemyDamagePlayer: (enemy: EnemyEntity, dmg: number) => void,
  onEnemyShoot: (enemy: EnemyEntity) => void,
): void {
  const inRift = state.rift.active;

  // 1. Update open-world camp respawns (skipped while inside a Rift)
  if (!inRift) {
    for (const camp of state.camps) {
      let aliveInCamp = 0;
      const matchRange = camp.radius + 55;
      for (const enemy of state.enemies) {
        if (
          enemy.hp > 0 &&
          camp.templateIds.includes(enemy.templateId) &&
          Math.hypot(enemy.spawnX - camp.x, enemy.spawnY - camp.y) <= matchRange
        ) {
          aliveInCamp += 1;
        }
      }

      if (aliveInCamp < camp.maxCount) {
        camp.respawnTimer -= dt;
        if (camp.respawnTimer <= 0) {
          const tplId =
            camp.templateIds[Math.floor(Math.random() * camp.templateIds.length)];
          const tpl = ENEMY_TEMPLATES[tplId] ?? ENEMY_TEMPLATES.goblin;
          const pos = findSpawnPosition(camp, tpl.radius, state.obstacles, Math.random);
          state.enemies.push(spawnEnemyFromTemplate(tplId, pos.x, pos.y));
          camp.respawnTimer = camp.respawnDelay;
        }
      } else {
        camp.respawnTimer = camp.respawnDelay;
      }
    }
  }

  const playerInSafeZone = !inRift && ZONES[state.currentZone].safeZone;

  // 2. Update individual enemy AI, status effects, and boss multi-phase behavior
  for (const enemy of state.enemies) {
    if (enemy.hp <= 0) continue;

    if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    if (enemy.attackTimer > 0) enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);
    if (enemy.specialTimer > 0) enemy.specialTimer = Math.max(0, enemy.specialTimer - dt);
    if (enemy.slowTimer > 0) enemy.slowTimer = Math.max(0, enemy.slowTimer - dt);

    // Poison damage over time
    if (enemy.poisonTimer > 0) {
      enemy.poisonTimer = Math.max(0, enemy.poisonTimer - dt);
      const dotDmg = enemy.poisonDps * dt;
      enemy.hp = Math.max(0, enemy.hp - dotDmg);
      if (enemy.hp <= 0) {
        continue;
      }
    }

    // Stun check
    if (enemy.stunTimer > 0) {
      enemy.stunTimer = Math.max(0, enemy.stunTimer - dt);
      enemy.vx = 0;
      enemy.vy = 0;
      continue;
    }

    // Boss phase transitions & telegraph AoE slam
    if (enemy.tier === 'boss') {
      const hpRatio = enemy.hp / enemy.maxHp;
      const desiredPhase = hpRatio <= 0.35 ? 3 : hpRatio <= 0.65 ? 2 : 1;
      if (desiredPhase > enemy.bossPhase) {
        enemy.bossPhase = desiredPhase;
        state.soundQueue.push('boss_roar');
        state.screenShake = Math.max(state.screenShake, 0.28);
        state.floatingTexts.push({
          id: nextFxId('ft'),
          x: enemy.x,
          y: enemy.y - enemy.radius - 16,
          vy: -42,
          text: desiredPhase === 3 ? '绝境狂暴!' : '烈焰觉醒!',
          color: '#ff6622',
          scale: 1.35,
          life: 1.4,
          maxLife: 1.4,
        });
        for (let i = 0; i < 18; i += 1) {
          const a = (i / 18) * Math.PI * 2;
          const spd = 90 + (i % 4) * 35;
          state.particles.push({
            x: enemy.x,
            y: enemy.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            size: 5,
            color: enemy.accentColor,
            alpha: 1,
            life: 0.65,
            maxLife: 0.65,
          });
        }
      }

      // Tick active telegraph slam
      if (enemy.telegraph) {
        enemy.telegraph.timer -= dt;
        enemy.vx = 0;
        enemy.vy = 0;
        if (enemy.telegraph.timer <= 0) {
          const tg = enemy.telegraph;
          enemy.telegraph = undefined;

          state.effects.push({
            id: nextFxId('efx'),
            kind: 'boss_slam',
            x: tg.x,
            y: tg.y,
            radius: tg.radius,
            color: enemy.accentColor,
            timer: 0.55,
            maxTimer: 0.55,
            fromPlayer: false,
          });
          state.decals.push({
            id: nextFxId('decal'),
            kind: 'scorch',
            x: tg.x,
            y: tg.y,
            radius: tg.radius * 0.78,
            angle: Math.random() * Math.PI * 2,
            life: 9.0,
            maxLife: 9.0,
          });
          if (state.decals.length > 42) {
            state.decals.shift();
          }
          state.screenShake = Math.max(state.screenShake, 8);
          state.soundQueue.push('boss_roar');

          for (let i = 0; i < 24; i += 1) {
            const a = (i / 24) * Math.PI * 2;
            const spd = 110 + (i % 5) * 40;
            state.particles.push({
              x: tg.x,
              y: tg.y,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              size: 6,
              color: i % 2 === 0 ? '#ff6224' : '#ffd257',
              alpha: 1,
              life: 0.55,
              maxLife: 0.55,
            });
          }

          if (!playerInSafeZone) {
            const distToSlam = Math.hypot(state.player.x - tg.x, state.player.y - tg.y);
            if (distToSlam <= tg.radius + state.player.radius) {
              const slamMult = 1.7 + (enemy.bossPhase - 1) * 0.25;
              onEnemyDamagePlayer(enemy, Math.round(enemy.atk * slamMult));
            }
          }
        }
        continue;
      }
    }

    // Choose target: nearest alive summon within aggroRange, otherwise player
    let targetX = state.player.x;
    let targetY = state.player.y;
    let targetRadius = state.player.radius;
    let targetSummonIndex = -1;
    let targetDist = playerInSafeZone
      ? Number.POSITIVE_INFINITY
      : Math.hypot(state.player.x - enemy.x, state.player.y - enemy.y);

    for (let i = 0; i < state.summons.length; i += 1) {
      const s = state.summons[i];
      if (s.hp <= 0) continue;
      const d = Math.hypot(s.x - enemy.x, s.y - enemy.y);
      if (d < targetDist && d <= enemy.aggroRange * 1.15) {
        targetDist = d;
        targetX = s.x;
        targetY = s.y;
        targetRadius = s.radius;
        targetSummonIndex = i;
      }
    }

    const distFromSpawn = Math.hypot(enemy.x - enemy.spawnX, enemy.y - enemy.spawnY);
    const leashDist = inRift
      ? RIFT_ARENA.radius * 3
      : Math.max(enemy.aggroRange * 1.9, 640);

    // Trigger boss telegraph slam when player is engaged
    if (
      enemy.tier === 'boss' &&
      targetSummonIndex === -1 &&
      !playerInSafeZone &&
      targetDist <= enemy.aggroRange * 1.1 &&
      enemy.specialTimer <= 0
    ) {
      const maxT = Math.max(1.1, 1.6 - (enemy.bossPhase - 1) * 0.18);
      enemy.telegraph = {
        x: state.player.x,
        y: state.player.y,
        radius: 108 + (enemy.bossPhase - 1) * 22,
        timer: maxT,
        maxTimer: maxT,
      };
      enemy.specialTimer = Math.max(4.4, 7.2 - (enemy.bossPhase - 1) * 1.2);
      state.soundQueue.push('boss_roar');
      continue;
    }

    const engaged = targetDist <= enemy.aggroRange && distFromSpawn <= leashDist;

    if (engaged) {
      const dx = targetX - enemy.x;
      const dy = targetY - enemy.y;
      enemy.facing = Math.atan2(dy, dx);

      const phaseSpeedMult =
        enemy.tier === 'boss' ? 1 + (enemy.bossPhase - 1) * 0.12 : 1;
      const slowMult = enemy.slowTimer > 0 ? 0.55 : 1;
      const speed = enemy.moveSpeed * phaseSpeedMult * slowMult;

      const stopDist = enemy.ranged
        ? enemy.attackRange * 0.82
        : enemy.attackRange * 0.88 + targetRadius * 0.5;

      if (targetDist > stopDist) {
        const nx = dx / Math.max(0.001, targetDist);
        const ny = dy / Math.max(0.001, targetDist);
        enemy.vx = nx * speed;
        enemy.vy = ny * speed;
        if (inRift) {
          const clamped = clampToRiftArena(
            enemy.x + enemy.vx * dt,
            enemy.y + enemy.vy * dt,
            enemy.radius,
          );
          enemy.x = clamped.x;
          enemy.y = clamped.y;
        } else {
          const resolved = resolveObstacleCollisions(
            enemy.x + enemy.vx * dt,
            enemy.y + enemy.vy * dt,
            enemy.radius,
            state.obstacles,
            state.worldWidth,
            state.worldHeight,
          );
          const safePos = preventSanctuaryEntry(resolved, enemy.x, enemy.y);
          enemy.x = safePos.x;
          enemy.y = safePos.y;
        }
      } else {
        enemy.vx = 0;
        enemy.vy = 0;
      }

      // Boss Phase 2+ mid-range fan barrage of blazing fireballs
      if (
        enemy.tier === 'boss' &&
        enemy.bossPhase >= 2 &&
        targetSummonIndex === -1 &&
        !playerInSafeZone &&
        enemy.attackTimer <= 0 &&
        targetDist > enemy.attackRange + targetRadius + 6 &&
        targetDist <= enemy.aggroRange
      ) {
        const cdScale = 1 + (enemy.bossPhase - 1) * 0.12;
        enemy.attackTimer = Math.max(1.25, (enemy.attackCooldown * 1.2) / cdScale);
        onEnemyShoot(enemy);
      } else if (targetDist <= enemy.attackRange + targetRadius + 6 && enemy.attackTimer <= 0) {
        const cdScale =
          enemy.tier === 'boss' ? 1 + (enemy.bossPhase - 1) * 0.12 : 1;
        enemy.attackTimer = enemy.attackCooldown / cdScale;

        if (targetSummonIndex >= 0) {
          const summon = state.summons[targetSummonIndex];
          if (summon) {
            const dmg = Math.max(1, Math.round(enemy.atk * 0.85));
            summon.hp = Math.max(0, summon.hp - dmg);
            state.particles.push({
              x: summon.x,
              y: summon.y,
              vx: (Math.random() - 0.5) * 90,
              vy: (Math.random() - 0.5) * 90,
              size: 4,
              color: '#ff6e6e',
              alpha: 1,
              life: 0.35,
              maxLife: 0.35,
            });
          }
        } else if (enemy.ranged) {
          onEnemyShoot(enemy);
        } else {
          const hpBefore = state.player.hp;
          onEnemyDamagePlayer(enemy, enemy.atk);
          // Boss Phase 2+ occasionally unleashes a 3-way fireball fan even up close
          if (enemy.tier === 'boss' && enemy.bossPhase >= 2 && enemy.specialTimer < 2.4) {
            onEnemyShoot(enemy);
          }
          const actualDealt = Math.max(0, hpBefore - state.player.hp);
          const vampBase = actualDealt > 0 ? actualDealt : enemy.atk;
          if (enemy.eliteModifier === 'vampiric' && enemy.hp < enemy.maxHp) {
            const heal = Math.max(4, Math.round(vampBase * 0.25));
            enemy.hp = Math.min(enemy.maxHp, enemy.hp + heal);
            state.floatingTexts.push({
              id: nextFxId('ft'),
              x: enemy.x,
              y: enemy.y - enemy.radius - 10,
              vy: -38,
              text: `+${heal}`,
              color: '#5cff88',
              scale: 0.95,
              life: 0.8,
              maxLife: 0.8,
            });
            for (let p = 0; p < 6; p += 1) {
              const a = (p / 6) * Math.PI * 2;
              state.particles.push({
                x: enemy.x,
                y: enemy.y,
                vx: Math.cos(a) * 55,
                vy: Math.sin(a) * 55,
                size: 4,
                color: '#5cff88',
                alpha: 1,
                life: 0.4,
                maxLife: 0.4,
              });
            }
          }
        }
      }
    } else if (distFromSpawn > 18) {
      // Return to spawn camp & slowly recover HP
      const dx = enemy.spawnX - enemy.x;
      const dy = enemy.spawnY - enemy.y;
      const d = Math.max(0.001, distFromSpawn);
      const returnSpeed = enemy.moveSpeed * 0.85;
      enemy.facing = Math.atan2(dy, dx);
      enemy.vx = (dx / d) * returnSpeed;
      enemy.vy = (dy / d) * returnSpeed;
      const resolved = resolveObstacleCollisions(
        enemy.x + enemy.vx * dt,
        enemy.y + enemy.vy * dt,
        enemy.radius,
        state.obstacles,
        state.worldWidth,
        state.worldHeight,
      );
      enemy.x = resolved.x;
      enemy.y = resolved.y;

      if (distFromSpawn > 120 && enemy.hp < enemy.maxHp) {
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.maxHp * 0.08 * dt);
      }
    } else {
      enemy.vx = 0;
      enemy.vy = 0;
    }
  }

  // 3. Tick shrines & treasure chests respawn timers (open world only)
  if (!inRift) {
    for (const inter of state.interactables) {
      if (!inter.opened) continue;
      inter.respawnTimer -= dt;
      if (inter.respawnTimer <= 0) {
        inter.opened = false;
        inter.respawnTimer = 0;
        const sparkleColor = inter.kind === 'chest' ? '#ffd966' : '#63e6ff';
        for (let i = 0; i < 12; i += 1) {
          const a = (i / 12) * Math.PI * 2;
          state.particles.push({
            x: inter.x,
            y: inter.y,
            vx: Math.cos(a) * 75,
            vy: Math.sin(a) * 75,
            size: 4,
            color: sparkleColor,
            alpha: 1,
            life: 0.55,
            maxLife: 0.55,
          });
        }
      }
    }
  }
}
