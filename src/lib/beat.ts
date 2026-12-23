// One shared, slow beat for everything that keeps moving while Ash rests: the
// nod and the equaliser while music plays, Claude's spinning mark. Each beat
// is a short movement followed by stillness. An endless CSS animation would
// make the browser draw 60 (or 144) frames a second for as long as it runs;
// between beats nothing is drawn at all.

import { useSyncExternalStore } from "react";
import { useData } from "@/store/data";

export const BEAT_MS = 640;

const listeners = new Set<() => void>();
let beat = 0;
let timer: number | undefined;

function subscribe(fn: () => void) {
  listeners.add(fn);
  timer ??= window.setInterval(() => {
    if (document.hidden) return;
    beat++;
    listeners.forEach((l) => l());
  }, BEAT_MS);
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}

const idle = () => () => {};
const zero = () => 0;
const current = () => beat;

/** Counts beats while `on`; 0 (and no timer) otherwise. */
export function useBeat(on: boolean): number {
  return useSyncExternalStore(on ? subscribe : idle, on ? current : zero);
}

/** Leave out decoration: saving power, or gentler motion was asked for. */
export function useCalm(): boolean {
  return useData((s) => s.system.saving || !s.visible || (s.settings?.appearance.reduceMotion ?? false));
}

/** Heights (0–1) of the equaliser's bars on a beat: lively, but repeatable. */
export function bars(beat: number, n = 4): number[] {
  return Array.from({ length: n }, (_, i) => {
    const v = Math.sin((beat + 1) * 12.9898 + i * 78.233) * 43758.5453;
    return 0.28 + 0.72 * (v - Math.floor(v));
  });
}
