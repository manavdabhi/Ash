// Turns a short phrase into a reminder or countdown, with plain rules (no AI):
//
//   "call Ammi at 6pm"              → reminder, today 6:00 PM
//   "drink water in 20 min"         → reminder, in 20 minutes
//   "stretch every day at 11"       → reminder, daily 11:00
//   "jummah prep friday 12:30"      → reminder, Friday 12:30
//   "exam on 20 Nov"                → countdown to 20 Nov
//   "Ali's birthday 3 March yearly" → countdown, every year
//
// A date without a time becomes a countdown; anything with a time (or "in N
// minutes/hours") becomes a reminder.

import type { Repeat } from "@/bindings/Repeat";

export type ParseResult =
  | { ok: true; kind: "reminder" | "countdown"; title: string; due: number; repeat: Repeat; summary: string }
  | { ok: false; error: string };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY_RE = "(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)";

interface Match {
  start: number;
  end: number;
}

function find(text: string, re: RegExp): (RegExpExecArray & Match) | null {
  const m = re.exec(text);
  if (!m) return null;
  return Object.assign(m, { start: m.index, end: m.index + m[0].length });
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function fmtTime(d: Date) {
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function fmtDay(d: Date, now: Date) {
  const diff = Math.round((startOfDay(d).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

/** "in 13 days", "tomorrow", "today" */
export function daysUntil(due: number, now = new Date()): string {
  const diff = Math.round((startOfDay(new Date(due)).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return `in ${diff} days`;
}

export function parseReminder(input: string, now = new Date()): ParseResult {
  const text = input.trim();
  if (!text) return { ok: false, error: "" };
  const lower = text.toLowerCase();
  const used: Match[] = [];
  const take = (re: RegExp) => {
    const m = find(lower, re);
    if (m) used.push(m);
    return m;
  };

  // ── repeat
  let repeat: Repeat = "none";
  let weekday: number | null = null;
  const everyDay = take(/\b(every\s*day|daily|each\s+day)\b/);
  const everyWeekday = !everyDay && take(new RegExp(`\\bevery\\s+${DAY_RE}\\b`));
  const everyWeek = !everyDay && !everyWeekday && take(/\b(every\s*week|weekly)\b/);
  const everyYear = take(/\b(every\s*year|yearly|annually|each\s+year)\b/);
  if (everyDay) repeat = "daily";
  else if (everyWeekday) {
    repeat = "weekly";
    weekday = DAYS.indexOf(everyWeekday[1].slice(0, 3));
  } else if (everyWeek) repeat = "weekly";
  else if (everyYear) repeat = "yearly";

  // ── relative ("in 20 min", "in an hour", "in half an hour", "in 3 days")
  let relMs: number | null = null;
  let relDays: number | null = null;
  const half = take(/\bin\s+half\s+an?\s+hour\b/);
  const rel = !half && take(/\bin\s+(\d+(?:\.\d+)?|an?|one)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)\b/);
  if (half) relMs = 30 * 60_000;
  else if (rel) {
    const n = /^\d/.test(rel[1]) ? parseFloat(rel[1]) : 1;
    const u = rel[2][0];
    if (u === "m") relMs = n * 60_000;
    else if (u === "h") relMs = n * 3_600_000;
    else if (u === "d") relDays = Math.round(n);
    else relDays = Math.round(n * 7);
  }

  // ── time of day
  let hour: number | null = null;
  let minute = 0;
  const ampm = take(/\b(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/);
  if (ampm) {
    hour = (parseInt(ampm[1], 10) % 12) + (ampm[3].startsWith("p") ? 12 : 0);
    minute = ampm[2] ? parseInt(ampm[2], 10) : 0;
  } else {
    const hm = take(/\b(?:at\s+)?(\d{1,2})[:.](\d{2})\b/);
    const at = !hm && take(/\bat\s+(\d{1,2})\b/);
    if (hm) {
      hour = parseInt(hm[1], 10);
      minute = parseInt(hm[2], 10);
    } else if (at) {
      hour = parseInt(at[1], 10);
      // "at 6" almost always means the evening.
      if (hour >= 1 && hour <= 7) hour += 12;
    }
    if (hour !== null && hm && hour >= 1 && hour <= 7 && !/\b0\d/.test(hm[0])) hour += 12;
  }
  const word = hour === null && take(/\b(noon|midday|midnight|tonight|this\s+evening|in\s+the\s+morning|morning|afternoon|evening)\b/);
  if (word) {
    const w = word[1];
    hour = w === "noon" || w === "midday" ? 12 : w === "midnight" ? 0 : w.includes("morning") ? 9 : w === "afternoon" ? 15 : w === "tonight" ? 21 : 18;
  }
  if (hour !== null && (hour > 23 || minute > 59)) return { ok: false, error: "That time doesn't look right." };

  // ── date
  let date: Date | null = null;
  const today = startOfDay(now);
  const dayAfter = take(/\bday\s+after\s+tomorrow\b/);
  const tomorrow = !dayAfter && take(/\b(tomorrow|tmrw|tmr)\b/);
  const todayWord = !tomorrow && !dayAfter && take(/\btoday\b/);
  if (dayAfter) date = addDays(today, 2);
  else if (tomorrow) date = addDays(today, 1);
  else if (todayWord) date = today;
  if (!date) {
    const iso = take(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
    const dmy = !iso && take(/\b(\d{1,2})[/](\d{1,2})(?:[/](\d{2,4}))?\b/);
    const dMon = !iso && !dmy && take(new RegExp(`\\b(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b(?:,?\\s*(\\d{4}))?`));
    const monD = !iso && !dmy && !dMon && take(new RegExp(`\\b(?:on\\s+)?${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?`));
    let y: number | null = null;
    let mo: number | null = null;
    let d: number | null = null;
    if (iso) [y, mo, d] = [+iso[1], +iso[2] - 1, +iso[3]];
    else if (dmy) [d, mo, y] = [+dmy[1], +dmy[2] - 1, dmy[3] ? +dmy[3] : null];
    else if (dMon) [d, mo, y] = [+dMon[1], MONTHS.indexOf(dMon[2].slice(0, 3)), dMon[3] ? +dMon[3] : null];
    else if (monD) [mo, d, y] = [MONTHS.indexOf(monD[1].slice(0, 3)), +monD[2], monD[3] ? +monD[3] : null];
    if (mo !== null && d !== null) {
      if (y !== null && y < 100) y += 2000;
      let candidate = new Date(y ?? today.getFullYear(), mo, d);
      if (candidate.getMonth() !== mo || mo < 0 || mo > 11) return { ok: false, error: "That date doesn't look right." };
      if (y === null && candidate < today) candidate = new Date(today.getFullYear() + 1, mo, d);
      date = candidate;
    }
  }
  if (!date) {
    const wd = take(new RegExp(`\\b(?:on\\s+|this\\s+|next\\s+)?${DAY_RE}\\b`));
    if (wd) weekday = DAYS.indexOf(wd[1].slice(0, 3));
  }
  if (!date && weekday !== null) {
    let ahead = (weekday - today.getDay() + 7) % 7;
    const laterToday = hour !== null && (hour > now.getHours() || (hour === now.getHours() && minute > now.getMinutes()));
    if (ahead === 0 && !laterToday) ahead = 7;
    date = addDays(today, ahead);
  }
  if (relDays !== null) date = addDays(today, relDays);

  // ── title: whatever is left
  let title = text;
  for (const m of [...used].sort((a, b) => b.start - a.start)) title = title.slice(0, m.start) + " " + title.slice(m.end);
  title = title
    .replace(/^\s*(remind\s+me\s+(to|about|of)?|reminder:?|don'?t\s+forget\s+(to)?)\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(/^(\s*(to|on|at|in|by|for|and|,|-)\b\s*)+/i, "")
    .replace(/(\s*\b(on|at|in|by|for|and|the|of)\s*|[\s,.\-:]+)+$/i, "")
    .trim();
  if (title) title = title[0].toUpperCase() + title.slice(1);

  const hasWhen = relMs !== null || hour !== null || date !== null || repeat !== "none";
  if (!hasWhen) return { ok: false, error: "When? Add “at 6pm”, “in 20 min” or “on 20 Nov”." };
  if (!title) return { ok: false, error: "What should Ash remind you about?" };

  // ── reminder or countdown
  if (relMs !== null) {
    const due = new Date(now.getTime() + relMs);
    return { ok: true, kind: "reminder", title, due: due.getTime(), repeat, summary: `${fmtDay(due, now)} ${fmtTime(due)}` };
  }
  if (hour !== null) {
    let due = new Date((date ?? today).getFullYear(), (date ?? today).getMonth(), (date ?? today).getDate(), hour, minute);
    if (!date && due <= now) due = new Date(due.getTime() + 86_400_000);
    if (repeat === "none" && due <= now) return { ok: false, error: "That time has already passed." };
    const rep = repeat === "none" ? "" : ` · ${repeat}`;
    return { ok: true, kind: "reminder", title, due: due.getTime(), repeat, summary: `${fmtDay(due, now)} ${fmtTime(due)}${rep}` };
  }
  if (date) {
    const rep = repeat === "yearly" ? " · every year" : "";
    const label = date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined });
    return {
      ok: true,
      kind: "countdown",
      title,
      due: date.getTime(),
      repeat: repeat === "yearly" ? "yearly" : "none",
      summary: `${label} · ${daysUntil(date.getTime(), now).toLowerCase()}${rep}`,
    };
  }
  return { ok: false, error: "When? Add “at 6pm”, “in 20 min” or “on 20 Nov”." };
}
