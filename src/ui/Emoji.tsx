import { Image } from "expo-image";
import { Image as NativeImage, Platform } from "react-native";

import { EMOJI_IMAGES, type EmojiAsset } from "./emojiImages";

// Interface icons, from the same Fluent Emoji 3D set as the cards.
export const UI_EMOJI = {
  coin: "coin",
  medal1: "1st_place_medal",
  medal2: "2nd_place_medal",
  medal3: "3rd_place_medal",
  gift: "wrapped_gift",
  trophy: "trophy",
  moneybag: "money_bag",
  gem: "gem_stone",
  crystalball: "crystal_ball",
  lightbulb: "light_bulb",
  fire: "fire",
  // Animated (48-frame WebP) — the daily chest / streak icon.
  flame: "fire_animated",
  calendar: "spiral_calendar",
  sparkles: "sparkles",
  crown: "crown",
  heart: "red_heart",
} as const satisfies Record<string, EmojiAsset>;

export const MEDALS: Record<number, EmojiAsset> = {
  1: UI_EMOJI.medal1,
  2: UI_EMOJI.medal2,
  3: UI_EMOJI.medal3,
};

interface EmojiProps {
  asset: EmojiAsset | string;
  size: number;
  /** Spoken label; omit for decorative icons next to text that already says it. */
  label?: string;
  /** Set on a card that turns in 3D. Still images only: it would freeze an animated one. */
  turns?: boolean;
}

export function Emoji({ asset, size, label, turns = false }: EmojiProps) {
  const source = EMOJI_IMAGES[asset as EmojiAsset] ?? EMOJI_IMAGES.prohibited;
  // expo-image filters its iOS layer with mipmaps (trilinear): on a card turning in 3D the GPU
  // picks a half-size level, so the emoji stays blurry until the card lands. React Native's own
  // image uses plain linear filtering and stays sharp all the way.
  if (turns && Platform.OS === "ios") {
    return <NativeImage source={source} style={{ width: size, height: size }} resizeMode="contain" fadeDuration={0} />;
  }
  return (
    <Image
      source={source}
      style={{ width: size, height: size }}
      contentFit="contain"
      transition={0}
      accessible={Boolean(label)}
      accessibilityLabel={label}
      accessibilityRole={label ? "image" : undefined}
    />
  );
}
