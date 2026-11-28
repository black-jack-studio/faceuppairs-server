// Streak milestones: the moments the board shouts (a callout in the middle, a stronger haptic)
// and the colour of the callout. Faceup's pastel accents: DESIGN.md keeps them off the
// cards, and here they colour the words shouted above it, never a card.

export type CalloutTier = "nice" | "huge" | "incredible" | "unstoppable" | "legendary" | "godlike";

const MILESTONES: readonly [number, CalloutTier][] = [
  [3, "nice"],
  [5, "huge"],
  [7, "incredible"],
  [10, "unstoppable"],
  [15, "legendary"],
];

/** The word to shout for this streak, or null when it isn't a milestone. 20, 25, 30… are godlike. */
export function streakCallout(streak: number): CalloutTier | null {
  const hit = MILESTONES.find(([n]) => n === streak);
  if (hit) return hit[1];
  return streak >= 20 && streak % 5 === 0 ? "godlike" : null;
}

const WHITE = "#F5F5F5";
const GREEN = "#B5F3C7";
const BLUE = "#8CCBFF";
const PURPLE = "#B79CFF";
const GOLD = "#F8CA5A";

/** Colour of the frame and the callout: it warms up as the streak grows. */
export function streakColor(streak: number): string {
  if (streak >= 10) return GOLD;
  if (streak >= 7) return PURPLE;
  if (streak >= 5) return BLUE;
  if (streak >= 4) return GREEN;
  return WHITE;
}

/** From this streak on, every pair gives the board a small shake; a milestone gives a big one. */
export const SHAKE_FROM = 5;

/** How far the board jolts (px) for this pair: 0 for none. */
export function shakeAmplitude(streak: number, milestone: boolean): number {
  if (milestone) return Math.min(7 + streak * 0.3, 13);
  return streak >= SHAKE_FROM ? 3 : 0;
}
