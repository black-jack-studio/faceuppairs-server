import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Alert, BackHandler } from "react-native";

import type { FinishedGameKind } from "@/game/economy";

import { leaveFinishedGame } from "./postGame";

/**
 * Leaving a board in progress asks first — from the on-screen back button and from Android's
 * hardware back (swipe-back is disabled for game screens in the root layout). Leaving a finished
 * game that way goes through the same door as the results buttons (the interstitial, if due):
 * the back arrow used to skip it.
 */
export function useLeaveGuard(inProgress: boolean, finished: FinishedGameKind | null = null) {
  const { t } = useTranslation();

  const leave = useCallback(() => {
    if (finished) {
      leaveFinishedGame(() => router.back(), finished);
      return;
    }
    if (!inProgress) {
      router.back();
      return;
    }
    Alert.alert(t("game.quitTitle"), t("game.quitBody"), [
      { text: t("cancel"), style: "cancel" },
      { text: t("game.quit"), style: "destructive", onPress: () => router.back() },
    ]);
  }, [inProgress, finished, t]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        leave();
        return true;
      });
      return () => sub.remove();
    }, [leave]),
  );

  return leave;
}
