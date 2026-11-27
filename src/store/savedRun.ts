import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { FlipLogEntry } from "@/game/engine";

// The Endless or Daily run in progress, written after every tap, so closing the app (or the
// system killing it) never loses it: reopening the mode picks it up where it was. A run is a
// seed plus its taps (see run.ts), so that is all there is to keep; the boards, the score and
// the lives are rebuilt from them.
export interface SavedRun {
  mode: "endless" | "daily";
  seed: number;
  /** Null when the run was unranked (offline start). */
  runId: string | null;
  /** When the server issued the run (ms): past its time limit it can only go on unranked. */
  startedAt: number;
  /** UTC day it was started: a Daily Challenge is only resumed the same day. */
  day: string;
  /** Taps of each cleared board, then of the board being played. */
  completed: FlipLogEntry[][];
  current: FlipLogEntry[];
  reviveAt: number | null;
}

type Mode = SavedRun["mode"];

interface SavedRunState {
  /** One slot per mode: starting an Endless run never throws away today's Daily Challenge. */
  runs: Partial<Record<Mode, SavedRun>>;
  save: (run: SavedRun) => void;
  clear: (mode: Mode) => void;
}

export const useSavedRun = create<SavedRunState>()(
  persist(
    (set) => ({
      runs: {},
      save: (run) => set((s) => ({ runs: { ...s.runs, [run.mode]: run } })),
      clear: (mode) =>
        set((s) => {
          if (!s.runs[mode]) return s;
          const runs = { ...s.runs };
          delete runs[mode];
          return { runs };
        }),
    }),
    {
      name: "faceup-pairs.saved-run",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ runs: s.runs }),
    },
  ),
);

/** Resolves once the saved run has been read back from the phone's storage. */
export function savedRunReady(): Promise<void> {
  if (useSavedRun.persist.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useSavedRun.persist.onFinishHydration(() => {
      unsubscribe();
      resolve();
    });
  });
}
