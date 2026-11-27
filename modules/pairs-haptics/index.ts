import { requireOptionalNativeModule } from "expo";

/** One hit of a pattern. Without `duration` it's a sharp tap; with one, a rumble. */
export interface HapticEvent {
  /** Milliseconds from the start of the pattern. */
  time: number;
  /** 0…1: how hard. */
  intensity: number;
  /** 0…1: dull thud (0) to crisp click (1). */
  sharpness: number;
  /** Milliseconds; makes it a continuous rumble. */
  duration?: number;
}

interface PairsHapticsNative {
  isSupported(): boolean;
  play(events: HapticEvent[]): void;
}

// iOS only (Core Haptics). Null on Android and on a build made before this module existed.
const native = requireOptionalNativeModule<PairsHapticsNative>("PairsHaptics");

export const patternsSupported = native?.isSupported() ?? false;

export function playPattern(events: HapticEvent[]): void {
  native?.play(events);
}
