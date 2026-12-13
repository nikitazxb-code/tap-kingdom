import {
  buildCost,
  countOf,
  demolishRefund,
  hallBlock,
  hallBuildingsRequired,
  hallUpgradeCost,
  isUnlocked,
  maxBuildingLevel,
  upgradeBlock,
  upgradeCost,
  type Cost,
  nextTierLevel,
  tierOf,
  unlocksAt,
} from '../core/buildings';
import {
  computeRates,
  getModifiers,
  levelFactor,
  population,
  totalRates,
  tributeRate,
} from '../core/economy';
import { kingdomAt, nextLocation, renownGain, settleBlock, settleCost } from '../core/kingdoms';
import {
  dailyStatus,
  doubleLeft,
  giftLeft,
  giftValue,
  metric,
  rewardValue,
  tutorialStep,
  type RewardValue,
} from '../core/meta';
import { ACHIEVEMENTS, BONUS, DAILY } from '../data/meta';
import type { Quality, Settings } from '../core/state';
import { version } from '../../package.json';
import { LOCATIONS, SETTLE, type LocationDef } from '../data/kingdoms';
import { skyAt } from '../core/daynight';
import { tapBuffLeft } from '../core/encounters';
import { nextSeason, seasonAt, seasonLeft } from '../core/seasons';
import { TIME, type SeasonDef } from '../data/time';
import { ENCOUNTER } from '../data/encounters';
import type { OfflineGain } from '../core/offline';
import { activeKingdom, type GameState, type Lang } from '../core/state';
import { plotCapacity } from '../core/layout';
import { BALANCE, WALL_STAGES } from '../data/balance';
import { BUILDINGS, BUILDING_ORDER, type BuildingId } from '../data/buildings';
import { fmt, getLang, onLangChange, t } from '../i18n/i18n';
import { button, h, setText } from './dom';
import { buildingIcon, ICONS } from './icons';
import {
  fogAt,
  MAP_H,
  MAP_POS,
  MAP_W,
  MARK_CASTLE,
  MARK_FLAG,
  MARK_LOCK,
  terrainSvg,
  trailSegments,
} from './worldmap';

export interface GameApi {
  state(): GameState;
  startPlacing(type: BuildingId): void;
  cancelPlacing(): void;
  upgrade(id: number): void;
  demolish(id: number): void;
  upgradeHall(): void;
  setLang(l: Lang): void;
  play(): void;
  openMenu(): void;
  openKingdoms(): void;
  foundKingdom(): void;
  switchKingdom(index: number): void;
  /** Камера отъезжает к карте земель (true) или влетает в королевство (false). */
  fly(out: boolean): void;
  /** Открыть полноэкранное окно из HUD: пауза геймплея, по «Назад» — обратно в игру. */
  openScreen(show: (back: () => void) => void): void;
  today(): number;
  hasAds(): boolean;
  claimDaily(): void;
  /** Показ rewarded; true — награду выдали. Никогда не отклоняется. */
  watchAd(): Promise<boolean>;
  rewardDouble(): void;
  rewardGift(): void;
  setSettings(patch: Partial<Settings>): void;
  resetProgress(): void;
  seasonViewed(): void;
  skipTutorial(): void;
}

type CardTarget = 'hall' | number;

/** Строки эффектов здания на уровне `level` (без сезонных модификаторов). */
function effects(type: BuildingId, level: number): string[] {
  const d = BUILDINGS[type];
  const f = levelFactor(level);
  const out: string[] = [];
  if (d.gold) out.push(t('eff.gold', { v: fmt(d.gold * f) }));
  if (d.res) out.push(t('eff.res', { v: fmt(d.res * f) }));
  if (d.pop) out.push(t('eff.pop', { v: d.pop * level }));
  if (d.convert) out.push(t('eff.convert', { v: fmt(d.convert * f) }));
  if (d.tapBonus) out.push(t('eff.tapBonus', { v: Math.round(d.tapBonus * level * 100) }));
  if (d.upgradeDiscount)
    out.push(t('eff.upgradeDiscount', { v: Math.round(d.upgradeDiscount * level * 100) }));
  if (d.incomeBonus) out.push(t('eff.incomeBonus', { v: Math.round(d.incomeBonus * level * 100) }));
  if (d.offlineHours) out.push(t('eff.offlineHours', { v: d.offlineHours * level }));
  if (d.autoTap) out.push(t('eff.autoTap', { v: d.autoTap * level }));
  return out;
}

const pct = (v: number) => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)} %`;

type ModDef = Pick<SeasonDef, 'tap' | 'gold' | 'res' | 'market' | 'buildCost' | 'upgradeCost' | 'prod'>;

/** Строки эффектов сезона/локации; good — выгодно игроку (скидка на цену тоже выгодна). */
function seasonEffects(d: ModDef): { text: string; good: boolean }[] {
  const out: { text: string; good: boolean }[] = [];
  const add = (key: string, v: number | undefined, costLike = false, name?: string) => {
    if (v === undefined || v === 1) return;
    out.push({ text: t(key, { v: pct(v), name: name ?? '' }), good: costLike ? v < 1 : v > 1 });
  };
  add('mod.tap', d.tap);
  add('mod.gold', d.gold);
  add('mod.res', d.res);
  add('mod.market', d.market);
  add('mod.buildCost', d.buildCost, true);
  add('mod.upgradeCost', d.upgradeCost, true);
  for (const [b, v] of Object.entries(d.prod ?? {})) add('mod.prod', v, false, t(`b.${b}.name`));
  return out.sort((a, b) => Number(b.good) - Number(a.good));
}

function locationEffects(d: LocationDef): { text: string; good: boolean }[] {
  const out = seasonEffects(d);
  if (d.eventRate) out.push({ text: t('mod.events', { v: pct(d.eventRate) }), good: true });
  if (d.winterSoft) out.push({ text: t('mod.winterSoft'), good: true });
  return out.sort((a, b) => Number(b.good) - Number(a.good));
}

const locName = (loc: number) => t(`loc.${LOCATIONS[loc].id}.name`);

const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** «+1,2 тыс. золота +50 ресурсов». */
export function rewardText(v: RewardValue): string {
  const out: string[] = [];
  if (v.gold) out.push(t('reward.gold', { v: fmt(v.gold) }));
  if (v.res) out.push(t('reward.res', { v: fmt(v.res) }));
  if (v.renown) out.push(t('reward.renown', { v: v.renown }));
  return out.join(' ');
}

const QUALITIES: Quality[] = ['auto', 'low', 'medium', 'high'];

function costHtml(el: HTMLElement, c: Cost, gold: number, res: number): void {
  el.innerHTML = '';
  const g = h('span', 'cost' + (gold < c.gold ? ' short' : ''), '', el);
  g.innerHTML = ICONS.gold;
  h('b', '', fmt(c.gold), g);
  if (c.res > 0) {
    const r = h('span', 'cost' + (res < c.res ? ' short' : ''), '', el);
    r.innerHTML = ICONS.res;
    h('b', '', fmt(c.res), r);
  }
}

/** Пролёт сквозь облака: облаков в кольце и длительность смыкания (как в styles.css). */
const CLOUDS = 9;
const CLOUD_MS = 650;

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Видимых тостов одновременно: старые уступают место новым. */
const MAX_TOASTS = 4;

export class UI {
  private readonly goldEl: HTMLElement;
  private readonly goldRate: HTMLElement;
  private readonly resEl: HTMLElement;
  private readonly resRate: HTMLElement;
  private readonly popEl: HTMLElement;
  private readonly buffEl: HTMLElement;
  private readonly doubleEl: HTMLElement;
  private readonly bonusBtn: HTMLElement;
  private readonly tutEl: HTMLElement;
  private readonly tutText: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly glows: Record<string, HTMLElement> = {};
  private tutKey = '';
  private readonly bubbleEl: HTMLElement;
  private bubbleTimer = 0;
  private readonly hint: HTMLElement;
  private readonly placeBar: HTMLElement;
  private readonly placeText: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly toasts: HTMLElement;
  private readonly floaters: HTMLElement[] = [];
  private floaterIdx = 0;
  private readonly overlay: HTMLElement;
  private refreshOverlay: () => void = () => {};
  private readonly clouds: HTMLElement;
  private flying = false;
  private mapOpen = false;
  private mapShown = false;
  private readonly labels: [HTMLElement, string][] = [];
  private readonly seasonIco: HTMLElement;
  private readonly seasonName: HTMLElement;
  private readonly seasonTime: HTMLElement;
  private readonly warnRow: HTMLElement;
  private readonly warnEl: HTMLElement;
  private sheetKind: 'none' | 'build' | 'card' | 'season' = 'none';
  private card: CardTarget = 'hall';
  private refreshSheet: () => void = () => {};
  private placing: BuildingId | null = null;
  private demolishArmed = false;

  constructor(
    root: HTMLElement,
    private readonly api: GameApi,
  ) {
    const top = h('div', 'hud-top', '', root);
    const pill = (icon: string) => {
      const p = h('div', 'pill', '', top);
      h('i', 'ico', '', p).innerHTML = icon;
      const v = h('b', '', '', p);
      const r = h('small', '', '', p);
      return [v, r];
    };
    [this.goldEl, this.goldRate] = pill(ICONS.gold);
    [this.resEl, this.resRate] = pill(ICONS.res);
    [this.popEl] = pill(ICONS.pop);
    this.buffEl = h('div', 'pill buff hidden', '', top);
    this.doubleEl = h('div', 'pill buff hidden', '', top);
    const sp = button('pill season', '', top, () => {
      if (this.sheetKind === 'season') return this.closeSheet();
      this.api.seasonViewed();
      this.openSeason();
    });
    this.glows.season = sp;
    this.seasonIco = h('i', 'ico', '', sp);
    this.seasonName = h('b', '', '', sp);
    this.seasonTime = h('small', '', '', sp);
    // Отдельной строкой в потоке верхнего HUD: на узком экране плашки переносятся.
    this.warnRow = h('div', 'warn-row hidden', '', top);
    this.warnEl = h('span', 'season-warn', '', this.warnRow);

    this.hint = h('div', 'tap-hint', '', root);
    this.label(this.hint, 'hud.tapHint');

    const bottom = h('div', 'hud-bottom', '', root);
    const bigBtn = (icon: string, key: string, fn: () => void) => {
      const b = button('big', '', bottom, fn);
      h('i', 'ico', '', b).innerHTML = icon;
      this.label(h('span', '', '', b), key);
      return b;
    };
    this.glows.build = bigBtn(ICONS.build, 'hud.build', () => this.toggleBuild());
    this.glows.hall = bigBtn(ICONS.castle, 'b.hall.name', () =>
      this.sheetKind === 'card' && this.card === 'hall' ? this.closeSheet() : this.openCard('hall'),
    );
    bigBtn(ICONS.crown, 'hud.kingdoms', () => api.openKingdoms());
    bigBtn(ICONS.menu, 'hud.menu', () => api.openMenu());

    this.bonusBtn = button('side-btn', '', root, () => api.openScreen((back) => this.showBonuses(back)));
    this.bonusBtn.setAttribute('aria-label', t('hud.bonuses'));
    h('i', 'ico', '', this.bonusBtn).innerHTML = ICONS.gift;
    h('i', 'dot hidden', '', this.bonusBtn);

    this.tutEl = h('div', 'tut hidden', '', root);
    this.tutText = h('span', '', '', this.tutEl);
    this.label(
      button('tut-skip', '', this.tutEl, () => api.skipTutorial()),
      'tut.skip',
    );
    this.fpsEl = h('div', 'fps hidden', '', root);

    this.placeBar = h('div', 'place-bar hidden', '', root);
    this.placeText = h('span', '', '', this.placeBar);
    this.label(
      button('btn', '', this.placeBar, () => api.cancelPlacing()),
      'build.cancel',
    );

    this.sheet = h('div', 'sheet hidden', '', root);
    this.toasts = h('div', 'toasts', '', root);
    for (let i = 0; i < 24; i++) {
      const f = h('div', 'floater', '', root);
      f.addEventListener('animationend', () => f.classList.remove('go'));
      this.floaters.push(f);
    }
    this.bubbleEl = h('div', 'bubble hidden', '', root);
    this.overlay = h('div', 'overlay hidden', '', root);
    this.clouds = h('div', 'clouds hidden', '', root);
    for (let i = 0; i < CLOUDS; i++) {
      const c = h('i', '', '', this.clouds);
      const a = (i / CLOUDS) * Math.PI * 2;
      c.style.left = `${50 + Math.cos(a) * 30}%`;
      c.style.top = `${50 + Math.sin(a) * 30}%`;
      c.style.setProperty('--dx', `${Math.cos(a) * 80}vmax`);
      c.style.setProperty('--dy', `${Math.sin(a) * 80}vmax`);
    }
    h('i', 'core', '', this.clouds);

    onLangChange(() => this.relabel());
  }

  /** Статичная подпись, обновляемая при смене языка. */
  private label(el: HTMLElement, key: string): HTMLElement {
    this.labels.push([el, key]);
    el.textContent = t(key);
    return el;
  }

  private relabel(): void {
    for (const [el, key] of this.labels) el.textContent = t(key);
    if (this.placing) this.setPlacing(this.placing);
    if (this.sheetKind === 'build') this.openBuild();
    if (this.sheetKind === 'card') this.openCard(this.card);
    if (this.sheetKind === 'season') this.openSeason();
  }

  /** Вызывается ~10 раз в секунду. */
  update(): void {
    const s = this.api.state();
    const k = activeKingdom(s);
    const r = totalRates(s);
    setText(this.goldEl, fmt(Math.floor(k.gold)));
    setText(this.goldRate, t('hud.goldPerSec', { v: fmt(r.gold) }));
    setText(this.resEl, fmt(Math.floor(k.res)));
    setText(this.resRate, t('hud.resPerSec', { v: fmt(r.res) }));
    setText(this.popEl, fmt(population(k)));
    const buff = tapBuffLeft(s);
    this.buffEl.classList.toggle('hidden', buff <= 0);
    if (buff > 0)
      setText(this.buffEl, t('hud.buffTap', { m: ENCOUNTER.minstrelTapMult, s: Math.ceil(buff) }));
    const dbl = doubleLeft(s);
    this.doubleEl.classList.toggle('hidden', dbl <= 0);
    if (dbl > 0) setText(this.doubleEl, t('hud.buffDouble', { t: fmtTime(dbl) }));
    this.bonusBtn.lastElementChild!.classList.toggle('hidden', !dailyStatus(s, this.api.today()).ready);
    this.updateTutorial(s);
    this.fpsEl.classList.toggle('hidden', !s.settings.fps);
    const sky = skyAt(s.clock);
    const ico = sky.night ? 'moon' : 'sun';
    if (this.seasonIco.dataset.k !== ico) {
      this.seasonIco.dataset.k = ico;
      this.seasonIco.innerHTML = ICONS[ico];
    }
    const se = seasonAt(s.clock);
    const left = seasonLeft(s.clock);
    setText(this.seasonName, t(`season.${se.id}`));
    setText(this.seasonTime, fmtTime(left));
    const warn = left <= TIME.warnSec;
    this.warnRow.classList.toggle('hidden', !warn);
    if (warn) setText(this.warnEl, t(`season.warn.${nextSeason(s.clock).id}`));
    this.hint.classList.toggle(
      'hidden',
      // Подсказку «Тапай!» заменяет первый шаг обучения.
      s.stats.taps >= 8 || tutorialStep(s) !== null || this.sheetKind !== 'none' || this.placing !== null,
    );
    this.refreshSheet();
    this.refreshOverlay();
  }

  // ---------- стройка ----------

  private toggleBuild(): void {
    if (this.sheetKind === 'build') this.closeSheet();
    else this.openBuild();
  }

  openBuild(): void {
    this.api.cancelPlacing();
    this.sheetKind = 'build';
    const sh = this.sheet;
    sh.innerHTML = '';
    sh.classList.remove('hidden');
    const head = h('div', 'sheet-head', '', sh);
    h('h2', '', t('build.title'), head);
    button('x', '✕', head, () => this.closeSheet());
    const list = h('div', 'build-list', '', sh);
    const items = BUILDING_ORDER.map((type) => {
      const card = button('bcard', '', list, () => {
        const k = activeKingdom(this.api.state());
        if (isUnlocked(k, type)) this.api.startPlacing(type);
      });
      h('i', 'bico', '', card).innerHTML = buildingIcon(type);
      h('b', 'bname', t(`b.${type}.name`), card);
      h('small', 'beff', effects(type, 1).join(' · '), card);
      const cost = h('div', 'bcost', '', card);
      const sub = h('small', 'bsub', '', card);
      return { type, card, cost, sub };
    });
    this.refreshSheet = () => {
      const s = this.api.state();
      const k = activeKingdom(s);
      const m = getModifiers(s);
      for (const it of items) {
        const open = isUnlocked(k, it.type);
        it.card.classList.toggle('locked', !open);
        if (!open) {
          setText(it.cost, '🔒');
          setText(it.sub, t('build.locked', { lv: BUILDINGS[it.type].unlockHall }));
          continue;
        }
        const c = buildCost(k, it.type, m);
        it.card.classList.toggle('poor', k.gold < c);
        const key = `${c}|${k.gold < c}`;
        if (it.cost.dataset.key !== key) {
          it.cost.dataset.key = key;
          costHtml(it.cost, { gold: c, res: 0 }, k.gold, k.res);
        }
        setText(it.sub, t('build.owned', { n: countOf(k, it.type) }));
      }
    };
    this.refreshSheet();
  }

  setPlacing(type: BuildingId | null): void {
    this.placing = type;
    this.placeBar.classList.toggle('hidden', !type);
    if (type) {
      this.closeSheet();
      setText(this.placeText, t('build.placeHint', { name: t(`b.${type}.name`) }));
    }
  }

  // ---------- карточка здания / ратуши ----------

  openCard(target: CardTarget): void {
    const s = this.api.state();
    const k = activeKingdom(s);
    const b = target === 'hall' ? null : k.buildings.find((x) => x.id === target);
    if (target !== 'hall' && !b) return this.closeSheet();
    this.sheetKind = 'card';
    this.card = target;
    this.demolishArmed = false;
    const sh = this.sheet;
    sh.innerHTML = '';
    sh.classList.remove('hidden');
    const type = b ? b.type : 'hall';
    const head = h('div', 'sheet-head', '', sh);
    h('i', 'bico', '', head).innerHTML = buildingIcon(type);
    h('h2', '', t(`b.${type}.name`), head);
    button('x', '✕', head, () => this.closeSheet());
    const lvl = h('div', 'lvl', '', sh);
    this.eraLine(h('div', 'era', '', sh), b ? b.level : k.hallLevel, !b);
    h('p', 'desc', t(`b.${type}.desc`), sh);
    if (!b) this.hallPreview(h('div', 'next', '', sh), k.hallLevel);
    const eff = h('div', 'eff', '', sh);
    const req = h('div', 'req', '', sh);
    const row = h('div', 'row', '', sh);
    const up = button('btn primary', '', row, () => (b ? this.api.upgrade(b.id) : this.api.upgradeHall()));
    h('span', '', t('card.upgrade'), up);
    const upCost = h('span', 'costs', '', up);
    let demo: HTMLButtonElement | null = null;
    if (b) {
      demo = button('btn danger', '', row, () => {
        if (this.demolishArmed) this.api.demolish(b.id);
        else {
          this.demolishArmed = true;
          setText(demo!, t('card.demolishConfirm'));
        }
      });
      setText(demo, t('card.demolish', { v: fmt(demolishRefund(s, b)) }));
    }

    this.refreshSheet = () => {
      const s = this.api.state();
      const k = activeKingdom(s);
      const m = getModifiers(s);
      let cost: Cost;
      let blocked: string | null;
      if (b) {
        const max = maxBuildingLevel(k);
        setText(lvl, t('card.levelMax', { lv: b.level, max }));
        setText(eff, effects(b.type, b.level).join(' · '));
        const why = upgradeBlock(s, b);
        blocked = why;
        cost = upgradeCost(k, b, m);
        setText(req, why === 'max' ? t('card.maxed') : '');
      } else {
        setText(lvl, t('card.level', { lv: k.hallLevel }));
        setText(eff, t('eff.tap', { v: fmt(computeRates(k, m).tap) }));
        const why = hallBlock(s);
        blocked = why;
        cost = hallUpgradeCost(k, m);
        const need = hallBuildingsRequired(k);
        setText(
          req,
          why === 'buildings' ? t('card.hallNeedBuildings', { n: `${k.buildings.length}/${need}` }) : '',
        );
      }
      up.disabled = blocked !== null;
      const key = `${cost.gold}|${cost.res}|${k.gold >= cost.gold}|${k.res >= cost.res}|${blocked}`;
      if (upCost.dataset.key !== key) {
        upCost.dataset.key = key;
        if (blocked === 'max') upCost.innerHTML = '';
        else costHtml(upCost, cost, k.gold, k.res);
      }
    };
    this.refreshSheet();
  }

  /** «Эпоха: Посёлок · следующая с ур. 10». */
  private eraLine(el: HTMLElement, level: number, hall: boolean): void {
    const tier = tierOf(level);
    const name = t(`${hall ? 'hallTier' : 'tier'}.${tier}`);
    const next = nextTierLevel(level);
    h('b', `tier t${tier}`, t('card.era', { name }), el);
    if (next !== null) h('span', '', ' · ' + t('card.nextEra', { lv: next }), el);
  }

  /** Что даст следующий уровень ратуши — ради этого игрок и копит. */
  private hallPreview(el: HTMLElement, level: number): void {
    const k = activeKingdom(this.api.state());
    if (level >= BALANCE.hallMaxLevel) return void el.remove();
    const next = level + 1;
    h('b', '', t('card.nextLevel', { lv: next }), el);
    const list = h('ul', '', '', el);
    const opens = unlocksAt(next);
    if (opens.length)
      h('li', '', t('card.unlocks', { list: opens.map((id) => t(`b.${id}.name`)).join(', ') }), list);
    const [ga, gb] = [plotCapacity(k.location, level), plotCapacity(k.location, next)];
    if (gb > ga) h('li', '', t('card.landGrow', { a: ga, b: gb }), list);
    const stage = WALL_STAGES.findIndex((w) => w.start === next);
    if (stage >= 0) h('li', '', t('card.wall', { name: t(`wall.${WALL_STAGES[stage].id}`) }), list);
    const capNow = maxBuildingLevel(k);
    const capNext = maxBuildingLevel({ ...k, hallLevel: next });
    if (capNext > capNow) h('li', '', t('card.levelCap', { a: capNow, b: capNext }), list);
    if (tierOf(next) > tierOf(level))
      h('li', 'tier', t('card.era', { name: t(`hallTier.${tierOf(next)}`) }), list);
  }

  /** Перерисовать открытую карточку после действия (уровень, снос). */
  cardChanged(): void {
    if (this.sheetKind === 'card') this.openCard(this.card);
  }

  // ---------- сезон ----------

  openSeason(): void {
    this.api.cancelPlacing();
    this.sheetKind = 'season';
    const sh = this.sheet;
    sh.innerHTML = '';
    sh.classList.remove('hidden');
    const s = this.api.state();
    const se = seasonAt(s.clock);
    const head = h('div', 'sheet-head', '', sh);
    h('h2', '', t(`season.${se.id}`), head);
    button('x', '✕', head, () => this.closeSheet());
    const body = h('div', 'season-body', '', sh);
    const timer = h('p', 'desc', '', body);
    const list = (d: SeasonDef, el: HTMLElement) => {
      for (const e of seasonEffects(d)) h('div', e.good ? 'eff' : 'eff bad', e.text, el);
    };
    list(se, h('div', 'effs', '', body));
    const dn = h('div', 'effs daynight', '', body);
    const dayEl = h('div', 'eff', t('time.day', { v: pct(TIME.dayMarket) }), dn);
    const nightEl = h('div', 'eff', t('time.night', { v: pct(TIME.nightTavern) }), dn);
    const nx = nextSeason(s.clock);
    h('h3', '', t('season.next', { name: t(`season.${nx.id}`) }), body);
    list(nx, h('div', 'effs dim', '', body));
    this.refreshSheet = () => {
      const st = this.api.state();
      if (seasonAt(st.clock) !== se) return this.openSeason();
      setText(timer, t('season.left', { time: fmtTime(seasonLeft(st.clock)) }));
      const night = skyAt(st.clock).night;
      dayEl.classList.toggle('now', !night);
      nightEl.classList.toggle('now', night);
    };
    this.refreshSheet();
  }

  /** Сезон сменился: тост с главным баффом. */
  seasonChanged(): void {
    const se = seasonAt(this.api.state().clock);
    const best = seasonEffects(se).find((e) => e.good);
    this.toast(t('season.came', { name: t(`season.${se.id}`) }) + (best ? ` ${best.text}` : ''), 'epoch');
  }

  closeSheet(): void {
    this.sheetKind = 'none';
    this.sheet.classList.add('hidden');
    this.refreshSheet = () => {};
  }

  // ---------- обратная связь ----------

  toast(text: string, kind = ''): void {
    const el = h('div', 'toast ' + kind, text, this.toasts);
    setTimeout(() => el.remove(), 2600);
    // Пачка событий разом (достижения после миграции) не должна закрывать экран.
    while (this.toasts.childElementCount > MAX_TOASTS) this.toasts.firstElementChild!.remove();
  }

  /** Пузырь-реплика жителя над точкой экрана. */
  bubble(x: number, y: number, text: string): void {
    const b = this.bubbleEl;
    b.textContent = text;
    b.classList.remove('hidden');
    // Не даём пузырю уехать за край экрана у жителей на краю.
    const half = b.offsetWidth / 2 + 8;
    const w = b.parentElement!.clientWidth;
    b.style.left = `${Math.max(half, Math.min(w - half, x))}px`;
    b.style.top = `${Math.max(b.offsetHeight + 60, y)}px`;
    clearTimeout(this.bubbleTimer);
    // Длинную фразу (мемы) успеть прочитать: ~55 мс на символ, не меньше 2,2 с.
    this.bubbleTimer = window.setTimeout(() => b.classList.add('hidden'), Math.max(2200, text.length * 55));
  }

  floater(x: number, y: number, text: string, crit: boolean): void {
    const f = this.floaters[this.floaterIdx];
    this.floaterIdx = (this.floaterIdx + 1) % this.floaters.length;
    f.classList.remove('go');
    f.textContent = text;
    f.classList.toggle('crit', crit);
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    void f.offsetWidth; // перезапуск CSS-анимации
    f.classList.add('go');
  }

  // ---------- полноэкранные окна ----------

  private showOverlay(build: (box: HTMLElement) => void, full = false): void {
    const o = this.overlay;
    this.refreshOverlay = () => {};
    if (!full) this.mapOpen = this.mapShown = false;
    o.innerHTML = '';
    o.classList.remove('hidden');
    o.classList.toggle('full', full);
    build(h('div', 'panel', '', o));
  }

  get overlayOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  hideOverlay(): void {
    this.mapOpen = this.mapShown = false;
    this.overlay.classList.add('hidden');
    this.refreshOverlay = () => {};
  }

  showMenu(hasProgress: boolean): void {
    this.closeSheet();
    this.showOverlay((box) => {
      box.classList.add('menu');
      h('div', 'logo', '👑', box);
      h('h1', '', t('menu.title'), box);
      button('btn primary wide', t(hasProgress ? 'menu.continue' : 'menu.play'), box, () => this.api.play());
      const back = () => this.showMenu(hasProgress);
      const grid = h('div', 'menu-grid', '', box);
      button('btn', t('menu.kingdoms'), grid, () => this.showKingdoms(back));
      button('btn', t('menu.bonuses'), grid, () => this.showBonuses(back));
      button('btn', t('menu.achievements'), grid, () => this.showAchievements(back));
      button('btn', t('menu.settings'), grid, () => this.showSettings(back));
      h('h3', '', t('menu.language'), box);
      const row = h('div', 'row', '', box);
      for (const l of ['ru', 'en'] as Lang[]) {
        const b = button('btn lang' + (getLang() === l ? ' on' : ''), l.toUpperCase(), row, () => {
          this.api.setLang(l);
          this.showMenu(hasProgress);
        });
        b.setAttribute('aria-pressed', String(getLang() === l));
      }
    });
  }

  // ---------- карта королевств (TZ §4.5) ----------

  /** Облака смыкаются; на пике `mid()` меняет то, что под ними; потом расходятся. */
  private throughClouds(mid: () => void, delay = 0): void {
    const c = this.clouds;
    this.flying = true;
    c.classList.remove('hidden');
    void c.offsetWidth;
    window.setTimeout(() => c.classList.add('cover'), delay);
    window.setTimeout(() => {
      mid();
      c.classList.remove('cover');
      window.setTimeout(() => {
        c.classList.add('hidden');
        this.flying = false;
        this.mapShown = this.mapOpen;
      }, CLOUD_MS);
    }, delay + CLOUD_MS);
  }

  /** Сцену под картой можно не рисовать: её целиком закрывает пергамент. */
  get sceneCovered(): boolean {
    return this.mapShown && this.overlayOpen;
  }

  /** `back` — куда вернуться по кнопке «Назад» (в игру или в главное меню). */
  showKingdoms(back: () => void): void {
    if (this.flying) return;
    this.closeSheet();
    this.api.fly(true);
    this.throughClouds(() => this.buildMap(back));
  }

  private buildMap(back: () => void): void {
    let armed = false;
    let selected = -1;
    this.mapOpen = true;
    this.showOverlay((box) => {
      box.className = 'wmap';
      const view = h('div', 'wview enter', '', box);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', `0 0 ${MAP_W} ${MAP_H}`);
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      view.appendChild(svg);

      const head = h('div', 'whead', '', box);
      const row = h('div', 'wrow', '', head);
      h('i', 'bico', '', row).innerHTML = ICONS.crown;
      h('h2', '', t('kingdoms.title'), row);
      button('x', '✕', row, () => leave(activeKingdom(this.api.state()).location, back));
      const renown = h('p', 'renown', '', head);
      const tribute = h('p', 'tribute', '', head);
      const card = h('div', 'wcard', '', box);
      let cardRefresh: () => void = () => {};

      /** Нырнуть в метку локации `loc`, под облаками сделать `act`. */
      const leave = (loc: number, act: () => void) => {
        if (this.flying) return;
        dive(loc);
        this.throughClouds(() => {
          this.mapOpen = false;
          act();
          // Переход не состоялся (условия поменялись) — просто возвращаемся.
          if (this.overlayOpen && this.overlay.contains(box)) back();
          this.api.fly(false);
        }, 120);
      };
      const dive = (loc: number) => {
        const r = svg.getBoundingClientRect();
        const k = Math.min(r.width / MAP_W, r.height / MAP_H);
        const ox = r.left + (r.width - MAP_W * k) / 2 + MAP_POS[loc][0] * k;
        const oy = r.top + (r.height - MAP_H * k) / 2 + MAP_POS[loc][1] * k;
        const vr = view.getBoundingClientRect();
        view.style.transformOrigin = `${ox - vr.left}px ${oy - vr.top}px`;
        box.classList.add('dive');
      };

      const draw = () => {
        const s = this.api.state();
        const nextLoc = nextLocation(s);
        let g = terrainSvg();
        const segs = trailSegments();
        segs.forEach((d, i) => {
          const open = kingdomAt(s, i + 1) >= 0 || nextLoc === i + 1;
          g += `<path class="wtrail${open ? '' : ' dim'}" d="${d}"/>`;
        });
        LOCATIONS.forEach((_, i) => {
          if (kingdomAt(s, i) < 0 && nextLoc !== i) g += fogAt(MAP_POS[i][0], MAP_POS[i][1], 100 + i);
        });
        svg.innerHTML = g;
        LOCATIONS.forEach((_, i) => {
          const idx = kingdomAt(s, i);
          const kind = idx >= 0 ? 'founded' : nextLoc === i ? 'next' : 'locked';
          const m = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          m.setAttribute(
            'class',
            `wmark ${kind}${idx === s.active ? ' here' : ''}${i === selected ? ' sel' : ''}`,
          );
          m.setAttribute('transform', `translate(${MAP_POS[i][0]} ${MAP_POS[i][1]})`);
          m.setAttribute('role', 'button');
          m.setAttribute('tabindex', '0');
          m.setAttribute('aria-label', locName(i));
          const name = esc(locName(i));
          m.innerHTML =
            '<circle class="whit" r="30"/>' +
            (idx === s.active ? '<circle class="wpulse" r="17"/>' : '') +
            (kind === 'next' ? '<circle class="wpulse dash" r="17"/>' : '') +
            '<circle class="wdisc" r="14"/>' +
            (kind === 'founded' ? MARK_CASTLE : kind === 'next' ? MARK_FLAG : MARK_LOCK) +
            `<text class="wname" y="29">${name}</text>`;
          const pick = () => select(i);
          m.addEventListener('click', pick);
          m.addEventListener('keydown', (e) => {
            if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') pick();
          });
          svg.appendChild(m);
        });
      };

      const select = (i: number) => {
        if (selected === i) return;
        selected = i;
        armed = false;
        draw();
        card.innerHTML = '';
        const refreshers: (() => void)[] = [];
        this.kingdomCard(i, card, refreshers, {
          go: (idx) => leave(i, () => this.api.switchKingdom(idx)),
          found: (btn) => {
            if (!armed) {
              armed = true;
              setText(btn, t('kingdoms.foundConfirm'));
              return;
            }
            leave(i, () => this.api.foundKingdom());
          },
          disarm: (btn) => {
            if (!armed) return;
            armed = false;
            setText(btn, t('kingdoms.found'));
          },
        });
        if (nextLocation(this.api.state()) === null) h('p', 'kdone', t('kingdoms.done'), card);
        cardRefresh = () => {
          for (const f of refreshers) f();
        };
        cardRefresh();
      };

      const s0 = this.api.state();
      const nl = nextLocation(s0);
      // Если можно основать новое — сразу показываем его, иначе текущее.
      select(nl !== null && settleBlock(s0) === null ? nl : activeKingdom(s0).location);

      this.refreshOverlay = () => {
        const st = this.api.state();
        setText(
          renown,
          t('kingdoms.renown', { n: st.renown, p: Math.round(st.renown * BALANCE.renownBonus * 100) }),
        );
        const tr = tributeRate(st);
        tribute.classList.toggle('hidden', tr <= 0);
        setText(tribute, t('kingdoms.tribute', { v: fmt(tr) }));
        cardRefresh();
      };
      this.refreshOverlay();
      // Стартовый кадр «крупно» зафиксирован — дальше карта плавно отдаляется.
      void view.offsetWidth;
      view.classList.remove('enter');
    }, true);
  }

  /** Карточка земли под картой: описание, эффекты, переход или основание. */
  private kingdomCard(
    i: number,
    node: HTMLElement,
    refreshers: (() => void)[],
    act: { go(idx: number): void; found(btn: HTMLElement): void; disarm(btn: HTMLButtonElement): void },
  ): void {
    const loc = LOCATIONS[i];
    const s = this.api.state();
    const idx = kingdomAt(s, i);
    const next = nextLocation(s) === i;
    node.className = 'wcard knode ' + (idx >= 0 ? 'founded' : next ? 'next' : 'locked');
    node.classList.toggle('here', idx === s.active);
    const title = h('div', 'ktitle', '', node);
    h('span', 'knum', String(i + 1), title);
    h('b', '', locName(i), title);
    h('small', 'kdesc', t(`loc.${loc.id}.desc`), node);
    const mods = h('div', 'effs', '', node);
    const list = locationEffects(loc);
    if (!list.length) h('div', 'eff', t('kingdoms.noMods'), mods);
    for (const e of list) h('div', e.good ? 'eff' : 'eff bad', e.text, mods);

    if (idx >= 0) {
      const stats = h('div', 'kstats', '', node);
      if (idx === s.active) h('span', 'badge', t('kingdoms.here'), node);
      else button('btn primary wide', t('kingdoms.go'), node, () => act.go(idx));
      refreshers.push(() => {
        const st = this.api.state();
        const k = st.kingdoms[idx];
        const rate = computeRates(k, getModifiers(st, st.clock, k)).gold;
        setText(stats, t('kingdoms.stats', { lv: k.hallLevel, v: fmt(rate) }));
      });
    } else if (next) {
      const req = h('ul', 'kreq', '', node);
      const hall = h('li', '', '', req);
      const pop = h('li', '', '', req);
      const resLi = h('li', '', '', req);
      h('span', '', t('kingdoms.needRes') + ' ', resLi);
      const cost = h('span', 'costs', '', resLi);
      const gain = h('p', 'kgain', '', node);
      const start = h('small', 'kdesc', '', node);
      h('small', 'kdesc', t('kingdoms.hint'), node);
      const go = button('btn primary wide', t('kingdoms.found'), node, () => act.found(go));
      refreshers.push(() => {
        const st = this.api.state();
        const k = activeKingdom(st);
        const why = settleBlock(st);
        const p = population(k);
        setText(hall, t('kingdoms.needHall', { have: k.hallLevel, need: SETTLE.hall }));
        hall.classList.toggle('ok', k.hallLevel >= SETTLE.hall);
        setText(pop, t('kingdoms.needPop', { have: fmt(p), need: SETTLE.pop }));
        pop.classList.toggle('ok', p >= SETTLE.pop);
        const c = settleCost(st);
        resLi.classList.toggle('ok', k.res >= c);
        const key = `${c}|${k.res >= c}`;
        if (cost.dataset.key !== key) {
          cost.dataset.key = key;
          costHtml(cost, { gold: 0, res: c }, k.gold, k.res);
          // Цена в R без золота: прячем пустую «0 G».
          cost.firstElementChild?.remove();
        }
        const n = renownGain(k);
        setText(gain, t('kingdoms.gain', { n }));
        setText(start, t('kingdoms.start', { v: fmt((st.renown + n) * SETTLE.startGoldPerRenown) }));
        go.disabled = why !== null;
        if (why !== null) act.disarm(go);
      });
    } else {
      h('small', 'klock', '🔒 ' + t('kingdoms.locked', { name: locName(i - 1) }), node);
    }
  }

  /** `onCollect(mult)` — забрать; ×2 за рекламу там, где она есть. */
  showOffline(g: OfflineGain, onCollect: (mult: number) => void): void {
    this.showOverlay((box) => {
      h('h2', '', t('offline.title'), box);
      h('p', '', t('offline.body'), box);
      const c = h('div', 'costs big', '', box);
      costHtml(c, { gold: g.gold, res: g.res }, Infinity, Infinity);
      const done = (mult: number) => {
        this.hideOverlay();
        onCollect(mult);
      };
      if (this.api.hasAds()) {
        const ad = button('btn primary wide', t('offline.double'), box, () => {
          ad.disabled = true;
          void this.api.watchAd().then((ok) => {
            if (ok) return done(BONUS.offlineAdMult);
            ad.disabled = false;
            this.toast(t('bonus.adFail'));
          });
        });
      }
      button('btn wide', t('offline.ok'), box, () => done(1));
    });
  }

  // ---------- обучение ----------

  private updateTutorial(s: GameState): void {
    const step = tutorialStep(s);
    // Не мешаем стройке и открытым окнам.
    const show = step !== null && this.placing === null && this.overlay.classList.contains('hidden');
    this.tutEl.classList.toggle('hidden', !show);
    const key = show ? `${step}|${getLang()}` : '';
    if (key === this.tutKey) return;
    this.tutKey = key;
    for (const el of Object.values(this.glows)) el.classList.remove('glow');
    if (!show) return;
    setText(this.tutText, t(`tut.${step}`));
    const target = step === 'house' || step === 'farm' ? 'build' : step;
    this.glows[target]?.classList.add('glow');
  }

  /** Шаг сменился: короткая похвала после последнего. */
  tutorialChanged(): void {
    if (tutorialStep(this.api.state()) === null) this.toast(t('tut.done'), 'epoch');
  }

  setFps(fps: number): void {
    setText(this.fpsEl, `${Math.round(fps)} FPS`);
  }

  // ---------- бонусы ----------

  showBonuses(back: () => void): void {
    this.closeSheet();
    this.showOverlay((box) => {
      box.classList.add('scroll');
      this.screenHead(box, ICONS.gift, t('bonus.title'), back);
      h('h3', '', t('bonus.daily'), box);
      const days = h('div', 'days', '', box);
      const tiles = DAILY.map((r, i) => {
        const tile = h('div', 'day', '', days);
        h('b', '', t('bonus.day', { n: i + 1 }), tile);
        const v = h('small', '', '', tile);
        return { tile, v, r };
      });
      const claim = button('btn primary wide', t('bonus.claim'), box, () => this.api.claimDaily());
      const next = h('p', 'desc center', '', box);

      let ad: (() => void) | null = null;
      if (this.api.hasAds()) {
        h('h3', '', t('bonus.ads'), box);
        const dbl = this.adRow(box, t('bonus.double'), () => this.api.rewardDouble());
        const gift = this.adRow(box, '', () => this.api.rewardGift());
        h('small', 'desc center block', t('bonus.adNote'), box);
        ad = () => {
          const st = this.api.state();
          const left = doubleLeft(st);
          setText(dbl.sub, left > 0 ? t('bonus.doubleActive', { t: fmtTime(left) }) : '');
          dbl.btn.disabled = dbl.busy() || left + BONUS.doubleSec > BONUS.doubleMaxSec;
          const wait = giftLeft(st);
          setText(gift.title, t('bonus.gift', { v: fmt(giftValue(st).gold) }));
          setText(gift.sub, wait > 0 ? t('bonus.giftWait', { t: fmtTime(wait) }) : '');
          gift.btn.disabled = gift.busy() || wait > 0;
        };
      }
      button('btn wide', t('kingdoms.back'), box, back);

      this.refreshOverlay = () => {
        const st = this.api.state();
        const d = dailyStatus(st, this.api.today());
        tiles.forEach((x, i) => {
          x.tile.classList.toggle('got', d.ready ? i < d.day : i <= d.day);
          x.tile.classList.toggle('now', d.ready && i === d.day);
          setText(x.v, rewardText(rewardValue(st, x.r)));
        });
        claim.classList.toggle('hidden', !d.ready);
        next.classList.toggle('hidden', d.ready);
        setText(next, t('bonus.next', { n: ((d.day + 1) % DAILY.length) + 1 }));
        ad?.();
      };
      this.refreshOverlay();
    });
  }

  /** Строка rewarded-бонуса: подпись + понятная кнопка «Посмотреть рекламу». */
  private adRow(box: HTMLElement, title: string, grant: () => void) {
    const row = h('div', 'ad-row', '', box);
    const text = h('div', '', '', row);
    const tl = h('b', '', title, text);
    const sub = h('small', '', '', text);
    let busy = false;
    const btn = button('btn primary', t('bonus.watch'), row, () => {
      busy = btn.disabled = true;
      void this.api.watchAd().then((ok) => {
        busy = false;
        if (ok) grant();
        else this.toast(t('bonus.adFail'));
      });
    });
    return { title: tl, sub, btn, busy: () => busy };
  }

  private screenHead(box: HTMLElement, icon: string, title: string, back: () => void): void {
    const head = h('div', 'sheet-head', '', box);
    h('i', 'bico', '', head).innerHTML = icon;
    h('h2', '', title, head);
    button('x', '✕', head, back);
  }

  // ---------- достижения и статистика ----------

  showAchievements(back: () => void): void {
    this.closeSheet();
    this.showOverlay((box) => {
      box.classList.add('scroll');
      this.screenHead(box, ICONS.trophy, t('ach.title'), back);
      const count = h('p', 'desc', '', box);
      const list = h('div', 'ach-list', '', box);
      const rows = ACHIEVEMENTS.map((def) => {
        const row = h('div', 'ach', '', list);
        h('i', 'ico', '', row).innerHTML = ICONS.trophy;
        const text = h('div', '', '', row);
        h('b', '', t(`ach.list.${def.id}.name`), text);
        h('small', '', t(`ach.metric.${def.metric}`, { n: fmt(def.goal) }), text);
        const prog = h('small', 'prog', '', row);
        return { def, row, prog };
      });
      h('h3', '', t('ach.stats'), box);
      const stats = h('dl', 'stats', '', box);
      const st0 = () => this.api.state();
      const statRows: [string, () => string][] = [
        ['taps', () => fmt(st0().stats.taps)],
        ['crits', () => fmt(st0().stats.crits)],
        ['built', () => fmt(st0().stats.built)],
        ['upgrades', () => fmt(st0().stats.upgrades)],
        ['events', () => fmt(st0().stats.events)],
        ['goldEarned', () => fmt(metric(st0(), 'goldEarned'))],
        ['kingdoms', () => String(st0().kingdoms.length)],
        ['renown', () => String(st0().renown)],
        ['bestStreak', () => String(st0().stats.bestStreak)],
        ['playTime', () => fmtTime(st0().stats.playTime)],
      ];
      const vals = statRows.map(([key, get]) => {
        h('dt', '', t(`stat.${key}`), stats);
        return [h('dd', '', '', stats), get] as const;
      });
      button('btn wide', t('kingdoms.back'), box, back);

      this.refreshOverlay = () => {
        const st = this.api.state();
        for (const r of rows) {
          const done = st.achievements.includes(r.def.id);
          r.row.classList.toggle('done', done);
          const v = Math.min(r.def.goal, metric(st, r.def.metric));
          setText(r.prog, done ? '✓' : t('ach.progress', { a: fmt(v), b: fmt(r.def.goal) }));
        }
        setText(count, t('ach.count', { a: st.achievements.length, b: ACHIEVEMENTS.length }));
        for (const [el, get] of vals) setText(el, get());
      };
      this.refreshOverlay();
    });
  }

  // ---------- настройки ----------

  showSettings(back: () => void): void {
    this.closeSheet();
    let armed = false;
    this.showOverlay((box) => {
      box.classList.add('scroll', 'settings');
      const st = this.api.state().settings;
      this.screenHead(box, ICONS.gear, t('settings.title'), back);
      const field = (key: string) => {
        const row = h('div', 'set-row', '', box);
        h('span', '', t(key), row);
        return h('div', 'seg', '', row);
      };
      const seg = <T extends string>(
        key: string,
        opts: T[],
        cur: T,
        label: (v: T) => string,
        set: (v: T) => void,
      ) => {
        const el = field(key);
        for (const v of opts) {
          const b = button('btn' + (v === cur ? ' on' : ''), label(v), el, () => {
            set(v);
            this.showSettings(back);
          });
          b.setAttribute('aria-pressed', String(v === cur));
        }
      };
      seg<Lang>(
        'settings.language',
        ['ru', 'en'],
        getLang(),
        (v) => v.toUpperCase(),
        (v) => this.api.setLang(v),
      );
      const slider = (key: string, prop: 'sound' | 'music') => {
        const input = h('input', '', '', field(key));
        input.type = 'range';
        input.min = '0';
        input.max = '100';
        input.value = String(Math.round(st[prop] * 100));
        input.setAttribute('aria-label', t(key));
        input.addEventListener('change', () => this.api.setSettings({ [prop]: Number(input.value) / 100 }));
      };
      slider('settings.sound', 'sound');
      slider('settings.music', 'music');
      seg(
        'settings.graphics',
        QUALITIES,
        st.quality,
        (v) => t(`settings.quality.${v}`),
        (v) => this.api.setSettings({ quality: v }),
      );
      const toggle = (key: string, prop: 'shadows' | 'vibration' | 'fps') =>
        seg(
          key,
          ['on', 'off'],
          st[prop] ? 'on' : 'off',
          (v) => t(`settings.${v}`),
          (v) => this.api.setSettings({ [prop]: v === 'on' }),
        );
      toggle('settings.shadows', 'shadows');
      toggle('settings.vibration', 'vibration');
      toggle('settings.fps', 'fps');

      const reset = button('btn danger wide', t('settings.reset'), box, () => {
        if (armed) return this.api.resetProgress();
        armed = true;
        setText(reset, t('settings.resetConfirm'));
      });
      h('p', 'desc center', t('settings.about'), box);
      h('small', 'desc center block', t('settings.version', { v: version }), box);
      button('btn wide', t('kingdoms.back'), box, back);
    });
  }
}
