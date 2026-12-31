import * as THREE from 'three';
import { ELITE_MODIFIER_META, LIFE_MATERIALS, SHRINE_META } from '../shared/config.ts';
import type {
  EnemyEntity,
  HeroClassId,
  NpcEntity,
  PlayerState,
  SummonEntity,
  SummonKind,
  WorldInteractable,
} from '../shared/types.ts';
import {
  mountGltfIntoGroup,
  type GltfAssetKey,
  type GltfInstanceOptions,
  type GltfModelInstance,
} from './gltfAssets.ts';
import { loadPolyHavenPbrSet, type PhotoPbrSet } from './textures3d.ts';
import {
  WORLD_SCALE,
  facingToYaw,
  type AnimatedRig,
  type EnemyRigController,
  type HeroRigController,
  type InteractableRigController,
  type NpcRigController,
} from './types3d.ts';

export interface SharedRigHelpers {
  createRuneAuraRing: (
    radius: number,
    color: THREE.ColorRepresentation,
    isBoss?: boolean,
    subtle?: boolean,
  ) => { group: THREE.Group; materials: THREE.MeshBasicMaterial[] };
  buildHeroEnergyWings: (classId: HeroClassId) => {
    root: THREE.Group;
    leftWing: THREE.Group;
    rightWing: THREE.Group;
    tier2GroupL: THREE.Group;
    tier2GroupR: THREE.Group;
    tier3GroupL: THREE.Group;
    tier3GroupR: THREE.Group;
    seraphHalo: THREE.Object3D;
    outerMat: THREE.MeshStandardMaterial;
    innerMat: THREE.MeshStandardMaterial;
  };
  buildDivineHalo: () => { group: THREE.Group; mat: THREE.MeshStandardMaterial };
}

const _tmpColor = new THREE.Color();
// Tasteful dark-fantasy crimson-amber hit rim (NEVER washes out the entire 3D model to pure white!)
const _hitFlashColor = new THREE.Color(0xc83a18);
const _frostColor = new THREE.Color(0x2d8fd8);
const _poisonColor = new THREE.Color(0x2ea846);

let _stoneDetailCache: PhotoPbrSet | null = null;
function getStoneDetailPbr(): PhotoPbrSet {
  if (!_stoneDetailCache) {
    _stoneDetailCache = loadPolyHavenPbrSet('stone_wall', 2, 2);
  }
  return _stoneDetailCache;
}

function applyRealisticStatus(
  rig: AnimatedRig,
  tracker: { dirty: boolean },
  hitFlash: number,
  slowTimer: number,
  poisonTimer: number,
  time: number,
): void {
  const hasHit = hitFlash > 0.01;
  const hasSlow = slowTimer > 0.01;
  const hasPoison = poisonTimer > 0.01;

  if (!hasHit && !hasSlow && !hasPoison) {
    if (tracker.dirty) {
      for (let i = 0; i < rig.hitMaterials.length; i++) {
        rig.hitMaterials[i].emissive.setHex(rig.baseEmissiveHex[i]);
        rig.hitMaterials[i].emissiveIntensity = rig.baseEmissiveIntensity[i];
      }
      tracker.dirty = false;
    }
    return;
  }

  tracker.dirty = true;
  for (let i = 0; i < rig.hitMaterials.length; i++) {
    const m = rig.hitMaterials[i];
    if (hasHit) {
      m.emissive.copy(_hitFlashColor);
      m.emissiveIntensity = 0.22 + Math.min(1, hitFlash * 3.5) * 0.42;
    } else if (hasSlow) {
      m.emissive.copy(_frostColor);
      m.emissiveIntensity = 0.32 + 0.12 * Math.sin(time * 7);
    } else if (hasPoison) {
      m.emissive.copy(_poisonColor);
      m.emissiveIntensity = 0.30 + 0.12 * Math.sin(time * 8);
    }
  }
}

function registerInstanceMaterials(rig: AnimatedRig, inst: GltfModelInstance): void {
  rig.hitMaterials.length = 0;
  rig.baseEmissiveHex.length = 0;
  rig.baseEmissiveIntensity.length = 0;
  for (let i = 0; i < inst.materials.length; i++) {
    rig.hitMaterials.push(inst.materials[i]);
    rig.baseEmissiveHex.push(inst.baseEmissiveHex[i]);
    rig.baseEmissiveIntensity.push(inst.baseEmissiveIntensity[i]);
  }
}

const _contactShadowGeo = new THREE.CircleGeometry(0.95, 24);
const _contactShadowMat = new THREE.MeshBasicMaterial({
  color: 0x050408,
  transparent: true,
  opacity: 0.52,
  depthWrite: false,
});

function addContactShadow(parent: THREE.Object3D, radius = 0.9): THREE.Mesh {
  const m = new THREE.Mesh(_contactShadowGeo, _contactShadowMat);
  m.rotation.x = -Math.PI * 0.5;
  m.position.y = 0.025;
  m.scale.setScalar(radius);
  m.renderOrder = -1;
  parent.add(m);
  return m;
}

// ============================================================================
// 1. PHOTOREAL AAA PBR HERO RIGS (Warrior / Mage / Summoner)
// ============================================================================
export function createRealisticHeroRig(
  classId: HeroClassId,
  helpers: SharedRigHelpers,
): HeroRigController {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  addContactShadow(root, 1.05);

  const rig: AnimatedRig = {
    root,
    body,
    hitMaterials: [],
    baseEmissiveHex: [],
    baseEmissiveIntensity: [],
    height: 2.55,
  };

  // Iconic MU Online Translucent Energy Wings mounted to hero upper back
  const heroWings = helpers.buildHeroEnergyWings(classId);
  heroWings.root.position.set(0, 1.72, -0.26);
  body.add(heroWings.root);

  // +12 Divine Golden Halo
  const { group: divineHalo } = helpers.buildDivineHalo();
  divineHalo.position.set(0, 1.78, -0.32);
  divineHalo.visible = false;
  body.add(divineHalo);
  rig.divineHalo = divineHalo;

  // Whirlwind Spinning Blade Slash Ring (Warrior skill 4)
  const whirlwindDisc = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 2.35, 32),
    new THREE.MeshBasicMaterial({
      color: 0xff8a30,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  whirlwindDisc.rotation.x = -Math.PI * 0.5;
  whirlwindDisc.position.y = 1.1;
  whirlwindDisc.visible = false;
  body.add(whirlwindDisc);

  // Shrine Buff Aura Ring
  const { group: auraRing, materials: auraMats } = helpers.createRuneAuraRing(1.22, 0xffd268, false);
  auraRing.visible = false;
  root.add(auraRing);
  rig.auraRing = auraRing;

  // Subtle underfoot weapon enhancement ring
  const enhanceGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffe49a,
    transparent: true,
    opacity: 0.36,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const enhanceGlowRing = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.84, 24), enhanceGlowMat);
  enhanceGlowRing.rotation.x = -Math.PI * 0.5;
  enhanceGlowRing.position.y = 0.08;
  enhanceGlowRing.visible = false;
  root.add(enhanceGlowRing);

  const glbKey: GltfAssetKey =
    classId === 'warrior'
      ? 'hero_warrior'
      : classId === 'mage'
        ? 'hero_mage'
        : 'hero_summoner';

  const glbOpts: GltfInstanceOptions =
    classId === 'warrior'
      ? {
          targetHeight: 2.60,
          preferredIdleClip: 'great_sword_idle',
          envMapIntensity: 1.32,
          rightHandWeapon: {
            key: 'item_weapon_sword',
            scale: 0.48,
            pos: [0.02, 0.08, 0.02],
            rot: [Math.PI * 0.5, 0, Math.PI * 0.12],
          },
        }
      : classId === 'mage'
        ? {
            targetHeight: 2.46,
            preferredIdleClip: 'magic_idle',
            preferredCastClip: 'fireball',
            envMapIntensity: 1.24,
            rightHandWeapon: {
              key: 'item_weapon_staff',
              scale: 0.52,
              pos: [0.02, 0.06, 0.02],
              rot: [Math.PI * 0.5, 0, 0],
            },
          }
        : {
            targetHeight: 2.48,
            preferredIdleClip: 'magic_idle',
            preferredCastClip: 'summon_spell',
            envMapIntensity: 1.22,
            rightHandWeapon: {
              key: 'item_weapon_staff',
              scale: 0.50,
              pos: [0.02, 0.06, 0.02],
              rot: [Math.PI * 0.5, 0, 0],
            },
          };

  let gltfInst: GltfModelInstance | null = null;
  mountGltfIntoGroup(glbKey, body, glbOpts, (inst) => {
    gltfInst = inst;
    registerInstanceMaterials(rig, inst);
  });

  const statusTracker = { dirty: false };

  return {
    rig,
    classId,
    update(player: PlayerState, time: number, dt: number): void {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.1);
      root.position.set(player.x * WORLD_SCALE, 0, player.y * WORLD_SCALE);
      root.rotation.y = facingToYaw(player.facing);

      const speed = Math.hypot(player.vx, player.vy);
      const moveFactor = Math.min(1, speed / 150);

      if (gltfInst) {
        if (player.whirlwindTimer > 0) {
          gltfInst.animator.setState('spin', 1.45);
          body.rotation.y = (time * 13.5) % (Math.PI * 2);
        } else if (player.attackAnim > 0) {
          gltfInst.animator.setState(classId === 'warrior' ? 'attack' : 'cast', 1.45);
          body.rotation.y = 0;
        } else if (moveFactor > 0.35) {
          gltfInst.animator.setState('run', 0.95 + moveFactor * 0.35);
          body.rotation.y = 0;
        } else if (moveFactor > 0.06) {
          gltfInst.animator.setState('walk', 1.0);
          body.rotation.y = 0;
        } else {
          gltfInst.animator.setState('idle', 1.0);
          body.rotation.y = 0;
        }
        gltfInst.animator.update(safeDt);
      }

      if (player.whirlwindTimer > 0) {
        whirlwindDisc.visible = true;
        whirlwindDisc.rotation.z = time * 11;
      } else {
        whirlwindDisc.visible = false;
      }

      // Weapon Enhancement Tier Visuals (+1..+12)
      const enhanceLv = player.equipment.weapon?.enhanceLevel ?? 0;
      const tier = enhanceLv >= 12 ? 4 : enhanceLv >= 9 ? 3 : enhanceLv >= 5 ? 2 : enhanceLv >= 1 ? 1 : 0;
      if (tier > 0) {
        enhanceGlowRing.visible = true;
        enhanceGlowRing.rotation.z = time * (1.2 + tier * 0.35);
        enhanceGlowMat.color.setHex(
          tier === 4 ? 0xffe478 : tier === 3 ? 0xff7a2e : tier === 2 ? 0xc068ff : 0x5cc4ff,
        );
        enhanceGlowMat.opacity = 0.22 + tier * 0.07 + Math.sin(time * 5.2) * 0.05;
        divineHalo.visible = tier >= 4;
        if (divineHalo.visible) {
          divineHalo.rotation.z = time * 1.15;
        }
      } else {
        enhanceGlowRing.visible = false;
        divineHalo.visible = false;
      }

      // MU Online Energy Wings (Progression Unlock)
      let hasEpicOrLegendary = false;
      for (const eq of Object.values(player.equipment)) {
        if (eq && (eq.rarity === 'epic' || eq.rarity === 'legendary')) {
          hasEpicOrLegendary = true;
          break;
        }
      }
      const autoWingTier =
        player.level >= 15 || enhanceLv >= 5
          ? 2
          : player.level >= 8 || hasEpicOrLegendary
            ? 1
            : 0;
      const wingTier = Math.max(player.wingTier ?? 0, autoWingTier);

      if (wingTier === 0) {
        heroWings.root.visible = false;
      } else {
        heroWings.root.visible = true;
        const isGrand = wingTier >= 2;
        const isSeraph = wingTier >= 3;
        heroWings.tier2GroupL.visible = isGrand;
        heroWings.tier2GroupR.visible = isGrand;
        heroWings.tier3GroupL.visible = isSeraph;
        heroWings.tier3GroupR.visible = isSeraph;
        heroWings.seraphHalo.visible = isSeraph;
        if (isSeraph) {
          heroWings.seraphHalo.rotation.z = time * 1.4;
        }
        heroWings.root.scale.setScalar(isSeraph ? 1.18 : isGrand ? 1.06 : 0.88);

        const attackSpread =
          player.attackAnim > 0
            ? Math.sin((1 - Math.min(1, player.attackAnim / 0.34)) * Math.PI) * 0.30
            : 0;
        const beat = Math.sin(time * 2.8) * 0.12;
        heroWings.leftWing.rotation.y = -0.34 - beat - attackSpread;
        heroWings.leftWing.rotation.z = 0.08 + beat * 0.28;
        heroWings.rightWing.rotation.y = 0.34 + beat + attackSpread;
        heroWings.rightWing.rotation.z = -0.08 - beat * 0.28;

        const shimmer = 0.88 + 0.12 * Math.sin(time * 4.0);
        heroWings.outerMat.emissiveIntensity = (isGrand ? 0.92 : 0.72) * shimmer;
        heroWings.innerMat.emissiveIntensity = (isGrand ? 1.24 : 0.98) * shimmer;
      }

      if (player.activeBuffs.length > 0) {
        auraRing.visible = true;
        auraRing.rotation.y = time * 1.5;
        const buffCol = _tmpColor.set(player.activeBuffs[0].color);
        for (const m of auraMats) m.color.copy(buffCol);
        const s = 1 + 0.06 * Math.sin(time * 5.2);
        auraRing.scale.set(s, 1, s);
      } else {
        auraRing.visible = false;
      }

      applyRealisticStatus(rig, statusTracker, player.hitFlash, 0, 0, time);
    },
  };
}

// ============================================================================
// 2. PHOTOREAL AAA PBR ENEMY & BOSS RIGS (All 10 Archetypes)
// ============================================================================
interface MonsterGlbSpec {
  key: GltfAssetKey;
  height: number;
  yawOffset?: number;
  preferredIdleClip?: string;
  preferredCastClip?: string;
  albedoScale?: number;
  tintColor?: THREE.ColorRepresentation;
  tintStrength?: number;
  emissiveColor?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  overrideBumpMap?: THREE.Texture;
  roughnessFloor?: number;
  rightHandWeapon?: GltfInstanceOptions['rightHandWeapon'];
  shadowRadius: number;
}

function getMonsterGlbSpec(enemy: EnemyEntity): MonsterGlbSpec {
  const tierScale = enemy.tier === 'boss' ? 1.10 : enemy.tier === 'elite' ? 1.16 : 1.0;

  switch (enemy.shape) {
    case 'abysslord':
      // Massive Photoreal Winged Horned Gothic Demon (`graven-belfry`) wielding forged Hellfire Greatsword!
      return {
        key: 'monster_abysslord',
        height: 5.25 * tierScale,
        preferredIdleClip: 'great_sword_idle',
        preferredCastClip: 'fireball',
        albedoScale: 0.72,
        tintColor: 0x4a1410,
        tintStrength: 0.42,
        emissiveColor: 0x7c1806,
        emissiveIntensity: 0.24,
        rightHandWeapon: {
          key: 'item_weapon_sword',
          scale: 0.68,
          pos: [0.02, 0.08, 0.02],
          rot: [Math.PI * 0.5, 0, Math.PI * 0.12],
        },
        shadowRadius: 2.45,
      };
    case 'bonelord':
      // Photoreal Armored Skeletal Lich Queen (`armored-lich-vespera`) wielding scaled Necrotic Staff!
      return {
        key: 'monster_bonelord',
        height: 4.55 * tierScale,
        preferredIdleClip: 'magic_idle',
        preferredCastClip: 'summon_spell',
        emissiveColor: 0x1e3a8a,
        emissiveIntensity: 0.22,
        rightHandWeapon: {
          key: 'item_weapon_staff',
          scale: 0.24,
          pos: [0.01, 0.04, 0.01],
          rot: [0.18, 0, Math.PI * 0.08],
        },
        shadowRadius: 1.95,
      };
    case 'treant':
      // Photoreal Ancient Pine Treant (`alderbark-ancient`)
      return {
        key: 'monster_treant',
        height: 4.65 * tierScale,
        preferredIdleClip: 'breathing_idle',
        shadowRadius: 1.95,
      };
    case 'knight':
      // Photoreal Grimdark Dread Knight (`hakan-cetin`) armed with Blackened Greatsword!
      return {
        key: 'monster_knight',
        height: 2.86 * tierScale,
        preferredIdleClip: 'great_sword_idle',
        albedoScale: 0.64,
        tintColor: 0x3b1f24,
        tintStrength: 0.36,
        emissiveColor: 0x4a1414,
        emissiveIntensity: 0.14,
        rightHandWeapon: {
          key: 'item_weapon_sword',
          scale: 0.36,
          pos: [0.01, 0.05, 0.01],
          rot: [Math.PI * 0.5, 0, Math.PI * 0.1],
        },
        shadowRadius: 1.20,
      };
    case 'necromancer':
      // Photoreal Blood Alchemy Occultist (`farhad-shirazi`) wielding Eldritch Staff!
      return {
        key: 'monster_necromancer',
        height: 2.52 * tierScale,
        preferredIdleClip: 'magic_idle',
        preferredCastClip: 'summon_spell',
        albedoScale: 0.72,
        tintColor: 0x392152,
        tintStrength: 0.32,
        emissiveColor: 0x3c1670,
        emissiveIntensity: 0.16,
        rightHandWeapon: {
          key: 'item_weapon_staff',
          scale: 0.28,
          pos: [0.01, 0.05, 0.01],
          rot: [0.16, 0, Math.PI * 0.08],
        },
        shadowRadius: 1.0,
      };
    case 'skeleton':
      // Photoreal Aged-Bone Ossuary Warrior (`bone-golem-ossian`) armed with Forged Broadsword!
      return {
        key: 'monster_skeleton',
        height: 2.46 * tierScale,
        preferredIdleClip: 'great_sword_idle',
        rightHandWeapon: {
          key: 'item_weapon_sword',
          scale: 0.34,
          pos: [0.01, 0.05, 0.01],
          rot: [Math.PI * 0.5, 0, Math.PI * 0.12],
        },
        shadowRadius: 0.96,
      };
    case 'wolf':
      // Photoreal Horned Minotaur Beast (`borak-stonehoof`) armed with Heavy Battle Cleaver!
      return {
        key: 'monster_wolf',
        height: 2.42 * tierScale,
        preferredIdleClip: 'great_sword_idle',
        albedoScale: 0.84,
        rightHandWeapon: {
          key: 'item_weapon_sword',
          scale: 0.34,
          pos: [0.01, 0.05, 0.01],
          rot: [Math.PI * 0.5, 0, Math.PI * 0.14],
        },
        shadowRadius: 1.15,
      };
    case 'goblin':
      // Photoreal Gritty Goblin Raider (`vexx-oilgrease`) wielding Goblin Cleaver!
      return {
        key: 'monster_goblin',
        height: 1.92 * tierScale,
        preferredIdleClip: 'great_sword_idle',
        rightHandWeapon: {
          key: 'item_weapon_sword',
          scale: 0.26,
          pos: [0.01, 0.04, 0.01],
          rot: [Math.PI * 0.5, 0, Math.PI * 0.12],
        },
        shadowRadius: 0.85,
      };
    case 'imp':
      // Photoreal Volcanic Lava-Hide Fiend (`salamander-knight-ignis`) wielding Flame Staff!
      return {
        key: 'monster_imp',
        height: 2.28 * tierScale,
        preferredIdleClip: 'magic_idle',
        preferredCastClip: 'fireball',
        emissiveColor: 0x5c1804,
        emissiveIntensity: 0.22,
        rightHandWeapon: {
          key: 'item_weapon_staff',
          scale: 0.26,
          pos: [0.01, 0.05, 0.01],
          rot: [0.16, 0, Math.PI * 0.1],
        },
        shadowRadius: 0.95,
      };
    case 'golem':
      // Photoreal Raw-Basalt Molten Magma Colossus (`crystal-titan-topaz`)
      return {
        key: 'monster_golem',
        height: 3.45 * tierScale,
        preferredIdleClip: 'breathing_idle',
        emissiveColor: 0x8a2c08,
        emissiveIntensity: 0.26,
        shadowRadius: 1.65,
      };
  }
}

export function createRealisticEnemyRig(
  enemy: EnemyEntity,
  helpers: SharedRigHelpers,
): EnemyRigController {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const spec = getMonsterGlbSpec(enemy);
  addContactShadow(root, spec.shadowRadius);

  const rig: AnimatedRig = {
    root,
    body,
    hitMaterials: [],
    baseEmissiveHex: [],
    baseEmissiveIntensity: [],
    height: spec.height,
  };

  if (enemy.tier === 'elite') {
    const modColor = enemy.eliteModifier ? ELITE_MODIFIER_META[enemy.eliteModifier].color : enemy.accentColor;
    const ringRadius = Math.max(1.15, enemy.radius * WORLD_SCALE * 1.15);
    const { group: eliteRing } = helpers.createRuneAuraRing(ringRadius, modColor, false);
    root.add(eliteRing);
    rig.eliteRing = eliteRing;
  } else if (enemy.tier === 'boss') {
    const ringRadius = Math.max(2.15, enemy.radius * WORLD_SCALE * 1.18);
    const bossRingColor = enemy.shape === 'abysslord' ? '#d94816' : enemy.accentColor;
    const { group: eliteRing } = helpers.createRuneAuraRing(ringRadius, bossRingColor, true, true);
    root.add(eliteRing);
    rig.eliteRing = eliteRing;
  }

  let gltfInst: GltfModelInstance | null = null;
  mountGltfIntoGroup(
    spec.key,
    body,
    {
      targetHeight: spec.height,
      yawOffset: spec.yawOffset,
      preferredIdleClip: spec.preferredIdleClip,
      preferredCastClip: spec.preferredCastClip,
      albedoScale: spec.albedoScale,
      tintColor: spec.tintColor,
      tintStrength: spec.tintStrength,
      emissiveColor: spec.emissiveColor,
      emissiveIntensity: spec.emissiveIntensity,
      overrideBumpMap: spec.overrideBumpMap,
      roughnessFloor: spec.roughnessFloor,
      rightHandWeapon: spec.rightHandWeapon,
      envMapIntensity: enemy.tier === 'boss' ? 1.25 : 1.12,
    },
    (inst) => {
      gltfInst = inst;
      registerInstanceMaterials(rig, inst);
    },
  );

  const statusTracker = { dirty: false };
  const isCaster = enemy.shape === 'necromancer' || enemy.shape === 'imp';

  return {
    rig,
    templateId: enemy.templateId,
    update(e: EnemyEntity, time: number, dt: number): void {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.1);
      const speedScale = e.slowTimer > 0 ? 0.5 : 1.0;

      root.position.set(e.x * WORLD_SCALE, 0, e.y * WORLD_SCALE);
      root.rotation.y = facingToYaw(e.facing);

      const speed = Math.hypot(e.vx, e.vy);
      const moveFactor = e.stunTimer > 0 ? 0 : Math.min(1, speed / Math.max(65, e.moveSpeed * 0.72));
      const sinceAttack = Math.max(0, e.attackCooldown - e.attackTimer);
      const isAttacking = sinceAttack < 0.36 && e.attackTimer > 0;
      const isTelegraphing = Boolean(e.telegraph);
      const isEnragedBoss = e.tier === 'boss' && e.bossPhase >= 2;

      if (gltfInst) {
        if (e.stunTimer > 0) {
          gltfInst.animator.setState('hit', 0.5);
        } else if (isTelegraphing) {
          gltfInst.animator.setState('cast', 1.1);
        } else if (isAttacking) {
          gltfInst.animator.setState(isCaster ? 'cast' : 'attack', 1.35 * speedScale);
        } else if (moveFactor > 0.45) {
          gltfInst.animator.setState('run', (0.95 + moveFactor * 0.3) * speedScale);
        } else if (moveFactor > 0.06) {
          gltfInst.animator.setState('walk', 1.0 * speedScale);
        } else {
          gltfInst.animator.setState('idle', speedScale);
        }
        gltfInst.animator.update(safeDt);
      }

      if (rig.eliteRing) {
        const spinRate = e.tier === 'boss' ? (isEnragedBoss ? 1.85 : 0.95) : 1.25;
        rig.eliteRing.rotation.y = time * spinRate;
        const pulse = 1 + (e.tier === 'boss' ? 0.07 : 0.04) * Math.sin(time * (isEnragedBoss ? 7.2 : 4.0));
        rig.eliteRing.scale.set(pulse, 1, pulse);
      }

      applyRealisticStatus(rig, statusTracker, e.hitFlash, e.slowTimer, e.poisonTimer, time);
    },
  };
}

// ============================================================================
// 3. PHOTOREAL AAA PBR TOWN NPCs & WEATHERED STONE RIFT ALTAR
// ============================================================================
export function createRealisticNpcRig(
  npc: NpcEntity,
  helpers: SharedRigHelpers,
): NpcRigController {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  addContactShadow(root, npc.role === 'rift' ? 1.55 : 1.0);

  const rig: AnimatedRig = {
    root,
    body,
    hitMaterials: [],
    baseEmissiveHex: [],
    baseEmissiveIntensity: [],
    height: npc.role === 'rift' ? 3.5 : 2.48,
  };

  let gltfInst: GltfModelInstance | null = null;
  let portalRing: THREE.Mesh | null = null;
  let portalCore: THREE.Mesh | null = null;
  let questBeacon: THREE.Mesh | null = null;

  if (npc.role === 'rift') {
    const stonePbr = getStoneDetailPbr();
    mountGltfIntoGroup(
      'item_rift_altar',
      body,
      {
        targetHeight: 2.85,
        replaceAlbedoMap: stonePbr.map,
        albedoScale: 0.40,
        tintColor: 0x2b2438,
        tintStrength: 0.42,
        overrideNormalMap: stonePbr.normalMap,
        overrideRoughnessMap: stonePbr.roughnessMap,
        roughnessFloor: 0.86,
        emissiveColor: 0x3b187a,
        emissiveIntensity: 0.025,
        envMapIntensity: 0.92,
      },
      (inst) => {
        gltfInst = inst;
      },
    );

    const vortexMat = new THREE.MeshBasicMaterial({
      color: 0x9b5cff,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    portalRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.075, 12, 32), vortexMat);
    portalRing.position.set(0, 2.38, 0);
    body.add(portalRing);

    portalCore = new THREE.Mesh(
      new THREE.CircleGeometry(0.98, 28),
      new THREE.MeshBasicMaterial({
        color: 0x5c24d8,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    portalCore.position.set(0, 2.38, 0);
    body.add(portalCore);

    const { group: riftRing } = helpers.createRuneAuraRing(2.1, '#a855f7', true, true);
    root.add(riftRing);
    rig.auraRing = riftRing;
  } else {
    const npcSpec: { key: GltfAssetKey; opts: GltfInstanceOptions; faceYaw: number } =
      npc.role === 'blacksmith'
        ? {
            key: 'npc_blacksmith',
            faceYaw: 0.42,
            opts: {
              targetHeight: 2.52,
              preferredIdleClip: 'breathing_idle',
              envMapIntensity: 1.15,
            },
          }
        : npc.role === 'merchant'
          ? {
              key: 'npc_merchant',
              faceYaw: -0.42,
              opts: {
                targetHeight: 2.40,
                preferredIdleClip: 'breathing_idle',
                envMapIntensity: 1.15,
              },
            }
          : npc.role === 'tavern'
            ? {
                key: 'npc_tavern',
                faceYaw: 2.38,
                opts: {
                  targetHeight: 2.42,
                  preferredIdleClip: 'breathing_idle',
                  tintColor: 0xd97a38,
                  tintStrength: 0.22,
                  envMapIntensity: 1.18,
                },
              }
            : {
                key: 'npc_bounty',
                faceYaw: 0.0,
                opts: {
                  targetHeight: 2.48,
                  preferredIdleClip: 'breathing_idle',
                  envMapIntensity: 1.15,
                },
              };

    body.rotation.y = npcSpec.faceYaw;
    mountGltfIntoGroup(npcSpec.key, body, npcSpec.opts, (inst) => {
      gltfInst = inst;
      registerInstanceMaterials(rig, inst);
    });

    if (npc.role === 'bounty') {
      questBeacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22, 0),
        new THREE.MeshStandardMaterial({
          color: 0xffe066,
          emissive: 0xffb824,
          emissiveIntensity: 1.4,
          roughness: 0.2,
          metalness: 0.8,
        }),
      );
      questBeacon.position.set(0, 3.15, 0);
      questBeacon.visible = false;
      root.add(questBeacon);
    }

    const { group: npcRing } = helpers.createRuneAuraRing(1.12, npc.color || '#e6c85c', false);
    root.add(npcRing);
    rig.auraRing = npcRing;
  }

  let prevTime = 0;

  return {
    rig,
    role: npc.role,
    update(entity: NpcEntity, time: number, hasClaimableQuest: boolean): void {
      const dt = Math.min(0.05, Math.max(0.001, time - prevTime || 0.016));
      prevTime = time;

      root.position.set(entity.x * WORLD_SCALE, 0, entity.y * WORLD_SCALE);

      if (gltfInst) {
        gltfInst.animator.setState('idle', 0.88);
        gltfInst.animator.update(dt);
      }
      if (portalRing && portalCore) {
        portalRing.rotation.z = time * 1.4;
        portalCore.rotation.z = -time * 0.9;
        const s = 1 + 0.06 * Math.sin(time * 3.4);
        portalRing.scale.setScalar(s);
      }
      if (questBeacon) {
        questBeacon.visible = hasClaimableQuest;
        if (hasClaimableQuest) {
          questBeacon.position.y = 3.15 + Math.sin(time * 3.6) * 0.14;
          questBeacon.rotation.y = time * 2.2;
        }
      }
      if (rig.auraRing) {
        rig.auraRing.rotation.y = time * (entity.role === 'rift' ? -0.95 : 0.45);
      }
    },
  };
}

// ============================================================================
// 4. PHOTOREAL AAA PBR SUMMONS (Spirit Wolf / Bone Guard / Infernal Colossus)
// ============================================================================
export function createRealisticSummonRig(
  kind: SummonKind,
  helpers: SharedRigHelpers,
): {
  root: THREE.Group;
  update(summon: SummonEntity, time: number): void;
} {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const ringColor =
    kind === 'infernal_golem' ? 0xff7028 : kind === 'skeleton_guard' ? 0x9b72ff : 0x4effc8;
  const ringRadius = kind === 'infernal_golem' ? 1.38 : 0.92;
  addContactShadow(root, ringRadius * 0.9);
  const { group: auraRing } = helpers.createRuneAuraRing(ringRadius, ringColor, false);
  root.add(auraRing);

  const spec: { key: GltfAssetKey; opts: GltfInstanceOptions } =
    kind === 'infernal_golem'
      ? {
          key: 'monster_golem',
          opts: {
            targetHeight: 2.95,
            preferredIdleClip: 'breathing_idle',
            emissiveColor: 0xff5410,
            emissiveIntensity: 0.42,
          },
        }
      : kind === 'skeleton_guard'
        ? {
            key: 'monster_skeleton',
            opts: {
              targetHeight: 2.30,
              preferredIdleClip: 'great_sword_idle',
              emissiveColor: 0x4d34b8,
              emissiveIntensity: 0.25,
            },
          }
        : {
            key: 'monster_wolf',
            opts: {
              targetHeight: 2.22,
              preferredIdleClip: 'great_sword_idle',
              albedoScale: 0.82,
              tintColor: 0x2ef0b4,
              tintStrength: 0.45,
              emissiveColor: 0x1ee8a8,
              emissiveIntensity: 0.32,
              opacity: 0.82,
            },
          };

  let gltfInst: GltfModelInstance | null = null;
  mountGltfIntoGroup(spec.key, body, spec.opts, (inst) => {
    gltfInst = inst;
  });

  let prevX = NaN;
  let prevY = NaN;
  let prevTime = NaN;
  let prevAttackTimer = 0;
  let swingTimer = 0;

  return {
    root,
    update(summon: SummonEntity, time: number): void {
      root.position.set(summon.x * WORLD_SCALE, 0, summon.y * WORLD_SCALE);
      root.rotation.y = facingToYaw(summon.facing);

      let dt = 0.016;
      let speed = 0;
      if (!Number.isNaN(prevX) && !Number.isNaN(prevTime)) {
        dt = Math.max(0.001, Math.min(0.1, time - prevTime));
        speed = Math.hypot(summon.x - prevX, summon.y - prevY) / dt;
      }
      prevX = summon.x;
      prevY = summon.y;
      prevTime = time;

      if (summon.attackTimer > prevAttackTimer + 0.12) {
        swingTimer = 0.38;
      }
      prevAttackTimer = summon.attackTimer;
      if (swingTimer > 0) swingTimer = Math.max(0, swingTimer - dt);

      const moveFactor = Math.min(1, speed / 135);
      if (gltfInst) {
        if (swingTimer > 0) {
          gltfInst.animator.setState('attack', 1.35);
        } else if (moveFactor > 0.35) {
          gltfInst.animator.setState('run', 1.15);
        } else if (moveFactor > 0.06) {
          gltfInst.animator.setState('walk', 1.0);
        } else {
          gltfInst.animator.setState('idle', 1.0);
        }
        gltfInst.animator.update(dt);
      }

      auraRing.rotation.y = time * 1.45;
      const fade = summon.lifeTimer < 1.5 ? Math.max(0.25, summon.lifeTimer / 1.5) : 1;
      body.scale.setScalar(0.95 + 0.05 * fade);
    },
  };
}

// ============================================================================
// 5. WEATHERED BASALT CHESTS & ANCIENT SHRINES (Poly Haven Normal/Roughness)
// ============================================================================
export function createRealisticInteractableRig(
  item: WorldInteractable,
  helpers: SharedRigHelpers,
): InteractableRigController {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const stonePbr = getStoneDetailPbr();

  if (item.kind === 'chest') {
    addContactShadow(root, 1.25);
    mountGltfIntoGroup('item_chest', body, {
      targetHeight: 1.36,
      replaceAlbedoMap: stonePbr.map,
      albedoScale: 0.62,
      tintColor: 0x6b5038,
      tintStrength: 0.34,
      overrideNormalMap: stonePbr.normalMap,
      overrideRoughnessMap: stonePbr.roughnessMap,
      roughnessFloor: 0.76,
      metalnessFloor: 0.28,
      envMapIntensity: 1.15,
    });

    const { group: auraRing } = helpers.createRuneAuraRing(1.28, 0xffcc42, false);
    root.add(auraRing);

    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xffd55c,
      transparent: true,
      opacity: 0.20,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.56, 2.5, 12, 1, true),
      beaconMat,
    );
    beacon.position.y = 1.3;
    root.add(beacon);

    return {
      root,
      kind: 'chest',
      beacon,
      auraRing,
      update(wItem: WorldInteractable, time: number): void {
        root.position.set(wItem.x * WORLD_SCALE, 0, wItem.y * WORLD_SCALE);
        if (wItem.opened) {
          auraRing.visible = false;
          beacon.visible = false;
          body.scale.set(1, 0.88, 1);
        } else {
          auraRing.visible = true;
          beacon.visible = true;
          auraRing.rotation.y = time * 1.1;
          beaconMat.opacity = 0.14 + 0.07 * Math.sin(time * 3.8);
          body.scale.setScalar(1);
        }
      },
    };
  }

  if (item.kind === 'herb') {
    const matDef = LIFE_MATERIALS[item.herbMaterial ?? 'moonleaf'];
    const herbColor = new THREE.Color(matDef.color);
    addContactShadow(root, 0.85);

    const leafMat = new THREE.MeshStandardMaterial({
      color: '#1b5e36',
      roughness: 0.72,
      metalness: 0.08,
      emissive: herbColor.clone().multiplyScalar(0.22),
      emissiveIntensity: 0.45,
    });
    const petalMat = new THREE.MeshStandardMaterial({
      color: herbColor,
      roughness: 0.25,
      metalness: 0.18,
      emissive: herbColor,
      emissiveIntensity: 0.65,
    });

    const leafGeo = new THREE.ConeGeometry(0.22, 0.75, 5);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const frond = new THREE.Mesh(leafGeo, leafMat);
      frond.position.set(Math.cos(a) * 0.28, 0.34, Math.sin(a) * 0.28);
      frond.rotation.z = -Math.cos(a) * 0.58;
      frond.rotation.x = Math.sin(a) * 0.58;
      body.add(frond);
    }
    const budGeo = new THREE.OctahedronGeometry(0.16, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const bud = new THREE.Mesh(budGeo, petalMat);
      bud.position.set(Math.cos(a) * 0.22, 0.72 + (i % 2) * 0.12, Math.sin(a) * 0.22);
      bud.scale.set(0.85, 1.35, 0.85);
      body.add(bud);
    }

    const { group: auraRing } = helpers.createRuneAuraRing(0.95, herbColor.getHex(), false);
    root.add(auraRing);

    return {
      root,
      kind: 'herb',
      auraRing,
      update(wItem: WorldInteractable, time: number): void {
        root.position.set(wItem.x * WORLD_SCALE, 0, wItem.y * WORLD_SCALE);
        if (wItem.opened) {
          body.visible = false;
          auraRing.visible = false;
        } else {
          body.visible = true;
          auraRing.visible = true;
          body.rotation.y = Math.sin(time * 1.4 + wItem.x) * 0.15;
          auraRing.rotation.y = time * 0.8;
        }
      },
    };
  }

  if (item.kind === 'fishing_spot') {
    const waterColor = 0x45d8ff;
    const { group: auraRing } = helpers.createRuneAuraRing(1.55, waterColor, false);
    root.add(auraRing);

    const bobberPivot = new THREE.Group();
    const bobTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 8),
      new THREE.MeshStandardMaterial({
        color: '#ff4242',
        emissive: new THREE.Color('#c82020'),
        emissiveIntensity: 0.45,
        roughness: 0.25,
      }),
    );
    bobTop.position.y = 0.28;
    const bobBot = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.24, 8),
      new THREE.MeshStandardMaterial({ color: '#f2ead8', roughness: 0.4 }),
    );
    bobBot.rotation.x = Math.PI;
    bobBot.position.y = 0.12;
    bobberPivot.add(bobTop, bobBot);
    body.add(bobberPivot);

    const rippleMat = new THREE.MeshBasicMaterial({
      color: 0x76ebff,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ripple = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 24), rippleMat);
    ripple.rotation.x = -Math.PI * 0.5;
    ripple.position.y = 0.12;
    root.add(ripple);

    return {
      root,
      kind: 'fishing_spot',
      auraRing,
      beacon: ripple,
      update(wItem: WorldInteractable, time: number): void {
        root.position.set(wItem.x * WORLD_SCALE, 0, wItem.y * WORLD_SCALE);
        if (wItem.opened) {
          bobberPivot.visible = false;
          auraRing.visible = false;
          ripple.visible = false;
        } else {
          bobberPivot.visible = true;
          auraRing.visible = true;
          ripple.visible = true;
          bobberPivot.position.y = 0.12 + Math.sin(time * 3.6) * 0.08;
          auraRing.rotation.y = -time * 0.65;
          const pulse = (time * 0.85) % 1;
          const rs = 0.65 + pulse * 1.6;
          ripple.scale.set(rs, rs, 1);
          rippleMat.opacity = (1 - pulse) * 0.52;
        }
      },
    };
  }

  const shrineMeta = SHRINE_META[item.shrineKind ?? 'frenzy'];
  const shrineColor = new THREE.Color(shrineMeta.color);
  addContactShadow(root, 1.45);

  mountGltfIntoGroup('item_shrine', body, {
    targetHeight: 1.62,
    replaceAlbedoMap: stonePbr.map,
    albedoScale: 0.58,
    tintColor: 0x4e4852,
    tintStrength: 0.32,
    overrideNormalMap: stonePbr.normalMap,
    overrideRoughnessMap: stonePbr.roughnessMap,
    roughnessFloor: 0.84,
    envMapIntensity: 1.08,
  });

  const crystalMat = new THREE.MeshStandardMaterial({
    color: shrineColor.clone().lerp(new THREE.Color(0xffffff), 0.15),
    emissive: shrineColor.clone(),
    emissiveIntensity: 1.35,
    roughness: 0.18,
    metalness: 0.35,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.30, 0), crystalMat);
  crystal.scale.set(0.8, 1.5, 0.8);
  crystal.position.set(0, 2.24, 0);
  root.add(crystal);

  const beaconMat = new THREE.MeshBasicMaterial({
    color: shrineColor.clone(),
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.20, 0.60, 3.4, 14, 1, true),
    beaconMat,
  );
  beacon.position.y = 1.85;
  root.add(beacon);

  const { group: auraRing, materials: auraMats } = helpers.createRuneAuraRing(
    1.42,
    shrineMeta.color,
    true,
    true,
  );
  root.add(auraRing);

  return {
    root,
    kind: 'shrine',
    crystal,
    beacon,
    auraRing,
    update(wItem: WorldInteractable, time: number): void {
      root.position.set(wItem.x * WORLD_SCALE, 0, wItem.y * WORLD_SCALE);
      if (wItem.opened) {
        crystal.position.y = 1.92 + Math.sin(time * 1.2) * 0.03;
        crystal.rotation.y = time * 0.35;
        crystalMat.emissiveIntensity = 0.2;
        beacon.visible = false;
        for (const m of auraMats) m.opacity = 0.1;
      } else {
        crystal.position.y = 2.24 + Math.sin(time * 2.8) * 0.14;
        crystal.rotation.y = time * 1.5;
        crystalMat.emissiveIntensity = 1.55 + 0.35 * Math.sin(time * 5.0);
        beacon.visible = true;
        beaconMat.opacity = 0.14 + 0.06 * Math.sin(time * 4.0);
        auraRing.rotation.y = time * 1.1;
      }
    },
  };
}
