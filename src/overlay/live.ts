// What's going on right now, most important first: Claude at work, a focus
// session, music. The first one lives in the island, the second in a small
// bubble beside it.

import type { ClaudeSession } from "@/bindings/ClaudeSession";
import { useData, type DataState } from "@/store/data";
import type { LiveKind } from "./layout";

/** A finished session stays on the island this long. */
export const DONE_MS = 9000;

export function liveSession(s: Pick<DataState, "claude">, now = Date.now()): ClaudeSession | null {
  const list = s.claude.sessions;
  return (
    list.find((c) => c.phase === "waiting") ??
    list.find((c) => c.phase === "working") ??
    list.find((c) => (c.phase === "done" || c.phase === "failed") && now - c.updatedAt < DONE_MS) ??
    null
  );
}

export function liveKinds(s: DataState): Exclude<LiveKind, null>[] {
  const out: Exclude<LiveKind, null>[] = [];
  if (liveSession(s)) out.push("claude");
  if (s.timer.active) out.push("timer");
  if (s.media.playing) out.push("media");
  return out;
}

export const useLive = (): [LiveKind, LiveKind] => {
  const key = useData((s) => liveKinds(s).slice(0, 2).join());
  const [a, b] = key.split(",") as LiveKind[];
  return [a || null, b || null];
};
