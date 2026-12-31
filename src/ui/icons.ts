import type { EquipSlot, HeroClassId, NpcEntity } from '../shared/types.ts';

/**
 * Bespoke dark-fantasy SVG Icon & Portrait Artwork Library for 《暗影纪元：遗忘圣域》
 * Replaces single-character glyphs with layered metallic / elemental vector illustrations.
 */

export function getClassPortraitSvg(classId: HeroClassId): string {
  switch (classId) {
    case 'warrior':
      return `<svg class="portrait-svg portrait-warrior" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <radialGradient id="pw-bg" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stop-color="#6b2314"/>
            <stop offset="55%" stop-color="#2b0f0c"/>
            <stop offset="100%" stop-color="#110708"/>
          </radialGradient>
          <linearGradient id="pw-steel" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#d7ccb8"/>
            <stop offset="45%" stop-color="#7c6e62"/>
            <stop offset="100%" stop-color="#302826"/>
          </linearGradient>
          <linearGradient id="pw-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffe082"/>
            <stop offset="55%" stop-color="#c98e2b"/>
            <stop offset="100%" stop-color="#6b4110"/>
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill="url(#pw-bg)"/>
        <!-- Ember glow -->
        <circle cx="32" cy="30" r="22" fill="#ff5a20" opacity="0.16"/>
        <!-- Pauldrons -->
        <path d="M8 58C10 46 18 42 26 42H38C46 42 54 46 56 58Z" fill="url(#pw-steel)" stroke="#1a110e" stroke-width="1.5"/>
        <path d="M12 52L22 45L26 56H12Z" fill="#4e3d36" opacity="0.65"/>
        <path d="M52 52L42 45L38 56H52Z" fill="#4e3d36" opacity="0.65"/>
        <!-- Curved War Horns -->
        <path d="M19 24C11 20 8 13 13 7C13 13 16 17 22 18Z" fill="url(#pw-gold)" stroke="#2c190a" stroke-width="1.2"/>
        <path d="M45 24C53 20 56 13 51 7C51 13 48 17 42 18Z" fill="url(#pw-gold)" stroke="#2c190a" stroke-width="1.2"/>
        <!-- Crusader Greathelm -->
        <path d="M20 22C20 13 26 10 32 10C38 10 44 13 44 22L43 38L32 45L21 38Z" fill="url(#pw-steel)" stroke="#1c1412" stroke-width="1.5"/>
        <!-- Center Gold Crest Ridge -->
        <path d="M32 9L34.5 14V43L32 45L29.5 43V14Z" fill="url(#pw-gold)"/>
        <!-- Dark Visor Slit & Blazing Eyes -->
        <path d="M22 25H42L40 31H24Z" fill="#140908"/>
        <path d="M25 27.5L30 28.5L25.5 29.5Z" fill="#ff7828"/>
        <path d="M39 27.5L34 28.5L38.5 29.5Z" fill="#ff7828"/>
        <!-- Cheek Guard Vents -->
        <path d="M23 34H28M36 34H41M24 37H28M36 37H40" stroke="#1f1512" stroke-width="1.4" stroke-linecap="round"/>
        <!-- Scarlet Mantle Clasp -->
        <circle cx="32" cy="48" r="3.4" fill="#c92626" stroke="#f2c96b" stroke-width="1.3"/>
      </svg>`;

    case 'mage':
      return `<svg class="portrait-svg portrait-mage" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <radialGradient id="pm-bg" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stop-color="#283d82"/>
            <stop offset="55%" stop-color="#141838"/>
            <stop offset="100%" stop-color="#080a18"/>
          </radialGradient>
          <linearGradient id="pm-hood" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#5c76d4"/>
            <stop offset="50%" stop-color="#2b346e"/>
            <stop offset="100%" stop-color="#121530"/>
          </linearGradient>
          <linearGradient id="pm-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fff0a6"/>
            <stop offset="100%" stop-color="#c48a28"/>
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill="url(#pm-bg)"/>
        <!-- Arcane Halo Ring -->
        <circle cx="32" cy="28" r="22" stroke="#58c7ff" stroke-width="1.1" stroke-dasharray="3 3" opacity="0.55"/>
        <circle cx="32" cy="28" r="17" fill="#4aa8ff" opacity="0.14"/>
        <!-- High Arcane Collar & Robe -->
        <path d="M10 58C12 45 19 41 32 41C45 41 52 45 54 58Z" fill="url(#pm-hood)" stroke="#0e1128" stroke-width="1.4"/>
        <path d="M22 42L32 55L42 42" stroke="url(#pm-gold)" stroke-width="1.8" fill="#182048"/>
        <!-- Pointed Archmage Hood -->
        <path d="M17 34C17 18 24 8 32 7C40 8 47 18 47 34L44 43H20Z" fill="url(#pm-hood)" stroke="#0c0f24" stroke-width="1.5"/>
        <path d="M20 34C20 20 25 14 32 14C39 14 44 20 44 34L40 41H24Z" fill="#0d1024"/>
        <!-- Arcane Gold Trim -->
        <path d="M20 34C20 20 25 14 32 14C39 14 44 20 44 34" stroke="url(#pm-gold)" stroke-width="1.4"/>
        <!-- Floating Crown Crystal -->
        <path d="M32 11L35.5 17.5L32 22L28.5 17.5Z" fill="#7be5ff" stroke="#ffffff" stroke-width="0.9"/>
        <!-- Glowing Cyan Arcane Eyes -->
        <ellipse cx="27.5" cy="28.5" rx="2.6" ry="1.3" fill="#7ae6ff"/>
        <ellipse cx="36.5" cy="28.5" rx="2.6" ry="1.3" fill="#7ae6ff"/>
        <!-- Floating Rune Sparks -->
        <circle cx="15" cy="20" r="1.6" fill="#7ae6ff"/>
        <circle cx="49" cy="22" r="1.4" fill="#ffb866"/>
        <circle cx="32" cy="48" r="3" fill="#3cc9ff" stroke="#f5d278" stroke-width="1.2"/>
      </svg>`;

    case 'summoner':
      return `<svg class="portrait-svg portrait-summoner" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <radialGradient id="ps-bg" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stop-color="#35195e"/>
            <stop offset="55%" stop-color="#140c26"/>
            <stop offset="100%" stop-color="#07050e"/>
          </radialGradient>
          <linearGradient id="ps-cowl" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#5d4282"/>
            <stop offset="50%" stop-color="#281a3d"/>
            <stop offset="100%" stop-color="#0f091a"/>
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="32" fill="url(#ps-bg)"/>
        <circle cx="32" cy="29" r="21" fill="#46f09e" opacity="0.12"/>
        <!-- Tattered Necromancer Mantle -->
        <path d="M9 58C12 45 19 41 32 41C45 41 52 45 55 58Z" fill="url(#ps-cowl)" stroke="#0c0714" stroke-width="1.4"/>
        <!-- Bone Collar Spikes -->
        <path d="M18 44L14 35L23 41M46 44L50 35L41 41" stroke="#c8bfa8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <!-- Deep Shadow Cowl -->
        <path d="M17 34C17 17 24 9 32 8C40 9 47 17 47 34L44 43H20Z" fill="url(#ps-cowl)" stroke="#0c0714" stroke-width="1.5"/>
        <path d="M21 34C21 21 26 15 32 15C38 15 43 21 43 34L39 41H25Z" fill="#090612"/>
        <!-- Pale Bone Ritual Mask -->
        <path d="M25 23C25 19 28 17 32 17C36 17 39 19 39 23L38 35L32 39L26 35Z" fill="#d9d1be" stroke="#2c2436" stroke-width="1.1"/>
        <!-- Glowing Emerald Soul Eyes -->
        <path d="M27 26.5L30.5 28L27.5 29.5Z" fill="#4effa8"/>
        <path d="M37 26.5L33.5 28L36.5 29.5Z" fill="#4effa8"/>
        <!-- Forehead Eldritch Sigil -->
        <path d="M32 19L33.8 22.5L32 24.5L30.2 22.5Z" fill="#9b5cff"/>
        <!-- Floating Spirit Wisps -->
        <circle cx="14" cy="23" r="2.2" fill="#4effa8" opacity="0.85"/>
        <circle cx="50" cy="23" r="2.2" fill="#b478ff" opacity="0.85"/>
        <circle cx="32" cy="49" r="3.1" fill="#46e896" stroke="#b594ff" stroke-width="1.2"/>
      </svg>`;
  }
}

export function getNpcPortraitSvg(role: NpcEntity['role']): string {
  switch (role) {
    case 'blacksmith':
      return `<svg class="npc-portrait-svg" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="24" fill="#2e160d"/><path d="M12 31H36L32 37H16L12 31Z" fill="#8b7d72" stroke="#f5b84c" stroke-width="1.4"/><path d="M18 31V24H30V31" fill="#59504a"/><path d="M15 24H35L31 19H15V24Z" fill="#b8aa9e"/><path d="M28 11L35 18L31 21L24 14Z" fill="#ff8f3a"/><path d="M16 20L27 12" stroke="#d8c3a5" stroke-width="2.4" stroke-linecap="round"/></svg>`;
    case 'merchant':
      return `<svg class="npc-portrait-svg" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="24" fill="#102433"/><path d="M20 10H28V15L35 28C36 31 34 36 30 36H18C14 36 12 31 13 28L20 15V10Z" fill="#1a4e7a" stroke="#76dcff" stroke-width="1.6"/><path d="M16 28H32L31 34H17L16 28Z" fill="#48f0a4" opacity="0.88"/><rect x="19" y="8" width="10" height="3" rx="1.5" fill="#d9a64c"/><circle cx="22" cy="24" r="1.8" fill="#aef6ff"/><circle cx="27" cy="21" r="1.3" fill="#ffffff"/></svg>`;
    case 'bounty':
      return `<svg class="npc-portrait-svg" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="24" fill="#2a1d0f"/><path d="M14 11H34V37L24 32L14 37V11Z" fill="#4a2e16" stroke="#f2c45a" stroke-width="1.6"/><path d="M24 16L26.2 20.6L31 21.3L27.5 24.7L28.3 29.5L24 27.2L19.7 29.5L20.5 24.7L17 21.3L21.8 20.6Z" fill="#ffd966"/></svg>`;
    case 'rift':
      return `<svg class="npc-portrait-svg" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="24" fill="#1b0e2e"/><circle cx="24" cy="24" r="14" stroke="#b66cff" stroke-width="2" stroke-dasharray="4 2"/><circle cx="24" cy="24" r="9" fill="#6f2ce0" opacity="0.6"/><path d="M24 12L28 24L24 36L20 24Z" fill="#e2b8ff"/></svg>`;
    case 'tavern':
      return `<svg class="npc-portrait-svg" viewBox="0 0 48 48" fill="none"><rect width="48" height="48" rx="24" fill="#2c170b"/><circle cx="24" cy="24" r="22" stroke="#f5a642" stroke-width="1.6" opacity="0.8"/><path d="M15 20H30V33C30 35.5 28 37 25.5 37H19.5C17 37 15 35.5 15 33V20Z" fill="#d67f24" stroke="#ffd27d" stroke-width="1.6"/><path d="M30 22H33.5C35.2 22 36.5 23.3 36.5 25V29C36.5 30.7 35.2 32 33.5 32H30" stroke="#ffd27d" stroke-width="2" stroke-linecap="round"/><path d="M15 20C15 16.5 18 14.5 20.5 15.5C21.5 13 25.5 13 26.8 15.3C29.5 14.8 31 17 30 20H15Z" fill="#fff3d6"/><path d="M19 24V33M23 24V33M26 24V33" stroke="#96490d" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  }
}

export function getSkillIconSvg(skillId: string): string {
  switch (skillId) {
    // ── WARRIOR ──
    case 'w_crescent':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="sk-wc" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fff0c4"/><stop offset="50%" stop-color="#ff8538"/><stop offset="100%" stop-color="#c92418"/></linearGradient></defs>
        <path d="M9 35C11 18 24 8 40 10C30 14 21 23 19 37C15 38 11 37 9 35Z" fill="url(#sk-wc)"/>
        <path d="M12 36L35 13" stroke="#fff7e0" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M10 38L16 32M11 31L17 37" stroke="#e6b85c" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="38" cy="14" r="2" fill="#ffe89e"/>
        <circle cx="28" cy="34" r="1.5" fill="#ff7438"/>
      </svg>`;

    case 'w_charge':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M6 18H18M4 24H16M8 30H19" stroke="#ff9642" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M20 13L38 24L20 35L25 24Z" fill="#ffd166" stroke="#c74314" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M28 11C36 14 42 19 43 24C42 29 36 34 28 37" stroke="#ff5e2b" stroke-width="2.6" stroke-linecap="round"/>
      </svg>`;

    case 'w_flame':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M24 6C30 13 37 18 35 28C34 34 29 38 24 39C18 38 13 33 13 26C13 19 19 15 24 6Z" fill="#ff4518" opacity="0.88"/>
        <path d="M24 13C28 19 31 23 30 29C29 33 26 35 24 36C21 35 18 32 18 28C18 23 21 20 24 13Z" fill="#ffb838"/>
        <path d="M24 8L26.5 32H21.5L24 8Z" fill="#fff6d6" stroke="#8a280a" stroke-width="1.2"/>
        <path d="M16 32H32" stroke="#f0c050" stroke-width="3" stroke-linecap="round"/>
        <path d="M24 32V41" stroke="#b57d28" stroke-width="3.2" stroke-linecap="round"/>
      </svg>`;

    case 'w_whirlwind':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M11 21C14 12 27 9 36 15" stroke="#ff6c36" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M37 27C34 36 21 39 12 33" stroke="#ffb845" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M13 15L35 33M35 15L13 33" stroke="#fff0cc" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="24" cy="24" r="5" fill="#ff5424" stroke="#ffe299" stroke-width="1.8"/>
      </svg>`;

    // ── MAGE ──
    case 'm_fireball':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs><radialGradient id="sk-fb" cx="40%" cy="45%" r="55%"><stop offset="0%" stop-color="#fff9d6"/><stop offset="45%" stop-color="#ff9924"/><stop offset="100%" stop-color="#c91e0e"/></radialGradient></defs>
        <path d="M39 9C31 11 25 14 19 20C14 25 13 33 19 37C25 41 33 38 37 31C40 24 41 16 39 9Z" fill="#ff4d16" opacity="0.72"/>
        <circle cx="22" cy="28" r="10.5" fill="url(#sk-fb)"/>
        <circle cx="34" cy="14" r="2.2" fill="#ffd966"/>
        <circle cx="39" cy="21" r="1.6" fill="#ff8438"/>
      </svg>`;

    case 'm_frostnova':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="24" cy="24" r="16" stroke="#5ed3ff" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.7"/>
        <path d="M24 7V41M9.5 15.5L38.5 32.5M38.5 15.5L9.5 32.5" stroke="#a8f0ff" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M20 11L24 15L28 11M20 37L24 33L28 37M11 21L15 24L11 27M37 21L33 24L37 27" stroke="#52c8ff" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M24 17L29 24L24 31L19 24Z" fill="#ffffff" stroke="#3aa8f0" stroke-width="1.4"/>
      </svg>`;

    case 'm_lightning':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M28 6L13 26H23L19 42L36 21H25L28 6Z" fill="#9cd6ff" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M10 16L15 19M35 12L39 15M34 32L39 34" stroke="#b58cff" stroke-width="2" stroke-linecap="round"/>
      </svg>`;

    case 'm_meteor':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M40 8L20 28" stroke="#ff7c2b" stroke-width="6" stroke-linecap="round" opacity="0.55"/>
        <path d="M39 9L21 27" stroke="#ffe184" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="18" cy="30" r="8.5" fill="#d93214" stroke="#ffba42" stroke-width="2"/>
        <circle cx="16.5" cy="28.5" r="3.5" fill="#fff2b8"/>
        <path d="M28 8L22 14M41 19L35 25" stroke="#ff9d3b" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;

    // ── SUMMONER ──
    case 's_soulbolt':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M10 38C15 32 19 28 24 23" stroke="#9d5cff" stroke-width="5" stroke-linecap="round" opacity="0.5"/>
        <path d="M12 36L37 11" stroke="#e0b8ff" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M39 9L34 23L29 19L25 14L39 9Z" fill="#b77dff" stroke="#ffffff" stroke-width="1.3" stroke-linejoin="round"/>
        <circle cx="19" cy="29" r="2.2" fill="#5cffc6"/>
      </svg>`;

    case 's_skeletons':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <ellipse cx="24" cy="37" rx="15" ry="4.5" stroke="#4dffae" stroke-width="1.8" opacity="0.85"/>
        <path d="M16 22C16 14 20 10 24 10C28 10 32 14 32 22C32 26 30 29 28 30V34H20V30C18 29 16 26 16 22Z" fill="#dfd9c8" stroke="#24302d" stroke-width="1.5"/>
        <circle cx="21" cy="21" r="2.4" fill="#182422"/>
        <circle cx="27" cy="21" r="2.4" fill="#182422"/>
        <circle cx="21" cy="21" r="1.1" fill="#4dffae"/>
        <circle cx="27" cy="21" r="1.1" fill="#4dffae"/>
        <path d="M22 30V34M24 30V34M26 30V34" stroke="#24302d" stroke-width="1.3"/>
      </svg>`;

    case 's_blight':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="20" cy="27" r="9" fill="#2cb84a" opacity="0.72"/>
        <circle cx="29" cy="25" r="8.5" fill="#45e05e" opacity="0.78"/>
        <circle cx="24" cy="19" r="8" fill="#78ff6e" opacity="0.85"/>
        <circle cx="21" cy="19" r="2" fill="#102914"/>
        <circle cx="27" cy="19" r="2" fill="#102914"/>
        <circle cx="15" cy="14" r="2.2" fill="#9cff66"/>
        <circle cx="35" cy="14" r="1.7" fill="#5ce86e"/>
        <path d="M24 32V40M19 35V39M29 34V38" stroke="#80ff72" stroke-width="2" stroke-linecap="round"/>
      </svg>`;

    case 's_infernal':
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 18C9 12 11 8 15 7C14 11 16 14 19 15Z" fill="#ffb84d"/>
        <path d="M36 18C39 12 37 8 33 7C34 11 32 14 29 15Z" fill="#ffb84d"/>
        <path d="M15 20C15 14 19 12 24 12C29 12 33 14 33 20L31 35L24 40L17 35Z" fill="#8c1d14" stroke="#ff7a2b" stroke-width="1.6"/>
        <path d="M18 23L22.5 25L18.5 26.5Z" fill="#ffe166"/>
        <path d="M30 23L25.5 25L29.5 26.5Z" fill="#ffe166"/>
        <path d="M20 32H28" stroke="#ff9638" stroke-width="2" stroke-linecap="round"/>
      </svg>`;

    default:
      return `<svg class="skill-svg" viewBox="0 0 48 48" fill="none"><polygon points="24,6 30,18 42,24 30,30 24,42 18,30 6,24 18,18" fill="#f5c542" stroke="#fff3c4" stroke-width="1.5"/></svg>`;
  }
}

export function getEquipSlotIconSvg(slot: EquipSlot): string {
  switch (slot) {
    case 'weapon':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><path d="M28 6L13 21L15 23L30 8L28 6Z" fill="currentColor"/><path d="M10 18L18 26" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M12 24L7 29" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>`;
    case 'helmet':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><path d="M9 19C9 12 13 8 18 8C23 8 27 12 27 19L26 27L18 30L10 27Z" stroke="currentColor" stroke-width="2" fill="currentColor" fill-opacity="0.22"/><path d="M12 19H24M18 8V29" stroke="currentColor" stroke-width="2"/></svg>`;
    case 'armor':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><path d="M11 8L18 11L25 8L29 14L25 18V29H11V18L7 14L11 8Z" stroke="currentColor" stroke-width="2" fill="currentColor" fill-opacity="0.22"/><path d="M18 11V28" stroke="currentColor" stroke-width="1.6"/></svg>`;
    case 'gloves':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><path d="M11 19V11M15 17V9M19 17V10M23 19V12" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path d="M10 18H25V26L22 29H13L10 26V18Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.8"/></svg>`;
    case 'boots':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><path d="M12 8H20V21L27 24V28H11V8Z" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`;
    case 'amulet':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><path d="M11 8C11 14 14 18 18 18C22 18 25 14 25 8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18 18L23 24L18 30L13 24Z" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="2"/></svg>`;
    case 'ring':
      return `<svg class="equip-svg" viewBox="0 0 36 36" fill="none"><circle cx="18" cy="21" r="8" stroke="currentColor" stroke-width="2.6"/><path d="M14 12L18 8L22 12L18 15Z" fill="currentColor"/></svg>`;
  }
}

export function getTalentIconSvg(nodeId: string): string {
  // Reuse matching bespoke skill art or thematic icons for all 27 skill-tree nodes
  const map: Record<string, string> = {
    w_blade_1: 'w_crescent',
    w_blade_2: 'w_flame',
    w_blade_3: 'w_flame',
    w_bastion_1: 'armor',
    w_bastion_2: 'w_charge',
    w_bastion_3: 'helmet',
    w_storm_1: 'boots',
    w_storm_2: 'w_whirlwind',
    w_storm_3: 'w_whirlwind',
    m_pyro_1: 'm_fireball',
    m_pyro_2: 'm_fireball',
    m_pyro_3: 'm_meteor',
    m_frost_1: 'm_frostnova',
    m_frost_2: 'm_frostnova',
    m_frost_3: 'm_frostnova',
    m_thunder_1: 'amulet',
    m_thunder_2: 'm_lightning',
    m_thunder_3: 'm_lightning',
    s_legion_1: 's_skeletons',
    s_legion_2: 's_skeletons',
    s_legion_3: 's_infernal',
    s_curse_1: 's_soulbolt',
    s_curse_2: 's_blight',
    s_curse_3: 's_soulbolt',
    s_pact_1: 'ring',
    s_pact_2: 's_blight',
    s_pact_3: 's_infernal',
  };
  const key = map[nodeId];
  if (!key) return getSkillIconSvg('default');
  if (key === 'armor' || key === 'helmet' || key === 'boots' || key === 'amulet' || key === 'ring') {
    return getEquipSlotIconSvg(key);
  }
  return getSkillIconSvg(key);
}
