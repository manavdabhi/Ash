// Calendar: the week at a glance, a day's reminders and countdowns, or the
// whole month. Type to add ("call Ammi at 6pm", "exam on 20 Nov").

import { CalendarHeart, ChevronLeft, ChevronRight, Plus, Repeat as RepeatIcon, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import type { Reminder } from "@/bindings/Reminder";
import { api } from "@/lib/backend";
import { timeOfDay } from "@/lib/format";
import { touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { addDays, monthGrid, on, sameDay, startOfDay } from "@/today/calendar";
import { daysUntil, parseReminder } from "@/today/parse";
import { useList, useNow } from "../ui/hooks";

function Add({ day }: { day: Date }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const parsed = useMemo(() => (text.trim() ? parseReminder(text) : null), [text]);
  const submit = async () => {
    let p = parseReminder(text);
    // On another day, "dentist at 4pm" means that day.
    if (!sameDay(day, new Date()) && !/\b(on|tomorrow|today|in|every|next)\b/i.test(text)) {
      const q = parseReminder(`${text} on ${day.getDate()} ${day.toLocaleDateString("en-GB", { month: "short" })}`);
      if (q.ok) p = q;
    }
    if (!p.ok) {
      setError(p.error || "Add a time or a date");
      return;
    }
    try {
      await api.reminderAdd({ kind: p.kind, title: p.title, dueAt: p.due, repeat: p.repeat });
      setText("");
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <div className="caladd">
      <Plus size={13} />
      <input
        value={text}
        placeholder="call Ammi at 6pm"
        maxLength={140}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") {
            e.stopPropagation();
            if (text) setText("");
            else (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <small className={error ? "is-err" : ""}>{error ?? (parsed?.ok ? `${parsed.summary} ⏎` : "")}</small>
    </div>
  );
}

function Item({ r, now }: { r: Reminder; now: number }) {
  const past = r.kind === "reminder" && r.dueAt < now;
  return (
    <motion.div layout className={`calitem${past ? " is-past" : ""}${r.kind === "countdown" ? " is-day" : ""}`} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={touch}>
      <span className="calitem__when">{r.kind === "countdown" ? "All day" : timeOfDay(r.dueAt)}</span>
      <i />
      <b>{r.title}</b>
      {r.repeat !== "none" ? <RepeatIcon size={11} /> : null}
      <button title="Remove" onClick={() => api.reminderDelete(r.id)}>
        <X size={12} />
      </button>
    </motion.div>
  );
}

export function CalendarCard() {
  const now = useNow(30_000);
  const today = startOfDay(new Date(now));
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [month, setMonth] = useState(false);
  const items = useList(api.remindersList, useData((s) => s.remindersVersion)) ?? [];
  const list = items.filter((r) => on(r, day)).sort((a, b) => (a.kind === b.kind ? a.dueAt - b.dueAt : a.kind === "countdown" ? -1 : 1));
  const next = items.filter((r) => !r.done && (r.kind === "countdown" ? r.dueAt >= today.getTime() : r.dueAt > now)).sort((a, b) => a.dueAt - b.dueAt)[0];
  const monday = addDays(day, -((day.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const jump = (n: number) => setDay((d) => (month ? new Date(d.getFullYear(), d.getMonth() + n, 1) : addDays(d, 7 * n)));

  return (
    <div className="cal">
      <aside>
        <div className="cal__big">
          <strong>{day.getDate()}</strong>
          <span>
            <b>{day.toLocaleDateString("en-GB", { weekday: "long" })}</b>
            <small>{day.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</small>
          </span>
        </div>
        {next ? (
          <button className="cal__next" onClick={() => setDay(startOfDay(new Date(next.dueAt)))}>
            <small>{next.kind === "countdown" ? daysUntil(next.dueAt, new Date(now)) : `Next · ${timeOfDay(next.dueAt)}`}</small>
            <b>{next.title}</b>
          </button>
        ) : (
          <div className="cal__next muted">Nothing coming up</div>
        )}
        <Add day={day} />
      </aside>
      <section>
        <div className="cal__bar">
          <button className="icon-btn" onClick={() => jump(-1)} title="Back">
            <ChevronLeft size={15} />
          </button>
          {month ? (
            <b className="cal__month">{day.toLocaleDateString("en-GB", { month: "long" })}</b>
          ) : (
            <div className="cal__week">
              {week.map((d) => (
                <button key={+d} className={`${sameDay(d, day) ? "is-on" : ""}${sameDay(d, today) ? " is-today" : ""}`} onClick={() => setDay(d)}>
                  <small>{d.toLocaleDateString("en-GB", { weekday: "narrow" })}</small>
                  {sameDay(d, day) ? <motion.span layoutId="cal-on" transition={{ type: "spring", stiffness: 500, damping: 34 }} /> : null}
                  <b>{d.getDate()}</b>
                  {items.some((r) => on(r, d)) ? <i /> : null}
                </button>
              ))}
            </div>
          )}
          <button className="icon-btn" onClick={() => jump(1)} title="Forward">
            <ChevronRight size={15} />
          </button>
          <button className="pillbtn" onClick={() => setMonth(!month)}>
            {month ? "Day" : "Month"}
          </button>
        </div>
        {month ? (
          <div className="cal__grid">
            {monthGrid(day).map((d) => (
              <button
                key={+d}
                className={`${d.getMonth() === day.getMonth() ? "" : "is-out"}${sameDay(d, today) ? " is-today" : ""}`}
                onClick={() => {
                  setDay(d);
                  setMonth(false);
                }}
              >
                {d.getDate()}
                {items.some((r) => on(r, d)) ? <i /> : null}
              </button>
            ))}
          </div>
        ) : (
          <div className="cal__list">
            {list.length === 0 ? (
              <div className="empty">
                <CalendarHeart size={20} />
                <span>{sameDay(day, today) ? "Nothing today. Enjoy it." : "A free day."}</span>
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {list.map((r) => (
                  <Item key={r.id} r={r} now={now} />
                ))}
              </AnimatePresence>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

