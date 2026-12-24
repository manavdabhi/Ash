//! Reminders, countdowns and recorded focus sessions.

use rusqlite::params;

use super::{Db, Result};
use crate::focus::Session;
use crate::types::{NewReminder, Reminder, ReminderKind, Repeat};

impl Db {
    pub fn reminder_add(&self, r: &NewReminder, now: i64) -> Result<Reminder> {
        self.conn.execute(
            "INSERT INTO reminders (kind, title, due_ms, repeat, done, created_ms) VALUES (?1, ?2, ?3, ?4, 0, ?5)",
            params![r.kind.as_str(), r.title, r.due_at, r.repeat.as_str(), now],
        )?;
        Ok(Reminder {
            id: self.conn.last_insert_rowid(),
            kind: r.kind,
            title: r.title.clone(),
            due_at: r.due_at,
            repeat: r.repeat,
            done: false,
        })
    }

    pub fn reminders_all(&self) -> Result<Vec<Reminder>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, kind, title, due_ms, repeat, done FROM reminders ORDER BY due_ms")?;
        let rows = stmt.query_map([], |r| {
            Ok(Reminder {
                id: r.get(0)?,
                kind: ReminderKind::parse(&r.get::<_, String>(1)?),
                title: r.get(2)?,
                due_at: r.get(3)?,
                repeat: Repeat::parse(&r.get::<_, String>(4)?),
                done: r.get::<_, i64>(5)? != 0,
            })
        })?;
        rows.collect()
    }

    pub fn reminder_delete(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM reminders WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn reminder_set_done(&self, id: i64, done: bool) -> Result<()> {
        self.conn.execute("UPDATE reminders SET done = ?2 WHERE id = ?1", params![id, done as i64])?;
        Ok(())
    }

    /// Move to the next occurrence and clear "done".
    pub fn reminder_reschedule(&self, id: i64, due: i64) -> Result<()> {
        self.conn.execute("UPDATE reminders SET due_ms = ?2, done = 0 WHERE id = ?1", params![id, due])?;
        Ok(())
    }

    pub fn focus_record(&self, s: &Session) -> Result<()> {
        self.conn.execute(
            "INSERT INTO focus_sessions (label, start_ms, end_ms, planned_ms, completed) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![s.label, s.start_ms, s.end_ms, s.planned_ms, s.completed as i64],
        )?;
        Ok(())
    }

    /// (focused seconds, sessions) overlapping `[start, end)`.
    pub fn focus_between(&self, start: i64, end: i64) -> Result<(u32, u32)> {
        self.conn.query_row(
            "SELECT COALESCE(SUM(MIN(end_ms, ?2) - MAX(start_ms, ?1)), 0), COUNT(*)
             FROM focus_sessions WHERE start_ms < ?2 AND end_ms > ?1",
            params![start, end],
            |r| Ok(((r.get::<_, i64>(0)?.max(0) / 1000) as u32, r.get::<_, i64>(1)? as u32)),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reminders_crud() {
        let db = Db::open_in_memory().unwrap();
        let r = db
            .reminder_add(
                &NewReminder { kind: ReminderKind::Reminder, title: "Call Ammi".into(), due_at: 5000, repeat: Repeat::Daily },
                1,
            )
            .unwrap();
        db.reminder_set_done(r.id, true).unwrap();
        assert!(db.reminders_all().unwrap()[0].done);
        db.reminder_reschedule(r.id, 9000).unwrap();
        let all = db.reminders_all().unwrap();
        assert_eq!((all[0].due_at, all[0].done, all[0].repeat), (9000, false, Repeat::Daily));
        db.reminder_delete(r.id).unwrap();
        assert!(db.reminders_all().unwrap().is_empty());
    }

    #[test]
    fn focus_totals() {
        let db = Db::open_in_memory().unwrap();
        db.focus_record(&Session { start_ms: 0, end_ms: 1_500_000, planned_ms: 1_500_000, completed: true, label: "Focus".into() })
            .unwrap();
        db.focus_record(&Session { start_ms: 2_000_000, end_ms: 2_600_000, planned_ms: 1_500_000, completed: false, label: "Focus".into() })
            .unwrap();
        assert_eq!(db.focus_between(0, 10_000_000).unwrap(), (2100, 2));
    }
}
