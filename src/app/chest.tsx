import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, Text, View } from "react-native";

import { canClaimDaily, canOpenChest, localDay, nextStreakDay, STREAK_REWARDS } from "@/game/economy";
import { track } from "@/lib/analytics";
import { queueEarnedAppIcons } from "@/lib/appIcons";
import { formatCountdown, nextLocalMidnight } from "@/lib/format";
import { hapticSuccess } from "@/lib/haptics";
import { requestNotifications, scheduleReminders } from "@/lib/reminders";
import { useSettings } from "@/store/settings";
import { useWallet } from "@/store/wallet";
import { AppButton, CloseButton } from "@/ui/AppButton";
import { CoinIcon } from "@/ui/ButtonIcons";
import { Emoji, UI_EMOJI } from "@/ui/Emoji";
import { useResultWidths } from "@/ui/ResultPanel";
import { colors, space } from "@/ui/theme";

const DAY_COIN_SIZE = 20;
// Height of a large button (AppButton's measured capsule). Reserved up front: the native glass
// button only reports its size after its first layout, which grew the sheet as it rose.
const BUTTON_HEIGHT = 50;
// Leave the sheet's dismissal animation time before opening the level map.
const SHEET_CLOSE_MS = 350;

// A plain View, not a SafeAreaView: this sheet fits its content, so it never reaches the status
// bar, and a SafeAreaView measures its inset while the sheet is still rising. That late inset
// changed the content's height mid-animation and the sheet jumped as it came up.
export default function Chest() {
  const { t, i18n } = useTranslation();
  const today = localDay();
  const streak = useWallet((s) => s.streak);
  const widths = useResultWidths();
  const [claimed, setClaimed] = useState<{ coins: number; bonusHint: boolean } | null>(null);
  const playedDay = useWallet((s) => s.playedDay);
  // The chest only opens once something was finished today; until then it asks for a game.
  const claimable = canOpenChest(streak, playedDay, today);
  const waitingForGame = canClaimDaily(streak, today) && !claimable;
  // Day of the 7-day cycle being claimed (or just claimed).
  const currentDay = nextStreakDay(streak, today);

  const claim = () => {
    const result = useWallet.getState().claimDaily(today);
    if (result.coins === 0) return;
    setClaimed(result);
    hapticSuccess();
    track("chest_claimed", { day: currentDay, coins: result.coins });
    // A 7-day streak unlocks an app icon (celebrated once the chest is closed).
    queueEarnedAppIcons();
    afterClaim();
  };

  // Reminders are offered here, right after a reward — the one moment they obviously help —
  // and only once, with our own explanation before the system prompt (FaceUp's approach).
  const afterClaim = () => {
    const settings = useSettings.getState();
    if (settings.reminders) {
      scheduleReminders(t);
      return;
    }
    if (settings.notificationPromptShown) return;
    settings.markNotificationPromptShown();
    setTimeout(() => {
      Alert.alert(t("notifications.title"), t("notifications.body"), [
        { text: t("notifications.later"), style: "cancel" },
        {
          text: t("notifications.allow"),
          onPress: async () => {
            if (await requestNotifications()) {
              useSettings.getState().setReminders(true);
              scheduleReminders(t);
            }
          },
        },
      ]);
    }, 600);
  };

  // Closes the sheet, then opens the level map once it is out of the way.
  const playNow = () => {
    router.back();
    setTimeout(() => router.push("/career"), SHEET_CLOSE_MS);
  };

  return (
    <View style={styles.sheet}>
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">
          {t("chest.title")}
        </Text>
        <CloseButton label={t("close")} />
      </View>
      <View style={styles.hero}>
        <Emoji asset={UI_EMOJI.flame} size={88} />
      </View>

      <View style={styles.days} accessibilityRole="list">
        {STREAK_REWARDS.map((coins, i) => {
          const day = i + 1;
          const done = day < currentDay || (day === currentDay && !canClaimDaily(streak, today));
          const isToday = day === currentDay;
          return (
            <View
              key={day}
              style={styles.day}
              accessible
              accessibilityLabel={`${t("chest.day", { n: day })}, ${t("chest.reward", { count: coins })}`}
            >
              <Text style={[styles.dayLabel, isToday && styles.dayLabelToday]}>{t("chest.day", { n: day })}</Text>
              <View style={styles.dayIcon}>
                {done ? <Text style={styles.dayCheck}>✓</Text> : <Emoji asset={UI_EMOJI.coin} size={DAY_COIN_SIZE} />}
              </View>
              <Text style={[styles.dayCoins, done && styles.dayDone]}>{coins}</Text>
            </View>
          );
        })}
      </View>

      <Text style={styles.streak}>{t("chest.streak", { count: streak.streak })}</Text>

      {claimed && (
        <View style={styles.reward}>
          <View style={styles.rewardRow}>
            <CoinIcon />
            <Text style={styles.rewardCoins}>{t("chest.reward", { count: claimed.coins })}</Text>
          </View>
          {claimed.bonusHint && <Text style={styles.rewardBonus}>{t("chest.bonusHint")}</Text>}
        </View>
      )}

      <View style={styles.actions}>
        {claimable ? (
          <View style={styles.button}>
            <AppButton label={t("chest.claim")} variant="primary" size="large" width={widths.full} onPress={claim} />
          </View>
        ) : waitingForGame ? (
          <>
            <Text style={styles.subtitle}>{t("chest.playToClaim")}</Text>
            <View style={styles.button}>
              <AppButton label={t("chest.play")} variant="primary" size="large" width={widths.full} onPress={playNow} />
            </View>
          </>
        ) : (
          <Text style={styles.subtitle}>
            {formatCountdown(nextLocalMidnight(), i18n.language)}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.board,
    paddingHorizontal: space.screen,
    paddingTop: 32,
    gap: 16,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "800",
  },
  hero: {
    alignItems: "center",
    gap: 10,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 15,
    textAlign: "center",
  },
  days: {
    flexDirection: "row",
    gap: 6,
    marginTop: 8,
  },
  day: {
    flex: 1,
    alignItems: "center",
    gap: 6,
  },
  dayLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  dayLabelToday: {
    color: colors.text,
  },
  dayIcon: {
    height: DAY_COIN_SIZE,
    justifyContent: "center",
  },
  dayCheck: {
    color: colors.faint,
    fontSize: 16,
    fontWeight: "700",
  },
  dayCoins: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  dayDone: {
    color: colors.faint,
  },
  streak: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  reward: {
    alignItems: "center",
    gap: 10,
  },
  rewardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rewardCoins: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "800",
  },
  rewardBonus: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: "600",
  },
  button: {
    minHeight: BUTTON_HEIGHT,
    justifyContent: "center",
  },
  actions: {
    alignItems: "center",
    gap: 12,
    marginTop: 8,
    paddingBottom: 24,
  },
});
