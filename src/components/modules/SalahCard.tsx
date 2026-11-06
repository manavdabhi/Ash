// Salah: next prayer with a live countdown, the sun arc, "Prayed" ticks and a
// simple weekly record. No guilt messages, just the record.

import { CalendarDays, Check, Sun } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { Prayer } from "@/bindings/Prayer";
import type { SalahHistoryDay } from "@/bindings/SalahHistoryDay";
import { api } from "@/lib/backend";
import { clock, timeOfDay } from "@/lib/format";
import { useData } from "@/store/data";
import { SunArc } from "./SunArc";

const NAMES: Record<Prayer, string> = {
  fajr: "Fajr",
  sunrise: "Sunrise",
  dhuhr: "Dhuhr",
  asr: "Asr",
  maghrib: "Maghrib",
  isha: "Isha",
};
const FIVE: Prayer[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

function useNow(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

function Week() {
  const [days, setDays] = useState<SalahHistoryDay[]>([]);
  const today = useData((s) => s.salah?.date);
  const count = useData((s) => s.salah?.prayedCount);
  useEffect(() => {
    api.salahHistory(7).then(setDays).catch(() => {});
  }, [today, count]);
  return (
    <div className="week-grid">
      <div className="week-grid__labels">
        {FIVE.map((p) => (
          <span key={p}>{NAMES[p]}</span>
        ))}
      </div>
      {days.map((d) => {
        const date = new Date(`${d.date}T12:00:00`);
        return (
          <div key={d.date} className="week-grid__col">
            {d.prayed.map((done, i) => (
              <span key={i} className={`dot${done ? " is-done" : ""}`} />
            ))}
            <small>{date.toLocaleDateString(undefined, { weekday: "narrow" })}</small>
          </div>
        );
      })}
    </div>
  );
}

export function SalahCard() {
  const day = useData((s) => s.salah);
  const now = useNow(1000);
  const [showWeek, setShowWeek] = useState(false);

  if (!day) {
    return (
      <div className="empty">
        <Sun size={20} />
        <span>Salah times are off. Turn them on in Settings → Salah.</span>
      </div>
    );
  }

  const five = day.slots.filter((s) => s.prayer !== "sunrise");
  const next = five.find((s) => s.at > now);
  const nextName = next ? NAMES[next.prayer] : "Fajr";
  const nextAt = next ? next.at : day.nextFajr;
  const current = [...five].reverse().find((s) => s.at <= now);

  return (
    <div className="salah">
      <section className="salah__left">
        <div className="eyebrow">Next prayer</div>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={nextName}
            className="big"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
          >
            {nextName}
          </motion.div>
        </AnimatePresence>
        <div className="salah__count">in {clock((nextAt - now) / 1000)}</div>
        <div className="muted small">at {timeOfDay(nextAt, day.timezone)}</div>
        <div className="salah__progress">
          {FIVE.map((p) => (
            <span key={p} className={`dot${day.slots.find((s) => s.prayer === p)?.prayedAt ? " is-done" : ""}`} />
          ))}
          <small>{day.prayedCount}/5 today</small>
        </div>
        <button className={`chip${showWeek ? " is-on" : ""}`} onClick={() => setShowWeek((v) => !v)}>
          <CalendarDays size={12} /> {showWeek ? "Today" : "This week"}
        </button>
      </section>

      <section className="salah__right">
        {showWeek ? (
          <Week />
        ) : (
          <>
            <SunArc slots={day.slots} now={now} width={310} height={100} />
            <div className="prayers">
              {five.map((s) => {
                const arrived = s.at <= now;
                const isCurrent = current?.prayer === s.prayer;
                return (
                  <button
                    key={s.prayer}
                    className={`prayer${s.prayedAt ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}
                    disabled={!arrived}
                    onClick={() => api.salahMark(s.prayer, !s.prayedAt)}
                    title={arrived ? (s.prayedAt ? "Marked as prayed — click to undo" : "Mark as prayed") : "Not yet"}
                  >
                    <span className="prayer__name">{NAMES[s.prayer]}</span>
                    <span className="prayer__time">{timeOfDay(s.at, day.timezone)}</span>
                    <span className="prayer__tick">{s.prayedAt ? <Check size={11} strokeWidth={3} /> : null}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
