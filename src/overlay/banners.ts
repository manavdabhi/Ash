// The Live Activity queue: one banner at a time, never stacked.
// - Same `key` replaces the queued one (five skipped songs → one banner).
// - Higher priority goes first; FIFO within a priority.
// - Stale low-priority banners are dropped instead of shown late.

import type { Banner } from "@/bindings/Banner";
import type { BannerPriority } from "@/bindings/BannerPriority";

/** Build a banner with defaults for the optional parts. */
export function makeBanner(b: Partial<Banner> & Pick<Banner, "key" | "kind" | "title">): Banner {
  return {
    subtitle: null,
    image: null,
    accent: null,
    priority: "normal",
    durationMs: 4000,
    body: null,
    badge: null,
    count: 0,
    actions: [],
    click: null,
    ...b,
  };
}

export interface Queued {
  banner: Banner;
  at: number;
}

const RANK: Record<BannerPriority, number> = { low: 0, normal: 1, high: 2, alert: 3 };

/** How long a banner may wait before it's no longer worth showing. */
export function maxAge(p: BannerPriority): number {
  return p === "high" || p === "alert" ? 180_000 : p === "normal" ? 45_000 : 15_000;
}

export function enqueue(queue: Queued[], banner: Banner, now: number): Queued[] {
  const rest = queue.filter((q) => q.banner.key !== banner.key);
  const item: Queued = { banner, at: now };
  const idx = rest.findIndex((q) => RANK[q.banner.priority] < RANK[banner.priority]);
  if (idx === -1) return [...rest, item];
  return [...rest.slice(0, idx), item, ...rest.slice(idx)];
}

/** Can this banner interrupt a focus session? Only important ones. */
export function breaksFocus(b: Banner): boolean {
  return RANK[b.priority] >= RANK.high;
}

/** Next banner worth showing, and the remaining queue. */
export function dequeue(queue: Queued[], now: number): [Banner | null, Queued[]] {
  const fresh = queue.filter((q) => now - q.at <= maxAge(q.banner.priority));
  if (fresh.length === 0) return [null, []];
  const [first, ...rest] = fresh;
  return [first.banner, rest];
}
