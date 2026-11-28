import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import {
  DAILY_CHALLENGE_COINS,
  endlessCoins,
  localDay,
  REVIVE_PRICE,
} from "@/game/economy";
import { elapsedMs, totalPairs, type FlipLogEntry } from "@/game/engine";
import { boardClearPoints, endlessBoardConfig, pairPoints, SCORING, STARTING_LIVES } from "@/game/endless";
import { playFx } from "@/fx/store";
import { dailySeed, rebuildRun, runBoard, scoreRun, utcDay, type Resume } from "@/game/run";
import { randomSeed } from "@/game/rng";
import { useBoardGame } from "@/game/useBoardGame";
import {
  ensureAccount,
  forgetUnknownAccount,
  getCredentials,
} from "@/lib/account";
import { showRewarded, useAds } from "@/lib/ads";
import { track } from "@/lib/analytics";
import { api, START_TIMEOUT_MS } from "@/lib/api";
import { formatCountdown, formatScore, nextUtcMidnight } from "@/lib/format";
import { hapticSuccess } from "@/lib/haptics";
import { leaveFinishedGame } from "@/lib/postGame";
import { runQuip } from "@/lib/quips";
import { submitRun } from "@/lib/runQueue";
import { END_OF_GAME_DELAY_MS, useDelayedTrue } from "@/lib/useDelayedTrue";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { useProgress } from "@/store/progress";
import { savedRunReady, useSavedRun } from "@/store/savedRun";
import { useWallet } from "@/store/wallet";
import { AppButton, AppButtonGroup } from "@/ui/AppButton";
import { CoinIcon, CoinPrice, PlayBadge } from "@/ui/ButtonIcons";
import { DoubleCoinsButton } from "@/ui/DoubleCoinsButton";
import { Emoji, UI_EMOJI } from "@/ui/Emoji";
import { AnimatedNumber } from "@/ui/AnimatedNumber";
import { Board, CLEAR_FINALE_MS } from "@/ui/Board";
import { LifeHeart, Stamp, StreakCounter } from "@/ui/RunHud";
import {
  BottomSheetPanel,
  ResultPanel,
  useResultWidths,
} from "@/ui/ResultPanel";
import { Screen } from "@/ui/Screen";
import { colors } from "@/ui/theme";

type Mode = "endless" | "daily";
// The cleared board's finale (cards flying out, bonus in the middle), then the next deal.
const NEXT_BOARD_DELAY_MS = CLEAR_FINALE_MS + 150;
// Five hearts must fit the header's 88 pt side slot.
const LIFE_SIZE = 16;
// The server refuses a run sent more than 7 days after it began (RUN_TTL_MS in server/src/app.ts):
// a run reopened later than this goes on unranked rather than ending in a "rejected" score.
// A day of margin, so a run resumed near the limit still has time to be finished.
const RESUME_RANKED_MS = 6 * 24 * 60 * 60 * 1000;

interface Session {
  seed: number;
  /** Server-issued run: the score will be ranked. Null when offline (local seed, unranked). */
  runId: string | null;
  startedAt: number;
  day: string;
  /** A run closed mid-game (app killed): its taps, to pick it up where it was. */
  resume?: Resume;
}

export function RankedRunScreen({ mode }: { mode: Mode }) {
  const [attempt, setAttempt] = useState(0);
  // Decided once, on entry. Recording today's score at the end of a run must not swap the
  // results page for this "already played" one: a second end screen right after the first.
  const [alreadyPlayed, setAlreadyPlayed] = useState(() => {
    const { daily } = useWallet.getState();
    return mode === "daily" && daily.day === utcDay() && daily.played;
  });
  const dailyBest = useWallet((s) => s.daily.bestScore);
  if (alreadyPlayed) return <DailyDone score={dailyBest} />;
  return (
    <RunLoader
      key={attempt}
      mode={mode}
      onPlayAgain={() => setAttempt((a) => a + 1)}
      onAlreadyPlayed={() => setAlreadyPlayed(true)}
    />
  );
}

function RunLoader({
  mode,
  onPlayAgain,
  onAlreadyPlayed,
}: {
  mode: Mode;
  onPlayAgain: () => void;
  onAlreadyPlayed: () => void;
}) {
  const { t } = useTranslation();
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const today = utcDay();
      // A run left mid-game picks up where it was (a Daily Challenge only on its own day).
      await savedRunReady();
      if (cancelled) return;
      const saved = useSavedRun.getState().runs[mode];
      if (saved && (mode !== "daily" || saved.day === today)) {
        const rankedStill = Date.now() - saved.startedAt < RESUME_RANKED_MS;
        setSession({
          seed: saved.seed,
          runId: rankedStill ? saved.runId : null,
          startedAt: saved.startedAt,
          day: saved.day,
          resume: { completed: saved.completed, current: saved.current, reviveAt: saved.reviveAt },
        });
        return;
      }
      if (saved) useSavedRun.getState().clear(mode);
      const localSeed = mode === "daily" ? dailySeed(today) : randomSeed();
      let credentials = await ensureAccount(START_TIMEOUT_MS);
      let res = credentials ? await api.startRun(credentials, mode) : null;
      // An account the server doesn't know would leave every game "offline" for good: start over
      // with a fresh one, once.
      if (res && !res.ok && res.status === 401) {
        await forgetUnknownAccount();
        credentials = await ensureAccount(START_TIMEOUT_MS);
        res = credentials ? await api.startRun(credentials, mode) : null;
      }
      if (cancelled) return;
      if (res?.ok) {
        setSession({ seed: res.data.seed, runId: res.data.runId, startedAt: Date.now(), day: today });
      } else if (res?.error === "daily_already_played") {
        // Played today on another phone or before a reinstall: show that result instead of an
        // unranked replay.
        const score = typeof res.data?.score === "number" ? res.data.score : 0;
        useWallet.getState().recordDaily(today, score);
        onAlreadyPlayed();
      } else {
        setSession({ seed: localSeed, runId: null, startedAt: Date.now(), day: today });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, onAlreadyPlayed]);

  if (!session) {
    return (
      <Screen title={mode === "daily" ? t("daily.title") : t("home.endless")}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.muted} />
        </View>
      </Screen>
    );
  }
  return <RunGame mode={mode} session={session} onPlayAgain={onPlayAgain} />;
}

type Phase = "playing" | "reviveOffer" | "over";

function RunGame({
  mode,
  session,
  onPlayAgain,
}: {
  mode: Mode;
  session: Session;
  onPlayAgain: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { seed, runId } = session;
  const [start] = useState(() => rebuildRun(seed, session.resume));
  const [boardIndex, setBoardIndex] = useState(start.boardIndex);
  const [completed, setCompleted] = useState<FlipLogEntry[][]>(start.completed);
  const [reviveAt, setReviveAt] = useState<number | null>(session.resume?.reviveAt ?? null);
  const [gaveUp, setGaveUp] = useState(false);
  // "End game" on the revive offer: the game is counted and the interstitial (if due) plays
  // right there, before the results — so leaving the results afterwards shows no second ad.
  const [counted, setCounted] = useState(false);
  const endingRef = useRef(false);
  const endGame = () => {
    if (endingRef.current) return;
    endingRef.current = true;
    setCounted(true);
    leaveFinishedGame(() => setGaveUp(true));
  };
  const initial = start.initial;
  const { state, press, reset, lastFlip } = useBoardGame(initial, {
    revealMs: endlessBoardConfig(boardIndex).revealMs,
    memoryErrorsCost: true,
  });
  const bestEndless = useProgress((s) => s.bestEndless);
  // The record as it stood when the run began: passing it mid-run is a moment of its own.
  const [bestAtStart] = useState(() => useProgress.getState().bestEndless);
  const rewardedReady = useAds((s) => s.rewardedReady);
  const coins = useWallet((s) => s.coins);
  const widths = useResultWidths();

  // The score shown is computed by the very function the server uses to check it.
  const result = useMemo(
    () => scoreRun({ seed, boards: [...completed, state.log], reviveAt }),
    [seed, completed, state.log, reviveAt],
  );

  // Derived, not stored: losing the last life offers the one revive; after it (or giving up),
  // the run is over. Reviving moves reviveAt, which makes `result.lost` false again.
  const phase: Phase = gaveUp
    ? "over"
    : result.lost
      ? reviveAt === null
        ? "reviveOffer"
        : "over"
      : "playing";
  // Giving up closes at once; losing the last life first lets the missed card flip over.
  const showOverlay = useDelayedTrue(
    phase !== "playing",
    gaveUp ? 0 : END_OF_GAME_DELAY_MS,
  );

  // Written after every tap: closing the app mid-run keeps it. Over, it's gone; leaving the
  // screen (quitting, playing again) abandons it. A killed app never runs that cleanup, which is
  // exactly what keeps the run.
  useEffect(() => {
    if (phase === "over") {
      useSavedRun.getState().clear(mode);
      return;
    }
    useSavedRun.getState().save({
      mode,
      seed,
      runId,
      startedAt: session.startedAt,
      day: session.day,
      completed,
      current: state.log,
      reviveAt,
    });
  }, [phase, mode, seed, runId, session.startedAt, session.day, completed, state.log, reviveAt]);
  useEffect(() => () => useSavedRun.getState().clear(mode), [mode]);

  // Board cleared: deal the next one after a short beat.
  useEffect(() => {
    if (state.phase !== "complete" || phase !== "playing") return;
    const timer = setTimeout(() => {
      const next = boardIndex + 1;
      setCompleted((c) => [...c, state.log]);
      setBoardIndex(next);
      // The streak goes on into the next board: only a miss breaks it.
      reset(runBoard(seed, next, state.streak));
    }, NEXT_BOARD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.phase, state.log, state.streak, boardIndex, phase, reset, seed]);

  const totalFlips =
    completed.reduce((n, b) => n + b.length, 0) + state.log.length;
  const revive = (via: "ad" | "coins") => {
    setReviveAt(totalFlips);
    track("revive", { mode, via });
  };

  const reviveWithAd = async () => {
    if (await showRewarded("revive")) revive("ad");
  };
  const reviveWithCoins = () => {
    if (useWallet.getState().spendCoins(REVIVE_PRICE)) revive("coins");
  };

  // Beating the record mid-run: celebrated the moment it happens, not only on the results page.
  const beatingBest = mode === "endless" && runId !== null && bestAtStart > 0 && result.score > bestAtStart;
  useEffect(() => {
    if (!beatingBest) return;
    hapticSuccess();
    playFx({ kind: "fountain", sprites: [UI_EMOJI.trophy, UI_EMOJI.sparkles, UI_EMOJI.crown, UI_EMOJI.fire] });
  }, [beatingBest]);

  const boardDone = state.phase === "complete" && phase === "playing";
  const clearBanner = boardDone
    ? {
        title: `+${formatScore(boardClearPoints(totalPairs(state), elapsedMs(state, state.finishedAt ?? 0)), i18n.language)}`,
        caption: state.mismatches === 0 ? t("endless.perfectBoard") : t("endless.boardCleared", { n: boardIndex + 1 }),
      }
    : null;

  const leave = useLeaveGuard(
    phase === "playing" && (boardIndex > 0 || state.moves > 0),
    phase === "over" && !counted ? "game" : null,
  );
  const lives = Math.max(result.livesLeft, 0);

  return (
    <>
      <Screen
        title={
          mode === "daily"
            ? `${t("daily.title")} · ${boardIndex + 1}`
            : t("endless.board", { n: boardIndex + 1 })
        }
        onBack={leave}
        compact
        trailing={
          <View
            style={styles.lives}
            accessible
            accessibilityLabel={t("endless.lives", { n: lives })}
          >
            {Array.from({ length: STARTING_LIVES }, (_, i) => (
              <LifeHeart key={i} lost={i >= lives} last={lives === 1 && i === 0} size={LIFE_SIZE} />
            ))}
          </View>
        }
      >
        <View style={styles.hud}>
          <View style={styles.scoreBlock}>
            <AnimatedNumber
              value={result.score}
              language={i18n.language}
              style={styles.score}
              bump
              accessibilityLabel={`${t("endless.score")} ${formatScore(result.score, i18n.language)}`}
            />
            {beatingBest ? (
              <Stamp>
                <Text style={[styles.caption, styles.hudCaption, styles.newBestLive]}>{t("endless.newBest")}</Text>
              </Stamp>
            ) : (
              <Text style={[styles.caption, styles.hudCaption]}>
                {runId
                  ? t("endless.best", {
                      score: formatScore(
                        Math.max(bestEndless, result.score),
                        i18n.language,
                      ),
                    })
                  : t("results.unranked")}
              </Text>
            )}
          </View>
          <StreakCounter
            streak={state.streak}
            text={(n) => (n >= SCORING.maxMultiplier ? t("endless.streakMax", { n: SCORING.maxMultiplier }) : t("endless.streak", { n }))}
            style={styles.streak}
            idleStyle={styles.streakIdle}
          />
        </View>

        <View
          style={styles.boardArea}
          pointerEvents={phase === "playing" ? "auto" : "none"}
        >
          <Board
            state={state}
            boardKey={boardIndex}
            onCardPress={press}
            lastFlip={lastFlip}
            matchLabel={(flip) => `+${formatScore(pairPoints(flip.streak), i18n.language)}`}
            finale={boardDone ? "clear" : null}
            banner={clearBanner}
          />
        </View>

        {showOverlay && phase === "over" && (
          <RunResults
            mode={mode}
            runId={runId}
            log={{ boards: [...completed, state.log], reviveAt }}
            score={result.score}
            boardsCleared={result.boardsCleared}
            onPlayAgain={onPlayAgain}
            counted={counted}
          />
        )}
      </Screen>
      {showOverlay && phase === "reviveOffer" && (
        <BottomSheetPanel
          lead={<Emoji asset={UI_EMOJI.heart} size={56} />}
          title={t("revive.title")}
          footer={
            <AppButtonGroup
              buttons={[
                ...(rewardedReady
                  ? [
                      {
                        label: t("revive.watchAd"),
                        variant: "primary" as const,
                        size: "large" as const,
                        width: widths.full,
                        leading: <PlayBadge onAccent />,
                        onPress: reviveWithAd,
                      },
                    ]
                  : []),
                ...(coins >= REVIVE_PRICE
                  ? [
                      {
                        label: t("revive.payCoins", { price: REVIVE_PRICE }),
                        size: "large" as const,
                        width: widths.full,
                        content: (
                          <CoinPrice
                            prefix={`${t("revive.watchAd")} ·`}
                            amount={formatScore(REVIVE_PRICE, i18n.language)}
                            fontSize={17}
                          />
                        ),
                        onPress: reviveWithCoins,
                      },
                    ]
                  : []),
                {
                  label: t("revive.giveUp"),
                  size: "large" as const,
                  width: widths.full,
                  onPress: endGame,
                },
              ]}
            />
          }
        >
          <Text style={styles.reviveBody}>{t("revive.body")}</Text>
        </BottomSheetPanel>
      )}
    </>
  );
}

type SubmitState =
  | "idle"
  | "sending"
  | { rank: number }
  | "ranked"
  | "queued"
  | "rejected"
  | "unranked";

function RunResults({
  mode,
  runId,
  log,
  score,
  boardsCleared,
  onPlayAgain,
  counted,
}: {
  mode: Mode;
  runId: string | null;
  log: { boards: FlipLogEntry[][]; reviveAt: number | null };
  score: number;
  boardsCleared: number;
  onPlayAgain: () => void;
  /** Already counted for ads (the interstitial played on "End game"): leave without another. */
  counted: boolean;
}) {
  const { t, i18n } = useTranslation();
  const rewardedReady = useAds((s) => s.rewardedReady);
  const [submit, setSubmit] = useState<SubmitState>(
    runId ? "sending" : "unranked",
  );
  const [coinsEarned] = useState(
    () => endlessCoins(score) + (mode === "daily" ? DAILY_CHALLENGE_COINS : 0),
  );
  const [doubled, setDoubled] = useState(false);
  const [bestBefore] = useState(() => useProgress.getState().bestEndless);
  const isBest = mode === "endless" && score > bestBefore;
  const finalized = useRef(false);
  const [quipSeed] = useState(Math.random);

  // Runs once: local records, coins, analytics, then the server.
  useEffect(() => {
    if (finalized.current) return;
    finalized.current = true;
    if (mode === "endless") useProgress.getState().recordEndless(score);
    else useWallet.getState().recordDaily(utcDay(), score);
    useWallet.getState().addCoins(coinsEarned);
    useWallet.getState().markPlayed(localDay());
    track(mode === "daily" ? "daily_finished" : "run_finished", {
      score,
      boards: boardsCleared,
      ranked: runId !== null,
    });
    // No haptic here: the run is already over (the last lost life rumbled), and a drum roll on
    // the results page after tapping "End game" felt out of place.

    if (!runId) return;
    (async () => {
      const outcome = await submitRun(runId, log);
      if (outcome.status === "queued") return setSubmit("queued");
      if (outcome.status === "rejected") return setSubmit("rejected");
      const res = await api.leaderboard(
        mode === "daily" ? "daily" : "endless",
        await getCredentials(),
      );
      setSubmit(res.ok && res.data.me ? { rank: res.data.me.rank } : "ranked");
    })();
  }, [boardsCleared, coinsEarned, log, mode, runId, score]);

  const double = async () => {
    if (doubled) return;
    if (await showRewarded("double_coins")) {
      useWallet.getState().addCoins(coinsEarned);
      setDoubled(true);
    }
  };

  const status =
    submit === "sending"
      ? t("results.sending")
      : submit === "queued"
        ? t("results.queued")
        : submit === "rejected"
          ? t("results.rejected")
          : submit === "unranked"
            ? t("results.unranked")
            : typeof submit === "object"
              ? t("results.rank", { rank: submit.rank })
              : "";

  const go = (action: () => void) => (counted ? action() : leaveFinishedGame(action));
  const widths = useResultWidths();
  const openLeaderboard = () =>
    go(() =>
      router.replace({
        pathname: "/leaderboard",
        params: { board: mode === "daily" ? "daily" : "endless" },
      }),
    );

  return (
    <ResultPanel
      title={runQuip(t, score, quipSeed) || t("endless.gameOver")}
      headline={
        <AnimatedNumber
          value={score}
          language={i18n.language}
          style={styles.finalScore}
          textAlign="center"
          fromZero
          delay={350}
        />
      }
      stats={
        coinsEarned > 0
          ? [
              {
                label: t("shop.coins"),
                value: `+${formatScore(doubled ? coinsEarned * 2 : coinsEarned, i18n.language)}`,
                icon: <CoinIcon />,
              },
            ]
          : []
      }
      footer={
        <>
          <AppButton
            label={
              mode === "daily" ? t("home.leaderboard") : t("endless.playAgain")
            }
            variant="primary"
            size="large"
            width={widths.full}
            onPress={mode === "daily" ? openLeaderboard : () => go(onPlayAgain)}
          />
          {mode === "daily" ? (
            <AppButton
              label={t("endless.menu")}
              size="large"
              width={widths.full}
              onPress={() => go(() => router.back())}
            />
          ) : (
            <AppButtonGroup
              direction="horizontal"
              buttons={[
                {
                  label: t("home.leaderboard"),
                  size: "large" as const,
                  width: widths.half,
                  onPress: openLeaderboard,
                },
                {
                  label: t("endless.menu"),
                  size: "large" as const,
                  width: widths.half,
                  onPress: () => go(() => router.back()),
                },
              ]}
            />
          )}
        </>
      }
    >
      {isBest && (
        <Stamp delay={250}>
          <Text style={styles.best}>{t("endless.newBest")}</Text>
        </Stamp>
      )}
      {status ? <Text style={styles.caption}>{status}</Text> : null}
      <DoubleCoinsButton
        doubled={doubled}
        canDouble={rewardedReady && coinsEarned > 0}
        onDouble={double}
      />
    </ResultPanel>
  );
}

function DailyDone({ score }: { score: number }) {
  const { t, i18n } = useTranslation();
  const widths = useResultWidths();
  return (
    <Screen title={t("daily.title")}>
      <View style={styles.center}>
        <Text style={styles.doneTitle}>{t("daily.alreadyPlayed")}</Text>
        <Text style={styles.finalScore}>
          {formatScore(score, i18n.language)}
        </Text>
        <Text style={styles.caption}>
          {t("daily.nextIn", {
            time: formatCountdown(nextUtcMidnight(), i18n.language),
          })}
        </Text>
      </View>
      <View style={styles.pinnedFooter}>
        <AppButton
          label={t("daily.seeRanking")}
          variant="primary"
          size="large"
          width={widths.full}
          onPress={() =>
            router.replace({
              pathname: "/leaderboard",
              params: { board: "daily" },
            })
          }
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  pinnedFooter: {
    alignItems: "center",
    paddingBottom: 16,
  },
  reviveBody: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: "500",
    textAlign: "center",
  },
  lives: {
    flexDirection: "row",
    gap: 1,
  },
  hud: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingVertical: 8,
  },
  // Score and record share one left edge.
  scoreBlock: {
    alignItems: "flex-start",
  },
  hudCaption: {
    textAlign: "left",
  },
  score: {
    color: colors.text,
    fontSize: 32,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  caption: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "500",
    textAlign: "center",
  },
  streak: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  streakIdle: {
    color: colors.faint,
  },
  newBestLive: {
    color: colors.text,
    fontWeight: "700",
  },
  boardArea: {
    flex: 1,
  },
  finalScore: {
    color: colors.text,
    fontSize: 48,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  best: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  coinsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  coins: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  doneTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
  },
});
