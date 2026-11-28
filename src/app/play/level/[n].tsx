import { Redirect, router, useLocalSearchParams } from "expo-router";
import * as StoreReview from "expo-store-review";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";

import { setupBoard } from "@/game/board";
import { BOOSTER_PRICES, levelCoins, localDay, MILESTONE_COINS, PEEK_MS, type BoosterId } from "@/game/economy";
import { hintTarget } from "@/game/engine";
import { getPack, ICON_PACKS } from "@/game/iconPacks";
import { playFx } from "@/fx/store";
import { getLevel, MILESTONE_EVERY, starsFor, type Level } from "@/game/levels";
import { randomSeed } from "@/game/rng";
import { useBoardGame, useElapsed } from "@/game/useBoardGame";
import { showRewarded, useAds } from "@/lib/ads";
import { track } from "@/lib/analytics";
import { formatDuration, formatScore } from "@/lib/format";
import { hapticImpact } from "@/lib/haptics";
import { leaveFinishedGame } from "@/lib/postGame";
import { levelQuip } from "@/lib/quips";
import { queueEarnedAppIcons } from "@/lib/appIcons";
import { END_OF_GAME_DELAY_MS, useDelayedTrue } from "@/lib/useDelayedTrue";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { useProgress } from "@/store/progress";
import { useWallet } from "@/store/wallet";
import { AppButton, AppButtonGroup } from "@/ui/AppButton";
import { CoinIcon, CoinPrice } from "@/ui/ButtonIcons";
import { DoubleCoinsButton } from "@/ui/DoubleCoinsButton";
import { Board } from "@/ui/Board";
import { ResultPanel, useResultWidths } from "@/ui/ResultPanel";
import { Screen } from "@/ui/Screen";
import { StarRow, starsLandedAt } from "@/ui/StarRow";
import { colors, space } from "@/ui/theme";

// Ask for a review only after a clearly good moment, once (same restraint as FaceUp).
const REVIEW_MIN_LEVEL = 5;

export default function LevelScreen() {
  const { n } = useLocalSearchParams<{ n: string }>();
  const level = getLevel(Number(n));
  const [attempt, setAttempt] = useState(0);

  if (!level) return <Redirect href="/career" />;
  return <LevelRun key={`${level.number}-${attempt}`} level={level} onRetry={() => setAttempt((a) => a + 1)} />;
}

function LevelRun({ level, onRetry }: { level: Level; onRetry: () => void }) {
  const { t, i18n } = useTranslation();
  // The two booster buttons share the row: each label as wide as half the screen allows (minus
  // the side gutters, the gap and each button's glass chrome), capped so they don't sprawl.
  const { width: screenWidth } = useWindowDimensions();
  const boosterWidth = Math.min(130, Math.floor((screenWidth - 2 * space.gameScreen - 14) / 2) - 40);
  const [initial] = useState(() => setupBoard(randomSeed(), level.board));
  const { state, press, lastFlip } = useBoardGame(initial, { revealMs: level.board.revealMs });
  const elapsed = useElapsed(state);
  const boosters = useWallet((s) => s.boosters);
  const rewardedReady = useAds((s) => s.rewardedReady);
  const [previousStars] = useState(() => useProgress.getState().stars[level.number] ?? 0);
  const [peeking, setPeeking] = useState(false);
  const [flashIndex, setFlashIndex] = useState<number | null>(null);
  const [coinsEarned, setCoinsEarned] = useState(0);
  const [doubled, setDoubled] = useState(false);
  const recorded = useRef(false);
  const [quipSeed] = useState(Math.random);

  const complete = state.phase === "complete";
  const showResults = useDelayedTrue(complete, END_OF_GAME_DELAY_MS);
  const stars = complete ? starsFor(level, state.moves, elapsed) : 0;
  // Clearing level 100, 200… for the first time: a coin bonus (not doubled by the ad) and a party.
  const isMilestone = stars > 0 && !previousStars && level.number % MILESTONE_EVERY === 0;
  const leave = useLeaveGuard(state.moves > 0 && !complete, complete ? "level" : null);

  useEffect(() => {
    if (!complete || stars === 0 || recorded.current) return;
    recorded.current = true;
    const progress = useProgress.getState();
    progress.recordLevel(level.number, stars);
    useWallet.getState().markPlayed(localDay());
    const coins = levelCoins(stars, previousStars, level.number);
    useWallet.getState().addCoins(coins);
    setCoinsEarned(coins);
    // Level 100, 200…: the bonus and the rewards are given now, announced back on the home screen.
    if (isMilestone) {
      useWallet.getState().addCoins(MILESTONE_COINS);
      useWallet.getState().queueMilestone(level.number);
    }
    // Career rewards: packs earned at a given level (the Legends pack at 100).
    for (const pack of ICON_PACKS) {
      if (pack.price.kind === "level" && pack.price.level === level.number) useWallet.getState().unlockPack(pack.id);
    }
    track("level_complete", { level: level.number, stars, moves: state.moves });
    // Finishing level 25 or the last 3-star level can unlock an app icon (celebrated back home).
    queueEarnedAppIcons();
    // Not a single memory slip: the full-screen celebration.
    if (state.memoryErrors === 0) {
      playFx({ kind: "perfect", emojis: getPack(useWallet.getState().activePack).icons.map((i) => i.asset) });
    }
    if (stars === 3 && level.number >= REVIEW_MIN_LEVEL && !progress.reviewRequested) {
      progress.markReviewRequested();
      StoreReview.isAvailableAsync()
        .then((available) => (available ? StoreReview.requestReview() : undefined))
        .catch(() => {});
    }
  }, [complete, stars, level.number, previousStars, state.moves, state.memoryErrors, isMilestone]);

  // Uses an owned booster, or buys one with coins; offers the shop (or an ad, for hints) otherwise.
  const spendBooster = async (id: BoosterId, apply: () => void) => {
    if (useWallet.getState().consumeBooster(id)) {
      track("booster_used", { booster: id, level: level.number });
      apply();
      return;
    }
    const price = BOOSTER_PRICES[id];
    Alert.alert(t("boosters.notEnough"), t("boosters.notEnoughBody", { price }), [
      ...(rewardedReady
        ? [
            {
              text: id === "hint" ? t("boosters.adHint") : t("boosters.adPeek"),
              onPress: async () => {
                if (await showRewarded(id)) {
                  track("booster_used", { booster: id, level: level.number, via: "ad" });
                  apply();
                }
              },
            },
          ]
        : []),
      { text: t("boosters.toShop"), onPress: () => router.push("/shop") },
      { text: t("cancel"), style: "cancel" },
    ]);
  };

  // Peek: every card face up for a moment, only before the first flip (it would be meaningless later).
  const peek = () =>
    spendBooster("peek", () => {
      setPeeking(true);
      hapticImpact();
      setTimeout(() => setPeeking(false), PEEK_MS);
    });
  // Hint: flashes where the partner of a card already seen is; the player still has to tap it.
  const hint = () =>
    spendBooster("hint", () => {
      const target = hintTarget(state);
      if (target === null) return;
      setFlashIndex(target);
      hapticImpact();
      setTimeout(() => setFlashIndex(null), PEEK_MS);
    });

  // How close the next star was: the line that makes "Play again" tempting.
  const nearMiss = (() => {
    if (!complete || stars === 3) return null;
    if (stars === 1) return t("game.nearMoves", { count: state.moves - level.moves2, stars: 2 });
    if (state.moves > level.moves3) return t("game.nearMoves", { count: state.moves - level.moves3, stars: 3 });
    return t("game.nearSeconds", { count: Math.max(1, Math.ceil(elapsed / 1000 - level.seconds3)), stars: 3 });
  })();

  const flashing = peeking || flashIndex !== null;
  const canPeek = state.startedAt === null && !flashing;
  const canHint = hintTarget(state) !== null && !flashing;
  const widths = useResultWidths();

  const double = async () => {
    if (!doubled && (await showRewarded("double_coins"))) {
      useWallet.getState().addCoins(coinsEarned);
      setDoubled(true);
    }
  };

  return (
    <Screen
      title={t("career.level", { n: level.number })}
      onBack={leave}
      compact
      trailing={<Text style={styles.clock}>{formatDuration(elapsed)}</Text>}
    >
      <View style={styles.hud}>
        <Text style={styles.hudText}>
          {t("game.moves")} {state.moves}
        </Text>
        <Text style={styles.hudText}>
          {t("game.pairs", { found: state.pairsFound, total: state.icons.length / 2 })}
        </Text>
      </View>

      <View style={styles.boardArea} pointerEvents={flashing ? "none" : "auto"}>
        <Board
          state={state}
          boardKey="level"
          onCardPress={press}
          revealAll={peeking}
          flashIndex={flashIndex}
          lastFlip={lastFlip}
          matchLabel={(flip) => (flip.streak >= 2 ? `×${flip.streak}` : null)}
          finale={complete ? "wave" : null}
        />
      </View>

      <View style={styles.boosters}>
        <AppButtonGroup
          direction="horizontal"
          buttons={(["peek", "hint"] as const).map((id) => {
            const owned = boosters[id];
            const disabled = id === "peek" ? !canPeek : !canHint;
            const name = t(`boosters.${id}`);
            return {
              label: `${name} · ${owned > 0 ? owned : t("boosters.price", { price: BOOSTER_PRICES[id] })}`,
              onPress: id === "peek" ? peek : hint,
              disabled,
              width: boosterWidth,
              // Owned: how many are left. None left: the price, coin first, no "coins" word.
              content:
                owned > 0 ? (
                  <Text style={[styles.boosterLabel, disabled && styles.boosterLabelOff]}>{`${name} · ${owned}`}</Text>
                ) : (
                  <CoinPrice
                    prefix={`${name} ·`}
                    amount={formatScore(BOOSTER_PRICES[id], i18n.language)}
                    color={disabled ? colors.muted : colors.text}
                  />
                ),
            };
          })}
        />
      </View>

      {showResults && (
        <ResultPanel
          title={levelQuip(t, stars, quipSeed) || t("game.levelComplete")}
          headline={<StarRow earned={stars} size={40} animate />}
          stats={[
            { label: t("game.moves"), value: String(state.moves) },
            { label: t("game.time"), value: formatDuration(elapsed) },
            ...(coinsEarned > 0
              ? [
                  {
                    label: t("shop.coins"),
                    value: `+${formatScore(doubled ? coinsEarned * 2 : coinsEarned, i18n.language)}`,
                    count: { to: doubled ? coinsEarned * 2 : coinsEarned, prefix: "+", delay: starsLandedAt(stars) },
                    icon: <CoinIcon />,
                  },
                ]
              : []),
          ]}
          footer={
            <>
              <AppButton
                label={t("game.nextLevel")}
                variant="primary"
                size="large"
                width={widths.full}
                onPress={() =>
                  leaveFinishedGame(
                    () => router.replace({ pathname: "/play/level/[n]", params: { n: String(level.number + 1) } }),
                    "level",
                  )
                }
              />
              <AppButtonGroup
                direction="horizontal"
                buttons={[
                  {
                    label: t("game.retry"),
                    size: "large" as const,
                    width: widths.half,
                    onPress: () => leaveFinishedGame(onRetry, "level"),
                  },
                  {
                    label: t("game.levels"),
                    size: "large" as const,
                    width: widths.half,
                    onPress: () => leaveFinishedGame(() => router.back(), "level"),
                  },
                ]}
              />
            </>
          }
        >
          {nearMiss && (
            <Animated.Text entering={FadeIn.delay(starsLandedAt(stars) + 150).duration(260)} style={styles.nearMiss}>
              {nearMiss}
            </Animated.Text>
          )}
          <DoubleCoinsButton doubled={doubled} canDouble={rewardedReady && coinsEarned > 0} onDouble={double} />
        </ResultPanel>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  clock: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  hud: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
  },
  hudText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  boardArea: {
    flex: 1,
  },
  boosters: {
    alignItems: "center",
    paddingVertical: 12,
  },
  boosterLabel: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "700",
  },
  boosterLabelOff: {
    color: colors.muted,
  },
  nearMiss: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
  },
  done: {
    color: colors.muted,
    fontSize: 15,
  },
});
