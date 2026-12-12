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
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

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

export class UI {
  private readonly goldEl: HTMLElement;
  private readonly goldRate: HTMLElement;
  private readonly resEl: HTMLElement;
  private readonly resRate: HTMLElement;
  private readonly popEl: HTMLElement;
  private readonly buffEl: HTMLElement;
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
    const sp = button('pill season', '', top, () =>
      this.sheetKind === 'season' ? this.closeSheet() : this.openSeason(),
    );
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
    bigBtn(ICONS.build, 'hud.build', () => this.toggleBuild());
    bigBtn(buildingIcon('hall'), 'b.hall.name', () =>
      this.sheetKind === 'card' && this.card === 'hall' ? this.closeSheet() : this.openCard('hall'),
    );
    bigBtn(ICONS.crown, 'hud.kingdoms', () => api.openKingdoms());
    bigBtn(ICONS.menu, 'hud.menu', () => api.openMenu());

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
    setText(this.goldRate, t('hud.perSec', { v: fmt(r.gold) }));
    setText(this.resEl, fmt(Math.floor(k.res)));
    setText(this.resRate, t('hud.perSec', { v: fmt(r.res) }));
    setText(this.popEl, fmt(population(k)));
    const buff = tapBuffLeft(s);
    this.buffEl.classList.toggle('hidden', buff <= 0);
    if (buff > 0)
      setText(this.buffEl, t('hud.buffTap', { m: ENCOUNTER.minstrelTapMult, s: Math.ceil(buff) }));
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
      s.stats.taps >= 8 || this.sheetKind !== 'none' || this.placing !== null,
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
    if (stage > 0) h('li', '', t('card.wall', { name: t(`wall.${WALL_STAGES[stage].id}`) }), list);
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
    this.bubbleTimer = window.setTimeout(() => b.classList.add('hidden'), 2200);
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

  private showOverlay(build: (box: HTMLElement) => void): void {
    const o = this.overlay;
    this.refreshOverlay = () => {};
    o.innerHTML = '';
    o.classList.remove('hidden');
    build(h('div', 'panel', '', o));
  }

  hideOverlay(): void {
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
      if (this.api.state().kingdoms.length > 1 || hasProgress)
        button('btn wide', t('menu.kingdoms'), box, () =>
          this.showKingdoms(() => this.showMenu(hasProgress)),
        );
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

  /** `back` — куда вернуться по кнопке «Назад» (в игру или в главное меню). */
  showKingdoms(back: () => void): void {
    this.closeSheet();
    let armed = false;
    this.showOverlay((box) => {
      box.classList.add('kingdoms');
      const head = h('div', 'sheet-head', '', box);
      h('i', 'bico', '', head).innerHTML = ICONS.crown;
      h('h2', '', t('kingdoms.title'), head);
      button('x', '✕', head, back);
      const renown = h('p', 'renown', '', box);
      const tribute = h('p', 'tribute', '', box);
      const map = h('div', 'kmap', '', box);
      const refreshers: (() => void)[] = [];

      LOCATIONS.forEach((loc, i) => {
        const s = this.api.state();
        const idx = kingdomAt(s, i);
        const next = nextLocation(s) === i;
        const node = h('div', 'knode ' + (idx >= 0 ? 'founded' : next ? 'next' : 'locked'), '', map);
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
          else button('btn primary', t('kingdoms.go'), node, () => this.api.switchKingdom(idx));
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
          const go = button('btn primary wide', t('kingdoms.found'), node, () => {
            if (!armed) {
              armed = true;
              setText(go, t('kingdoms.foundConfirm'));
              return;
            }
            this.api.foundKingdom();
          });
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
            if (why !== null && armed) {
              armed = false;
              setText(go, t('kingdoms.found'));
            }
          });
        } else {
          h('small', 'klock', '🔒 ' + t('kingdoms.locked', { name: locName(i - 1) }), node);
        }
      });
      if (nextLocation(this.api.state()) === null) h('p', 'kdone', t('kingdoms.done'), box);
      button('btn wide', t('kingdoms.back'), box, back);

      this.refreshOverlay = () => {
        const st = this.api.state();
        setText(
          renown,
          t('kingdoms.renown', { n: st.renown, p: Math.round(st.renown * BALANCE.renownBonus * 100) }),
        );
        const tr = tributeRate(st);
        tribute.classList.toggle('hidden', tr <= 0);
        setText(tribute, t('kingdoms.tribute', { v: fmt(tr) }));
        for (const f of refreshers) f();
      };
      this.refreshOverlay();
    });
  }

  showOffline(g: OfflineGain, onCollect: () => void): void {
    this.showOverlay((box) => {
      h('h2', '', t('offline.title'), box);
      h('p', '', t('offline.body'), box);
      const c = h('div', 'costs big', '', box);
      costHtml(c, { gold: g.gold, res: g.res }, Infinity, Infinity);
      button('btn primary wide', t('offline.ok'), box, () => {
        this.hideOverlay();
        onCollect();
      });
    });
  }
}
