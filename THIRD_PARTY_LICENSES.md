# Third-Party 3D Assets & Textures Licenses

This project uses open-source / game-licensed 3D models, photogrammetry PBR textures, and HDRI environment maps. All third-party assets remain the property of their respective authors.

---

## 1. OpenGame Game Character Database (Photoreal AAA PBR Heroes, NPCs, Monsters & Bosses)
- **Source**: https://opengame.io/gcd
- **Usage**: Streamed at runtime directly from `https://characters.opengame.io` (not redistributed in this repository) under the OpenGame Game Character Database License (free for use in games on any platform including browser games; characters are not redistributed as standalone files).
- **Characters Used**:
  - Heroes: `dragan-petrovic` (Warrior), `lualhati-dizon` (Mage), `veyra-dolmen` (Summoner)
  - Sanctuary NPCs: `gareth-pendleton` (Blacksmith), `astrid-nygaard` (Apothecary Merchant), `alistair-armitage` (Elder Cain)
  - Sanctuary Statues: `cedric-beaumont` (Carved Granite Cathedral Paladin Monument)
  - Monsters & Bosses: `graven-belfry` (Abyss Lord), `armored-lich-vespera` (Bone Lord), `alderbark-ancient` (Treant Boss), `hakan-cetin` (Death Knight), `farhad-shirazi` (Necromancer), `bone-golem-ossian` (Skeleton), `vexx-oilgrease` (Goblin), `salamander-knight-ignis` (Flame Fiend), `crystal-titan-topaz` (Lava Golem), `borak-stonehoof` (Darkwood Feral Minotaur Beast & Spirit Beast)
  - Shared Mixamo Animations: `breathing_idle`, `great_sword_idle`, `magic_idle`, `standard_walk`, `standard_run`, `great_sword_slash`, `great_sword_spin_attack`, `fireball`, `summon_spell`, `hit_reaction`, `standing_death`

---

## 2. Poly Haven Photogrammetry PBR Textures & HDRI
- **Source**: https://polyhaven.com/
- **Bundled Assets**:
  - `public/assets/textures/sanctuary_{diff,nor,arm}.jpg` (`cobblestone_05`)
  - `public/assets/textures/darkwood_{diff,nor,arm}.jpg` (`forest_ground_04`)
  - `public/assets/textures/bonegrave_{diff,nor,arm}.jpg` (`aerial_rocks_04`)
  - `public/assets/textures/lavacavern_{diff,nor,arm}.jpg` (`aerial_rocks_02`)
  - `public/assets/textures/stone_wall_{diff,nor,arm}.jpg` (`old_stone_wall_02`)
  - `public/assets/textures/wood_planks_{diff,nor,arm}.jpg` (`oak_wood_planks`)
  - `public/assets/env/dark_cathedral_1k.hdr` (`castle_zavelstein_cellar`)
- **License**: **CC0 1.0 Universal (Public Domain)**

---

## 3. Rogue Gauntlet 3D Equipment & Architectural Prop Models
- **Source**: https://github.com/arabold/rogue-gauntlet
- **Bundled Assets**:
  - `public/assets/models/items/{weapon_sword,weapon_staff,helmet,armor,shield,ring,amulet,potion,chest,shrine,rift_altar}.glb`
  - `public/assets/models/env/{brazier,pillar,mine_shoring,sunken_altar}.glb`
- **License**: **Apache License 2.0 with Commons Clause License Condition v1.0** (non-commercial open-source use permitted; commercial sale of the assets or software is prohibited without permission from the licensor).

---

## 4. Three.js Google Draco WASM Decoder
- **Source**: `three/examples/jsm/libs/draco/gltf/` (Google Draco)
- **Bundled Assets**: `public/draco/{draco_decoder.js,draco_decoder.wasm,draco_wasm_wrapper.js}`
- **License**: **Apache License 2.0**
