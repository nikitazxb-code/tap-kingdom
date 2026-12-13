import './ui/styles.css';
import {
  build,
  buildingNear,
  buildCost,
  demolish,
  freePlots,
  nearestFreePlot,
  plotOf,
  tierOf,
  upgrade,
  upgradeHall,
} from './core/buildings';
import { getLayout, wallKind } from './core/layout';
import { WALL_STAGES } from './data/balance';
import { addGold, doTap, getModifiers, tick } from './core/economy';
import { claimEncounter, stepEncounters, tapResident } from './core/encounters';
import { foundKingdom, nextLocation, switchKingdom } from './core/kingdoms';
import { addDouble, advanceTutorial, checkAchievements, claimDaily, claimGift, localDay } from './core/meta';
import { TUTORIAL } from './data/meta';
import { LOCATIONS } from './data/kingdoms';
import { isNight, skipTime } from './core/daynight';
import { FixedStep, frameGap } from './core/loop';
import { SEASON_SEC, seasonAt, seasonIndex } from './core/seasons';
import { TIME } from './data/time';
import { applyOffline, computeOffline, type OfflineGain } from './core/offline';
import { activeKingdom, createKingdom, createState, type GameState } from './core/state';
import { BALANCE } from './data/balance';
import type { BuildingId } from './data/buildings';
import { detectLang, fmt, setLang, t, tList } from './i18n/i18n';
import { initPlatform } from './platform';
import { GameAudio } from './audio/audio';
import { setClickSound } from './ui/dom';
import { canInterstitial, createPacing, noteAd, noteTap } from './core/ads';
import { DETAIL_LEVELS, FpsGovernor, startLevel } from './core/autoquality';
import { attachInput } from './render/input';
import { GameScene } from './render/scene';
import { SaveManager } from './save/save';
import { rewardText, UI } from './ui/ui';

/** Сколько реплик жителей в i18n (quip.0…quip.N-1). */
const QUIPS = 12;
const MEME_CHANCE = 0.3;

async function boot(): Promise<void> {
  const platform = await initPlatform();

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
  // «Авто» регулирует детализацию по FPS; ручные уровни фиксированы.
  let governor = new FpsGovernor(startLevel(state.settings.quality));
  const applyGraphics = () => scene.setDetail(DETAIL_LEVELS[governor.level], state.settings.shadows);
  applyGraphics();
  scene.sync(activeKingdom(state));

  const audio = new GameAudio();
  audio.setVolumes(state.settings.sound, state.settings.music);
  // Контекст — только после жеста; повторные вызовы снимают iOS-«прерывание».
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const)
    window.addEventListener(ev, audio.unlock, { capture: true, passive: true });
  audio.mute('platform', !platform.audioEnabled());
  platform.onAudioChange((on) => audio.mute('platform', !on));
  setClickSound(() => audio.play('ui'));

  // Логика стоит, пока идёт реклама или игра свёрнута; свёрнутая — ещё и не рисуется.
  let adPaused = false;
  let hidden = false;
  let playing = false;
  let adBusy = false;
  const pacing = createPacing(Date.now());
  let placing: BuildingId | null = null;
  let pending: number | null = null; // индекс участка под призраком
  let hiddenAt = 0;
  let pendingOffline: OfflineGain | null = null;

  const save = () =>
    saves.save(state, Date.now()).catch((e) => {
      console.warn('save failed', e);
      ui.toast(t('toast.saveError'));
    });

  const showFreePlots = () => {
    const k = activeKingdom(state);
    const plots = getLayout(k.location).plots;
    scene.showPlots(placing ? freePlots(k).map((i) => plots[i]) : null);
  };

  const setPlacing = (type: BuildingId | null) => {
    placing = type;
    pending = null;
    scene.setGhost(null);
    showFreePlots();
    ui.setPlacing(type);
  };

  /** Призрак на ближайшем свободном участке; возвращает индекс участка. */
  const ghostAt = (sx: number, sy: number): number | null => {
    const g = scene.groundAt(sx, sy);
    const k = activeKingdom(state);
    const i = g ? nearestFreePlot(k, g.x, g.z) : null;
    const p = i === null ? null : plotOf(k, i)!;
    if (p) scene.setGhost(placing, p.x, p.z, p.rot, true);
    else if (g) scene.setGhost(placing, g.x, g.z, 0, false);
    return i;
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
      audio.play(r.tierUp ? 'epoch' : 'upgrade');
      if (r.tierUp) {
        scene.coinBurst(b, 12, 0.8);
        ui.toast(t('toast.epoch', { name: t(`tier.${tierOf(b.level)}`) }), 'epoch');
      }
      ui.cardChanged();
      save();
      if (r.tierUp) void maybeInterstitial();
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
      audio.play(r.tierUp ? 'epoch' : 'upgrade');
      scene.puff('hall', r.tierUp ? 24 : 8, r.tierUp ? 1.4 : 1);
      if (r.tierUp) ui.toast(t('toast.hallEra', { name: t(`hallTier.${tierOf(k.hallLevel)}`) }), 'epoch');
      else ui.toast(t('toast.hallUp', { lv: k.hallLevel }));
      if (grew) ui.toast(t('toast.landGrew'));
      if (r.tierUp) void maybeInterstitial();
      const stage = WALL_STAGES.findIndex((w) => w.start === k.hallLevel);
      if (stage >= 0) ui.toast(t('toast.wallStage', { name: t(`wall.${WALL_STAGES[stage].id}`) }));
      else if (wallKind(k.hallLevel, 0.99) !== wallKind(k.hallLevel - 1, 0.99)) ui.toast(t('toast.wallDone'));
      ui.cardChanged();
      save();
    },
    setLang(l) {
      state.settings.lang = l;
      setLang(l);
      save();
    },
    play: () => resumeGame(),
    openKingdoms: () => openScreen((back) => ui.showKingdoms(back)),
    fly(out) {
      if (out) scene.camera.flyTo(3);
      else scene.camera.flyTo(1, 3.4);
    },
    openScreen,
    today: () => localDay(Date.now(), new Date().getTimezoneOffset()),
    hasAds: () => platform.hasAds,
    claimDaily() {
      const v = claimDaily(state, localDay(Date.now(), new Date().getTimezoneOffset()));
      if (!v) return;
      audio.play('coin');
      ui.toast(t('toast.daily', { v: rewardText(v) }), 'epoch');
      save();
    },
    async watchAd() {
      // Рекламу показывает платформа; игра в это время стоит (onPause/onResume).
      if (adBusy) return false;
      adBusy = true;
      const ok = await platform.showRewarded().catch(() => false);
      adBusy = false;
      noteAd(pacing, Date.now());
      return ok === true;
    },
    rewardDouble() {
      addDouble(state);
      ui.toast(t('toast.double'), 'epoch');
      save();
    },
    rewardGift() {
      const v = claimGift(state);
      if (!v) return;
      scene.coinBurst('hall', 16, 1.2);
      audio.play('coin');
      ui.toast(t('toast.gift', { v: rewardText(v) }), 'epoch');
      save();
    },
    setSettings(patch) {
      Object.assign(state.settings, patch);
      if (patch.quality) governor = new FpsGovernor(startLevel(patch.quality));
      applyGraphics();
      audio.setVolumes(state.settings.sound, state.settings.music);
      save();
    },
    resetProgress() {
      // Настройки и язык — не прогресс, их оставляем.
      const settings = state.settings;
      Object.assign(state, createState(Math.imul(Date.now() | 0, 2654435761), Date.now()), { settings });
      setPlacing(null);
      pendingOffline = null;
      scene.sync(activeKingdom(state));
      ui.showMenu(false);
      save();
    },
    seasonViewed() {
      state.stats.seasonViews++;
    },
    skipTutorial() {
      state.tutorial = TUTORIAL.length;
      save();
    },
    foundKingdom() {
      const r = foundKingdom(state);
      if (!r.ok) return;
      const k = activeKingdom(state);
      enterKingdom();
      const name = t(`loc.${LOCATIONS[k.location].id}.name`);
      audio.play('epoch');
      ui.toast(t('toast.founded', { name }), 'epoch');
      if (r.renown > 0)
        ui.toast(t('toast.renown', { n: r.renown, p: Math.round(state.renown * BALANCE.renownBonus * 100) }));
    },
    switchKingdom(i) {
      if (!switchKingdom(state, i)) return;
      enterKingdom();
      ui.toast(t('toast.switched', { name: t(`loc.${LOCATIONS[activeKingdom(state).location].id}.name`) }));
    },
    openMenu() {
      setPlacing(null);
      input.setEnabled(false);
      setPlaying(false);
      ui.showMenu(true);
      save();
    },
  });

  function openScreen(show: (back: () => void) => void): void {
    setPlacing(null);
    input.setEnabled(false);
    setPlaying(false);
    show(() => resumeGame());
  }

  function setPlaying(on: boolean): void {
    if (on === playing) return;
    playing = on;
    if (on) platform.gameplayStart();
    else platform.gameplayStop();
  }

  /** Закрыли меню/экран — естественная пауза, тут допустим interstitial. */
  function resumeGame(): void {
    ui.hideOverlay();
    input.setEnabled(true);
    setPlaying(true);
    offerOffline(pendingOffline);
    pendingOffline = null;
    void maybeInterstitial();
  }

  /** Только на естественных паузах и по правилам data/ads.ts; ошибка рекламы игру не держит. */
  async function maybeInterstitial(): Promise<void> {
    const now = Date.now();
    if (!platform.hasAds || adBusy || hidden || !canInterstitial(pacing, now)) return;
    adBusy = true;
    noteAd(pacing, now);
    const was = playing;
    setPlaying(false);
    await platform.showInterstitial().catch(() => undefined);
    adBusy = false;
    if (was) setPlaying(true);
  }

  /** После основания/перехода: новый город на сцене, сразу в игру. */
  function enterKingdom(): void {
    const k = activeKingdom(state);
    scene.sync(k);
    scene.puff('hall', 16, 1.2);
    resumeGame();
    save();
  }

  const floatAt = { x: 0, y: 0 };
  const input = attachInput(canvas, {
    isHall: (x, y) => !placing && scene.pick(x, y)?.kind === 'hall',
    hallTap() {
      noteTap(pacing, Date.now());
      const r = doTap(state);
      audio.play(r.crit ? 'crit' : 'tap');
      if (r.crit && state.settings.vibration) navigator.vibrate?.(25);
      scene.bounce('hall', r.crit ? 0.25 : 0.1);
      scene.coinBurst('hall', r.crit ? 8 : 2, r.crit ? 1.2 : 0.8);
      scene.toScreen(0, 2.2, 0, floatAt);
      // Разброс только косметический и на сохранение не влияет.
      ui.floater(floatAt.x + (Math.random() - 0.5) * 80, floatAt.y, '+' + fmt(r.gold), r.crit);
    },
    tap(x, y) {
      noteTap(pacing, Date.now());
      const p = scene.pick(x, y);
      if (!placing && p?.kind === 'encounter') {
        const at = scene.encounterAt();
        const c = claimEncounter(state);
        if (!c || !at) return;
        scene.coinBurstAt(at.x, at.z, c.gold > 0 ? 16 : 6, 1.1);
        audio.play('coin');
        scene.toScreen(at.x, 1.2, at.z, floatAt);
        if (c.gold > 0) ui.floater(floatAt.x, floatAt.y, '+' + fmt(c.gold), true);
        ui.toast(t(`event.${c.type}.claim`, { g: fmt(c.gold) }), 'epoch');
        scene.setEncounter(null);
        save();
        return;
      }
      if (!placing && p?.kind === 'resident') {
        scene.hopResident();
        audio.voice();
        const gold = tapResident(state);
        scene.toScreen(p.x, 0.6, p.z, floatAt);
        // Реплика — косметика, поэтому обычный Math.random.
        // Иногда вместо обычной реплики — мем на языке игрока.
        const memes = tList('meme');
        const line =
          memes.length && Math.random() < MEME_CHANCE
            ? memes[Math.floor(Math.random() * memes.length)]
            : t(`quip.${Math.floor(Math.random() * QUIPS)}`);
        ui.bubble(floatAt.x, floatAt.y - 24, line);
        if (gold > 0) ui.floater(floatAt.x, floatAt.y - 100, '+' + fmt(gold), false);
        return;
      }
      if (placing) {
        const plot = ghostAt(x, y);
        if (plot === null) return void ui.toast(t('build.noSpace'));
        // Первый тап ставит призрак, второй по тому же участку — подтверждает.
        if (pending !== plot) {
          pending = plot;
          return;
        }
        const k = activeKingdom(state);
        const type = placing;
        const b = build(state, type, plot);
        if (!b) return void ui.toast(t('build.noGold'));
        scene.sync(k);
        scene.bounce(b.id, 0.3);
        scene.puff(b, 6, 0.7);
        audio.play('build');
        ui.toast(t('toast.built', { name: t(`b.${type}.name`) }));
        save();
        if (k.gold >= buildCost(k, type, getModifiers(state))) {
          pending = null;
          scene.setGhost(null);
          showFreePlots();
        } else setPlacing(null);
        return;
      }
      // Низкие модели (поле фермы) луч может пройти насквозь — ищем здание рядом с точкой.
      const id =
        p?.kind === 'building'
          ? p.id
          : p?.kind === 'ground'
            ? buildingNear(activeKingdom(state), p.x, p.z)?.id
            : undefined;
      if (id !== undefined) {
        scene.bounce(id);
        ui.openCard(id);
      } else ui.closeSheet();
    },
    hover(x, y) {
      if (!placing) return;
      pending = ghostAt(x, y);
    },
    pan: (dx, dy) => scene.camera.pan(dx, dy, canvas.clientWidth),
    zoom: (f) => scene.camera.zoomBy(f),
  });
  input.setEnabled(false);

  function offerOffline(g: OfflineGain | null): void {
    if (!g || g.gold + g.res < 1) return;
    input.setEnabled(false);
    ui.showOffline(g, (mult) => {
      applyOffline(state, g, mult);
      input.setEnabled(true);
      save();
    });
  }

  platform.onPause(() => {
    adPaused = true;
    audio.mute('ad', true);
    input.setEnabled(false);
  });
  platform.onResume(() => {
    adPaused = false;
    audio.mute('ad', false);
    // Реклама из окна бонусов/офлайна: окно ещё открыто — карта не должна ловить тапы.
    input.setEnabled(!ui.overlayOpen);
  });

  // Фон: логику не гоним, при возврате начисляем как офлайн. События могут прийти
  // дважды (SDK + Page Visibility), поэтому обработчики идемпотентны.
  platform.onHidden(() => {
    if (hidden) return;
    hidden = true;
    audio.mute('hidden', true);
    hiddenAt = Date.now();
    save();
  });
  platform.onVisible(() => {
    if (!hidden) return;
    hidden = false;
    governor.reset();
    audio.mute('hidden', false);
    const away = (Date.now() - hiddenAt) / 1000;
    hiddenAt = 0;
    last = performance.now();
    offerOffline(computeOffline(state, away));
    skipTime(state, away);
  });
  window.addEventListener('pagehide', () => void save());

  if (import.meta.env.DEV) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'g') addGold(activeKingdom(state), 1e4);
      if (e.key === 'r') activeKingdom(state).res += 1e3;
      // Перемотка часов мира: n — полсуток, m — сезон.
      if (e.key === 'n') state.clock += TIME.daySec / 2;
      if (e.key === 'm') state.clock += SEASON_SEC;
      // k — основать все оставшиеся локации разом, чтобы осмотреть их без прохождения.
      if (e.key === 'k') {
        for (let loc = nextLocation(state); loc !== null; loc = nextLocation(state))
          state.kingdoms.push(createKingdom(loc, 1e6));
        save();
        ui.toast(t('toast.founded', { name: t(`loc.${LOCATIONS[state.kingdoms.length - 1].id}.name`) }));
      }
    });
    Object.assign(window, { game: { state, scene, ui, audio, offer: offerOffline } });
  }

  const loading = document.getElementById('loading')!;
  loading.style.opacity = '0';
  setTimeout(() => loading.remove(), 300);
  platform.loadingFinished();

  ui.showMenu(!!loaded);
  // Окно офлайна — после выхода из меню, чтобы не перекрывать его.
  const away = loaded ? (Date.now() - loaded.savedAt) / 1000 : 0;
  pendingOffline = loaded ? computeOffline(state, away) : null;
  skipTime(state, away);
  let season = seasonIndex(state.clock);

  // Догоняем до порога офлайна целиком: тик дешёвый, 300 шагов — доли миллисекунды.
  const step = new FixedStep(BALANCE.tickHz, Math.ceil(BALANCE.offlineMinSeconds * BALANCE.tickHz));
  let last = performance.now();
  let uiAcc = 0;
  let metaAcc = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;
  let saveAcc = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    // YouTube требует остановить всё исполнение на паузе платформы.
    if (hidden) return;
    const gap = frameGap((now - last) / 1000, BALANCE.offlineMinSeconds);
    const dt = Math.min(0.25, gap.tick);
    last = now;
    const paused = adPaused;
    if (!paused && gap.away > 0) {
      offerOffline(computeOffline(state, gap.away));
      skipTime(state, gap.away);
    }
    if (!paused) {
      for (let n = step.advance(gap.tick); n > 0; n--) {
        tick(state, step.step);
        const c = stepEncounters(state);
        if (c.spawned) {
          audio.play('event');
          ui.toast(t(`event.${c.spawned.type}.appear`));
        }
      }
      const si = seasonIndex(state.clock);
      if (si !== season) {
        season = si;
        audio.play('season');
        ui.seasonChanged();
      }
      scene.setEncounter(state.encounter);
      saveAcc += dt;
      if (saveAcc >= BALANCE.autosaveSec) {
        saveAcc = 0;
        save();
      }
    }
    metaAcc += dt;
    if (!paused && metaAcc >= 1) {
      metaAcc = 0;
      for (const u of checkAchievements(state)) {
        ui.toast(
          t('toast.achievement', { name: t(`ach.list.${u.def.id}.name`) }) + ' ' + rewardText(u.value),
          'epoch',
        );
        save();
      }
      if (advanceTutorial(state)) ui.tutorialChanged();
    }
    fpsFrames++;
    fpsAcc += dt;
    if (fpsAcc >= 0.5) {
      const fps = fpsFrames / fpsAcc;
      ui.setFps(fps);
      // Меню и реклама — не показатель: там рисуется то же, но игрок не играет.
      if (state.settings.quality === 'auto' && playing && !adPaused && governor.sample(fps)) applyGraphics();
      fpsFrames = 0;
      fpsAcc = 0;
    }
    uiAcc += dt;
    if (uiAcc >= 0.1) {
      uiAcc = 0;
      ui.update();
    }
    scene.setClock(state.clock);
    audio.update(isNight(state.clock), seasonAt(state.clock).id === 'winter');
    // Карта земель закрывает экран целиком — сцену под ней не рисуем.
    if (!ui.sceneCovered) scene.render(dt);
  };
  requestAnimationFrame(frame);
}

boot().catch((e) => console.error(e));
