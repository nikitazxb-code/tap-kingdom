import { ACHIEVEMENTS, BONUS, DAILY, TUTORIAL, type AchievementDef, type Reward } from '../data/meta';
import { countOf } from './buildings';
import { addGold, getModifiers, population, tapValue, totalRates } from './economy';
import { activeKingdom, type GameState } from './state';
import type { Metric, TutorialStep } from '../data/meta';

const DAY_MS = 86_400_000;

/** Номер локальных суток: ежедневка сменяется в полночь игрока, а не UTC. */
export function localDay(now: number, tzOffsetMin: number): number {
  return Math.floor((now - tzOffsetMin * 60_000) / DAY_MS);
}

export interface RewardValue {
  gold: number;
  res: number;
  renown: number;
}

/** Минуты дохода в абсолюте; в начале доход мал — опора на тап. */
export function rewardValue(s: GameState, r: Reward): RewardValue {
  const rate = totalRates(s);
  const tap = tapValue(activeKingdom(s), getModifiers(s));
  const gold = r.goldMin ? Math.max(rate.gold * 60, tap * BONUS.minTapsPerMin) * r.goldMin : 0;
  // Ресурсов до ферм нет — минимум 5 R в минуту, чтобы награда не была нулём.
  const res = r.resMin ? Math.max(rate.res * 60, 5) * r.resMin : 0;
  return { gold, res, renown: r.renown ?? 0 };
}

export function grant(s: GameState, v: RewardValue): void {
  const k = activeKingdom(s);
  if (v.gold) addGold(k, v.gold);
  k.res += v.res;
  s.renown += v.renown;
}

// ---------- ежедневные награды ----------

export interface DailyStatus {
  ready: boolean;
  /** Индекс дня 0..6: который заберут сейчас, либо последний забранный. */
  day: number;
}

export function dailyStatus(s: GameState, today: number): DailyStatus {
  const d = s.daily;
  if (d.lastDay === today) return { ready: false, day: (d.streak - 1) % DAILY.length };
  // Пропустил день — серия заново.
  const streak = d.lastDay === today - 1 ? d.streak : 0;
  return { ready: true, day: streak % DAILY.length };
}

export function claimDaily(s: GameState, today: number): RewardValue | null {
  const st = dailyStatus(s, today);
  if (!st.ready) return null;
  const v = rewardValue(s, DAILY[st.day]);
  grant(s, v);
  s.daily.streak = s.daily.lastDay === today - 1 ? s.daily.streak + 1 : 1;
  s.daily.lastDay = today;
  s.stats.bestStreak = Math.max(s.stats.bestStreak, s.daily.streak);
  return v;
}

// ---------- бонусы за рекламу ----------

export function doubleLeft(s: GameState): number {
  return Math.max(0, s.buffs.incomeUntil - s.stats.playTime);
}

/** ×2 дохода: время копится, но не дольше лимита. */
export function addDouble(s: GameState): void {
  const now = s.stats.playTime;
  const from = Math.max(now, s.buffs.incomeUntil);
  s.buffs.incomeUntil = Math.min(now + BONUS.doubleMaxSec, from + BONUS.doubleSec);
}

export function giftLeft(s: GameState): number {
  return Math.max(0, s.buffs.giftAt - s.stats.playTime);
}

export function giftValue(s: GameState): RewardValue {
  return rewardValue(s, { goldMin: BONUS.giftMin });
}

export function claimGift(s: GameState): RewardValue | null {
  if (giftLeft(s) > 0) return null;
  const v = giftValue(s);
  grant(s, v);
  s.buffs.giftAt = s.stats.playTime + BONUS.giftCooldownSec;
  return v;
}

// ---------- достижения ----------

export function metric(s: GameState, m: Metric): number {
  const st = s.stats;
  switch (m) {
    case 'taps':
      return st.taps;
    case 'crits':
      return st.crits;
    case 'built':
      return st.built;
    case 'upgrades':
      return st.upgrades;
    case 'hall':
      return Math.max(...s.kingdoms.map((k) => k.hallLevel));
    case 'pop':
      return Math.max(...s.kingdoms.map(population));
    case 'goldEarned':
      return s.kingdoms.reduce((n, k) => n + k.totalGold, 0);
    case 'events':
      return st.events;
    case 'seasons': {
      let n = 0;
      for (let b = st.seasons; b; b >>= 1) n += b & 1;
      return n;
    }
    case 'kingdoms':
      return s.kingdoms.length;
    case 'streak':
      return st.bestStreak;
  }
}

export interface Unlock {
  def: AchievementDef;
  value: RewardValue;
}

/** Новые достижения сразу с наградой. Вызывать редко (раз в секунду хватает). */
export function checkAchievements(s: GameState): Unlock[] {
  const out: Unlock[] = [];
  for (const def of ACHIEVEMENTS) {
    if (s.achievements.includes(def.id) || metric(s, def.metric) < def.goal) continue;
    s.achievements.push(def.id);
    const value = rewardValue(s, def.reward);
    grant(s, value);
    out.push({ def, value });
  }
  return out;
}

// ---------- обучение ----------

function stepDone(s: GameState, step: TutorialStep): boolean {
  const k = activeKingdom(s);
  switch (step) {
    case 'tap':
      return s.stats.taps >= 5;
    case 'house':
      return countOf(k, 'house') > 0;
    case 'farm':
      return countOf(k, 'farm') > 0;
    case 'upgrade':
      return s.stats.upgrades > 0;
    case 'season':
      return s.stats.seasonViews > 0;
    case 'hall':
      return k.hallLevel >= 2;
  }
}

export function tutorialStep(s: GameState): TutorialStep | null {
  return TUTORIAL[s.tutorial] ?? null;
}

/** Двигает обучение по выполненным шагам; true — шаг сменился. */
export function advanceTutorial(s: GameState): boolean {
  let moved = false;
  for (let step = tutorialStep(s); step && stepDone(s, step); step = tutorialStep(s)) {
    s.tutorial++;
    moved = true;
  }
  return moved;
}
