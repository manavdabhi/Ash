//! Reminders ("call Ammi at 6 PM") and countdowns ("Exam on 20 Nov").
//!
//! A reminder fires once at its time (or, if the PC was off then, as "missed"
//! the next time Ash runs), then repeats or is marked done. A countdown is a
//! date: it shows "in 12 days", announces itself on the morning of the day,
//! stays as "Today" until the day ends, then disappears (or comes back next
//! year for yearly ones, like birthdays).
//!
//! Everything here is pure; the app crate's scheduler applies the actions.

use chrono::{Datelike, Duration, Local, NaiveDate, TimeZone};

use crate::types::{Reminder, ReminderKind, Repeat};

/// A reminder fired more than this late counts as "missed".
pub const MISSED_AFTER_MS: i64 = 120_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Action {
    /// Show the reminder's banner.
    Fire { id: i64, missed: bool },
    /// Countdown day: "Today: Exam".
    Announce { id: i64 },
    /// Mark this occurrence handled.
    MarkDone { id: i64 },
    /// Move a repeating item to its next occurrence (clears "done").
    Reschedule { id: i64, due: i64 },
}

fn local(ms: i64) -> Option<chrono::DateTime<Local>> {
    Local.timestamp_millis_opt(ms).single()
}

fn at_local(date: NaiveDate, hour: u32, minute: u32) -> Option<i64> {
    let naive = date.and_hms_opt(hour, minute, 0)?;
    Local.from_local_datetime(&naive).earliest().map(|t| t.timestamp_millis())
}

/// Same wall-clock time, one repeat step later.
fn step(ms: i64, repeat: Repeat) -> Option<i64> {
    let t = local(ms)?;
    let date = t.date_naive();
    let next = match repeat {
        Repeat::None => return None,
        Repeat::Daily => date + Duration::days(1),
        Repeat::Weekly => date + Duration::days(7),
        Repeat::Yearly => {
            let y = date.year() + 1;
            NaiveDate::from_ymd_opt(y, date.month(), date.day())
                .or_else(|| NaiveDate::from_ymd_opt(y, date.month(), 28))?
        }
    };
    use chrono::Timelike;
    at_local(next, t.hour(), t.minute())
}

/// The next occurrence strictly after `after`.
pub fn next_after(due: i64, repeat: Repeat, after: i64) -> Option<i64> {
    let mut d = step(due, repeat)?;
    let mut guard = 0;
    while d <= after && guard < 4000 {
        d = step(d, repeat)?;
        guard += 1;
    }
    Some(d)
}

/// When a countdown announces itself: `hour`:00 on its date.
pub fn countdown_alert_at(due: i64, hour: u32) -> i64 {
    local(due)
        .and_then(|t| at_local(t.date_naive(), hour.min(23), 0))
        .unwrap_or(due)
}

/// End of the countdown's day (next local midnight).
pub fn day_end(due: i64) -> i64 {
    local(due)
        .and_then(|t| t.date_naive().succ_opt())
        .and_then(|d| at_local(d, 0, 0))
        .unwrap_or(due + 86_400_000)
}

/// What the scheduler should do right now.
pub fn due_actions(items: &[Reminder], now: i64, countdown_hour: u32) -> Vec<Action> {
    let mut out = vec![];
    for r in items {
        match r.kind {
            ReminderKind::Reminder => {
                if r.done || r.due_at > now {
                    continue;
                }
                out.push(Action::Fire { id: r.id, missed: now - r.due_at > MISSED_AFTER_MS });
                match next_after(r.due_at, r.repeat, now) {
                    Some(due) => out.push(Action::Reschedule { id: r.id, due }),
                    None => out.push(Action::MarkDone { id: r.id }),
                }
            }
            ReminderKind::Countdown => {
                let end = day_end(r.due_at);
                if now >= end {
                    if let Some(due) = next_after(r.due_at, r.repeat, now) {
                        out.push(Action::Reschedule { id: r.id, due });
                    }
                    continue;
                }
                if !r.done && now >= countdown_alert_at(r.due_at, countdown_hour) {
                    out.push(Action::Announce { id: r.id });
                    out.push(Action::MarkDone { id: r.id });
                }
            }
        }
    }
    out
}

/// Items worth showing: pending reminders and countdowns whose day hasn't ended.
pub fn visible(items: &[Reminder], now: i64) -> Vec<Reminder> {
    let mut v: Vec<Reminder> = items
        .iter()
        .filter(|r| match r.kind {
            ReminderKind::Reminder => !r.done,
            ReminderKind::Countdown => now < day_end(r.due_at),
        })
        .cloned()
        .collect();
    v.sort_by_key(|r| r.due_at);
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    const H: i64 = 3_600_000;

    fn ms(y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
        at_local(NaiveDate::from_ymd_opt(y, m, d).unwrap(), h, min).unwrap()
    }

    fn item(id: i64, kind: ReminderKind, due: i64, repeat: Repeat, done: bool) -> Reminder {
        Reminder { id, kind, title: format!("#{id}"), due_at: due, repeat, done }
    }

    #[test]
    fn reminder_fires_then_done() {
        let due = ms(2026, 11, 7, 18, 0);
        let r = [item(1, ReminderKind::Reminder, due, Repeat::None, false)];
        assert!(due_actions(&r, due - 1000, 9).is_empty());
        assert_eq!(
            due_actions(&r, due + 5_000, 9),
            vec![Action::Fire { id: 1, missed: false }, Action::MarkDone { id: 1 }]
        );
    }

    #[test]
    fn missed_while_off() {
        let due = ms(2026, 11, 7, 18, 0);
        let r = [item(1, ReminderKind::Reminder, due, Repeat::None, false)];
        assert_eq!(due_actions(&r, due + 3 * H, 9)[0], Action::Fire { id: 1, missed: true });
    }

    #[test]
    fn daily_reschedules_into_the_future() {
        let due = ms(2026, 11, 7, 9, 30);
        let r = [item(1, ReminderKind::Reminder, due, Repeat::Daily, false)];
        // Ash was off for three days.
        let now = ms(2026, 11, 10, 12, 0);
        let acts = due_actions(&r, now, 9);
        assert_eq!(acts[1], Action::Reschedule { id: 1, due: ms(2026, 11, 11, 9, 30) });
    }

    #[test]
    fn countdown_announces_on_the_morning_then_hides() {
        let due = ms(2026, 11, 20, 0, 0);
        let r = [item(1, ReminderKind::Countdown, due, Repeat::None, false)];
        assert!(due_actions(&r, ms(2026, 11, 20, 8, 59), 9).is_empty());
        assert_eq!(
            due_actions(&r, ms(2026, 11, 20, 9, 0), 9),
            vec![Action::Announce { id: 1 }, Action::MarkDone { id: 1 }]
        );
        let announced = [item(1, ReminderKind::Countdown, due, Repeat::None, true)];
        assert_eq!(visible(&announced, ms(2026, 11, 20, 23, 0)).len(), 1, "still 'Today'");
        assert!(visible(&announced, ms(2026, 11, 21, 0, 1)).is_empty());
    }

    #[test]
    fn yearly_countdown_comes_back() {
        let due = ms(2026, 3, 3, 0, 0);
        let r = [item(1, ReminderKind::Countdown, due, Repeat::Yearly, true)];
        assert_eq!(
            due_actions(&r, ms(2026, 3, 4, 10, 0), 9),
            vec![Action::Reschedule { id: 1, due: ms(2027, 3, 3, 0, 0) }]
        );
    }

    #[test]
    fn leap_day_birthday_falls_back_to_the_28th() {
        let due = ms(2028, 2, 29, 0, 0);
        assert_eq!(next_after(due, Repeat::Yearly, due), Some(ms(2029, 2, 28, 0, 0)));
    }
}
