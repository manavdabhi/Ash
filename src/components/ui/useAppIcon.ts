// App icons are extracted once by Rust (and cached on disk); the UI keeps a
// small in-memory cache so each icon is fetched at most once per session.

import { useEffect, useState } from "react";
import { api } from "@/lib/backend";

const cache = new Map<number, string | null>();
const pending = new Map<number, Promise<string | null>>();

export function useAppIcon(appId: number | null): string | null {
  const [icon, setIcon] = useState<string | null>(() => (appId != null ? cache.get(appId) ?? null : null));
  useEffect(() => {
    if (appId == null) {
      setIcon(null);
      return;
    }
    if (cache.has(appId)) {
      setIcon(cache.get(appId) ?? null);
      return;
    }
    let alive = true;
    let p = pending.get(appId);
    if (!p) {
      p = api.appIcon(appId).catch(() => null);
      pending.set(appId, p);
    }
    p.then((v) => {
      cache.set(appId, v);
      pending.delete(appId);
      if (alive) setIcon(v);
    });
    return () => {
      alive = false;
    };
  }, [appId]);
  return icon;
}
