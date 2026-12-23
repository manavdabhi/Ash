import { useEffect, useState } from "react";
import { useData } from "@/store/data";

/** The time, re-rendering every `ms`. */
export function useNow(ms: number): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

/** A list from Rust that refetches when its version changes. */
export function useList<T>(fetch: () => Promise<T[]>, version: number): T[] | null {
  const [items, setItems] = useState<T[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch()
      .then((v) => alive && setItems(v))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return items;
}

/** Playback position, filled in between Windows' (sparse) updates. */
export function usePosition(everyMs = 500) {
  const media = useData((s) => s.media);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!media.playing) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(t);
  }, [media.playing, media.sampledAt, everyMs]);
  const elapsed = media.playing ? Math.max(0, now - media.sampledAt) * media.rate : 0;
  return { pos: Math.min(media.durationMs || Infinity, media.positionMs + elapsed), dur: media.durationMs };
}
