import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Emoji } from "@/ui/Emoji";

import { EASE_COUNT, EASE_IN_OUT, EASE_OUT } from "./motion";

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
  // Grows into its full size; never enlarged past it, which blurs text on iOS.
  const pop = useSharedValue(reduced ? 1 : strong ? 0.4 : 0.6);

  useEffect(() => {
    t.set(withTiming(1, { duration: FLOAT_MS, easing: EASE_COUNT }));
    if (!reduced)
      pop.set(withSpring(1, { duration: 420, dampingRatio: 0.5 }));
  }, [t, pop, reduced, strong]);

  const style = useAnimatedStyle(() => {
    const p = t.get();
    return {
      // Fades in over the first moment, holds, fades over the last third.
      opacity: p < 0.08 ? p / 0.08 : p < 0.62 ? 1 : 1 - (p - 0.62) / 0.38,
      transform: [{ translateY: reduced ? 0 : -p * FLOAT_RISE }, { scale: Math.min(pop.get(), 1.04) }],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.float, { left: x - FLOAT_WIDTH / 2, top: y - 24 }, style]}
    >
      <ChunkyText text={text} size={strong ? 34 : 28} color="#FFFFFF" />
    </Animated.View>
  );
}

const BANNER_IN_MS = 260;
// The board-clear bonus in gold, the streak's top colour: the biggest reward on the board.
const BANNER_GOLD = "#F8CA5A";

/**
 * A cleared board: the bonus lands in the middle of the grid while the cards fly out, in the same
 * chunky lettering as the streak callouts, so it reads over the cards still on their way out.
 */
export function Banner({ title, caption, delay, holdMs }: { title: string; caption?: string; delay: number; holdMs: number }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  // Grown up to full size, never shrunk down from a larger one: enlarged text blurs on iOS.
  const scale = useSharedValue(reduced ? 1 : 0.4);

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
    if (!reduced) scale.set(withDelay(delay, withSpring(1, { duration: 480, dampingRatio: 0.45 })));
  }, [opacity, scale, delay, holdMs, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ rotate: "-6deg" }, { scale: Math.min(scale.get(), 1.04) }],
  }));

  return (
    <View style={styles.bannerArea} pointerEvents="none">
      <Animated.View style={[styles.banner, style]}>
        <ChunkyText text={title} size={64} color={BANNER_GOLD} />
        {caption ? <ChunkyText text={caption} size={22} color="#FFFFFF" /> : null}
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
    <View style={[StyleSheet.absoluteFill, { zIndex: 5 }]} pointerEvents="none">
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

// ── Chunky text ──────────────────────────────────────────────────────────────────────────────
// Game lettering, Block Blast style, with nothing behind it: heavy italic in one solid colour
// (a two-tone split was tried and disliked), and a solid extruded edge in a darker shade with a soft dark shadow
// under it, so the word stands out over any card, emoji or empty board. All plain Text layers
// (no gradient library): the same glyphs stacked, so they always line up.

const DEPTH = 4;

function mix(hex: string, target: number, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const c = (n >> shift) & 255;
    return Math.round(c + (target - c) * amount);
  };
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

export function ChunkyText({ text, size, color }: { text: string; size: number; color: string }) {
  const base = [styles.chunky, { fontSize: size, lineHeight: Math.round(size * 1.15) }];
  const edge = mix(color, 0, 0.62);
  return (
    <View>
      {Array.from({ length: DEPTH }, (_, i) => {
        const d = DEPTH - i;
        return (
          <Text
            key={d}
            allowFontScaling={false}
            numberOfLines={1}
            style={[
              base,
              styles.chunkyLayer,
              { color: edge, transform: [{ translateX: d * 0.5 }, { translateY: d }] },
              d === DEPTH && { textShadowColor: "rgba(0,0,0,0.55)", textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 },
            ]}
          >
            {text}
          </Text>
        );
      })}
      <Text allowFontScaling={false} numberOfLines={1} style={[base, { color }]}>
        {text}
      </Text>
    </View>
  );
}

/** Callout size from its length, so "Inarrêtable !" fits the board as well as "Joli !". */
function calloutSize(text: string): number {
  return Math.min(60, Math.floor(340 / (text.length * 0.62)));
}

// ── Callout ──────────────────────────────────────────────────────────────────────────────────
// A streak milestone: the word slams onto the middle of the board, tilted, holds, then lifts
// away, in chunky lettering with no plate behind it. Drawn at full size and grown up to it,
// never enlarged past it, so it never blurs.

const CALLOUT_HOLD_MS = 900;

export function Callout({ text, caption, color }: { text: string; caption: string; color: string }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(reduced ? 1 : 0.3);
  const tilt = useSharedValue(reduced ? -6 : -16);
  const lift = useSharedValue(0);

  useEffect(() => {
    opacity.set(
      withSequence(
        withTiming(1, { duration: 90, easing: EASE_OUT }),
        withDelay(CALLOUT_HOLD_MS, withTiming(0, { duration: 260, easing: EASE_IN_OUT })),
      ),
    );
    if (reduced) return;
    scale.set(withSpring(1, { duration: 480, dampingRatio: 0.45 }));
    tilt.set(withSpring(-6, { duration: 520, dampingRatio: 0.4 }));
    lift.set(withDelay(90 + CALLOUT_HOLD_MS, withTiming(-44, { duration: 260, easing: EASE_IN_OUT })));
  }, [opacity, scale, tilt, lift, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: lift.get() }, { rotate: `${tilt.get()}deg` }, { scale: Math.min(scale.get(), 1.04) }],
  }));

  return (
    <View style={styles.bannerArea} pointerEvents="none">
      <Animated.View style={[styles.banner, style]}>
        <ChunkyText text={text} size={calloutSize(text)} color={color} />
        <ChunkyText text={caption} size={24} color="#FFFFFF" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  particle: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  chunky: {
    fontWeight: "900",
    fontStyle: "italic",
    fontVariant: ["tabular-nums"],
    includeFontPadding: false,
  },
  chunkyLayer: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  float: {
    position: "absolute",
    zIndex: 10,
    width: FLOAT_WIDTH,
    alignItems: "center",
  },
  // Above the cards, whatever they are doing (a flip, a lift): the words always read on top.
  bannerArea: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  banner: {
    alignItems: "center",
    gap: 4,
  },
});
