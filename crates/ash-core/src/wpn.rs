//! Read-only access to Windows' notification store
//! (`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`).
//!
//! Windows' notification service writes every toast, tile and badge update
//! there; the notification centre is drawn from it. Ash opens it read-only,
//! never writes, and only reads rows that arrive after it started.
//!
//! The schema isn't documented, so it's checked on open and Ash degrades to
//! "unavailable" (with a reason shown in Settings) if it ever changes.

use std::path::Path;

use rusqlite::{params, Connection, OpenFlags};

use crate::notifications::filetime_to_unix_ms;

/// One toast row.
#[derive(Debug, Clone, PartialEq)]
pub struct RawToast {
    pub id: i64,
    /// Unix ms.
    pub arrived_at: i64,
    /// AppUserModelID of the app that posted it.
    pub aumid: String,
    pub payload: String,
}

/// Where Ash is in the store: the highest id and arrival time it has seen.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Cursor {
    pub id: i64,
    /// Raw FILETIME.
    pub arrival: i64,
}

pub struct WpnStore {
    conn: Connection,
}

const REQUIRED: &[(&str, &[&str])] = &[
    ("Notification", &["Id", "HandlerId", "Type", "Payload", "ArrivalTime"]),
    ("NotificationHandler", &["RecordId", "PrimaryId"]),
];

/// Payloads are UTF-8 XML; be lenient about a BOM or (just in case) UTF-16.
pub fn decode_payload(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(rest).into_owned();
    }
    let utf16 = bytes.len() >= 2 && (bytes.starts_with(&[0xFF, 0xFE]) || (bytes[0] == b'<' && bytes[1] == 0));
    if utf16 {
        let start = if bytes.starts_with(&[0xFF, 0xFE]) { 2 } else { 0 };
        let units: Vec<u16> = bytes[start..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(bytes).into_owned()
}

impl WpnStore {
    /// Open read-only and check the schema.
    pub fn open(path: &Path) -> Result<WpnStore, String> {
        if !path.exists() {
            return Err("Windows' notification store wasn't found".into());
        }
        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
            .map_err(|e| format!("couldn't open Windows' notification store ({e})"))?;
        Self::from_connection(conn)
    }

    pub fn from_connection(conn: Connection) -> Result<WpnStore, String> {
        let _ = conn.busy_timeout(std::time::Duration::from_millis(250));
        for (table, cols) in REQUIRED {
            let mut stmt = conn
                .prepare(&format!("PRAGMA table_info(\"{table}\")"))
                .map_err(|e| format!("couldn't read the notification store ({e})"))?;
            let have: Vec<String> = stmt
                .query_map([], |r| r.get::<_, String>(1))
                .map_err(|e| format!("couldn't read the notification store ({e})"))?
                .flatten()
                .collect();
            if have.is_empty() {
                return Err(format!("the notification store has no {table} table (a newer Windows?)"));
            }
            for c in *cols {
                if !have.iter().any(|h| h.eq_ignore_ascii_case(c)) {
                    return Err(format!("the notification store changed ({table}.{c} is missing)"));
                }
            }
        }
        Ok(WpnStore { conn })
    }

    /// A number that changes whenever Windows has written to the store. Asking
    /// is a look at shared memory: cheap enough for once a second. (Watching
    /// the files isn't enough: Windows keeps them open and may not report a
    /// write for minutes.)
    pub fn version(&self) -> Result<i64, String> {
        self.conn.query_row("PRAGMA data_version", [], |r| r.get(0)).map_err(|e| e.to_string())
    }

    /// The newest row right now (so only later toasts are shown).
    pub fn cursor(&self) -> Result<Cursor, String> {
        self.conn
            .query_row("SELECT IFNULL(MAX(Id), 0), IFNULL(MAX(ArrivalTime), 0) FROM Notification", [], |r| {
                Ok(Cursor { id: r.get(0)?, arrival: r.get(1)? })
            })
            .map_err(|e| e.to_string())
    }

    /// Toasts newer than `after` (by id, or by arrival time for rows that
    /// were updated in place), oldest first, at most `limit`. Returns the
    /// rows and the cursor to pass next time.
    pub fn since(&self, after: Cursor, limit: u32) -> Result<(Vec<RawToast>, Cursor), String> {
        // Fix the upper bound first, so a toast that lands mid-read is simply
        // picked up next time instead of being skipped.
        let top = self.cursor()?;
        if top.id <= after.id && top.arrival <= after.arrival {
            return Ok((Vec::new(), after));
        }
        let mut stmt = self
            .conn
            .prepare_cached(
                "SELECT n.Id, n.ArrivalTime, h.PrimaryId, n.Payload
                 FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId
                 WHERE (n.Id > ?1 OR n.ArrivalTime > ?2) AND n.Id <= ?3 AND n.ArrivalTime <= ?4
                   AND n.Type = 'toast'
                 ORDER BY n.ArrivalTime, n.Id LIMIT ?5",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![after.id, after.arrival, top.id, top.arrival, limit], |r| {
                let payload: Vec<u8> = match r.get_ref(3)? {
                    rusqlite::types::ValueRef::Blob(b) => b.to_vec(),
                    rusqlite::types::ValueRef::Text(t) => t.to_vec(),
                    _ => Vec::new(),
                };
                Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?, payload))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        let mut last = after;
        let mut read = 0usize;
        for row in rows.flatten() {
            read += 1;
            let (id, arrival, aumid, payload) = row;
            last.id = last.id.max(id);
            last.arrival = last.arrival.max(arrival);
            if payload.len() > 256 * 1024 {
                continue;
            }
            out.push(RawToast { id, arrived_at: filetime_to_unix_ms(arrival), aumid, payload: decode_payload(&payload) });
        }
        // Everything up to `top` was read unless the limit cut it short.
        // (Tiles and badges move the cursor forward too.)
        // The cursor only moves forward: clearing the notification centre can
        // lower MAX(Id) (and ids get reused), but arrival times keep rising.
        let next = if read < limit as usize {
            Cursor { id: top.id.max(after.id), arrival: top.arrival.max(after.arrival) }
        } else {
            last
        };
        Ok((out, next))
    }

    /// Apps that currently have toasts in the notification centre (for the
    /// settings list), most recent first.
    pub fn recent_apps(&self, limit: u32) -> Vec<String> {
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT h.PrimaryId FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId
             WHERE n.Type = 'toast' GROUP BY h.PrimaryId ORDER BY MAX(n.ArrivalTime) DESC LIMIT ?1",
        ) else {
            return Vec::new();
        };
        stmt.query_map([limit], |r| r.get::<_, String>(0)).map(|rows| rows.flatten().collect()).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE NotificationHandler (RecordId INTEGER PRIMARY KEY, PrimaryId TEXT, HandlerType TEXT);
             CREATE TABLE Notification (Id INTEGER PRIMARY KEY, HandlerId INTEGER, Type TEXT, Payload BLOB,
                ArrivalTime INTEGER, ExpiryTime INTEGER, Tag TEXT, \"Group\" TEXT);
             INSERT INTO NotificationHandler VALUES (1, '5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App', 'app'),
                                                    (2, 'Microsoft.WindowsStore_8wekyb3d8bbwe!App', 'app');
             INSERT INTO Notification (Id, HandlerId, Type, Payload, ArrivalTime) VALUES
                (1, 1, 'toast', CAST('<toast>old</toast>' AS BLOB), 133485408000000000),
                (2, 2, 'tile',  CAST('<tile/>' AS BLOB), 133485408100000000);",
        )
        .unwrap();
        c
    }

    #[test]
    fn notices_what_another_program_writes() {
        let dir = std::env::temp_dir().join(format!("ash-wpn-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("wpn.db");
        let windows = Connection::open(&path).unwrap();
        windows.pragma_update(None, "journal_mode", "WAL").unwrap();
        windows
            .execute_batch(
                "CREATE TABLE NotificationHandler (RecordId INTEGER PRIMARY KEY, PrimaryId TEXT);
                 CREATE TABLE Notification (Id INTEGER PRIMARY KEY, HandlerId INTEGER, Type TEXT, Payload BLOB, ArrivalTime INTEGER);
                 INSERT INTO NotificationHandler VALUES (1, 'WhatsApp');",
            )
            .unwrap();
        let store = WpnStore::open(&path).unwrap();
        let (cursor, before) = (store.cursor().unwrap(), store.version().unwrap());
        assert_eq!(store.version().unwrap(), before, "nothing new, no change");
        windows.execute("INSERT INTO Notification VALUES (1, 1, 'toast', '<toast/>', 5)", []).unwrap();
        assert_ne!(store.version().unwrap(), before);
        assert_eq!(store.since(cursor, 10).unwrap().0.len(), 1);
        drop((store, windows));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_only_new_toasts() {
        let conn = fake();
        let store = WpnStore::from_connection(conn).unwrap();
        let start = store.cursor().unwrap();
        assert_eq!(start.id, 2);
        let (rows, cur) = store.since(start, 50).unwrap();
        assert!(rows.is_empty());
        assert_eq!(cur, start);

        store
            .conn
            .execute_batch(
                "INSERT INTO Notification (Id, HandlerId, Type, Payload, ArrivalTime) VALUES
                    (3, 1, 'toast', CAST('<toast>hi</toast>' AS BLOB), 133485408200000000),
                    (4, 2, 'badge', CAST('<badge/>' AS BLOB), 133485408300000000);",
            )
            .unwrap();
        let (rows, cur) = store.since(start, 50).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, 3);
        assert_eq!(rows[0].aumid, "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App");
        assert_eq!(rows[0].payload, "<toast>hi</toast>");
        assert_eq!(rows[0].arrived_at, 1_704_067_220_000);
        assert_eq!(cur.id, 4, "the badge row moves the cursor too");

        // A toast updated in place (same id, later arrival) is read again.
        store.conn.execute("UPDATE Notification SET ArrivalTime = 133485408400000000 WHERE Id = 3", []).unwrap();
        let (rows, cur2) = store.since(cur, 50).unwrap();
        assert_eq!(rows.iter().map(|r| r.id).collect::<Vec<_>>(), vec![3]);
        let (rows, _) = store.since(cur2, 50).unwrap();
        assert!(rows.is_empty());
        assert_eq!(store.recent_apps(10), vec!["5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App".to_string()]);
    }

    #[test]
    fn clearing_the_centre_does_not_replay_old_toasts() {
        let store = WpnStore::from_connection(fake()).unwrap();
        store
            .conn
            .execute_batch(
                "INSERT INTO Notification (Id, HandlerId, Type, Payload, ArrivalTime) VALUES
                    (3, 1, 'toast', CAST('<toast>a</toast>' AS BLOB), 133485408200000000);",
            )
            .unwrap();
        let cur = store.cursor().unwrap();
        // You clear the notification centre; the next toast reuses a low id.
        store.conn.execute_batch("DELETE FROM Notification;").unwrap();
        let (rows, after_clear) = store.since(cur, 50).unwrap();
        assert!(rows.is_empty());
        assert_eq!(after_clear, cur, "the cursor never moves back");
        store
            .conn
            .execute_batch(
                "INSERT INTO Notification (Id, HandlerId, Type, Payload, ArrivalTime) VALUES
                    (1, 1, 'toast', CAST('<toast>new</toast>' AS BLOB), 133485408900000000);",
            )
            .unwrap();
        let (rows, next) = store.since(after_clear, 50).unwrap();
        assert_eq!(rows.iter().map(|r| r.payload.as_str()).collect::<Vec<_>>(), vec!["<toast>new</toast>"]);
        let (rows, _) = store.since(next, 50).unwrap();
        assert!(rows.is_empty());
    }

    #[test]
    fn schema_changes_are_reported() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE Notification (Id INTEGER, Payload BLOB); CREATE TABLE NotificationHandler (RecordId INTEGER, PrimaryId TEXT);")
            .unwrap();
        let err = WpnStore::from_connection(c).err().unwrap();
        assert!(err.contains("Notification.HandlerId"), "{err}");
        let empty = Connection::open_in_memory().unwrap();
        assert!(WpnStore::from_connection(empty).err().unwrap().contains("no Notification table"));
        assert!(WpnStore::open(Path::new("/definitely/not/here.db")).is_err());
    }

    #[test]
    fn payload_decoding() {
        assert_eq!(decode_payload(b"\xEF\xBB\xBF<toast/>"), "<toast/>");
        let utf16: Vec<u8> = "\u{FEFF}<toast/>".encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        assert_eq!(decode_payload(&utf16), "<toast/>");
        let bare16: Vec<u8> = "<t/>".encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        assert_eq!(decode_payload(&bare16), "<t/>");
    }
}
