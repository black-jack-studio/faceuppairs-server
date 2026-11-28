import mobileAds, {
  AdEventType,
  AdsConsent,
  AdsConsentPrivacyOptionsRequirementStatus,
  InterstitialAd,
  RewardedAd,
  RewardedAdEventType,
  TestIds,
} from "react-native-google-mobile-ads";
import { create } from "zustand";

import { ADMOB_UNITS } from "@/config/env";
import { shouldShowInterstitial, type FinishedGameKind } from "@/game/economy";
import { highestUnlockedLevel, useProgress } from "@/store/progress";
import { useWallet } from "@/store/wallet";

import { track } from "./analytics";
import { askTrackingOnce } from "./tracking";

// MONETISATION.md §2: rewarded ads are the backbone and always the player's choice;
// interstitials are capped by shouldShowInterstitial. No banners.

// Google's test units, never the real ones, in development and in TestFlight builds (codemagic.yaml
// sets EXPO_PUBLIC_ADS_TEST there): testers tapping real ads would count as invalid traffic on the
// AdMob account. The store release workflow leaves it unset.
const useTestAds = __DEV__ || process.env.EXPO_PUBLIC_ADS_TEST === "true";
const rewardedUnit = useTestAds ? TestIds.REWARDED : ADMOB_UNITS.rewarded;
const interstitialUnit = useTestAds ? TestIds.INTERSTITIAL : ADMOB_UNITS.interstitial;

export type RewardPlacement = "revive" | "double_coins" | "hint" | "peek" | "daily_chest" | "free_coins";

interface AdsState {
  /** A rewarded ad is loaded and can be shown right now. Buttons hide otherwise. */
  rewardedReady: boolean;
  /** Europe (UMP): the privacy options form must stay reachable from Settings. */
  privacyOptionsRequired: boolean;
  /**
   * The consent step is over (form answered, not needed, or failed). Other first-launch prompts
   * wait for it: iOS shows one modal at a time, and a dropped consent form means no ads at all.
   */
  consentSettled: boolean;
  /**
   * UMP answered, so privacyOptionsRequired reflects the player's region. False when consent
   * couldn't be gathered (offline, no ad units): other consent decisions then assume it applies.
   */
  consentRegionKnown: boolean;
}

export const useAds = create<AdsState>(() => ({
  rewardedReady: false,
  privacyOptionsRequired: false,
  consentSettled: false,
  consentRegionKnown: false,
}));

let initialized = false;
let rewarded: RewardedAd | null = null;
let interstitial: InterstitialAd | null = null;
let interstitialLoaded = false;

/**
 * Consent first (Google's UMP form, shown only where the law requires it), then Apple's tracking
 * prompt (iOS, first launch), then the SDK. Nothing is requested before both are answered.
 */
export async function initAds(): Promise<void> {
  if (initialized) return;
  if (!rewardedUnit) {
    useAds.setState({ consentSettled: true });
    return;
  }
  let canRequestAds = false;
  try {
    const consent = await AdsConsent.gatherConsent();
    useAds.setState({
      privacyOptionsRequired: consent.privacyOptionsRequirementStatus === AdsConsentPrivacyOptionsRequirementStatus.REQUIRED,
      consentRegionKnown: true,
    });
    canRequestAds = consent.canRequestAds;
  } catch {
    // Consent service unreachable: no ads this session, but the tracking question still gets asked.
  }
  try {
    await askTrackingOnce();
  } finally {
    useAds.setState({ consentSettled: true });
  }
  if (!canRequestAds) return;
  try {
    await mobileAds().initialize();
    initialized = true;
    loadRewarded();
    loadInterstitial();
  } catch {
    // No ads this session (SDK failed to start). The game is unaffected.
  }
}

export async function showAdPrivacyOptions(): Promise<void> {
  await AdsConsent.showPrivacyOptionsForm().catch(() => {});
}

function loadRewarded() {
  if (!rewardedUnit) return;
  rewarded = RewardedAd.createForAdRequest(rewardedUnit);
  const unsubscribe = rewarded.addAdEventListener(RewardedAdEventType.LOADED, () => {
    useAds.setState({ rewardedReady: true });
    unsubscribe();
  });
  const unsubscribeError = rewarded.addAdEventListener(AdEventType.ERROR, () => {
    unsubscribeError();
    // Retry later rather than hammering the network on no-fill.
    setTimeout(loadRewarded, 60_000);
  });
  rewarded.load();
}

/** Resolves true only if the player watched to the end and earned the reward. */
export function showRewarded(placement: RewardPlacement): Promise<boolean> {
  const ad = rewarded;
  if (!ad || !useAds.getState().rewardedReady) return Promise.resolve(false);
  useAds.setState({ rewardedReady: false });
  track("ad_rewarded_shown", { placement });

  return new Promise((resolve) => {
    let earned = false;
    const subs = [
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
      }),
      ad.addAdEventListener(AdEventType.CLOSED, () => finish()),
      ad.addAdEventListener(AdEventType.ERROR, () => finish()),
    ];
    const finish = () => {
      subs.forEach((unsubscribe) => unsubscribe());
      if (earned) track("ad_rewarded_earned", { placement });
      resolve(earned);
      loadRewarded();
    };
    ad.show().catch(() => finish());
  });
}

function loadInterstitial() {
  if (!interstitialUnit) return;
  interstitialLoaded = false;
  interstitial = InterstitialAd.createForAdRequest(interstitialUnit);
  const unsubscribe = interstitial.addAdEventListener(AdEventType.LOADED, () => {
    interstitialLoaded = true;
    unsubscribe();
  });
  const unsubscribeError = interstitial.addAdEventListener(AdEventType.ERROR, () => {
    unsubscribeError();
    setTimeout(loadInterstitial, 60_000);
  });
  interstitial.load();
}

/**
 * Call when the player leaves a finished game. Counts the game, and shows an interstitial only
 * if every rule allows it (never with Pairs+, never early in the game, capped). Resolves once
 * the ad is closed, so navigation happens after it, with whether one was shown.
 */
export async function afterGameFinished(kind: FinishedGameKind): Promise<boolean> {
  const wallet = useWallet.getState();
  wallet.noteGameFinished(kind);
  const now = Date.now();
  const allowed = shouldShowInterstitial({
    // Only Pairs+ / remove ads: an icon pack or coins don't buy an ad-free game.
    adsRemoved: wallet.adsRemoved,
    highestLevel: highestUnlockedLevel(useProgress.getState().stars),
    kind,
    gamesSinceLast: useWallet.getState().gamesSinceInterstitial,
    levelsSinceLast: useWallet.getState().levelsSinceInterstitial,
    lastShownAt: wallet.lastInterstitialAt,
    now,
  });
  const ad = interstitial;
  if (__DEV__) console.warn("[ads] after game", { kind, allowed, loaded: interstitialLoaded });
  if (!allowed || !ad || !interstitialLoaded) return false;

  await new Promise<void>((resolve) => {
    const subs = [
      ad.addAdEventListener(AdEventType.CLOSED, () => done()),
      ad.addAdEventListener(AdEventType.ERROR, () => done()),
    ];
    const done = () => {
      subs.forEach((unsubscribe) => unsubscribe());
      resolve();
      loadInterstitial();
    };
    useWallet.getState().noteInterstitialShown(now);
    track("ad_interstitial_shown");
    ad.show().catch(() => done());
  });
  return true;
}
