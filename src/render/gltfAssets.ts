import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export type GltfAssetKey =
  // Photoreal AAA PBR Heroes & Town NPCs (OpenGame GCD, Mixamo 52-bone humanoid rig)
  | 'hero_warrior'
  | 'hero_mage'
  | 'hero_summoner'
  | 'npc_blacksmith'
  | 'npc_merchant'
  | 'npc_bounty'
  | 'npc_tavern'
  // Photoreal AAA PBR Monsters & Bosses
  | 'monster_abysslord'
  | 'monster_demon'
  | 'monster_bonelord'
  | 'monster_treant'
  | 'monster_knight'
  | 'monster_necromancer'
  | 'monster_skeleton'
  | 'monster_wolf'
  | 'monster_goblin'
  | 'monster_imp'
  | 'monster_golem'
  // High-Poly Textured 3D Equipment Loot Props & Interactables
  | 'item_weapon_sword'
  | 'item_weapon_staff'
  | 'item_helmet'
  | 'item_armor'
  | 'item_shield'
  | 'item_ring'
  | 'item_amulet'
  | 'item_potion'
  | 'item_chest'
  | 'item_shrine'
  | 'item_rift_altar'
  // Architectural & Dungeon Props
  | 'env_brazier'
  | 'env_pillar'
  | 'statue_paladin'
  | 'env_mine_shoring'
  | 'env_sunken_altar';

export const GLTF_ASSET_URLS: Record<GltfAssetKey, string> = {
  // Streamed directly from OpenGame Game Character Database official CORS CDN (Photoreal AAA PBR, Draco + WebP)
  hero_warrior: 'https://characters.opengame.io/m/dragan-petrovic.c4afe5a7aa6da251.glb?via=api',
  hero_mage: 'https://characters.opengame.io/m/lualhati-dizon.750553ef890b2c58.glb?via=api',
  hero_summoner: 'https://characters.opengame.io/m/veyra-dolmen.0472cfb6d82f02b9.glb?via=api',
  npc_blacksmith: 'https://characters.opengame.io/m/gareth-pendleton.b8f2aa97971b6429.glb?via=api',
  npc_merchant: 'https://characters.opengame.io/m/astrid-nygaard.8e8ead95090f7bce.glb?via=api',
  npc_bounty: 'https://characters.opengame.io/m/alistair-armitage.a8de2588856970d8.glb?via=api',
  npc_tavern: 'https://characters.opengame.io/m/lualhati-dizon.750553ef890b2c58.glb?via=api',

  monster_abysslord: 'https://characters.opengame.io/m/graven-belfry.ea7f1dac901175a3.glb?via=api',
  monster_demon: 'https://characters.opengame.io/m/borak-stonehoof.ddadde1ad6bc93f8.glb?via=api',
  monster_bonelord: 'https://characters.opengame.io/m/armored-lich-vespera.3933a843b52ae21f.glb?via=api',
  monster_treant: 'https://characters.opengame.io/m/alderbark-ancient.990c46094133fc96.glb?via=api',
  monster_knight: 'https://characters.opengame.io/m/hakan-cetin.d94382d8e8e2778f.glb?via=api',
  monster_necromancer: 'https://characters.opengame.io/m/farhad-shirazi.e9bf0553b23a4f2d.glb?via=api',
  monster_skeleton: 'https://characters.opengame.io/m/bone-golem-ossian.f3994c4d0050dbd1.glb?via=api',
  monster_wolf: 'https://characters.opengame.io/m/borak-stonehoof.ddadde1ad6bc93f8.glb?via=api',
  monster_goblin: 'https://characters.opengame.io/m/vexx-oilgrease.c65b343b301ca68e.glb?via=api',
  monster_imp: 'https://characters.opengame.io/m/salamander-knight-ignis.bddb6100c3001366.glb?via=api',
  monster_golem: 'https://characters.opengame.io/m/crystal-titan-topaz.cc9f6034860f0c6b.glb?via=api',

  // Local high-poly textured weapons, loot & architectural props
  item_weapon_sword: './assets/models/items/weapon_sword.glb',
  item_weapon_staff: './assets/models/items/weapon_staff.glb',
  item_helmet: './assets/models/items/helmet.glb',
  item_armor: './assets/models/items/armor.glb',
  item_shield: './assets/models/items/shield.glb',
  item_ring: './assets/models/items/ring.glb',
  item_amulet: './assets/models/items/amulet.glb',
  item_potion: './assets/models/items/potion.glb',
  item_chest: './assets/models/items/chest.glb',
  item_shrine: './assets/models/items/shrine.glb',
  item_rift_altar: './assets/models/items/rift_altar.glb',

  env_brazier: './assets/models/env/brazier.glb',
  env_pillar: './assets/models/env/pillar.glb',
  statue_paladin: 'https://characters.opengame.io/m/cedric-beaumont.7cfd185500d4dd7e.glb?via=api',
  env_mine_shoring: './assets/models/env/mine_shoring.glb',
  env_sunken_altar: './assets/models/env/sunken_altar.glb',
};

const LOCAL_PRELOAD_KEYS: GltfAssetKey[] = [
  'item_weapon_sword',
  'item_weapon_staff',
  'item_helmet',
  'item_armor',
  'item_shield',
  'item_ring',
  'item_amulet',
  'item_potion',
  'item_chest',
  'item_shrine',
  'item_rift_altar',
  'env_brazier',
  'env_pillar',
  'env_mine_shoring',
  'env_sunken_altar',
];

// Shared 52-bone Mixamo animation library (~1.29 MB total across all 16 Photoreal characters!)
const SHARED_MIXAMO_ANIM_URLS: Record<string, string> = {
  breathing_idle: 'https://characters.opengame.io/a/breathing_idle.f5a519d8f340e369.glb?via=api',
  great_sword_idle: 'https://characters.opengame.io/a/great_sword_idle.89b52031a4f39c58.glb?via=api',
  magic_idle: 'https://characters.opengame.io/a/magic_idle.afd71ce720e4370f.glb?via=api',
  standard_walk: 'https://characters.opengame.io/a/standard_walk.da95cdace572dee2.glb?via=api',
  standard_run: 'https://characters.opengame.io/a/standard_run.07233c2be0aab520.glb?via=api',
  great_sword_slash: 'https://characters.opengame.io/a/great_sword_slash.c3e2d92f8824f297.glb?via=api',
  great_sword_spin_attack: 'https://characters.opengame.io/a/great_sword_spin_attack.a234addae90c042a.glb?via=api',
  fireball: 'https://characters.opengame.io/a/fireball.edc0a96f38fb5ccd.glb?via=api',
  summon_spell: 'https://characters.opengame.io/a/summon_spell.c1882d1f164b1863.glb?via=api',
  hit_reaction: 'https://characters.opengame.io/a/hit_reaction.724e89180eac3a1f.glb?via=api',
  standing_death: 'https://characters.opengame.io/a/standing_death.0c7dd2cc162a6caa.glb?via=api',
};

export type AnimState = 'idle' | 'walk' | 'run' | 'attack' | 'cast' | 'spin' | 'hit' | 'death';

const ANIM_CANDIDATES: Record<AnimState, string[]> = {
  idle: ['breathing_idle', 'great_sword_idle', 'magic_idle', 'Idle', 'Idle_A', 'idle'],
  walk: ['standard_walk', 'Walking_A', 'Walk', 'walk', 'standard_run'],
  run: ['standard_run', 'Running_A', 'Run', 'standard_walk', 'Walk', 'walk'],
  attack: ['great_sword_slash', 'Attack', 'attack', 'Melee_2H_Attack', 'Melee_1H_Slash'],
  cast: ['fireball', 'summon_spell', 'Cast', 'Spellcast_Shoot', 'great_sword_slash', 'Attack'],
  spin: ['great_sword_spin_attack', 'great_sword_slash'],
  hit: ['hit_reaction', 'Hit_A', 'Hit', 'Hit_Left'],
  death: ['standing_death', 'Death_A', 'Death', 'death'],
};

export interface GltfAnimator {
  mixer: THREE.AnimationMixer;
  setState(state: AnimState, timeScale?: number): void;
  update(dt: number): void;
  hasClips: boolean;
}

export interface GltfInstanceOptions {
  targetHeight: number;
  yawOffset?: number;
  /** Preferred clip name override for idle / cast (e.g. 'great_sword_idle', 'magic_idle', 'summon_spell') */
  preferredIdleClip?: string;
  preferredCastClip?: string;
  albedoScale?: number;
  tintColor?: THREE.ColorRepresentation;
  tintStrength?: number;
  emissiveColor?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  opacity?: number;
  envMapIntensity?: number;
  /** Optional PBR detail override (e.g. Poly Haven stone_wall albedo/normal/roughness for altars/chests/statues) */
  replaceAlbedoMap?: THREE.Texture;
  overrideNormalMap?: THREE.Texture;
  overrideRoughnessMap?: THREE.Texture;
  overrideBumpMap?: THREE.Texture;
  roughnessFloor?: number;
  roughnessCeil?: number;
  metalnessFloor?: number;
  /** Freeze character in heroic idle pose (for carved stone statues) */
  freezePose?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  cloneMaterials?: boolean;
  hideNodeNames?: string[];
  rightHandWeapon?: {
    key: GltfAssetKey;
    scale: number;
    pos?: [number, number, number];
    rot?: [number, number, number];
  };
  leftHandWeapon?: {
    key: GltfAssetKey;
    scale: number;
    pos?: [number, number, number];
    rot?: [number, number, number];
  };
}

export interface GltfModelInstance {
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  animator: GltfAnimator;
  materials: THREE.MeshStandardMaterial[];
  baseEmissiveHex: number[];
  baseEmissiveIntensity: number[];
  measuredHeight: number;
  rightHandSlot?: THREE.Object3D;
  leftHandSlot?: THREE.Object3D;
}

// ============================================================================
// Singleton Loader with DRACO Support + Shared Mixamo Animation Library
// ============================================================================
const gltfLoader = new GLTFLoader();
if (typeof window !== 'undefined') {
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./draco/');
  dracoLoader.setDecoderConfig({ type: 'wasm' });
  gltfLoader.setDRACOLoader(dracoLoader);
}

const loadedCache = new Map<GltfAssetKey, GLTF>();
const pendingCache = new Map<GltfAssetKey, Promise<GLTF | null>>();
const trackedPromises = new Set<Promise<unknown>>();
let preloadStarted = false;

let sharedClipsCache: THREE.AnimationClip[] | null = null;
let sharedClipsPromise: Promise<THREE.AnimationClip[]> | null = null;

export function trackAssetPromise<T>(promise: Promise<T>): Promise<T> {
  trackedPromises.add(promise);
  promise.finally(() => {
    trackedPromises.delete(promise);
  });
  return promise;
}

export function loadSharedMixamoClips(): Promise<THREE.AnimationClip[]> {
  if (sharedClipsCache) return Promise.resolve(sharedClipsCache);
  if (sharedClipsPromise) return sharedClipsPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    sharedClipsCache = [];
    return Promise.resolve([]);
  }

  sharedClipsPromise = trackAssetPromise(
    Promise.all(
      Object.entries(SHARED_MIXAMO_ANIM_URLS).map(
        ([clipId, url]) =>
          new Promise<THREE.AnimationClip | null>((resolve) => {
            gltfLoader.load(
              url,
              (gltf) => {
                const clip = gltf.animations[0];
                if (clip) {
                  clip.name = clipId;
                  resolve(clip);
                } else {
                  resolve(null);
                }
              },
              undefined,
              (err) => {
                console.warn(`[V7 Anim] Failed to load ${clipId}:`, err);
                resolve(null);
              },
            );
          }),
      ),
    ).then((clips) => {
      const valid = clips.filter((c): c is THREE.AnimationClip => Boolean(c));
      sharedClipsCache = valid;
      return valid;
    }),
  );

  return sharedClipsPromise;
}

export function getCachedGltf(key: GltfAssetKey): GLTF | null {
  return loadedCache.get(key) ?? null;
}

export function loadGltfAsset(key: GltfAssetKey): Promise<GLTF | null> {
  const cached = loadedCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existing = pendingCache.get(key);
  if (existing) return existing;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const url = GLTF_ASSET_URLS[key];
  const p = trackAssetPromise(
    new Promise<GLTF | null>((resolve) => {
      gltfLoader.load(
        url,
        (gltf) => {
          loadedCache.set(key, gltf);
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn(`[V7 GLTF] Failed to load ${key} (${url}):`, err);
          resolve(null);
        },
      );
    }),
  );

  pendingCache.set(key, p);
  return p;
}

export function preloadCoreGltfAssets(): void {
  if (preloadStarted || typeof window === 'undefined') return;
  preloadStarted = true;
  // Preload shared Mixamo animation library (~1.29 MB) + local items/env props
  void loadSharedMixamoClips();
  for (const key of LOCAL_PRELOAD_KEYS) {
    void loadGltfAsset(key);
  }
}

export async function whenAssetsReady(timeoutMs = 35000): Promise<{
  loadedGltfCount: number;
  totalGltfCount: number;
  sharedAnimCount: number;
  pendingCount: number;
}> {
  preloadCoreGltfAssets();
  const start = Date.now();
  while (trackedPromises.size > 0 && Date.now() - start < timeoutMs) {
    const batch = Array.from(trackedPromises);
    await Promise.race([
      Promise.allSettled(batch),
      new Promise((r) => setTimeout(r, Math.max(50, timeoutMs - (Date.now() - start)))),
    ]);
  }
  return {
    loadedGltfCount: loadedCache.size,
    totalGltfCount: Object.keys(GLTF_ASSET_URLS).length,
    sharedAnimCount: sharedClipsCache?.length ?? 0,
    pendingCount: trackedPromises.size,
  };
}

// ============================================================================
// Animator & Normalized Instance Builder
// ============================================================================
function hasMixamoSkeleton(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((o) => {
    if (!found && o.name.toLowerCase().includes('mixamorig')) {
      found = true;
    }
  });
  return found;
}

function buildAnimator(
  root: THREE.Object3D,
  ownClips: THREE.AnimationClip[],
  sharedClips: THREE.AnimationClip[],
  opts: GltfInstanceOptions,
): GltfAnimator {
  const mixer = new THREE.AnimationMixer(root);
  const useShared = ownClips.length === 0 && hasMixamoSkeleton(root) && sharedClips.length > 0;
  const clips = useShared ? sharedClips : ownClips;

  const clipByName = new Map<string, THREE.AnimationClip>();
  for (const c of clips) {
    clipByName.set(c.name, c);
  }

  const stateActions = new Map<AnimState, THREE.AnimationAction>();
  for (const state of Object.keys(ANIM_CANDIDATES) as AnimState[]) {
    const candidates = [...ANIM_CANDIDATES[state]];
    if (state === 'idle' && opts.preferredIdleClip) {
      candidates.unshift(opts.preferredIdleClip);
    }
    if (state === 'cast' && opts.preferredCastClip) {
      candidates.unshift(opts.preferredCastClip);
    }
    for (const candidate of candidates) {
      const found = clipByName.get(candidate);
      if (found) {
        const action = mixer.clipAction(found);
        if (state === 'death') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        stateActions.set(state, action);
        break;
      }
    }
  }

  if (!stateActions.has('idle') && clips.length > 0) {
    stateActions.set('idle', mixer.clipAction(clips[0]));
  }

  let currentState: AnimState | null = null;
  let currentAction: THREE.AnimationAction | null = null;

  const setState = (state: AnimState, timeScale = 1): void => {
    const targetAction = stateActions.get(state) ?? stateActions.get('idle') ?? null;
    if (!targetAction) return;

    if (currentAction === targetAction && currentState === state) {
      targetAction.timeScale = timeScale;
      return;
    }

    targetAction.reset();
    targetAction.timeScale = timeScale;
    targetAction.setEffectiveWeight(1);
    targetAction.play();

    if (currentAction && currentAction !== targetAction) {
      currentAction.crossFadeTo(targetAction, state === 'attack' || state === 'cast' ? 0.10 : 0.18, false);
    }

    currentAction = targetAction;
    currentState = state;
  };

  if (stateActions.has('idle')) {
    setState('idle', 1);
    // Advance pose past T-pose immediately on frame 0!
    mixer.update(0.18);
  }

  return {
    mixer,
    setState,
    update(dt: number): void {
      if (clips.length > 0) {
        mixer.update(Math.min(Math.max(dt, 0.001), 0.08));
      }
    },
    hasClips: clips.length > 0,
  };
}

function findBoneByNames(root: THREE.Object3D, names: string[]): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  root.traverse((obj) => {
    if (found) return;
    const lower = obj.name.toLowerCase();
    for (const n of names) {
      if (lower === n.toLowerCase()) {
        found = obj;
        return;
      }
    }
  });
  return found;
}

function computeCleanBounds(modelRoot: THREE.Object3D): THREE.Box3 {
  modelRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelRoot);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 0.01 && size.y < 1000) {
      return box;
    }
  }
  const fallback = new THREE.Box3();
  modelRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (m.geometry.boundingBox) {
        fallback.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
      }
    }
  });
  return fallback;
}

export function instantiateGltfModel(
  gltf: GLTF,
  opts: GltfInstanceOptions,
  sharedClips: THREE.AnimationClip[] = sharedClipsCache ?? [],
): GltfModelInstance {
  const wrapper = new THREE.Group();
  const cloned = SkeletonUtils.clone(gltf.scene);

  if (opts.hideNodeNames && opts.hideNodeNames.length > 0) {
    const hideSet = new Set(opts.hideNodeNames.map((n) => n.toLowerCase()));
    cloned.traverse((obj) => {
      if (hideSet.has(obj.name.toLowerCase())) {
        obj.visible = false;
      }
    });
  }

  // Measure bounds BEFORE pose shift so OpenGame 1.8m characters keep consistent exact ground alignment
  const bounds = computeCleanBounds(cloned);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);

  const rawHeight = Math.max(0.05, size.y);
  const scale = opts.targetHeight / rawHeight;

  const pivot = new THREE.Group();
  cloned.scale.setScalar(scale);
  cloned.position.set(
    -center.x * scale,
    -bounds.min.y * scale,
    -center.z * scale,
  );
  if (opts.yawOffset) {
    pivot.rotation.y = opts.yawOffset;
  }
  pivot.add(cloned);
  wrapper.add(pivot);

  const animator = buildAnimator(cloned, gltf.animations, sharedClips, opts);

  const castShadow = opts.castShadow ?? true;
  const receiveShadow = opts.receiveShadow ?? true;
  const cloneMats = opts.cloneMaterials ?? true;
  const envMapIntensity = opts.envMapIntensity ?? 1.15;
  const tintCol = opts.tintColor !== undefined ? new THREE.Color(opts.tintColor) : null;
  const tintStrength = opts.tintStrength ?? 0.35;
  const emCol = opts.emissiveColor !== undefined ? new THREE.Color(opts.emissiveColor) : null;

  const materials: THREE.MeshStandardMaterial[] = [];
  const baseEmissiveHex: number[] = [];
  const baseEmissiveIntensity: number[] = [];
  const seenMats = new Set<THREE.MeshStandardMaterial>();

  cloned.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = false;
    }

    const rawList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const processed = rawList.map((mat) => {
      if (!mat) return mat;
      const std = mat as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial) return mat;

      const target = cloneMats ? std.clone() : std;
      target.envMapIntensity = envMapIntensity;

      if (opts.replaceAlbedoMap) {
        target.map = opts.replaceAlbedoMap;
        target.color.setHex(0xffffff);
      }
      if (opts.albedoScale !== undefined && opts.albedoScale !== 1) {
        target.color.multiplyScalar(opts.albedoScale);
      }
      if (tintCol) {
        target.color.lerp(tintCol, tintStrength);
      }
      if (emCol) {
        target.emissive.copy(emCol);
        target.emissiveIntensity = opts.emissiveIntensity ?? 0.35;
      }
      if (opts.overrideNormalMap) {
        target.normalMap = opts.overrideNormalMap;
        target.normalScale = new THREE.Vector2(1.35, 1.35);
      }
      if (opts.overrideRoughnessMap) {
        target.roughnessMap = opts.overrideRoughnessMap;
      }
      if (opts.overrideBumpMap) {
        target.bumpMap = opts.overrideBumpMap;
        target.bumpScale = 0.04;
      }
      if (opts.roughnessFloor !== undefined && target.roughness < opts.roughnessFloor) {
        target.roughness = opts.roughnessFloor;
      }
      if (opts.roughnessCeil !== undefined && target.roughness > opts.roughnessCeil) {
        target.roughness = opts.roughnessCeil;
      }
      if (opts.metalnessFloor !== undefined && target.metalness < opts.metalnessFloor) {
        target.metalness = opts.metalnessFloor;
      }
      if (opts.opacity !== undefined && opts.opacity < 1) {
        target.transparent = true;
        target.opacity = opts.opacity;
        target.depthWrite = false;
      }
      target.needsUpdate = true;

      if (!seenMats.has(target)) {
        seenMats.add(target);
        materials.push(target);
        baseEmissiveHex.push(target.emissive.getHex());
        baseEmissiveIntensity.push(target.emissiveIntensity);
      }
      return target;
    });

    mesh.material = Array.isArray(mesh.material) ? processed : processed[0];
  });

  const rightHandSlot = findBoneByNames(cloned, [
    'mixamorig:RightHand',
    'mixamorigRightHand',
    'RightHand',
    'handslot.r',
    'hand_r',
    'Hand_R',
  ]);
  const leftHandSlot = findBoneByNames(cloned, [
    'mixamorig:LeftHand',
    'mixamorigLeftHand',
    'LeftHand',
    'handslot.l',
    'hand_l',
    'Hand_L',
  ]);

  const mountHandProp = (
    slot: THREE.Object3D | undefined,
    spec: NonNullable<GltfInstanceOptions['rightHandWeapon']> | undefined,
  ) => {
    if (!slot || !spec) return;
    const attach = (wGltf: GLTF | null) => {
      if (!wGltf) return;
      const wScene = wGltf.scene.clone(true);
      wScene.scale.setScalar(spec.scale);
      if (spec.pos) wScene.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      if (spec.rot) wScene.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
      wScene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const std = m.material as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            const forged = std.clone();
            forged.color.multiplyScalar(0.68);
            forged.metalness = Math.max(forged.metalness, 0.82);
            forged.roughness = Math.min(Math.max(forged.roughness, 0.22), 0.36);
            forged.envMapIntensity = 1.55;
            forged.needsUpdate = true;
            m.material = forged;
          }
        }
      });
      slot.add(wScene);
    };
    const cachedW = getCachedGltf(spec.key);
    if (cachedW) attach(cachedW);
    else void loadGltfAsset(spec.key).then(attach);
  };

  mountHandProp(rightHandSlot, opts.rightHandWeapon);
  mountHandProp(leftHandSlot, opts.leftHandWeapon);

  return {
    group: wrapper,
    modelRoot: cloned,
    animator,
    materials,
    baseEmissiveHex,
    baseEmissiveIntensity,
    measuredHeight: opts.targetHeight,
    rightHandSlot,
    leftHandSlot,
  };
}

export function mountGltfIntoGroup(
  key: GltfAssetKey,
  targetParent: THREE.Object3D,
  opts: GltfInstanceOptions,
  onMounted?: (inst: GltfModelInstance) => void,
): void {
  const needsSharedAnims =
    key.startsWith('hero_') ||
    key.startsWith('npc_') ||
    key.startsWith('monster_') ||
    key === 'statue_paladin';

  const apply = (gltf: GLTF | null, clips: THREE.AnimationClip[]) => {
    if (!gltf) return;
    const inst = instantiateGltfModel(gltf, opts, clips);
    targetParent.add(inst.group);
    onMounted?.(inst);
  };

  const cached = getCachedGltf(key);
  if (cached && (!needsSharedAnims || sharedClipsCache)) {
    apply(cached, sharedClipsCache ?? []);
  } else {
    const p = Promise.all([
      loadGltfAsset(key),
      needsSharedAnims ? loadSharedMixamoClips() : Promise.resolve([] as THREE.AnimationClip[]),
    ]).then(([gltf, clips]) => {
      apply(gltf, clips);
    });
    trackAssetPromise(p);
  }
}
