//! Reminders and countdowns.

use rusqlite::params;

use super::{Db, Result};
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
}
