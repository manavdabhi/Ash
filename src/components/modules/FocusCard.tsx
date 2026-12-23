// Focus: turn the dial to choose minutes, press start. While it runs, the
// ring drains and quiet banners wait.

import { Pause, Play, Plus, Square } from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { api } from "@/lib/backend";
import { duration, timeOfDay } from "@/lib/format";
import { touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { useNow } from "../ui/hooks";
import { fmtRemaining, useTimerRemaining } from "../ui/timer";

const R = 70;
const C = 2 * Math.PI * R;
/** One turn of the dial is an hour. */
const TURN = 60;

export function FocusCard() {
  const t = useData((s) => s.timer);
  const def = useData((s) => s.settings?.focus.defaultMinutes ?? 25);
  const [mins, setMins] = useState<number | null>(null);
  const [turning, setTurning] = useState(false);
  const left = useTimerRemaining(1000);
  const now = useNow(20_000);
  const dial = useRef<HTMLDivElement>(null);
  const m = mins ?? def;
  const part = t.active ? (t.totalMs ? left / t.totalMs : 0) : m / TURN;
  const knob = (Math.min(1, part) * 360 - 90) * (Math.PI / 180);

  const turn = (e: RPointerEvent) => {
    const r = dial.current!.getBoundingClientRect();
    const a = Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) + Math.PI / 2;
    const raw = (((a + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * TURN;
    const next = Math.max(5, Math.round(raw / 5) * 5);
    // Don't jump from the hour back to five when passing the top.
    setMins((p) => (p !== null && Math.abs(next - p) > 40 ? (p > 30 ? 60 : 5) : next));
  };

  return (
    <div className="focusc">
      <div className="focusc__face" />
      <div
        ref={dial}
        className={`focusc__dial${t.active ? "" : " can-turn"}${turning ? " is-turning" : ""}`}
        onPointerDown={(e) => {
          if (t.active) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setTurning(true);
          turn(e);
        }}
        onPointerMove={(e) => turning && turn(e)}
        onPointerUp={() => setTurning(false)}
        onPointerCancel={() => setTurning(false)}
      >
        <svg viewBox="0 0 160 160">
          <defs>
            <linearGradient id="focus-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f5f3ff" />
              <stop offset=".45" stopColor="#a78bfa" />
              <stop offset="1" stopColor="#7c3aed" />
            </linearGradient>
          </defs>
          {Array.from({ length: 60 }, (_, i) => (
            <line key={i} x1="80" y1="2" x2="80" y2={i % 5 ? 4.5 : 7} transform={`rotate(${i * 6} 80 80)`} stroke={i < part * 60 ? "rgba(196,181,253,.8)" : "rgba(255,255,255,.14)"} strokeWidth="1.3" strokeLinecap="round" />
          ))}
          <circle cx="80" cy="80" r={R - 5} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth="6" />
          <motion.circle cx="80" cy="80" r={R - 5} fill="none" stroke="url(#focus-g)" strokeWidth="6" strokeLinecap="round" strokeDasharray={C} initial={false} animate={{ strokeDashoffset: C - (C - 2 * Math.PI * 5) * Math.min(1, part) }} transition={turning ? { duration: 0 } : { type: "spring", stiffness: 90, damping: 18 }} transform="rotate(-90 80 80)" />
          <motion.circle r="6.5" fill="#fff" initial={false} animate={{ cx: 80 + (R - 5) * Math.cos(knob), cy: 80 + (R - 5) * Math.sin(knob), scale: turning ? 1.35 : 1 }} transition={turning ? { duration: 0 } : { type: "spring", stiffness: 200, damping: 24 }} />
        </svg>
        <div className="focusc__text">
          <strong>{t.active ? fmtRemaining(left) : `${m}:00`}</strong>
          <small>{t.active && t.paused ? "Paused" : `Done at ${timeOfDay(t.active ? t.endsAt : now + m * 60_000)}`}</small>
        </div>
      </div>
      <div className="focusc__side">
        {t.active ? (
          <>
            <div className="focusc__btns">
              <motion.button className="round round--dark" style={{ width: 42, height: 42 }} whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.88 }} transition={touch} onClick={() => api.timerStop()} title="Stop">
                <Square size={13} fill="currentColor" />
              </motion.button>
              <motion.button className="round" style={{ width: 52, height: 52 }} whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.88 }} transition={touch} onClick={() => (t.paused ? api.timerResume() : api.timerPause())} title={t.paused ? "Go on" : "Pause"}>
                {t.paused ? <Play size={19} fill="currentColor" /> : <Pause size={19} fill="currentColor" />}
              </motion.button>
            </div>
            <button className="pillbtn" onClick={() => api.timerAdd(5)}>
              <Plus size={12} /> 5 min
            </button>
          </>
        ) : (
          <>
            <motion.button className="round" style={{ width: 56, height: 56 }} whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.88 }} transition={touch} onClick={() => api.timerStart(m)} title="Start">
              <Play size={21} fill="currentColor" />
            </motion.button>
            <div className="focusc__presets">
              {[15, 25, 45, 60].map((x) => (
                <button key={x} className={x === m ? "is-on" : ""} onClick={() => setMins(x)}>
                  {x}
                </button>
              ))}
            </div>
          </>
        )}
        <span className="muted small">{t.focusTodaySecs ? `${duration(t.focusTodaySecs)} today · ${t.sessionsToday}×` : "Nothing yet today"}</span>
      </div>
    </div>
  );
}
