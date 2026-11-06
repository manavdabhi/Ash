//! Clipboard history: newest first, de-duplicated by content hash, pins kept.

use rusqlite::{params, OptionalExtension, Row};

use super::{Db, Result};
use crate::types::{ClipItem, ClipKind};

/// A new entry captured from the clipboard.
#[derive(Debug, Clone)]
pub struct NewClip {
    pub kind: ClipKind,
    /// Full text, URL, colour, or JSON array of file paths.
    pub text: Option<String>,
    pub preview: String,
    pub color: Option<String>,
    pub image_path: Option<String>,
    pub thumb: Option<String>,
    pub source_app: Option<String>,
    pub hash: String,
    pub length: u32,
    pub created_ms: i64,
}

/// Full row, used to copy an entry back.
#[derive(Debug, Clone)]
pub struct ClipRow {
    pub id: i64,
    pub kind: ClipKind,
    pub text: Option<String>,
    pub image_path: Option<String>,
}

fn to_item(r: &Row) -> rusqlite::Result<ClipItem> {
    Ok(ClipItem {
        id: r.get(0)?,
        kind: ClipKind::parse(&r.get::<_, String>(1)?),
        preview: r.get(2)?,
        color: r.get(3)?,
        thumb: r.get(4)?,
        source_app: r.get(5)?,
        created_at: r.get(6)?,
        pinned: r.get::<_, i64>(7)? != 0,
        length: r.get::<_, i64>(8)? as u32,
    })
}

const ITEM_COLS: &str = "id, kind, preview, color, thumb, source_app, created_ms, pinned, length";

impl Db {
    /// Insert an entry, or move an identical one to the top. Returns the id and
    /// whether it was new.
    pub fn clip_upsert(&self, c: &NewClip) -> Result<(i64, bool)> {
        if let Some(id) = self
            .conn
            .query_row("SELECT id FROM clipboard WHERE hash = ?1", [&c.hash], |r| r.get::<_, i64>(0))
            .optional()?
        {
            self.conn.execute(
                "UPDATE clipboard SET created_ms = ?2, source_app = COALESCE(?3, source_app) WHERE id = ?1",
                params![id, c.created_ms, c.source_app],
            )?;
            return Ok((id, false));
        }
        self.conn.execute(
            "INSERT INTO clipboard (kind, text, preview, color, image_path, thumb, source_app, hash, length, created_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                c.kind.as_str(),
                c.text,
                c.preview,
                c.color,
                c.image_path,
                c.thumb,
                c.source_app,
                c.hash,
                c.length,
                c.created_ms
            ],
        )?;
        Ok((self.conn.last_insert_rowid(), true))
    }

    /// Pinned first, then newest first.
    pub fn clip_list(&self, limit: usize) -> Result<Vec<ClipItem>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ITEM_COLS} FROM clipboard ORDER BY pinned DESC, created_ms DESC LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit as i64], to_item)?;
        rows.collect()
    }

    pub fn clip_get(&self, id: i64) -> Result<Option<ClipRow>> {
        self.conn
            .query_row("SELECT id, kind, text, image_path FROM clipboard WHERE id = ?1", [id], |r| {
                Ok(ClipRow {
                    id: r.get(0)?,
                    kind: ClipKind::parse(&r.get::<_, String>(1)?),
                    text: r.get(2)?,
                    image_path: r.get(3)?,
                })
            })
            .optional()
    }

    /// Move an entry to the top (it was copied again).
    pub fn clip_touch(&self, id: i64, ts: i64) -> Result<()> {
        self.conn.execute("UPDATE clipboard SET created_ms = ?2 WHERE id = ?1", params![id, ts])?;
        Ok(())
    }

    pub fn clip_set_pinned(&self, id: i64, pinned: bool) -> Result<()> {
        self.conn.execute("UPDATE clipboard SET pinned = ?2 WHERE id = ?1", params![id, pinned as i64])?;
        Ok(())
    }

    /// Delete one entry; returns its image file (if any) for removal.
    pub fn clip_delete(&self, id: i64) -> Result<Option<String>> {
        let path: Option<String> = self
            .conn
            .query_row("SELECT image_path FROM clipboard WHERE id = ?1", [id], |r| r.get(0))
            .optional()?
            .flatten();
        self.conn.execute("DELETE FROM clipboard WHERE id = ?1", [id])?;
        Ok(path)
    }

    /// Keep the newest `keep` unpinned entries; returns image files to remove.
    pub fn clip_prune(&self, keep: usize) -> Result<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, image_path FROM clipboard WHERE pinned = 0
             ORDER BY created_ms DESC LIMIT -1 OFFSET ?1",
        )?;
        let old: Vec<(i64, Option<String>)> =
            stmt.query_map([keep as i64], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_>>()?;
        for (id, _) in &old {
            self.conn.execute("DELETE FROM clipboard WHERE id = ?1", [id])?;
        }
        Ok(old.into_iter().filter_map(|(_, p)| p).collect())
    }

    /// Remove every unpinned entry (used for "forget history on restart").
    pub fn clip_clear_unpinned(&self) -> Result<Vec<String>> {
        self.clip_prune(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn clip(text: &str, t: i64) -> NewClip {
        NewClip {
            kind: ClipKind::Text,
            text: Some(text.into()),
            preview: text.into(),
            color: None,
            image_path: None,
            thumb: None,
            source_app: None,
            hash: crate::clipboard::content_hash("text", text.as_bytes()),
            length: text.len() as u32,
            created_ms: t,
        }
    }

    #[test]
    fn dedupe_moves_to_top() {
        let db = Db::open_in_memory().unwrap();
        let (a, new_a) = db.clip_upsert(&clip("a", 1)).unwrap();
        db.clip_upsert(&clip("b", 2)).unwrap();
        let (a2, new_a2) = db.clip_upsert(&clip("a", 3)).unwrap();
        assert!(new_a && !new_a2);
        assert_eq!(a, a2);
        let list = db.clip_list(10).unwrap();
        assert_eq!(list.iter().map(|c| c.preview.as_str()).collect::<Vec<_>>(), vec!["a", "b"]);
    }

    #[test]
    fn prune_keeps_pins() {
        let db = Db::open_in_memory().unwrap();
        for i in 0..10 {
            db.clip_upsert(&clip(&format!("t{i}"), i)).unwrap();
        }
        let first = db.clip_list(100).unwrap().last().unwrap().id; // oldest
        db.clip_set_pinned(first, true).unwrap();
        db.clip_prune(3).unwrap();
        let list = db.clip_list(100).unwrap();
        assert_eq!(list.len(), 4);
        assert!(list[0].pinned);
        assert_eq!(list[1].preview, "t9");
    }
}
