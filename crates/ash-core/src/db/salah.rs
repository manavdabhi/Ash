//! "Prayed" ticks. A missed prayer simply has no row.

use std::collections::HashMap;

use rusqlite::params;

use super::{Db, Result};
use crate::salah::Prayer;

impl Db {
    /// Mark (`Some(ts)`) or unmark (`None`) a prayer for a date (`YYYY-MM-DD`).
    pub fn prayer_set(&self, date: &str, prayer: Prayer, prayed_ms: Option<i64>) -> Result<()> {
        match prayed_ms {
            Some(ts) => self.conn.execute(
                "INSERT INTO prayer_log (date, prayer, prayed_ms) VALUES (?1, ?2, ?3)
                 ON CONFLICT(date, prayer) DO UPDATE SET prayed_ms = excluded.prayed_ms",
                params![date, prayer.as_str(), ts],
            )?,
            None => self
                .conn
                .execute("DELETE FROM prayer_log WHERE date = ?1 AND prayer = ?2", params![date, prayer.as_str()])?,
        };
        Ok(())
    }

    /// Ticks for one date.
    pub fn prayers_on(&self, date: &str) -> Result<HashMap<Prayer, i64>> {
        let mut stmt = self.conn.prepare("SELECT prayer, prayed_ms FROM prayer_log WHERE date = ?1")?;
        let rows = stmt.query_map([date], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        let mut out = HashMap::new();
        for row in rows {
            let (p, ts) = row?;
            if let Some(p) = Prayer::parse(&p) {
                out.insert(p, ts);
            }
        }
        Ok(out)
    }

    /// Ticks for an inclusive date range, keyed by date.
    pub fn prayers_between(&self, from: &str, to: &str) -> Result<HashMap<String, Vec<Prayer>>> {
        let mut stmt = self
            .conn
            .prepare("SELECT date, prayer FROM prayer_log WHERE date >= ?1 AND date <= ?2")?;
        let rows = stmt.query_map([from, to], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let mut out: HashMap<String, Vec<Prayer>> = HashMap::new();
        for row in rows {
            let (d, p) = row?;
            if let Some(p) = Prayer::parse(&p) {
                out.entry(d).or_default().push(p);
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tick_untick() {
        let db = Db::open_in_memory().unwrap();
        db.prayer_set("2026-11-06", Prayer::Fajr, Some(10)).unwrap();
        db.prayer_set("2026-11-06", Prayer::Asr, Some(20)).unwrap();
        db.prayer_set("2026-11-06", Prayer::Asr, Some(25)).unwrap();
        let day = db.prayers_on("2026-11-06").unwrap();
        assert_eq!(day.len(), 2);
        assert_eq!(day[&Prayer::Asr], 25);
        db.prayer_set("2026-11-06", Prayer::Fajr, None).unwrap();
        assert_eq!(db.prayers_on("2026-11-06").unwrap().len(), 1);
        let range = db.prayers_between("2026-11-01", "2026-11-07").unwrap();
        assert_eq!(range["2026-11-06"], vec![Prayer::Asr]);
    }
}
