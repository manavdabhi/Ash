import { describe, expect, it } from "vitest";
import { daysUntil, parseReminder } from "./parse";

// Saturday 7 Nov 2026, 10:00 local.
const NOW = new Date(2026, 10, 7, 10, 0);
const at = (m: number, d: number, h = 0, min = 0, y = 2026) => new Date(y, m, d, h, min).getTime();

function ok(text: string) {
  const r = parseReminder(text, NOW);
  if (!r.ok) throw new Error(`${text}: ${r.error}`);
  return r;
}

describe("reminder phrases", () => {
  it("time today", () => {
    const r = ok("call Ammi at 6pm");
    expect(r).toMatchObject({ kind: "reminder", title: "Call Ammi", due: at(10, 7, 18), repeat: "none" });
  });

  it("relative minutes and hours", () => {
    expect(ok("drink water in 20 min").due).toBe(NOW.getTime() + 20 * 60_000);
    expect(ok("stand up in an hour").due).toBe(NOW.getTime() + 3_600_000);
    expect(ok("check oven in half an hour").title).toBe("Check oven");
  });

  it("a bare 'at 6' means the evening; 24h times stay as written", () => {
    expect(ok("gym at 6").due).toBe(at(10, 7, 18));
    expect(ok("standup 09:30 tomorrow").due).toBe(at(10, 8, 9, 30));
    expect(ok("meeting at 14:15").due).toBe(at(10, 7, 14, 15));
  });

  it("a time already passed today moves to tomorrow", () => {
    expect(ok("breakfast at 8am").due).toBe(at(10, 8, 8));
  });

  it("weekdays and repeats", () => {
    const fri = ok("jummah prep friday 12:30pm");
    expect(fri.due).toBe(at(10, 13, 12, 30));
    expect(fri.title).toBe("Jummah prep");
    const daily = ok("remind me to stretch every day at 11am");
    expect(daily).toMatchObject({ title: "Stretch", repeat: "daily", due: at(10, 7, 11) });
  });

  it("dates without a time are countdowns", () => {
    expect(ok("exam on 20 Nov")).toMatchObject({ kind: "countdown", title: "Exam", due: at(10, 20) });
    expect(ok("trip Dec 3rd")).toMatchObject({ kind: "countdown", due: at(11, 3) });
    expect(ok("results 15/12")).toMatchObject({ kind: "countdown", due: at(11, 15) });
    expect(ok("launch 2027-01-05")).toMatchObject({ kind: "countdown", due: at(0, 5, 0, 0, 2027) });
  });

  it("past dates roll to next year; yearly countdowns repeat", () => {
    const b = ok("Ali's birthday 3 March yearly");
    expect(b).toMatchObject({ kind: "countdown", title: "Ali's birthday", due: at(2, 3, 0, 0, 2027), repeat: "yearly" });
  });

  it("explains what's missing", () => {
    expect(parseReminder("call the bank", NOW)).toMatchObject({ ok: false });
    expect(parseReminder("at 6pm", NOW)).toMatchObject({ ok: false, error: "What should Ash remind you about?" });
    expect(parseReminder("thing on 31 Feb", NOW)).toMatchObject({ ok: false });
  });

  it("counts days", () => {
    expect(daysUntil(at(10, 7), NOW)).toBe("Today");
    expect(daysUntil(at(10, 8), NOW)).toBe("Tomorrow");
    expect(daysUntil(at(10, 20), NOW)).toBe("in 13 days");
  });
});
