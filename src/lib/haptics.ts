import * as Haptics from "expo-haptics";

import { playPattern, patternsSupported, type HapticEvent } from "../../modules/pairs-haptics";
import { useSettings } from "@/store/settings";

// Every moment of the game has its own feel, and the good ones are big (Block Blast's lesson):
// a crisp click to turn a card, a double knock for a pair that grows with the streak, a drum
// roll to clear a board. On iOS they are Core Haptics patterns (modules/pairs-haptics);
// elsewhere, the closest expo-haptics tap.
function enabled(): boolean {
  return useSettings.getState().haptics;
}

function play(events: HapticEvent[], fallback: () => Promise<void>) {
  if (!enabled()) return;
  if (patternsSupported) playPattern(events);
  else fallback().catch(() => {});
}

const IMPACT: Record<Haptics.ImpactFeedbackStyle, HapticEvent> = {
  [Haptics.ImpactFeedbackStyle.Light]: { time: 0, intensity: 0.55, sharpness: 0.7 },
  [Haptics.ImpactFeedbackStyle.Medium]: { time: 0, intensity: 0.8, sharpness: 0.55 },
  [Haptics.ImpactFeedbackStyle.Heavy]: { time: 0, intensity: 1, sharpness: 0.4 },
  [Haptics.ImpactFeedbackStyle.Soft]: { time: 0, intensity: 0.5, sharpness: 0.15 },
  [Haptics.ImpactFeedbackStyle.Rigid]: { time: 0, intensity: 0.9, sharpness: 1 },
};

/** Turning a card, ticking a picker: a short crisp click. */
export function hapticTick() {
  play([{ time: 0, intensity: 0.6, sharpness: 0.9 }], () => Haptics.selectionAsync());
}

export function hapticImpact(style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) {
  play([IMPACT[style]], () => Haptics.impactAsync(style));
}

/**
 * A pair: two knocks, the second harder the longer the streak; from 3 in a row a third, sharper
 * one, and on a streak milestone (the callout on the board) a roll and a last hit on top.
 */
export function hapticPair(streak: number, milestone = false) {
  const lift = Math.min(Math.max(streak - 1, 0), 6) * 0.05;
  const events: HapticEvent[] = [
    { time: 0, intensity: 0.85, sharpness: 0.45 },
    { time: 75, intensity: 0.7 + lift, sharpness: 0.75 },
  ];
  if (streak >= 3) events.push({ time: 150, intensity: 1, sharpness: 1 });
  // The board shakes from 5 in a row (Board.tsx): a rumble under the same swings, so the jolt
  // is felt as well as seen. Short on a plain pair, long with a final hit on a milestone.
  if (milestone)
    events.push(
      { time: 20, intensity: 0.9, sharpness: 0.25, duration: 300 },
      { time: 180, intensity: 0.8, sharpness: 0.6 },
      { time: 340, intensity: 1, sharpness: 0.9 },
    );
  else if (streak >= 5) events.push({ time: 20, intensity: 0.55, sharpness: 0.3, duration: 150 });
  play(events, () =>
    Haptics.impactAsync(streak >= 3 ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium),
  );
}

/** A miss: a dull, low bump. */
export function hapticMiss() {
  play([{ time: 0, intensity: 0.5, sharpness: 0.1 }], () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
}

/** A board cleared, a level won: a quick drum roll that ends on a big hit. */
export function hapticSuccess() {
  play(
    [
      { time: 0, intensity: 0.45, sharpness: 0.5 },
      { time: 70, intensity: 0.6, sharpness: 0.6 },
      { time: 140, intensity: 0.75, sharpness: 0.7 },
      { time: 210, intensity: 0.9, sharpness: 0.8 },
      { time: 300, intensity: 1, sharpness: 1 },
      { time: 300, intensity: 0.6, sharpness: 0.25, duration: 280 },
    ],
    () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  );
}

/** A miss that costs a life: a hard hit and a rumble that dies away. */
export function hapticError() {
  play(
    [
      { time: 0, intensity: 1, sharpness: 0.35 },
      { time: 40, intensity: 0.8, sharpness: 0.1, duration: 300 },
      { time: 380, intensity: 0.6, sharpness: 0.2 },
    ],
    () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  );
}
