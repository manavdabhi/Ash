//! App sessions and screen-time statistics.

use rusqlite::{params, OptionalExtension};

use super::{Db, Result};
use crate::activity::{Foreground, SessionSink};
use crate::types::{AppRef, AppUsage, DayTotal};

/// An app row: (app, executable path, cached icon path).
pub type AppRow = (AppRef, Option<String>, Option<String>);

impl Db {
    pub fn upsert_app(&self, exe: &str, path: &str, name: &str) -> Result<i64> {
        self.conn.query_row(
            "INSERT INTO apps (exe_key, exe, path, name) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(exe_key) DO UPDATE SET path = excluded.path, name = excluded.name
             RETURNING id",
            params![exe.to_lowercase(), exe, path, name],
            |r| r.get(0),
        )
    }

    pub fn app(&self, id: i64) -> Result<Option<AppRow>> {
        self.conn
            .query_row("SELECT id, name, exe, path, icon_path FROM apps WHERE id = ?1", [id], |r| {
                Ok((AppRef { id: r.get(0)?, name: r.get(1)?, exe: r.get(2)? }, r.get(3)?, r.get(4)?))
            })
            .optional()
    }

    pub fn set_app_icon(&self, id: i64, icon_path: &str) -> Result<()> {
        self.conn.execute("UPDATE apps SET icon_path = ?2 WHERE id = ?1", params![id, icon_path])?;
        Ok(())
    }

    pub fn insert_session(&self, app_id: i64, title: Option<&str>, start_ms: i64) -> Result<i64> {
        self.conn.execute(
            "INSERT INTO app_sessions (app_id, title, start_ms, end_ms) VALUES (?1, ?2, ?3, ?3)",
            params![app_id, title, start_ms],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn set_session_end(&self, id: i64, end_ms: i64, title: Option<&str>) -> Result<()> {
        self.conn.execute(
            "UPDATE app_sessions SET end_ms = MAX(start_ms, ?2), title = COALESCE(?3, title) WHERE id = ?1",
            params![id, end_ms, title],
        )?;
        Ok(())
    }

    /// Seconds of tracked time overlapping `[start, end)`.
    pub fn total_secs(&self, start: i64, end: i64) -> Result<u32> {
        let ms: i64 = self.conn.query_row(
            "SELECT COALESCE(SUM(MIN(end_ms, ?2) - MAX(start_ms, ?1)), 0)
             FROM app_sessions WHERE start_ms < ?2 AND end_ms > ?1",
            params![start, end],
            |r| r.get(0),
        )?;
        Ok((ms.max(0) / 1000) as u32)
    }

    pub fn top_apps(&self, start: i64, end: i64, limit: usize) -> Result<Vec<AppUsage>> {
        let mut stmt = self.conn.prepare(
            "SELECT a.id, a.name, a.exe, SUM(MIN(s.end_ms, ?2) - MAX(s.start_ms, ?1)) AS ms
             FROM app_sessions s JOIN apps a ON a.id = s.app_id
             WHERE s.start_ms < ?2 AND s.end_ms > ?1
             GROUP BY a.id HAVING ms >= 1000 ORDER BY ms DESC LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![start, end, limit as i64], |r| {
            Ok(AppUsage {
                app: AppRef { id: r.get(0)?, name: r.get(1)?, exe: r.get(2)? },
                secs: (r.get::<_, i64>(3)? / 1000) as u32,
            })
        })?;
        rows.collect()
    }

    /// Daily totals for consecutive days; `days` are (date key, start, end).
    pub fn day_totals(&self, days: &[(String, i64, i64)]) -> Result<Vec<DayTotal>> {
        days.iter()
            .map(|(date, s, e)| Ok(DayTotal { date: date.clone(), secs: self.total_secs(*s, *e)? }))
            .collect()
    }
}

/// Adapter so the tracker can write through the database. Errors are logged:
/// losing one session update must never take the app down.
pub struct DbSink<'a>(pub &'a Db);

impl SessionSink for DbSink<'_> {
    fn app_id(&mut self, fg: &Foreground) -> i64 {
        self.0.upsert_app(&fg.exe, &fg.path, &fg.name).unwrap_or_else(|e| {
            log::warn!("upsert_app failed: {e}");
            0
        })
    }

    fn start_session(&mut self, app_id: i64, title: Option<&str>, start_ms: i64) -> i64 {
        if app_id == 0 {
            return 0;
        }
        self.0.insert_session(app_id, title, start_ms).unwrap_or_else(|e| {
            log::warn!("insert_session failed: {e}");
            0
        })
    }

    fn update_session(&mut self, session_id: i64, end_ms: i64, title: Option<&str>) {
        if session_id == 0 {
            return;
        }
        if let Err(e) = self.0.set_session_end(session_id, end_ms, title) {
            log::warn!("set_session_end failed: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn totals_clip_to_the_day() {
        let db = Db::open_in_memory().unwrap();
        let code = db.upsert_app("Code.exe", "C:\\Code.exe", "VS Code").unwrap();
        let chrome = db.upsert_app("chrome.exe", "C:\\chrome.exe", "Chrome").unwrap();
        assert_eq!(db.upsert_app("code.EXE", "C:\\x", "VS Code").unwrap(), code);
        // Session spanning "midnight" at t=1000s.
        let s = db.insert_session(code, None, 900_000).unwrap();
        db.set_session_end(s, 1_100_000, Some("main.rs")).unwrap();
        let s2 = db.insert_session(chrome, None, 1_100_000).unwrap();
        db.set_session_end(s2, 1_400_000, None).unwrap();

        assert_eq!(db.total_secs(1_000_000, 2_000_000).unwrap(), 100 + 300);
        assert_eq!(db.total_secs(0, 1_000_000).unwrap(), 100);
        let top = db.top_apps(1_000_000, 2_000_000, 5).unwrap();
        assert_eq!(top[0].app.exe, "chrome.exe");
        assert_eq!(top[0].secs, 300);
        assert_eq!(top[1].secs, 100);
    }

    #[test]
    fn end_never_before_start() {
        let db = Db::open_in_memory().unwrap();
        let a = db.upsert_app("a.exe", "", "A").unwrap();
        let s = db.insert_session(a, None, 5000).unwrap();
        db.set_session_end(s, 1000, None).unwrap();
        assert_eq!(db.total_secs(0, 10_000).unwrap(), 0);
    }
}
