// Today: your day at a glance (date, Hijri date, next prayer, screen and
// focus time, battery), the focus timer, and reminders & countdowns you can
// type straight in.

import { BatteryCharging, BatteryMedium, Bell, CalendarClock, Monitor, Moon, Pause, Play, Plus, Repeat as RepeatIcon, Square, Target, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import type { Reminder } from "@/bindings/Reminder";
import { api } from "@/lib/backend";
import { duration, timeOfDay } from "@/lib/format";
import { useData } from "@/store/data";
import { daysUntil, parseReminder } from "@/today/parse";
import { fmtRemaining, TimerRing, useTimerRemaining } from "../ui/timer";

function useNow(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

const hijriFmt = (() => {
  try {
    const f = new Intl.DateTimeFormat("en-GB-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" });
    return { format: (d: Date) => f.format(d).replace(/\s*AH$/, "") };
  } catch {
    return null;
  }
})();

function DateBlock({ now }: { now: number }) {
  const d = new Date(now);
  return (
    <div className="today__date">
      <div className="big">
        {d.toLocaleDateString(undefined, { weekday: "long" })} {d.getDate()}
      </div>
      <div className="today__sub">
        {d.toLocaleDateString(undefined, { month: "short", year: "numeric" })}
        {hijriFmt ? ` · ${hijriFmt.format(d)}` : ""}
      </div>
    </div>
  );
}

function Glance({ now }: { now: number }) {
  const salah = useData((s) => s.salah);
  const activity = useData((s) => s.activity);
  const battery = useData((s) => s.system.battery);
  const timer = useData((s) => s.timer);
  const next = salah?.slots.find((s) => s.prayer !== "sunrise" && s.at > now);
  const nextName = next ? next.prayer[0].toUpperCase() + next.prayer.slice(1) : null;
  return (
    <div className="today__glance">
      {next && nextName ? (
        <span>
          <Moon size={12} /> {nextName} {timeOfDay(next.at, salah?.timezone)} · in {duration(Math.round((next.at - now) / 1000))}
        </span>
      ) : null}
      <span>
        <Monitor size={12} /> {duration(activity.todaySecs)} screen
        {timer.focusTodaySecs > 0 ? (
          <>
            {" · "}
            <Target size={12} /> {duration(timer.focusTodaySecs)} focus
          </>
        ) : null}
      </span>
      {battery ? (
        <span>
          {battery.charging ? <BatteryCharging size={12} /> : <BatteryMedium size={12} />} {battery.percent}%
          {battery.charging ? " · charging" : battery.minutesLeft ? ` · ${duration(battery.minutesLeft * 60)} left` : ""}
        </span>
      ) : null}
    </div>
  );
}

function FocusBlock() {
  const t = useData((s) => s.timer);
  const remaining = useTimerRemaining(1000);
  if (!t.active) {
    return (
      <div className="focus focus--idle">
        <span className="focus__label">
          <Target size={13} /> Focus
        </span>
        {[15, 25, 45, 60].map((m) => (
          <button key={m} className="chip" onClick={() => api.timerStart(m)}>
            {m}m
          </button>
        ))}
      </div>
    );
  }
  const progress = t.totalMs ? 1 - remaining / t.totalMs : 0;
  return (
    <div className="focus focus--on">
      <TimerRing progress={progress} size={34} stroke={3.4} paused={t.paused} />
      <div className="focus__time">
        <b>{fmtRemaining(remaining)}</b>
        <small title={t.label}>{t.paused ? "Paused" : `ends ${timeOfDay(t.endsAt)}`}</small>
      </div>
      <div className="focus__btns">
        <button className="icon-btn" title={t.paused ? "Resume" : "Pause"} onClick={() => (t.paused ? api.timerResume() : api.timerPause())}>
          {t.paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button className="icon-btn" title="5 more minutes" onClick={() => api.timerAdd(5)}>
          <Plus size={14} />
        </button>
        <button className="icon-btn" title="Stop" onClick={() => api.timerStop()}>
          <Square size={12} />
        </button>
      </div>
    </div>
  );
}

function AddReminder() {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const parsed = useMemo(() => (text.trim() ? parseReminder(text) : null), [text]);

  const submit = async () => {
    const p = parseReminder(text);
    if (!p.ok) {
      setError(p.error || null);
      return;
    }
    try {
      await api.reminderAdd({ kind: p.kind, title: p.title, dueAt: p.due, repeat: p.repeat });
      setText("");
      setError(null);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1200);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="addrem">
      <div className="addrem__field">
        <Plus size={13} />
        <input
          value={text}
          placeholder={saved ? "Saved ✓" : "Remind me… “call Ammi at 6pm”, “exam on 20 Nov”"}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setError(null);
              if (text) setText("");
              else (e.target as HTMLInputElement).blur();
            }
          }}
          maxLength={140}
          spellCheck={false}
        />
      </div>
      <div className={`addrem__hint${error ? " is-error" : ""}`}>
        {error
          ? error
          : parsed && parsed.ok
            ? `${parsed.kind === "countdown" ? "Countdown" : "Reminder"} · ${parsed.title} · ${parsed.summary} — press Enter`
            : parsed && !parsed.ok && parsed.error
              ? parsed.error
              : " "}
      </div>
    </div>
  );
}

function whenLabel(r: Reminder, now: number): string {
  if (r.kind === "countdown") return daysUntil(r.dueAt, new Date(now));
  const d = new Date(r.dueAt);
  const mins = Math.round((r.dueAt - now) / 60_000);
  if (mins >= 0 && mins < 60) return mins <= 0 ? "now" : `in ${mins}m`;
  const sameDay = d.toDateString() === new Date(now).toDateString();
  const tomorrow = d.toDateString() === new Date(now + 86_400_000).toDateString();
  const t = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay) return t;
  if (tomorrow) return `Tomorrow ${t}`;
  return `${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} ${t}`;
}

function ReminderList({ now }: { now: number }) {
  const version = useData((s) => s.remindersVersion);
  const [items, setItems] = useState<Reminder[]>([]);
  useEffect(() => {
    let alive = true;
    api
      .remindersList()
      .then((v) => alive && setItems(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [version]);

  if (items.length === 0) {
    return <div className="remlist remlist--empty">Nothing coming up. Type a reminder or a date above.</div>;
  }
  return (
    <div className="remlist">
      <AnimatePresence initial={false}>
        {items.map((r) => {
          const Icon = r.kind === "countdown" ? CalendarClock : Bell;
          const soon = r.kind === "reminder" && r.dueAt - now < 3_600_000;
          return (
            <motion.div
              key={r.id}
              layout
              className={`rem${soon ? " rem--soon" : ""}`}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: 16 }}
              transition={{ type: "spring", stiffness: 480, damping: 36 }}
            >
              <Icon size={13} />
              <span className="rem__title">{r.title}</span>
              {r.repeat !== "none" ? (
                <span className="rem__repeat" title={`Repeats ${r.repeat}`}>
                  <RepeatIcon size={10} />
                </span>
              ) : null}
              <span className="rem__when">{whenLabel(r, now)}</span>
              <button className="rem__del" title="Remove" onClick={() => api.reminderDelete(r.id)}>
                <X size={11} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export function TodayCard() {
  const now = useNow(30_000);
  return (
    <div className="today">
      <section className="today__left">
        <DateBlock now={now} />
        <Glance now={now} />
        <FocusBlock />
      </section>
      <section className="today__right">
        <AddReminder />
        <ReminderList now={now} />
      </section>
    </div>
  );
}
