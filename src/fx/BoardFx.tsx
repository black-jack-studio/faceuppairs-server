import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Emoji } from "@/ui/Emoji";
import { colors } from "@/ui/theme";

import { EASE_COUNT, EASE_IN_OUT, EASE_OUT, SETTLE_SPRING } from "./motion";
import { GLOW_FROM, streakColor } from "./streak";

const FLOAT_WIDTH = 160;
const FLOAT_RISE = 56;
const FLOAT_MS = 1350;

/**
 * "+300" or "×3" rising from between the two cards of a pair, white on the board, then gone.
 * Drawn over the grid without taking touches, so the next tap is never blocked.
 */
export function FloatLabel({ x, y, text, strong = false }: { x: number; y: number; text: string; strong?: boolean }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  const pop = useSharedValue(reduced ? 1 : 0.7);

  useEffect(() => {
    t.set(withTiming(1, { duration: FLOAT_MS, easing: EASE_COUNT }));
    if (!reduced)
      pop.set(withSequence(withTiming(strong ? 1.3 : 1.15, { duration: 180, easing: EASE_OUT }), withSpring(1, SETTLE_SPRING)));
  }, [t, pop, reduced, strong]);

  const style = useAnimatedStyle(() => {
    const p = t.get();
    return {
      // Fades in over the first moment, holds, fades over the last third.
      opacity: p < 0.08 ? p / 0.08 : p < 0.62 ? 1 : 1 - (p - 0.62) / 0.38,
      transform: [{ translateY: reduced ? 0 : -p * FLOAT_RISE }, { scale: pop.get() }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.float, { left: x - FLOAT_WIDTH / 2, top: y - 24 }, style]}
    >
      <Text style={[styles.floatText, strong && styles.floatStrong]} allowFontScaling={false}>
        {text}
      </Text>
    </Animated.View>
  );
}

const BANNER_IN_MS = 260;

/** A cleared board: the bonus lands in the middle of the grid while the cards fly out. */
export function Banner({ title, caption, delay, holdMs }: { title: string; caption?: string; delay: number; holdMs: number }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(reduced ? 1 : 1.5);

  useEffect(() => {
    opacity.set(
      withDelay(
        delay,
        withSequence(
          withTiming(1, { duration: BANNER_IN_MS, easing: EASE_OUT }),
          withDelay(holdMs, withTiming(0, { duration: 260, easing: EASE_IN_OUT })),
        ),
      ),
    );
    if (!reduced) scale.set(withDelay(delay, withSpring(1, SETTLE_SPRING)));
  }, [opacity, scale, delay, holdMs, reduced]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ scale: scale.get() }] }));

  return (
    <View style={styles.bannerArea} pointerEvents="none">
      <Animated.View style={[styles.banner, style]}>
        <Text style={styles.bannerTitle} allowFontScaling={false}>
          {title}
        </Text>
        {caption ? <Text style={styles.bannerCaption}>{caption}</Text> : null}
      </Animated.View>
    </View>
  );
}

// ── Pair burst ───────────────────────────────────────────────────────────────────────────────
// Every pair found throws small copies of its emoji out of both cards; they arc up and fall
// under gravity. The cards' own emojis never move: the show happens around them.

const BURST_MS = 950;
const GRAVITY = 1100; // px/s²

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  size: number;
  delay: number;
}

function makeParticles(origins: { x: number; y: number }[], count: number): Particle[] {
  return Array.from({ length: count }, (_, i) => {
    const o = origins[i % origins.length];
    // Mostly upward, fanning out to both sides.
    const angle = (-90 + (Math.random() * 2 - 1) * 70) * (Math.PI / 180);
    const speed = 260 + Math.random() * 260;
    return {
      x: o.x,
      y: o.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      spin: (Math.random() * 2 - 1) * 540,
      size: Math.round(18 + Math.random() * 14),
      delay: Math.round(Math.random() * 70),
    };
  });
}

export function PairBurst({
  origins,
  asset,
  count,
}: {
  origins: { x: number; y: number }[];
  asset: string;
  count: number;
}) {
  const reduced = useReducedMotion();
  const [particles] = useState(() => makeParticles(origins, count));
  if (reduced) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {particles.map((p, i) => (
        <BurstParticle key={i} particle={p} asset={asset} />
      ))}
    </View>
  );
}

function BurstParticle({ particle: p, asset }: { particle: Particle; asset: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(p.delay, withTiming(1, { duration: BURST_MS, easing: Easing.linear })));
  }, [t, p.delay]);
  const style = useAnimatedStyle(() => {
    const k = t.get();
    const s = (k * BURST_MS) / 1000;
    return {
      opacity: k === 0 ? 0 : k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4,
      transform: [
        { translateX: p.x - p.size / 2 + p.vx * s },
        { translateY: p.y - p.size / 2 + p.vy * s + 0.5 * GRAVITY * s * s },
        { rotate: `${p.spin * s}deg` },
        { scale: k < 0.12 ? 0.5 + (k / 0.12) * 0.5 : 1 },
      ],
    };
  });
  return (
    <Animated.View style={[styles.particle, { width: p.size, height: p.size }, style]}>
      <Emoji asset={asset} size={p.size} />
    </Animated.View>
  );
}

// ── Callout ──────────────────────────────────────────────────────────────────────────────────
// A streak milestone: a big word slams onto the middle of the board, tilted, in the streak's
// colour, holds, then lifts away. Drawn at full size and grown up to it, so it never blurs.

const CALLOUT_HOLD_MS = 700;

export function Callout({ text, caption, color }: { text: string; caption: string; color: string }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(reduced ? 1 : 0.45);
  const lift = useSharedValue(0);

  useEffect(() => {
    opacity.set(
      withSequence(
        withTiming(1, { duration: 120, easing: EASE_OUT }),
        withDelay(CALLOUT_HOLD_MS, withTiming(0, { duration: 320, easing: EASE_IN_OUT })),
      ),
    );
    if (reduced) return;
    scale.set(withSpring(1, { duration: 520, dampingRatio: 0.5 }));
    lift.set(withDelay(120 + CALLOUT_HOLD_MS, withTiming(-36, { duration: 320, easing: EASE_IN_OUT })));
  }, [opacity, scale, lift, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: lift.get() }, { rotate: "-6deg" }, { scale: Math.min(scale.get(), 1.04) }],
  }));

  return (
    <View style={styles.bannerArea} pointerEvents="none">
      <Animated.View style={[styles.banner, style]}>
        <Text
          style={[styles.calloutText, { color, textShadowColor: color }]}
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {text}
        </Text>
        <Text style={styles.calloutCaption} allowFontScaling={false}>
          {caption}
        </Text>
      </Animated.View>
    </View>
  );
}

// ── Streak frame ─────────────────────────────────────────────────────────────────────────────
// From 3 pairs in a row the board's edge lights up and breathes, warming from white to gold as
// the streak grows; a miss puts it out.

const FRAME_OUTSET = 6;

export function StreakFrame({ streak, width, height }: { streak: number; width: number; height: number }) {
  const reduced = useReducedMotion();
  const on = streak >= GLOW_FROM;
  const level = useSharedValue(0);
  const pulse = useSharedValue(1);

  useEffect(() => {
    level.set(withTiming(on ? 1 : 0, { duration: on ? 220 : 320, easing: EASE_OUT }));
  }, [on, level]);

  useEffect(() => {
    if (reduced) return;
    pulse.set(
      withRepeat(
        withSequence(withTiming(0.55, { duration: 650, easing: EASE_IN_OUT }), withTiming(1, { duration: 650, easing: EASE_IN_OUT })),
        -1,
      ),
    );
  }, [pulse, reduced]);

  const color = streakColor(Math.max(streak, GLOW_FROM));
  const style = useAnimatedStyle(() => ({ opacity: level.get() * pulse.get() }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.frame,
        {
          left: -FRAME_OUTSET,
          top: -FRAME_OUTSET,
          width: width + FRAME_OUTSET * 2,
          height: height + FRAME_OUTSET * 2,
          borderColor: color,
          shadowColor: color,
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  particle: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  calloutText: {
    fontSize: 50,
    fontWeight: "900",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 16,
  },
  calloutCaption: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "800",
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  frame: {
    position: "absolute",
    borderWidth: 2,
    borderRadius: 6,
    shadowOpacity: 0.9,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
  },
  float: {
    position: "absolute",
    width: FLOAT_WIDTH,
    alignItems: "center",
  },
  floatText: {
    color: colors.text,
    fontSize: 26,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  floatStrong: {
    fontSize: 32,
  },
  bannerArea: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  banner: {
    alignItems: "center",
    gap: 4,
  },
  bannerTitle: {
    color: colors.text,
    fontSize: 56,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  bannerCaption: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: "700",
  },
});
