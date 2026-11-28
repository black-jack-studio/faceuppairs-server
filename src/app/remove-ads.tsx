import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, Text, View } from "react-native";

import { PLUS_BONUS_COINS } from "@/game/economy";
import { track } from "@/lib/analytics";
import { formatScore } from "@/lib/format";
import { hapticSuccess } from "@/lib/haptics";
import { buy, PRODUCT_IDS, useStore } from "@/lib/purchases";
import { AppButton } from "@/ui/AppButton";
import { Emoji, UI_EMOJI } from "@/ui/Emoji";
import { useResultWidths } from "@/ui/ResultPanel";
import { colors, space } from "@/ui/theme";

// Height of a large button (AppButton's measured capsule), reserved up front so the sheet
// doesn't grow while it rises (see chest.tsx).
const BUTTON_HEIGHT = 50;

// Same perks as the shop's Pairs+ offer: the coins stand in for the leaderboard crown.
const PERKS = [
  { icon: "prohibited", label: "shop.plusNoAds" },
  { icon: "smiling_face_with_sunglasses", label: "shop.plusFaces" },
  { icon: UI_EMOJI.coin, label: null },
] as const;

/**
 * Right after an interstitial, now and then (lib/postGame.ts): the offer to make them stop.
 * Short on purpose — the ad just made the case. A plain View, not a SafeAreaView, for the same
 * reason as the chest: the sheet fits its content.
 */
export default function RemoveAds() {
  const { t, i18n } = useTranslation();
  const widths = useResultWidths();
  const price = useStore((s) => s.products[PRODUCT_IDS.plus]?.priceString);

  const onBuy = async () => {
    track("upsell_buy");
    const outcome = await buy(PRODUCT_IDS.plus);
    if (outcome === "purchased") {
      hapticSuccess();
      router.back();
      Alert.alert(t("shop.purchased"));
    } else if (outcome === "failed" || outcome === "unavailable") {
      Alert.alert(t("shop.failed"));
    }
  };

  return (
    <View style={styles.sheet}>
      <Emoji asset="prohibited" size={64} />
      <Text style={styles.title} accessibilityRole="header">
        {t("upsell.title")}
      </Text>
      <Text style={styles.body}>{t("upsell.body")}</Text>

      <View style={styles.perks}>
        {PERKS.map((perk) => (
          <View key={perk.icon} style={styles.perk}>
            <Emoji asset={perk.icon} size={34} />
            <Text style={styles.perkLabel}>
              {perk.label ? t(perk.label) : `+${formatScore(PLUS_BONUS_COINS, i18n.language)}`}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        {price ? (
          <View style={styles.button}>
            <AppButton
              label={t("upsell.buy", { price })}
              variant="primary"
              size="large"
              width={widths.full}
              onPress={onBuy}
            />
          </View>
        ) : (
          <Text style={styles.unavailable}>{t("shop.notSold")}</Text>
        )}
        <View style={styles.button}>
          <AppButton label={t("upsell.later")} size="large" width={widths.full} onPress={() => router.back()} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: colors.board,
    paddingHorizontal: space.screen,
    paddingTop: 32,
    paddingBottom: 40,
    alignItems: "center",
    gap: 14,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: "800",
    textAlign: "center",
  },
  body: {
    color: colors.muted,
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
  },
  perks: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 24,
    marginTop: 4,
  },
  perk: {
    alignItems: "center",
    gap: 6,
    width: 90,
  },
  perkLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
  },
  actions: {
    alignSelf: "stretch",
    alignItems: "center",
    gap: 12,
    marginTop: 8,
  },
  button: {
    minHeight: BUTTON_HEIGHT,
  },
  unavailable: {
    color: colors.muted,
    fontSize: 15,
  },
});
