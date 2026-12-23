// Calendar maths: which reminders and countdowns fall on a day (with their
// repeats), and the weeks of a month.

import type { Reminder } from "@/bindings/Reminder";

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime();

export function on(r: Reminder, day: Date): boolean {
  const due = new Date(r.dueAt);
  if (sameDay(due, day)) return true;
  if (startOfDay(day) < startOfDay(due)) return false;
  switch (r.repeat) {
    case "daily":
      return true;
    case "weekly":
      return due.getDay() === day.getDay();
    case "yearly":
      return due.getDate() === day.getDate() && due.getMonth() === day.getMonth();
    default:
      return false;
  }
}

/** Six Monday-first weeks covering the month of `d`. */
export function monthGrid(d: Date): Date[] {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}
