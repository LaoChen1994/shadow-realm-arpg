import * as THREE from 'three';
import type {
  EnemyEntity,
  HeroClassId,
  NpcEntity,
  PlayerState,
  WorldInteractable,
  ZoneId,
} from '../shared/types.ts';

/** 1 Three.js meter = 20 world logic units */
export const WORLD_SCALE = 0.05;

/** Diablo-style isometric perspective camera offset from focal target (in meters) */
export const CAMERA_OFFSET = new THREE.Vector3(0, 21.5, 18.5);
export const CAMERA_FOV = 36;

export function toWorld3D(x: number, y: number, height = 0): THREE.Vector3 {
  return new THREE.Vector3(x * WORLD_SCALE, height, y * WORLD_SCALE);
}

/**
 * Converts 2D game facing angle (0 = +X east, +PI/2 = +Y south/+Z in 3D)
 * to Three.js Y-axis rotation for a model whose forward face points along +Z.
 */
export function facingToYaw(facing: number): number {
  return Math.PI * 0.5 - facing;
}

export interface ZonePbrTextures {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
}

export interface AnimatedRig {
  root: THREE.Group;
  body: THREE.Group;
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  weaponPivot?: THREE.Object3D;
  cape?: THREE.Object3D;
  wingsLeft?: THREE.Object3D;
  wingsRight?: THREE.Object3D;
  auraRing?: THREE.Object3D;
  weaponGlowMesh?: THREE.Object3D;
  divineHalo?: THREE.Object3D;
  eliteRing?: THREE.Object3D;
  hitMaterials: THREE.MeshStandardMaterial[];
  baseEmissiveHex: number[];
  baseEmissiveIntensity: number[];
  height: number;
  lastEnhanceTier?: number;
}

export interface HeroRigController {
  rig: AnimatedRig;
  classId: HeroClassId;
  update(player: PlayerState, time: number, dt: number): void;
}

export interface EnemyRigController {
  rig: AnimatedRig;
  templateId: string;
  update(enemy: EnemyEntity, time: number, dt: number): void;
}

export interface NpcRigController {
  rig: AnimatedRig;
  role: NpcEntity['role'];
  update(npc: NpcEntity, time: number, hasClaimableQuest: boolean): void;
}

export interface InteractableRigController {
  root: THREE.Group;
  kind: WorldInteractable['kind'];
  lidPivot?: THREE.Object3D;
  crystal?: THREE.Object3D;
  beacon?: THREE.Object3D;
  auraRing?: THREE.Object3D;
  update(item: WorldInteractable, time: number): void;
}

export type ZoneTextureMap = Record<ZoneId | 'rift', ZonePbrTextures>;
