import { HERO_CLASSES } from '../shared/config.ts';
import type { GameActions, HeroClassId, InputState, WorldState } from '../shared/types.ts';

interface TouchSkillRef {
  btn: HTMLButtonElement;
  glyphEl: HTMLElement;
  cdEl: HTMLElement;
}

export class TouchControlsView {
  private readonly root: HTMLDivElement;
  private readonly actions: GameActions;
  private readonly input: InputState;
  private readonly onPrimaryAttack: () => void;

  private readonly joyBaseEl: HTMLElement;
  private readonly joyKnobEl: HTMLElement;
  private readonly skillRefs: TouchSkillRef[] = [];
  private readonly hpBtn: HTMLButtonElement;
  private readonly hpCountEl: HTMLElement;
  private readonly mpBtn: HTMLButtonElement;
  private readonly mpCountEl: HTMLElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly vitalHpFillEl: HTMLElement;
  private readonly vitalHpTextEl: HTMLElement;
  private readonly vitalMpFillEl: HTMLElement;
  private readonly vitalMpTextEl: HTMLElement;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private lastClassId: HeroClassId | null = null;
  private isTouchVisible = false;

  constructor(
    container: HTMLElement,
    actions: GameActions,
    input: InputState,
    onPrimaryAttack: () => void,
  ) {
    this.actions = actions;
    this.input = input;
    this.onPrimaryAttack = onPrimaryAttack;

    this.root = document.createElement('div');
    this.root.className = 'touch-controls-root is-hidden';
    this.root.innerHTML = `
      <div class="touch-joystick-zone" data-el="joy-base" aria-label="虚拟移动摇杆">
        <div class="touch-joystick-ring">
          <div class="touch-joystick-cross"></div>
          <div class="touch-joystick-knob" data-el="joy-knob"></div>
        </div>
        <div class="touch-joystick-label">移动摇杆</div>
      </div>

      <div class="touch-vital-bar">
        <div class="touch-vital-track is-hp">
          <div class="touch-vital-fill" data-el="tv-hp-fill"></div>
          <span class="touch-vital-text tabular-nums" data-el="tv-hp-text">HP 0/0</span>
        </div>
        <div class="touch-vital-track is-mp">
          <div class="touch-vital-fill" data-el="tv-mp-fill"></div>
          <span class="touch-vital-text tabular-nums" data-el="tv-mp-text">MP 0/0</span>
        </div>
      </div>

      <div class="touch-wheel-zone">
        <div class="touch-utility-arc">
          <button type="button" class="touch-mini-orb is-hp" data-touch="hp" title="使用生命药水">
            <span>红</span>
            <em class="tabular-nums" data-el="touch-hp-cnt">0</em>
          </button>
          <button type="button" class="touch-mini-orb is-mp" data-touch="mp" title="使用法力药水">
            <span>蓝</span>
            <em class="tabular-nums" data-el="touch-mp-cnt">0</em>
          </button>
          <button type="button" class="touch-mini-orb is-auto" data-touch="auto" title="切换自动挂机">
            <span>挂机</span>
          </button>
          <button type="button" class="touch-mini-orb is-bag" data-touch="bag" title="打开背包">
            <span>背包</span>
          </button>
        </div>

        <div class="touch-skill-cluster">
          <button type="button" class="touch-skill-orb pos-1" data-touch-skill="1">
            <span class="touch-skill-glyph" data-el="glyph">斩</span>
            <span class="touch-skill-cd tabular-nums" data-el="cd"></span>
          </button>
          <button type="button" class="touch-skill-orb pos-2" data-touch-skill="2">
            <span class="touch-skill-glyph" data-el="glyph">冲</span>
            <span class="touch-skill-cd tabular-nums" data-el="cd"></span>
          </button>
          <button type="button" class="touch-skill-orb pos-3" data-touch-skill="3">
            <span class="touch-skill-glyph" data-el="glyph">烈</span>
            <span class="touch-skill-cd tabular-nums" data-el="cd"></span>
          </button>
          <button type="button" class="touch-skill-orb pos-4" data-touch-skill="4">
            <span class="touch-skill-glyph" data-el="glyph">旋</span>
            <span class="touch-skill-cd tabular-nums" data-el="cd"></span>
          </button>

          <button type="button" class="touch-attack-orb" data-touch="attack-pickup" title="普攻 / 拾取">
            <span class="touch-attack-title">攻击</span>
            <span class="touch-attack-sub">拾取/交互</span>
          </button>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.joyBaseEl = this.root.querySelector('[data-el="joy-base"]') as HTMLElement;
    this.joyKnobEl = this.root.querySelector('[data-el="joy-knob"]') as HTMLElement;
    this.hpBtn = this.root.querySelector('[data-touch="hp"]') as HTMLButtonElement;
    this.hpCountEl = this.root.querySelector('[data-el="touch-hp-cnt"]') as HTMLElement;
    this.mpBtn = this.root.querySelector('[data-touch="mp"]') as HTMLButtonElement;
    this.mpCountEl = this.root.querySelector('[data-el="touch-mp-cnt"]') as HTMLElement;
    this.autoBtn = this.root.querySelector('[data-touch="auto"]') as HTMLButtonElement;
    this.vitalHpFillEl = this.root.querySelector('[data-el="tv-hp-fill"]') as HTMLElement;
    this.vitalHpTextEl = this.root.querySelector('[data-el="tv-hp-text"]') as HTMLElement;
    this.vitalMpFillEl = this.root.querySelector('[data-el="tv-mp-fill"]') as HTMLElement;
    this.vitalMpTextEl = this.root.querySelector('[data-el="tv-mp-text"]') as HTMLElement;

    const skillKeys: Array<'1' | '2' | '3' | '4'> = ['1', '2', '3', '4'];
    for (const k of skillKeys) {
      const btn = this.root.querySelector(`[data-touch-skill="${k}"]`) as HTMLButtonElement;
      const glyphEl = btn.querySelector('[data-el="glyph"]') as HTMLElement;
      const cdEl = btn.querySelector('[data-el="cd"]') as HTMLElement;
      this.skillRefs.push({ btn, glyphEl, cdEl });
      btn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.actions.castSkill(k);
      });
    }

    const atkBtn = this.root.querySelector('[data-touch="attack-pickup"]') as HTMLButtonElement;
    atkBtn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.actions.pickupNearbyLoot();
      this.onPrimaryAttack();
    });

    this.hpBtn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.actions.useHpPotion();
    });
    this.mpBtn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.actions.useMpPotion();
    });
    this.autoBtn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.actions.toggleAutoCombat();
    });
    const bagBtn = this.root.querySelector('[data-touch="bag"]') as HTMLButtonElement;
    bagBtn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.actions.openModal('inventory');
    });

    this.bindJoystick();
  }

  private bindJoystick(): void {
    const MAX_R = 42;
    const DEADZONE = 10;

    const updateVector = (clientX: number, clientY: number): void => {
      const dx = clientX - this.joyOriginX;
      const dy = clientY - this.joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(MAX_R, dist);
      const angle = Math.atan2(dy, dx);
      const kx = dist > 0.01 ? Math.cos(angle) * clamped : 0;
      const ky = dist > 0.01 ? Math.sin(angle) * clamped : 0;
      this.joyKnobEl.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

      if (dist < DEADZONE) {
        this.input.up = false;
        this.input.down = false;
        this.input.left = false;
        this.input.right = false;
        return;
      }
      const nx = dx / dist;
      const ny = dy / dist;
      this.input.right = nx > 0.32;
      this.input.left = nx < -0.32;
      this.input.down = ny > 0.32;
      this.input.up = ny < -0.32;
    };

    const resetStick = (): void => {
      this.joyPointerId = null;
      this.joyKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
      this.joyBaseEl.classList.remove('is-dragging');
      this.input.up = false;
      this.input.down = false;
      this.input.left = false;
      this.input.right = false;
    };

    this.joyBaseEl.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const rect = this.joyBaseEl.getBoundingClientRect();
      this.joyPointerId = ev.pointerId;
      this.joyOriginX = rect.left + rect.width * 0.5;
      this.joyOriginY = rect.top + rect.height * 0.5;
      this.joyBaseEl.classList.add('is-dragging');
      try {
        this.joyBaseEl.setPointerCapture(ev.pointerId);
      } catch {}
      updateVector(ev.clientX, ev.clientY);
    });

    this.joyBaseEl.addEventListener('pointermove', (ev) => {
      if (this.joyPointerId !== ev.pointerId) return;
      ev.preventDefault();
      updateVector(ev.clientX, ev.clientY);
    });

    this.joyBaseEl.addEventListener('pointerup', (ev) => {
      if (this.joyPointerId !== ev.pointerId) return;
      resetStick();
    });

    this.joyBaseEl.addEventListener('pointercancel', (ev) => {
      if (this.joyPointerId !== ev.pointerId) return;
      resetStick();
    });
  }

  private resetInputIfActive(): void {
    if (this.joyPointerId !== null) {
      this.joyPointerId = null;
      this.joyKnobEl.style.transform = 'translate3d(0px, 0px, 0)';
      this.joyBaseEl.classList.remove('is-dragging');
      this.input.up = false;
      this.input.down = false;
      this.input.left = false;
      this.input.right = false;
    }
  }

  public render(state: WorldState): void {
    const isCoarseTouch =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) &&
      window.innerWidth <= 1024;
    const enabled = Boolean(state.player.settings.enableTouchControls) || isCoarseTouch;
    const visible = state.started && enabled && state.activeModal === 'none';

    if (visible !== this.isTouchVisible) {
      this.isTouchVisible = visible;
      this.root.classList.toggle('is-hidden', !visible);
      document.body.classList.toggle('touch-mode-active', state.started && enabled);
      if (!visible) {
        this.resetInputIfActive();
      }
    } else if (!state.started || !enabled) {
      document.body.classList.remove('touch-mode-active');
    }

    if (!visible) return;

    const { player } = state;
    const cls = HERO_CLASSES[player.classId];
    if (this.lastClassId !== player.classId) {
      this.lastClassId = player.classId;
      for (let i = 0; i < this.skillRefs.length; i += 1) {
        const sk = cls.skills[i];
        if (!sk) continue;
        this.skillRefs[i].glyphEl.textContent = sk.iconGlyph;
        this.skillRefs[i].glyphEl.style.color = sk.accentColor;
      }
    }

    for (let i = 0; i < this.skillRefs.length; i += 1) {
      const sk = cls.skills[i];
      if (!sk) continue;
      const ref = this.skillRefs[i];
      const locked = player.level < sk.unlockLevel;
      const cd = player.skillCooldowns[sk.id] ?? 0;
      const noMana = player.mp < sk.manaCost;
      ref.btn.classList.toggle('is-locked', locked);
      ref.btn.classList.toggle('is-cooling', !locked && cd > 0.05);
      ref.btn.classList.toggle('is-no-mana', !locked && cd <= 0.05 && noMana);
      ref.cdEl.textContent = locked ? `L${sk.unlockLevel}` : cd > 0.05 ? `${cd.toFixed(1)}` : '';
    }

    this.hpCountEl.textContent = String(player.hpPotions);
    this.mpCountEl.textContent = String(player.mpPotions);
    this.autoBtn.classList.toggle('is-active', player.autoCombat);

    const hpPct = Math.max(0, Math.min(100, (player.hp / Math.max(1, player.stats.maxHp)) * 100));
    const mpPct = Math.max(0, Math.min(100, (player.mp / Math.max(1, player.stats.maxMp)) * 100));
    this.vitalHpFillEl.style.width = `${hpPct.toFixed(1)}%`;
    this.vitalHpTextEl.textContent = `生命 ${Math.ceil(player.hp)}/${player.stats.maxHp}`;
    this.vitalMpFillEl.style.width = `${mpPct.toFixed(1)}%`;
    this.vitalMpTextEl.textContent = `法力 ${Math.ceil(player.mp)}/${player.stats.maxMp}`;
  }
}
