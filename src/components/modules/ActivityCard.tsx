// Activity: today's screen time, top apps, focus, and a 7-day mini chart.

import { Pause, Play, Target } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import type { ActivityStats } from "@/bindings/ActivityStats";
import type { AppUsage } from "@/bindings/AppUsage";
import { api } from "@/lib/backend";
import { duration } from "@/lib/format";
import { meter } from "@/lib/springs";
import { useData } from "@/store/data";
import { useAppIcon } from "../ui/useAppIcon";

function useStats(): ActivityStats | null {
  const [stats, setStats] = useState<ActivityStats | null>(null);
  const tick = useData((s) => s.activity.sampledAt);
  useEffect(() => {
    let alive = true;
    api
      .activityStats()
      .then((s) => alive && setStats(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [tick]);
  return stats;
}

function AppRow({ usage, max, i }: { usage: AppUsage; max: number; i: number }) {
  const icon = useAppIcon(usage.app.id);
  return (
    <div className="app-row">
      {icon ? <img src={icon} alt="" /> : <span className="app-row__dot" />}
      <span className="app-row__name">{usage.app.name}</span>
      <div className="app-row__bar">
        <motion.span
          initial={{ scaleX: 0 }}
          animate={{ scaleX: Math.max(0.04, usage.secs / max) }}
          transition={{ ...meter, delay: 0.04 * i }}
        />
      </div>
      <span className="app-row__time">{duration(usage.secs)}</span>
    </div>
  );
}

const DAY = ["S", "M", "T", "W", "T", "F", "S"];

export function ActivityCard() {
  const stats = useStats();
  const now = useData((s) => s.activity);
  const top = stats?.topApps.slice(0, 4) ?? [];
  const maxApp = Math.max(1, ...top.map((t) => t.secs));
  const week = stats?.week ?? [];
  const maxDay = Math.max(1, ...week.map((d) => d.secs));
  const today = Math.max(now.todaySecs, stats?.todaySecs ?? 0);

  return (
    <div className="activity">
      <section className="activity__left">
        <div className="eyebrow">Screen time today</div>
        <div className="big">{duration(today)}</div>
        <div className="activity__focus">
          <Target size={13} />
          {now.app && !now.idle ? (
            <span>
              Focused <b>{duration(now.focusSecs)}</b> in {now.app.name}
            </span>
          ) : (
            <span>{now.idle ? "Away — not counting" : "Nothing in focus"}</span>
          )}
        </div>
        <div className="muted small">Best focus today · {duration(stats?.longestFocusSecs ?? 0)}</div>
        <button className="chip" onClick={() => api.setTrackingPaused(!now.paused)}>
          {now.paused ? <Play size={12} /> : <Pause size={12} />}
          {now.paused ? "Resume tracking" : "Pause tracking"}
        </button>
      </section>

      <section className="activity__right">
        <div className="apps">
          {top.length === 0 ? (
            <div className="empty small">Apps you use today will show up here.</div>
          ) : (
            top.map((u, i) => <AppRow key={u.app.id} usage={u} max={maxApp} i={i} />)
          )}
        </div>
        <div className="week" aria-label="Last 7 days">
          {week.map((d, i) => {
            const date = new Date(`${d.date}T12:00:00`);
            const isToday = i === week.length - 1;
            return (
              <div key={d.date} className={`week__col${isToday ? " is-today" : ""}`} title={`${d.date} · ${duration(d.secs)}`}>
                <div className="week__track">
                  <motion.span
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: Math.max(0.03, d.secs / maxDay) }}
                    transition={{ ...meter, delay: 0.03 * i }}
                  />
                </div>
                <small>{DAY[date.getDay()]}</small>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
