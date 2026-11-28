// All coin amounts in one place, so balancing never means hunting through screens.
// Rule (MONETISATION.md): every level can be finished without paying; boosters only go faster.

import { LEVEL_COUNT } from "./levels";

export type BoosterId = "peek" | "hint";

export const BOOSTER_PRICES: Record<BoosterId, number> = {
  peek: 50,
  hint: 50,
};

/** Endless / Daily: one revive per run, by watching an ad or paying coins. */
export const REVIVE_PRICE = 150;

/** How long the "peek" booster shows every card at the start of a level. */
export const PEEK_MS = 400;

/** Harder levels pay more: ×1 at level 1, rising in a straight line to ×4 at level 100. */
export function levelMultiplier(level: number): number {
  return 1 + (3 * (Math.min(Math.max(level, 1), LEVEL_COUNT) - 1)) / (LEVEL_COUNT - 1);
}

export function levelCoins(stars: number, previousStars: number, level = 1): number {
  const multiplier = levelMultiplier(level);
  if (previousStars === 0) return Math.round((10 + stars * 10) * multiplier);
  if (stars > previousStars) return Math.round((stars - previousStars) * 10 * multiplier);
  return Math.round(2 * multiplier);
}

/** Endless and Daily Challenge share one rate: 1 coin per 100 points. */
export const POINTS_PER_COIN = 100;

export function endlessCoins(score: number): number {
  return Math.floor(score / POINTS_PER_COIN);
}

/** Flat bonus for finishing the Daily Challenge, on top of the score's coins. */
export const DAILY_CHALLENGE_COINS = 100;

/** Bonus for clearing a milestone level (100, 200…) for the first time. */
export const MILESTONE_COINS = 1000;

/** Shop: watch an ad for coins, as often as the player likes (no daily cap since 28/11/2026). */
export const FREE_COINS_REWARD = 100;

/** Easter-egg board: a big prize, since it is hidden — but once per local day, so relaunching the app can't farm it. */
export const SECRET_BOARD_COINS = 500;


/** Login streak rewards, day 1 → day 7, then the cycle restarts. Day 7 also gives a hint. */
export const STREAK_REWARDS = [20, 30, 40, 50, 60, 80, 150] as const;
export const STREAK_BONUS_DAY = 7;

/**
 * The player's own calendar day ("2026-09-30") for the chest and the streak, so they roll over
 * at the player's midnight. The Daily Challenge deliberately stays on UTC (run.ts utcDay):
 * everyone must get the same board on the same day.
 */
export function localDay(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface StreakState {
  /** UTC day of the last claimed reward ("2026-09-30"), or null if never claimed. */
  lastClaimDay: string | null;
  /** Consecutive days claimed so far, 0 before the first claim. */
  streak: number;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function canClaimDaily(state: StreakState, today: string): boolean {
  return state.lastClaimDay !== today;
}

/**
 * The chest opens only once the player has finished something today (a level, a run, the secret
 * board): `playedDay` is the local day of the last finished game.
 */
export function canOpenChest(state: StreakState, playedDay: string | null | undefined, today: string): boolean {
  return playedDay === today && canClaimDaily(state, today);
}

/**
 * Claiming on the day after the last claim continues the streak; missing a day restarts it.
 * Returns the new state and the coins for the day being claimed.
 */
export function claimDaily(state: StreakState, today: string): { next: StreakState; coins: number; bonusHint: boolean } {
  if (!canClaimDaily(state, today)) return { next: state, coins: 0, bonusHint: false };
  const continues = state.lastClaimDay !== null && daysBetween(state.lastClaimDay, today) === 1;
  const streak = continues ? state.streak + 1 : 1;
  const dayInCycle = ((streak - 1) % STREAK_REWARDS.length) + 1;
  return {
    next: { lastClaimDay: today, streak },
    coins: STREAK_REWARDS[dayInCycle - 1],
    bonusHint: dayInCycle === STREAK_BONUS_DAY,
  };
}

/** The day of the cycle (1–7) the next claim would land on — for the streak display. */
export function nextStreakDay(state: StreakState, today: string): number {
  const continues =
    state.lastClaimDay !== null &&
    (state.lastClaimDay === today || daysBetween(state.lastClaimDay, today) === 1);
  const streak = continues ? (state.lastClaimDay === today ? state.streak : state.streak + 1) : 1;
  return ((streak - 1) % STREAK_REWARDS.length) + 1;
}

// Interstitials (MONETISATION.md §2B, changed 28/11/2026): the game shows plenty of them and
// sells their removal. From level 3: after every Endless, Daily or secret game, and every third
// career level (levels are short), at least 30 s apart. Only Pairs+ (or "remove ads") turns
// them off — buying coins or an icon pack does not.
export const INTERSTITIAL_RULES = {
  minLevelReached: 3,
  gamesBetween: 1,
  levelsBetween: 3,
  minIntervalMs: 30_000,
} as const;

/** A career level, or any other game (Endless, Daily, secret board). */
export type FinishedGameKind = "level" | "game";

/** Coins credited once with Pairs+ (shown on the offer as "+10 000"). */
export const PLUS_BONUS_COINS = 10_000;

/** The "remove ads with Pairs+" sheet follows every Nth interstitial. */
export const UPSELL_EVERY_ADS = 7;

export function shouldShowInterstitial(input: {
  adsRemoved: boolean;
  highestLevel: number;
  /** What was just finished. */
  kind?: FinishedGameKind;
  gamesSinceLast: number;
  /** Career levels finished since the last interstitial. */
  levelsSinceLast?: number;
  lastShownAt: number | null;
  now: number;
}): boolean {
  if (input.adsRemoved) return false;
  if (input.highestLevel < INTERSTITIAL_RULES.minLevelReached) return false;
  if (input.kind === "level") {
    if ((input.levelsSinceLast ?? 0) < INTERSTITIAL_RULES.levelsBetween) return false;
  } else if (input.gamesSinceLast < INTERSTITIAL_RULES.gamesBetween) return false;
  if (input.lastShownAt !== null && input.now - input.lastShownAt < INTERSTITIAL_RULES.minIntervalMs) return false;
  return true;
}
