//! Local storage in SQLite (`%APPDATA%\Ash\ash.db`).
//!
//! One connection, WAL journal, versioned migrations via `PRAGMA user_version`.
//! Each feature has its own file with plain functions on [`Db`].

mod activity;
mod clipboard;
mod notes;
mod reminders;
mod shelf;

pub use activity::DbSink;
pub use clipboard::{ClipRow, NewClip};
pub use shelf::NewShelfItem;

use std::path::Path;

use rusqlite::Connection;

pub type Result<T> = rusqlite::Result<T>;

pub struct Db {
    pub(crate) conn: Connection,
}

/// Schema migrations. Append new steps; never edit old ones.
const MIGRATIONS: &[&str] = &[
    // v1
    r#"
    CREATE TABLE apps (
        id        INTEGER PRIMARY KEY,
        exe_key   TEXT NOT NULL UNIQUE,      -- lowercase exe file name
        exe       TEXT NOT NULL,
        path      TEXT,
        name      TEXT NOT NULL,
        icon_path TEXT
    );
    CREATE TABLE app_sessions (
        id       INTEGER PRIMARY KEY,
        app_id   INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
        title    TEXT,
        start_ms INTEGER NOT NULL,
        end_ms   INTEGER NOT NULL
    );
    CREATE INDEX idx_sessions_start ON app_sessions(start_ms);
    CREATE INDEX idx_sessions_end ON app_sessions(end_ms);

    CREATE TABLE clipboard (
        id         INTEGER PRIMARY KEY,
        kind       TEXT NOT NULL,            -- text | link | color | image | files
        text       TEXT,                     -- full text / URL / colour / JSON list of paths
        preview    TEXT NOT NULL,
        color      TEXT,
        image_path TEXT,                     -- full-size PNG copy for images
        thumb      TEXT,                     -- small data URL
        source_app TEXT,
        hash       TEXT NOT NULL UNIQUE,
        length     INTEGER NOT NULL DEFAULT 0,
        created_ms INTEGER NOT NULL,
        pinned     INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX idx_clip_created ON clipboard(created_ms);

    CREATE TABLE shelf (
        id         INTEGER PRIMARY KEY,
        kind       TEXT NOT NULL,            -- file | folder | text | link | image
        name       TEXT NOT NULL,
        path       TEXT,
        text       TEXT,
        thumb      TEXT,
        size       INTEGER,
        owned      INTEGER NOT NULL DEFAULT 0, -- 1 when `path` is Ash's own copy
        created_ms INTEGER NOT NULL
    );

    CREATE TABLE prayer_log (
        date      TEXT NOT NULL,              -- YYYY-MM-DD (local date of the place)
        prayer    TEXT NOT NULL,              -- fajr | dhuhr | asr | maghrib | isha
        prayed_ms INTEGER NOT NULL,
        PRIMARY KEY (date, prayer)
    );
    "#,
    // v2: reminders/countdowns and focus sessions
    r#"
    CREATE TABLE reminders (
        id         INTEGER PRIMARY KEY,
        kind       TEXT NOT NULL,            -- reminder | countdown
        title      TEXT NOT NULL,
        due_ms     INTEGER NOT NULL,
        repeat     TEXT NOT NULL DEFAULT 'none',
        done       INTEGER NOT NULL DEFAULT 0,
        created_ms INTEGER NOT NULL
    );
    CREATE INDEX idx_reminders_due ON reminders(due_ms);

    CREATE TABLE focus_sessions (
        id         INTEGER PRIMARY KEY,
        label      TEXT NOT NULL,
        start_ms   INTEGER NOT NULL,
        end_ms     INTEGER NOT NULL,
        planned_ms INTEGER NOT NULL,
        completed  INTEGER NOT NULL
    );
    CREATE INDEX idx_focus_start ON focus_sessions(start_ms);
    "#,
    // v3: notes
    r#"
    CREATE TABLE notes (
        id         INTEGER PRIMARY KEY,
        text       TEXT NOT NULL,
        updated_ms INTEGER NOT NULL
    );
    "#,
];

impl Db {
    pub fn open(path: &Path) -> Result<Db> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> Result<Db> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Db> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "temp_store", "MEMORY")?;
        let db = Db { conn };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<()> {
        let version: i64 = self.conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(version.max(0) as usize) {
            let tx = self.conn.unchecked_transaction()?;
            tx.execute_batch(sql)?;
            tx.pragma_update(None, "user_version", (i + 1) as i64)?;
            tx.commit()?;
            log::info!("database migrated to v{}", i + 1);
        }
        Ok(())
    }

    /// Everything Ash stores, as JSON (Settings → Data → Export).
    pub fn export_json(&self) -> Result<serde_json::Value> {
        let mut out = serde_json::Map::new();
        for (table, cols) in [
            ("apps", "id, exe, path, name"),
            ("app_sessions", "id, app_id, title, start_ms, end_ms"),
            ("clipboard", "id, kind, text, color, image_path, source_app, created_ms, pinned"),
            ("shelf", "id, kind, name, path, text, size, created_ms"),
            ("reminders", "id, kind, title, due_ms, repeat, done, created_ms"),
            ("notes", "id, text, updated_ms"),
            ("focus_sessions", "id, label, start_ms, end_ms, planned_ms, completed"),
        ] {
            let mut stmt = self.conn.prepare(&format!("SELECT {cols} FROM {table}"))?;
            let names: Vec<String> = stmt.column_names().map(|s| s.to_string()).collect();
            let rows = stmt.query_map([], |row| {
                let mut obj = serde_json::Map::new();
                for (i, n) in names.iter().enumerate() {
                    let v: rusqlite::types::Value = row.get(i)?;
                    obj.insert(
                        n.clone(),
                        match v {
                            rusqlite::types::Value::Null => serde_json::Value::Null,
                            rusqlite::types::Value::Integer(x) => x.into(),
                            rusqlite::types::Value::Real(x) => x.into(),
                            rusqlite::types::Value::Text(s) => s.into(),
                            rusqlite::types::Value::Blob(_) => serde_json::Value::Null,
                        },
                    );
                }
                Ok(serde_json::Value::Object(obj))
            })?;
            out.insert(table.to_string(), serde_json::Value::Array(rows.collect::<Result<_>>()?));
        }
        Ok(serde_json::Value::Object(out))
    }

    /// Delete one category of data. Returns files Ash owns that should be removed.
    pub fn clear(&self, what: ClearScope) -> Result<Vec<String>> {
        let mut files = vec![];
        let collect = |sql: &str, files: &mut Vec<String>| -> Result<()> {
            let mut stmt = self.conn.prepare(sql)?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            for p in rows {
                files.push(p?);
            }
            Ok(())
        };
        match what {
            ClearScope::Activity => {
                self.conn.execute_batch("DELETE FROM app_sessions; DELETE FROM apps;")?;
            }
            ClearScope::Clipboard => {
                collect("SELECT image_path FROM clipboard WHERE image_path IS NOT NULL", &mut files)?;
                self.conn.execute("DELETE FROM clipboard", [])?;
            }
            ClearScope::Shelf => {
                collect("SELECT path FROM shelf WHERE owned = 1 AND path IS NOT NULL", &mut files)?;
                self.conn.execute("DELETE FROM shelf", [])?;
            }
            ClearScope::Notes => {
                self.conn.execute("DELETE FROM notes", [])?;
            }
            ClearScope::Reminders => {
                self.conn.execute_batch("DELETE FROM reminders; DELETE FROM focus_sessions;")?;
            }
            ClearScope::All => {
                for s in [
                    ClearScope::Activity,
                    ClearScope::Clipboard,
                    ClearScope::Shelf,
                    ClearScope::Notes,
                    ClearScope::Reminders,
                ] {
                    files.extend(self.clear(s)?);
                }
                // The table of the prayer feature that was removed; no code reads it.
                self.conn.execute_batch("DELETE FROM prayer_log; VACUUM;")?;
            }
        }
        Ok(files)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ClearScope {
    Activity,
    Clipboard,
    Shelf,
    Notes,
    Reminders,
    All,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_and_exports() {
        let db = Db::open_in_memory().unwrap();
        let v: i64 = db.conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(v as usize, MIGRATIONS.len());
        let json = db.export_json().unwrap();
        assert!(json["apps"].as_array().unwrap().is_empty());
    }

    #[test]
    fn reopen_is_idempotent() {
        let dir = std::env::temp_dir().join(format!("ash-db-test-{}", std::process::id()));
        let path = dir.join("ash.db");
        drop(Db::open(&path).unwrap());
        drop(Db::open(&path).unwrap());
        let _ = std::fs::remove_dir_all(dir);
    }
}
