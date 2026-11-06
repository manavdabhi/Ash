//! Small time helpers. Ash stores instants as Unix milliseconds and groups them
//! by the computer's local calendar day.

use chrono::{Duration, Local, NaiveDate, TimeZone};

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Local calendar date for an instant.
pub fn local_date(ms: i64) -> NaiveDate {
    Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|t| t.date_naive())
        .unwrap_or_else(|| chrono::Utc::now().date_naive())
}

pub fn today() -> NaiveDate {
    Local::now().date_naive()
}

/// `[start, end)` of a local day in Unix ms (handles DST: a day may be 23/25 h).
pub fn local_day_bounds(date: NaiveDate) -> (i64, i64) {
    let start = local_midnight(date);
    let end = date.succ_opt().map(local_midnight).unwrap_or(start + 86_400_000);
    (start, end)
}

fn local_midnight(date: NaiveDate) -> i64 {
    let naive = date.and_hms_opt(0, 0, 0).expect("midnight exists");
    match Local.from_local_datetime(&naive) {
        chrono::LocalResult::Single(t) => t.timestamp_millis(),
        chrono::LocalResult::Ambiguous(a, _) => a.timestamp_millis(),
        // Midnight skipped by DST: use 1 AM.
        chrono::LocalResult::None => Local
            .from_local_datetime(&(naive + Duration::hours(1)))
            .earliest()
            .map(|t| t.timestamp_millis())
            .unwrap_or(0),
    }
}

pub fn date_key(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

pub fn parse_date_key(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}

/// Milliseconds until the next local midnight.
pub fn ms_until_midnight(now: i64) -> i64 {
    let (_, end) = local_day_bounds(local_date(now));
    (end - now).max(1000)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn day_bounds_are_ordered_and_contain_now() {
        let now = now_ms();
        let (s, e) = local_day_bounds(local_date(now));
        assert!(s <= now && now < e);
        assert!(e - s >= 23 * 3_600_000 && e - s <= 25 * 3_600_000);
    }

    #[test]
    fn date_key_roundtrip() {
        let d = NaiveDate::from_ymd_opt(2026, 3, 9).unwrap();
        assert_eq!(date_key(d), "2026-03-09");
        assert_eq!(parse_date_key("2026-03-09"), Some(d));
    }
}
