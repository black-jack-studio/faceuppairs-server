import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState } from "react-native";
import { useShallow } from "zustand/react/shallow";

import { applyLanguage } from "@/i18n";
import { ensureAccount, flushPendingDeletion, syncICloudAccount } from "@/lib/account";
import { initAds, useAds } from "@/lib/ads";
import { identify, setAnalyticsEnabled } from "@/lib/analytics";
import { flushCloudSave, startCloudSave, syncCloudSave } from "@/lib/cloudSave";
import { flushNickname } from "@/lib/nickname";
import { FxLayer } from "@/fx/FxLayer";
import { wakeServer } from "@/lib/api";
import { initPurchases } from "@/lib/purchases";
import { onAppOpened } from "@/lib/reminders";
import { flushRuns } from "@/lib/runQueue";
import { useProgress } from "@/store/progress";
import { analyticsAllowed, useSettings } from "@/store/settings";
import { useWallet } from "@/store/wallet";
import { colors } from "@/ui/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

// The logo splash stays up for the same time on every launch, however fast the stores load, so
// the wait never feels different from one opening to the next. The home screen is mounted
// underneath for SPLASH_SETTLE_MS before the splash lifts, so everything is already in place
// (images drawn, badges decided) when it appears.
const APP_START = Date.now();
const SPLASH_MIN_MS = 1100;
const SPLASH_SETTLE_MS = 350;

const STORES = [useProgress, useSettings, useWallet];

// Progress, settings and wallet come back from disk asynchronously. Keeping the splash up until
// they have means the level map never flashes "only level 1 unlocked" and coins never read 0.
function useStoresHydrated(): boolean {
  const isHydrated = () => STORES.every((store) => store.persist.hasHydrated());
  const [hydrated, setHydrated] = useState(isHydrated);

  useEffect(() => {
    const check = () => setHydrated(isHydrated());
    const unsubscribers = STORES.map((store) => store.persist.onFinishHydration(check));
    check();
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, []);

  return hydrated;
}

/** How much this device's account has been played: levels, runs, and a purchase above all. */
function playWeight(): number {
  const progress = useProgress.getState();
  const wallet = useWallet.getState();
  return Object.keys(progress.stars).length + progress.endlessRuns + (wallet.hasPurchased ? 1000 : 0);
}

/** Nothing worth keeping on this device yet: no purchase, barely any levels or runs. */
function isFreshInstall(): boolean {
  const progress = useProgress.getState();
  return !useWallet.getState().hasPurchased && progress.endlessRuns < 3 && Object.keys(progress.stars).length <= 5;
}

/** Everything that needs the network, retried whenever the app comes back to the foreground. */
async function syncWithServer() {
  wakeServer();
  await flushPendingDeletion();
  const account = await ensureAccount();
  if (!account) return;
  // One account per Apple ID: if another device's got further and this one has barely been
  // played, switch to it (its progress comes back through the cloud save just below).
  await syncICloudAccount(playWeight(), isFreshInstall());
  const current = (await ensureAccount()) ?? account;
  identify(current.id);
  await syncCloudSave(current);
  await flushNickname();
  await flushRuns();
}

export default function RootLayout() {
  const hydrated = useStoresHydrated();
  const language = useSettings((s) => s.language);
  const analyticsChoice = useSettings((s) => s.analytics);
  const consent = useAds(
    useShallow((s) => ({
      consentSettled: s.consentSettled,
      consentRegionKnown: s.consentRegionKnown,
      privacyOptionsRequired: s.privacyOptionsRequired,
    })),
  );
  const { t } = useTranslation();

  useEffect(() => {
    applyLanguage(language);
  }, [language]);

  // GDPR / CNIL: usage statistics only with consent where the law requires it.
  const analyticsOn = analyticsAllowed(analyticsChoice, consent);
  useEffect(() => {
    setAnalyticsEnabled(analyticsOn);
  }, [analyticsOn]);

  useEffect(() => {
    if (!hydrated) return;
    const wait = Math.max(SPLASH_MIN_MS - (Date.now() - APP_START), SPLASH_SETTLE_MS);
    const lift = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), wait);
    // Order matters for ads: consent (inside initAds) comes before any ad request.
    initAds();
    initPurchases();
    const stopCloudSave = startCloudSave();
    syncWithServer();
    onAppOpened(t);

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        syncWithServer();
        onAppOpened(t);
      }
      // Leaving the app: send the latest save now rather than in a few seconds.
      else if (state === "background") void flushCloudSave();
    });
    return () => {
      clearTimeout(lift);
      sub.remove();
      stopCloudSave();
    };
  }, [hydrated, t]);

  if (!hydrated) return null;

  const sheet = {
    presentation: "formSheet" as const,
    sheetGrabberVisible: true,
    contentStyle: { backgroundColor: colors.board },
  };

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.board },
        }}
      >
        {/* A swipe-back mid-game would drop the board without the quit confirmation. */}
        <Stack.Screen name="play/level/[n]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="play/endless" options={{ gestureEnabled: false }} />
        <Stack.Screen name="play/daily" options={{ gestureEnabled: false }} />
        <Stack.Screen name="play/secret" options={{ gestureEnabled: false }} />
        <Stack.Screen name="legal/[doc]" options={{ ...sheet, sheetAllowedDetents: [0.75, 1] }} />
        <Stack.Screen name="settings/username" options={{ ...sheet, sheetAllowedDetents: [0.6] }} />
        <Stack.Screen name="chest" options={{ ...sheet, sheetAllowedDetents: "fitToContents" }} />
        <Stack.Screen name="app-icon" options={{ ...sheet, sheetAllowedDetents: [0.92] }} />
        <Stack.Screen name="icon-unlocked" options={{ ...sheet, sheetAllowedDetents: "fitToContents" }} />
        <Stack.Screen name="remove-ads" options={{ ...sheet, sheetAllowedDetents: "fitToContents" }} />
      </Stack>
      <FxLayer />
    </>
  );
}
