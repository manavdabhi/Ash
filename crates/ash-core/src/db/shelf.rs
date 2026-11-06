//! Shelf items: files are kept as references; text, links and images as copies.

use rusqlite::{params, OptionalExtension};

use super::{Db, Result};
use crate::types::{ShelfItem, ShelfKind};

#[derive(Debug, Clone)]
pub struct NewShelfItem {
    pub kind: ShelfKind,
    pub name: String,
    pub path: Option<String>,
    pub text: Option<String>,
    pub thumb: Option<String>,
    pub size: Option<u64>,
    /// `path` is a copy inside Ash's folder (deleted with the item).
    pub owned: bool,
    pub created_ms: i64,
}

impl Db {
    pub fn shelf_add(&self, item: &NewShelfItem) -> Result<i64> {
        // Don't add the same file twice.
        if let Some(path) = item.path.as_ref().filter(|_| !item.owned) {
            if let Some(id) = self
                .conn
                .query_row("SELECT id FROM shelf WHERE path = ?1 AND owned = 0", [path], |r| r.get(0))
                .optional()?
            {
                self.conn.execute("UPDATE shelf SET created_ms = ?2 WHERE id = ?1", params![id, item.created_ms])?;
                return Ok(id);
            }
        }
        self.conn.execute(
            "INSERT INTO shelf (kind, name, path, text, thumb, size, owned, created_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                item.kind.as_str(),
                item.name,
                item.path,
                item.text,
                item.thumb,
                item.size.map(|s| s as i64),
                item.owned as i64,
                item.created_ms
            ],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    /// Newest first. `exists` is checked against the file system for references.
    pub fn shelf_list(&self) -> Result<Vec<ShelfItem>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, name, path, text, thumb, size, created_ms FROM shelf ORDER BY created_ms DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let path: Option<String> = r.get(3)?;
            let exists = path.as_ref().map(|p| std::path::Path::new(p).exists()).unwrap_or(true);
            Ok(ShelfItem {
                id: r.get(0)?,
                kind: ShelfKind::parse(&r.get::<_, String>(1)?),
                name: r.get(2)?,
                path,
                text: r.get(4)?,
                thumb: r.get(5)?,
                size: r.get::<_, Option<i64>>(6)?.map(|s| s as u64),
                exists,
                created_at: r.get(7)?,
            })
        })?;
        rows.collect()
    }

    /// Remove an item; returns its owned copy (if any) for deletion.
    pub fn shelf_remove(&self, id: i64) -> Result<Option<String>> {
        let owned: Option<String> = self
            .conn
            .query_row("SELECT path FROM shelf WHERE id = ?1 AND owned = 1", [id], |r| r.get(0))
            .optional()?
            .flatten();
        self.conn.execute("DELETE FROM shelf WHERE id = ?1", [id])?;
        Ok(owned)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn add_list_remove() {
        let db = Db::open_in_memory().unwrap();
        let file = NewShelfItem {
            kind: ShelfKind::File,
            name: "a.txt".into(),
            path: Some("/definitely/missing/a.txt".into()),
            text: None,
            thumb: None,
            size: Some(12),
            owned: false,
            created_ms: 1,
        };
        let id = db.shelf_add(&file).unwrap();
        assert_eq!(db.shelf_add(&NewShelfItem { created_ms: 5, ..file.clone() }).unwrap(), id);
        let list = db.shelf_list().unwrap();
        assert_eq!(list.len(), 1);
        assert!(!list[0].exists);
        assert_eq!(db.shelf_remove(id).unwrap(), None);
        assert!(db.shelf_list().unwrap().is_empty());
    }
}
