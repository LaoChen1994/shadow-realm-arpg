import './ui/styles.css';
import { GameEngine } from './core/engine.ts';
import { SoundManager } from './render/audio.ts';
import { whenAssetsReady } from './render/gltfAssets.ts';
import { GameRenderer } from './render/renderer.ts';
import { HudView } from './ui/hud.ts';
import { ModalView } from './ui/modals.ts';
import { TouchControlsView } from './ui/touch.ts';
import type { GameActions, InputState, QaSceneId } from './shared/types.ts';

const VALID_QA_SCENES: Set<QaSceneId> = new Set([
  'title',
  'town',
  'combat',
  'loot',
  'inventory',
  'boss',
  'rift',
]);

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  const modalRoot = document.getElementById('modal-root');

  if (!canvas || !hudRoot || !modalRoot) {
    throw new Error('Missing required root DOM elements (#game-canvas, #hud-root, #modal-root)');
  }

  const engine = new GameEngine();
  const renderer = new GameRenderer(canvas);
  const sound = new SoundManager();

  const actions: GameActions = {
    startNewGame: (classId, heroName) => {
      sound.unlock();
      engine.startNewGame(classId, heroName);
    },
    continueSavedGame: () => {
      sound.unlock();
      return engine.continueSavedGame();
    },
    hasSavedGame: () => engine.hasSavedGame(),
    castSkill: (slotKey) => {
      sound.unlock();
      engine.castSkill(slotKey);
    },
    useHpPotion: () => {
      sound.unlock();
      engine.useHpPotion();
    },
    useMpPotion: () => {
      sound.unlock();
      engine.useMpPotion();
    },
    pickupNearbyLoot: () => {
      sound.unlock();
      engine.pickupNearbyLoot();
    },
    pickupLootById: (lootId) => {
      sound.unlock();
      engine.pickupLootById(lootId);
    },
    toggleAutoCombat: () => {
      sound.unlock();
      engine.toggleAutoCombat();
    },
    teleportToZone: (zoneId) => {
      sound.unlock();
      engine.teleportToZone(zoneId);
    },
    openModal: (modal) => {
      sound.unlock();
      engine.openModal(modal);
    },
    closeModal: () => engine.closeModal(),
    equipItem: (itemId) => {
      sound.unlock();
      engine.equipItem(itemId);
    },
    unequipSlot: (slot) => engine.unequipSlot(slot),
    sellItem: (itemId) => {
      sound.unlock();
      engine.sellItem(itemId);
    },
    toggleLockItem: (itemId) => engine.toggleLockItem(itemId),
    sortInventory: () => engine.sortInventory(),
    salvageLowRarity: (maxRarity) => {
      sound.unlock();
      return engine.salvageLowRarity(maxRarity);
    },
    enhanceEquipped: (slot) => {
      sound.unlock();
      return engine.enhanceEquipped(slot);
    },
    reforgeEquipped: (slot) => {
      sound.unlock();
      return engine.reforgeEquipped(slot);
    },
    socketGem: (slot, socketIndex, gem) => {
      sound.unlock();
      return engine.socketGem(slot, socketIndex, gem);
    },
    unsocketGem: (slot, socketIndex) => {
      sound.unlock();
      return engine.unsocketGem(slot, socketIndex);
    },
    extractLegendaryPower: (itemId) => {
      sound.unlock();
      return engine.extractLegendaryPower(itemId);
    },
    toggleKanaiPower: (effect) => {
      sound.unlock();
      return engine.toggleKanaiPower(effect);
    },
    buyPotion: (kind, qty) => {
      sound.unlock();
      return engine.buyPotion(kind, qty);
    },
    allocateAttr: (attr) => {
      sound.unlock();
      return engine.allocateAttr(attr);
    },
    upgradeTalent: (talentId) => {
      sound.unlock();
      return engine.upgradeTalent(talentId);
    },
    resetTalents: () => {
      sound.unlock();
      return engine.resetTalents();
    },
    upgradeSkillNode: (nodeId) => {
      sound.unlock();
      return engine.upgradeSkillNode(nodeId);
    },
    resetSkillTree: () => {
      sound.unlock();
      return engine.resetSkillTree();
    },
    exportSkillBuildCode: () => engine.exportSkillBuildCode(),
    importSkillBuildCode: (code) => {
      sound.unlock();
      return engine.importSkillBuildCode(code);
    },
    openStoryDialog: () => {
      sound.unlock();
      engine.openStoryDialog();
    },
    advanceStory: () => {
      sound.unlock();
      return engine.advanceStory();
    },
    equipTitle: (titleId) => {
      sound.unlock();
      return engine.equipTitle(titleId);
    },
    updateSettings: (patch) => engine.updateSettings(patch),
    claimQuest: (questId) => {
      sound.unlock();
      return engine.claimQuest(questId);
    },
    brewAlchemyRecipe: (recipeId) => {
      sound.unlock();
      return engine.brewAlchemyRecipe(recipeId);
    },
    claimAchievement: (achievementId) => {
      sound.unlock();
      return engine.claimAchievement(achievementId);
    },
    reelFishing: () => {
      sound.unlock();
      return engine.reelFishing();
    },
    cancelFishing: () => {
      sound.unlock();
      engine.cancelFishing();
    },
    buyTavernMeal: (mealId) => {
      sound.unlock();
      return engine.buyTavernMeal(mealId);
    },
    claimTavernBounty: () => {
      sound.unlock();
      return engine.claimTavernBounty();
    },
    rerollTavernBounty: () => {
      sound.unlock();
      return engine.rerollTavernBounty();
    },
    interactNearestNpc: () => {
      sound.unlock();
      return engine.interactNearestNpc();
    },
    enterRift: (tier) => {
      sound.unlock();
      engine.enterRift(tier);
    },
    enterDemonSquare: () => {
      sound.unlock();
      engine.enterDemonSquare();
    },
    exitRift: () => {
      sound.unlock();
      engine.exitRift();
    },
    forgeNextWingTier: () => {
      sound.unlock();
      return engine.forgeNextWingTier();
    },
    registerAccount: (username, password) => engine.registerAccount(username, password),
    loginAccount: (username, password) => engine.loginAccount(username, password),
    logoutAccount: () => engine.logoutAccount(),
    syncCloudSaveNow: () => engine.syncCloudSaveNow(true),
    refreshLeaderboard: () => engine.refreshLeaderboard(),
    inspectLeaderboardHero: (username) => engine.inspectLeaderboardHero(username),
    clearInspectedHero: () => engine.clearInspectedHero(),
    refreshMarket: () => engine.refreshMarket(),
    listItemOnMarket: (itemId, price) => {
      sound.unlock();
      return engine.listItemOnMarket(itemId, price);
    },
    buyMarketListing: (listingId) => {
      sound.unlock();
      return engine.buyMarketListing(listingId);
    },
    cancelMarketListing: (listingId) => {
      sound.unlock();
      return engine.cancelMarketListing(listingId);
    },
    claimMarketGold: () => {
      sound.unlock();
      return engine.claimMarketGold();
    },
    sendWorldChat: (text) => engine.sendWorldChat(text),
    refreshWorldBoss: () => engine.refreshWorldBoss(),
    attackWorldBoss: () => {
      sound.unlock();
      return engine.attackWorldBoss();
    },
    claimWorldBossReward: () => {
      sound.unlock();
      return engine.claimWorldBossReward();
    },
    refreshGuilds: () => engine.refreshGuilds(),
    createGuild: (name, tag, notice) => {
      sound.unlock();
      return engine.createGuild(name, tag, notice);
    },
    joinGuild: (guildId) => {
      sound.unlock();
      return engine.joinGuild(guildId);
    },
    leaveGuild: () => {
      sound.unlock();
      return engine.leaveGuild();
    },
    donateGuild: () => {
      sound.unlock();
      return engine.donateGuild();
    },
    selectCharacterSlot: (slotId) => {
      sound.unlock();
      return engine.selectCharacterSlot(slotId);
    },
    createCharacterInSlot: (slotId, classId, heroName) => {
      sound.unlock();
      engine.createCharacterInSlot(slotId, classId, heroName);
    },
    deleteCharacterSlot: (slotId) => engine.deleteCharacterSlot(slotId),
    returnToCharacterSelect: () => engine.returnToCharacterSelect(),
    depositToStash: (itemId) => {
      sound.unlock();
      return engine.depositToStash(itemId);
    },
    withdrawFromStash: (itemId) => {
      sound.unlock();
      return engine.withdrawFromStash(itemId);
    },
    resetSaveAndReturnTitle: () => engine.resetSaveAndReturnTitle(),
    toggleMute: () => {
      sound.unlock();
      const muted = sound.toggleMute();
      if (engine.isMuted() !== muted) {
        engine.toggleMute();
      }
      return muted;
    },
    isMuted: () => sound.isMuted(),
  };

  const hud = new HudView(hudRoot, actions);
  const modals = new ModalView(modalRoot, actions);

  const input: InputState = {
    up: false,
    down: false,
    left: false,
    right: false,
    mouseWorldX: 760,
    mouseWorldY: 740,
    mouseDown: false,
  };

  const touchControls = new TouchControlsView(hudRoot, actions, input, () => {
    sound.unlock();
    const st = engine.getState();
    const p = st.player;
    const tx = p.x + Math.cos(p.facing) * 140;
    const ty = p.y + Math.sin(p.facing) * 140;
    engine.handleWorldClick(tx, ty);
  });

  let lastMouseScreenX = window.innerWidth * 0.5;
  let lastMouseScreenY = window.innerHeight * 0.5;

  const isTypingInInput = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  };

  window.addEventListener('resize', () => {
    renderer.resize();
  });

  window.addEventListener('keydown', (e) => {
    if (isTypingInInput(e.target)) return;
    sound.unlock();
    const state = engine.getState();

    if (e.key === 'Escape') {
      if (state.activeModal !== 'none') {
        engine.closeModal();
        e.preventDefault();
      } else if (state.fishing?.active) {
        engine.cancelFishing();
        e.preventDefault();
      }
      return;
    }

    if (!state.started) return;

    const key = e.key.toLowerCase();
    if (key === 'w' || e.key === 'ArrowUp') {
      input.up = true;
      return;
    }
    if (key === 's' || e.key === 'ArrowDown') {
      input.down = true;
      return;
    }
    if (key === 'a' || e.key === 'ArrowLeft') {
      input.left = true;
      return;
    }
    if (key === 'd' || e.key === 'ArrowRight') {
      input.right = true;
      return;
    }

    if (e.repeat) return;

    if (key === 'i' || key === 'b') {
      engine.openModal(state.activeModal === 'inventory' ? 'none' : 'inventory');
      e.preventDefault();
      return;
    }
    if (key === 'c') {
      engine.openModal(state.activeModal === 'character' ? 'none' : 'character');
      e.preventDefault();
      return;
    }
    if (key === 'k') {
      engine.openModal(state.activeModal === 'skilltree' ? 'none' : 'skilltree');
      e.preventDefault();
      return;
    }
    if (key === 'j') {
      engine.openModal(state.activeModal === 'story' ? 'none' : 'story');
      e.preventDefault();
      return;
    }
    if (key === 'm') {
      engine.openModal(state.activeModal === 'worldmap' ? 'none' : 'worldmap');
      e.preventDefault();
      return;
    }
    if (key === 'r') {
      engine.openModal(state.activeModal === 'rift' ? 'none' : 'rift');
      e.preventDefault();
      return;
    }
    if (key === 'l') {
      engine.openModal(state.activeModal === 'alchemy' ? 'none' : 'alchemy');
      e.preventDefault();
      return;
    }
    if (key === 'u') {
      engine.openModal(state.activeModal === 'achievements' ? 'none' : 'achievements');
      e.preventDefault();
      return;
    }
    if (key === 'o') {
      engine.openModal(state.activeModal === 'settings' ? 'none' : 'settings');
      e.preventDefault();
      return;
    }
    if (key === 'l') {
      const next = state.activeModal === 'leaderboard' ? 'none' : 'leaderboard';
      engine.openModal(next);
      if (next === 'leaderboard') {
        void engine.refreshLeaderboard();
      }
      e.preventDefault();
      return;
    }
    if (key === 'p') {
      const next = state.activeModal === 'market' ? 'none' : 'market';
      engine.openModal(next);
      if (next === 'market') {
        void engine.refreshMarket();
      }
      e.preventDefault();
      return;
    }
    if (key === 'v') {
      const next = state.activeModal === 'worldboss' ? 'none' : 'worldboss';
      engine.openModal(next);
      if (next === 'worldboss') {
        void engine.refreshWorldBoss();
      }
      e.preventDefault();
      return;
    }
    if (key === 'g') {
      const next = state.activeModal === 'guild' ? 'none' : 'guild';
      engine.openModal(next);
      if (next === 'guild') {
        void engine.refreshGuilds();
      }
      e.preventDefault();
      return;
    }

    // Do not cast combat actions while a modal is open
    if (state.activeModal !== 'none') return;

    if (key === '1' || key === '2' || key === '3' || key === '4') {
      engine.castSkill(key);
      e.preventDefault();
    } else if (key === 'q') {
      engine.useHpPotion();
      e.preventDefault();
    } else if (key === 'e') {
      engine.useMpPotion();
      e.preventDefault();
    } else if (e.code === 'Space') {
      if (state.fishing?.active) {
        engine.reelFishing();
      } else {
        engine.pickupNearbyLoot();
      }
      e.preventDefault();
    } else if (key === 'f') {
      if (state.fishing?.active) {
        engine.reelFishing();
      } else if (!engine.interactNearestNpc()) {
        engine.pickupNearbyLoot();
      }
      e.preventDefault();
    } else if (key === 't') {
      engine.teleportToZone('sanctuary');
      e.preventDefault();
    } else if (key === 'z') {
      engine.toggleAutoCombat();
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w' || e.key === 'ArrowUp') input.up = false;
    if (key === 's' || e.key === 'ArrowDown') input.down = false;
    if (key === 'a' || e.key === 'ArrowLeft') input.left = false;
    if (key === 'd' || e.key === 'ArrowRight') input.right = false;
  });

  window.addEventListener('blur', () => {
    input.up = false;
    input.down = false;
    input.left = false;
    input.right = false;
    input.mouseDown = false;
    engine.saveGame();
  });

  window.addEventListener('beforeunload', (e) => {
    engine.saveGame();
    engine.flushCloudSaveKeepalive();
    if (engine.shouldPromptBeforeUnload()) {
      const leaveMsg = '您的冒险进度正在自动保存中，确定要离开遗忘圣域吗？';
      e.preventDefault();
      e.returnValue = leaveMsg;
      return leaveMsg;
    }
    return undefined;
  });

  window.addEventListener('pagehide', () => {
    engine.saveGame();
    engine.flushCloudSaveKeepalive();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      engine.saveGame();
      engine.flushCloudSaveKeepalive();
    }
  });

  window.addEventListener('online', () => {
    void engine.reconcileOnReconnect();
  });

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    lastMouseScreenX = e.clientX - rect.left;
    lastMouseScreenY = e.clientY - rect.top;
    const worldPos = renderer.screenToWorld(lastMouseScreenX, lastMouseScreenY);
    input.mouseWorldX = worldPos.x;
    input.mouseWorldY = worldPos.y;
  });

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    sound.unlock();
    const state = engine.getState();
    if (!state.started || state.activeModal !== 'none') return;

    const rect = canvas.getBoundingClientRect();
    lastMouseScreenX = e.clientX - rect.left;
    lastMouseScreenY = e.clientY - rect.top;
    const worldPos = renderer.screenToWorld(lastMouseScreenX, lastMouseScreenY);
    input.mouseWorldX = worldPos.x;
    input.mouseWorldY = worldPos.y;
    input.mouseDown = true;
    engine.handleWorldClick(worldPos.x, worldPos.y);
  });

  window.addEventListener('mouseup', () => {
    input.mouseDown = false;
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  // Deterministic QA entry hook (?qa-scene=title|town|combat|loot|inventory|boss)
  const params = new URLSearchParams(window.location.search);
  const qaScene = params.get('qa-scene') as QaSceneId | null;
  if (qaScene && VALID_QA_SCENES.has(qaScene)) {
    engine.applyQaScene(qaScene);
  } else {
    void engine.bootstrapAccountSession();
    window.setInterval(() => {
      if (engine.getState().started) {
        void engine.pollWorldPresence();
      }
    }, 1200);
  }

  // Expose lightweight QA/debug handle
  (window as unknown as Record<string, unknown>).__SHADOW_REALM__ = {
    getState: () => engine.getState(),
    applyQaScene: (scene: QaSceneId) => engine.applyQaScene(scene),
    whenAssetsReady: (timeoutMs?: number) => whenAssetsReady(timeoutMs),
    setCameraZoom: (zoom: number) => renderer.setCameraZoom(zoom),
    shouldPromptBeforeUnload: () => engine.shouldPromptBeforeUnload(),
    hasUnsavedCloudChanges: () => engine.hasUnsavedCloudChanges(),
    actions,
  };

  renderer.resize();

  let lastTime = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const worldPos = renderer.screenToWorld(lastMouseScreenX, lastMouseScreenY);
    input.mouseWorldX = worldPos.x;
    input.mouseWorldY = worldPos.y;

    const state = engine.getState();
    const shouldFreezeForQa = Boolean(qaScene && (qaScene === 'combat' || qaScene === 'loot' || qaScene === 'boss' || qaScene === 'rift'));
    engine.update(shouldFreezeForQa ? 0.002 : dt, input);

    const soundEvents = engine.drainSoundQueue();
    for (const ev of soundEvents) {
      sound.play(ev);
    }

    renderer.render(state);
    hud.render(state);
    touchControls.render(state);
    modals.render(state);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
