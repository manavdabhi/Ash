// A short contextual line next to the card title.

import { duration } from "@/lib/format";
import { useData } from "@/store/data";
import type { ModuleId } from "@/store/ui";

export function useCardSubtitle(module: ModuleId): string | null {
  const activity = useData((s) => s.activity);
  const media = useData((s) => s.media);
  const salah = useData((s) => s.salah);
  const system = useData((s) => s.system);
  const timer = useData((s) => s.timer);
  const unread = useData((s) => s.unread);
  switch (module) {
    case "today":
      return timer.active ? (timer.paused ? "Focus paused" : "Focusing") : null;
    case "inbox":
      return unread > 0 ? `${unread} new` : null;
    case "activity":
      if (activity.paused) return "Tracking paused";
      return activity.todaySecs ? `${duration(activity.todaySecs)} today` : null;
    case "media":
      return media.active ? media.source || null : null;
    case "salah":
      return salah ? `${salah.city} · ${salah.prayedCount}/5 today` : null;
    case "system":
      return system.network.online ? (system.network.wifi ? "Online · Wi-Fi" : "Online") : "Offline";
    default:
      return null;
  }
}
