import './ui/styles.css';
import {
  build,
  buildingAt,
  buildCost,
  canPlace,
  demolish,
  gridSize,
  tierOf,
  upgrade,
  upgradeHall,
} from './core/buildings';
import { addGold, doTap, getModifiers, tick } from './core/economy';
import { FixedStep } from './core/loop';
import { applyOffline, computeOffline, type OfflineGain } from './core/offline';
import { activeKingdom, createState, type GameState } from './core/state';
import { BALANCE } from './data/balance';
import type { BuildingId } from './data/buildings';
import { detectLang, fmt, setLang, t } from './i18n/i18n';
import { createPlatform } from './platform';
import { attachInput } from './render/input';
import { GameScene } from './render/scene';
import { SaveManager } from './save/save';
import { UI } from './ui/ui';

async function boot(): Promise<void> {
  const platform = createPlatform();
  try {
    await platform.init();
  } catch (e) {
    console.warn('platform init failed', e);
  }

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const scene = new GameScene(canvas);
  const resize = () => scene.resize(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', resize);
  scene.render(0);
  platform.firstFrame();

  const saves = new SaveManager(platform.storage);
  const loaded = await saves.load(Date.now()).catch(() => null);
  // Seed — только для новой игры; дальше PRNG живёт в сохранении.
  const state: GameState = loaded ?? createState(Math.imul(Date.now() | 0, 2654435761), Date.now());
  setLang(state.settings.lang ?? detectLang(platform.getLanguage()));
  scene.setShadows(state.settings.shadows);
  scene.sync(activeKingdom(state));

  let paused = false;
  let placing: BuildingId | null = null;
  let pending: { x: number; z: number } | null = null;
  let hiddenAt = 0;
  let pendingOffline: OfflineGain | null = null;

  const save = () =>
    saves.save(state, Date.now()).catch((e) => {
      console.warn('save failed', e);
      ui.toast(t('toast.saveError'));
    });

  const setPlacing = (type: BuildingId | null) => {
    placing = type;
    pending = null;
    scene.setGhost(null);
    ui.setPlacing(type);
  };

  const ui = new UI(document.getElementById('ui')!, {
    state: () => state,
    startPlacing: (type) => setPlacing(type),
    cancelPlacing: () => setPlacing(null),
    upgrade(id) {
      const r = upgrade(state, id);
      if (!r.ok) return;
      scene.sync(activeKingdom(state));
      const b = activeKingdom(state).buildings.find((x) => x.id === id)!;
      scene.bounce(id, r.tierUp ? 0.4 : 0.15);
      scene.puff(b, r.tierUp ? 14 : 3, r.tierUp ? 1 : 0.5);
      if (r.tierUp) {
        scene.coinBurst(b, 12, 0.8);
        ui.toast(t('toast.epoch', { name: t(`tier.${tierOf(b.level)}`) }), 'epoch');
      }
      ui.cardChanged();
      save();
    },
    demolish(id) {
      const b = activeKingdom(state).buildings.find((x) => x.id === id);
      if (!b || !demolish(state, id)) return;
      scene.puff(b, 10, 0.8);
      scene.sync(activeKingdom(state));
      ui.closeSheet();
      save();
    },
    upgradeHall() {
      const r = upgradeHall(state);
      if (!r.ok) return;
      const k = activeKingdom(state);
      const grew = scene.sync(k);
      scene.bounce('hall', 0.4);
      scene.coinBurst('hall', 20, 1.2);
      scene.puff('hall', r.tierUp ? 24 : 8, r.tierUp ? 1.4 : 1);
      if (r.tierUp) ui.toast(t('toast.hallEra', { name: t(`hallTier.${tierOf(k.hallLevel)}`) }), 'epoch');
      else ui.toast(t('toast.hallUp', { lv: k.hallLevel }));
      if (grew) {
        const n = gridSize(k.hallLevel);
        ui.toast(t('toast.landGrew', { n }));
      }
      ui.cardChanged();
      save();
    },
    setLang(l) {
      state.settings.lang = l;
      setLang(l);
      save();
    },
    play() {
      ui.hideOverlay();
      input.setEnabled(true);
      platform.gameplayStart();
      offerOffline(pendingOffline);
      pendingOffline = null;
    },
    openMenu() {
      setPlacing(null);
      input.setEnabled(false);
      platform.gameplayStop();
      ui.showMenu(true);
      save();
    },
  });

  const floatAt = { x: 0, y: 0 };
  const input = attachInput(canvas, {
    isHall: (x, y) => !placing && scene.pick(x, y)?.kind === 'hall',
    hallTap() {
      const r = doTap(state);
      scene.bounce('hall', r.crit ? 0.25 : 0.1);
      scene.coinBurst('hall', r.crit ? 8 : 2, r.crit ? 1.2 : 0.8);
      scene.toScreen(0, 2.2, 0, floatAt);
      // Разброс только косметический и на сохранение не влияет.
      ui.floater(floatAt.x + (Math.random() - 0.5) * 80, floatAt.y, '+' + fmt(r.gold), r.crit);
    },
    tap(x, y) {
      const p = scene.pick(x, y);
      if (placing) {
        if (p?.kind !== 'cell') return void ui.toast(t('build.noSpace'));
        const k = activeKingdom(state);
        const ok = canPlace(k, p.x, p.z);
        // Первый тап ставит призрак, второй по той же клетке — подтверждает.
        if (!pending || pending.x !== p.x || pending.z !== p.z || !ok) {
          pending = { x: p.x, z: p.z };
          scene.setGhost(placing, p.x, p.z, ok);
          if (!ok) ui.toast(t('build.noSpace'));
          return;
        }
        const type = placing;
        const b = build(state, type, p.x, p.z);
        if (!b) return void ui.toast(t('build.noGold'));
        scene.sync(k);
        scene.bounce(b.id, 0.3);
        scene.puff(b, 6, 0.7);
        ui.toast(t('toast.built', { name: t(`b.${type}.name`) }));
        save();
        if (k.gold >= buildCost(k, type, getModifiers(state))) {
          pending = null;
          scene.setGhost(null);
        } else setPlacing(null);
        return;
      }
      // Низкие модели (поле фермы) луч может пройти насквозь — смотрим и клетку под ним.
      const id =
        p?.kind === 'building'
          ? p.id
          : p?.kind === 'cell'
            ? buildingAt(activeKingdom(state), p.x, p.z)?.id
            : undefined;
      if (id !== undefined) {
        scene.bounce(id);
        ui.openCard(id);
      } else ui.closeSheet();
    },
    hover(x, y) {
      if (!placing) return;
      const p = scene.pick(x, y);
      if (p?.kind !== 'cell') return;
      pending = { x: p.x, z: p.z };
      scene.setGhost(placing, p.x, p.z, canPlace(activeKingdom(state), p.x, p.z));
    },
    pan: (dx, dy) => scene.camera.pan(dx, dy, canvas.clientWidth),
    zoom: (f) => scene.camera.zoomBy(f),
  });
  input.setEnabled(false);

  function offerOffline(g: OfflineGain | null): void {
    if (!g || g.gold + g.res < 1) return;
    input.setEnabled(false);
    ui.showOffline(g, () => {
      applyOffline(state, g);
      input.setEnabled(true);
      save();
    });
  }

  platform.onPause(() => {
    paused = true;
    input.setEnabled(false);
  });
  platform.onResume(() => {
    paused = false;
    input.setEnabled(true);
  });

  // Фон: логику не гоним, при возврате начисляем как офлайн.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      paused = true;
      save();
    } else {
      paused = false;
      if (hiddenAt) offerOffline(computeOffline(state, (Date.now() - hiddenAt) / 1000));
      hiddenAt = 0;
    }
  });
  window.addEventListener('pagehide', () => void save());

  if (import.meta.env.DEV) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'g') addGold(activeKingdom(state), 1e4);
      if (e.key === 'r') activeKingdom(state).res += 1e3;
    });
    Object.assign(window, { game: { state, scene } });
  }

  const loading = document.getElementById('loading')!;
  loading.style.opacity = '0';
  setTimeout(() => loading.remove(), 300);
  platform.loadingFinished();

  ui.showMenu(!!loaded);
  // Окно офлайна — после выхода из меню, чтобы не перекрывать его.
  pendingOffline = loaded ? computeOffline(state, (Date.now() - loaded.savedAt) / 1000) : null;

  const step = new FixedStep(BALANCE.tickHz);
  let last = performance.now();
  let uiAcc = 0;
  let saveAcc = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (!paused) {
      for (let n = step.advance(dt); n > 0; n--) tick(state, step.step);
      saveAcc += dt;
      if (saveAcc >= BALANCE.autosaveSec) {
        saveAcc = 0;
        save();
      }
    }
    uiAcc += dt;
    if (uiAcc >= 0.1) {
      uiAcc = 0;
      ui.update();
    }
    scene.render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((e) => console.error(e));
