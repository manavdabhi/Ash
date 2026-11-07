// Focus-timer bits shared by the pill, the hover line and the Today card.

import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { useData } from "@/store/data";

/** Remaining focus time in ms, re-rendering every `everyMs` while running. */
export function useTimerRemaining(everyMs = 1000): number {
  const t = useData((s) => s.timer);
  const [now, setNow] = useState(Date.now());
  const running = t.active && !t.paused;
  const remainingNow = running ? Math.max(0, t.endsAt - now) : t.remainingMs;
  // Count down per second in the last minute even when the caller ticks slowly.
  const interval = remainingNow < 61_000 ? 1000 : everyMs;
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), interval);
    return () => window.clearInterval(id);
  }, [running, interval, t.endsAt]);
  return running ? Math.max(0, t.endsAt - now) : t.remainingMs;
}

export function fmtRemaining(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** "24m", or "45s" in the last minute. */
export function fmtShort(ms: number): string {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.ceil(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`;
}

/** A small circular progress ring (fills as the session goes on). */
export function TimerRing({ progress, size = 14, stroke = 2.2, paused = false }: { progress: number; size?: number; stroke?: number; paused?: boolean }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className={`timer-ring${paused ? " is-paused" : ""}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(167,139,250,0.22)" strokeWidth={stroke} />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="url(#ash-timer-grad)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - Math.min(1, Math.max(0, progress))) }}
        transition={{ type: "spring", stiffness: 80, damping: 20 }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <defs>
        <linearGradient id="ash-timer-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f5f3ff" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** The collapsed pill's timer: ring + minutes left. */
export function TimerChip() {
  const t = useData((s) => s.timer);
  const remaining = useTimerRemaining(15_000);
  const progress = t.totalMs ? 1 - remaining / t.totalMs : 0;
  return (
    <motion.div
      layout="position"
      className="timer-chip"
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={{ type: "spring", stiffness: 500, damping: 32 }}
    >
      <TimerRing progress={progress} paused={t.paused} />
      <span>{fmtShort(remaining)}</span>
    </motion.div>
  );
}
