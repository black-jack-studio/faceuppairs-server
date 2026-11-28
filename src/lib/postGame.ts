import { router } from "expo-router";

import type { FinishedGameKind } from "@/game/economy";
import { useWallet } from "@/store/wallet";

import { afterGameFinished } from "./ads";
import { track } from "./analytics";

// Let the screen the player was heading to settle before the sheet rises over it.
const UPSELL_DELAY_MS = 450;

/**
 * Leaving a finished game: the interstitial (if due), then wherever the player was going, and
 * after every 7th ad (UPSELL_EVERY_ADS) the offer to remove them with Pairs+.
 */
export async function leaveFinishedGame(go: () => void, kind: FinishedGameKind = "game"): Promise<void> {
  const adShown = await afterGameFinished(kind);
  go();
  if (!adShown || !useWallet.getState().takeUpsellTurn()) return;
  setTimeout(() => {
    track("upsell_shown", { after: "interstitial" });
    router.push("/remove-ads");
  }, UPSELL_DELAY_MS);
}
