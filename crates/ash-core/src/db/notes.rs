//! Quick notes.

use rusqlite::params;

use super::{Db, Result};
use crate::types::Note;

impl Db {
    pub fn notes(&self) -> Result<Vec<Note>> {
        let mut stmt = self.conn.prepare("SELECT id, text, updated_ms FROM notes ORDER BY updated_ms DESC LIMIT 200")?;
        let rows = stmt.query_map([], |r| Ok(Note { id: r.get(0)?, text: r.get(1)?, updated_at: r.get(2)? }))?;
        rows.collect()
    }

    /// Save a note (`id` 0 creates one). Returns it.
    pub fn note_save(&self, id: i64, text: &str, now: i64) -> Result<Note> {
        let text: String = text.chars().take(20_000).collect();
        let id = if id > 0 && self.conn.execute("UPDATE notes SET text = ?2, updated_ms = ?3 WHERE id = ?1", params![id, text, now])? > 0 {
            id
        } else {
            self.conn.execute("INSERT INTO notes (text, updated_ms) VALUES (?1, ?2)", params![text, now])?;
            self.conn.last_insert_rowid()
        };
        Ok(Note { id, text, updated_at: now })
    }

    pub fn note_delete(&self, id: i64) -> Result<()> {
        self.conn.execute("DELETE FROM notes WHERE id = ?1", [id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_roundtrip() {
        let db = Db::open_in_memory().unwrap();
        let a = db.note_save(0, "milk", 1).unwrap();
        let b = db.note_save(0, "eggs", 2).unwrap();
        db.note_save(a.id, "milk and bread", 3).unwrap();
        let all = db.notes().unwrap();
        assert_eq!(all.iter().map(|n| n.text.as_str()).collect::<Vec<_>>(), ["milk and bread", "eggs"]);
        db.note_delete(b.id).unwrap();
        assert_eq!(db.notes().unwrap().len(), 1);
    }
}
