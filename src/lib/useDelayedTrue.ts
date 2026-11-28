import { useEffect, useState } from "react";

/**
 * True only once `value` has stayed true for `delayMs`; false again immediately when it turns
 * false. Used so an end-of-game panel lets the last card finish flipping (and the player see
 * it) before covering the board.
 *
 * Once true it stays true while `value` does, even if `delayMs` changes: tapping "End game" on
 * the revive offer switches the delay from 900 to 0, and resetting then made the results panel
 * mount, unmount and mount again, sending the run to the server twice (the second send came
 * back "already finished" and the page said the score wasn't kept).
 */
export function useDelayedTrue(value: boolean, delayMs: number): boolean {
  const [delayed, setDelayed] = useState(false);

  // Reset only when the value itself turns false, never on a change of delay.
  useEffect(() => {
    if (!value) return;
    return () => setDelayed(false);
  }, [value]);

  useEffect(() => {
    if (!value || delayed) return;
    const timer = setTimeout(() => setDelayed(true), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, delayed]);

  return value && delayed;
}

/** Card flip (260 ms) plus a beat to take in the finished board. */
export const END_OF_GAME_DELAY_MS = 900;
