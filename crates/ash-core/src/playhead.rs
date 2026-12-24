//! Where a song is, and where it should be after skipping a few seconds.
//! Players report their position only now and then, and need a moment to report
//! a jump, so quick skips add up here instead of waiting for them.

/// One press of the skip buttons.
pub const SKIP_MS: i64 = 10_000;
/// How long a jump is believed over what the player still reports.
pub const SETTLE_MS: i64 = 1500;
/// Reports this close to the jump have caught up with it.
const CLOSE_MS: u32 = 2500;

/// How the song moves on from a known position.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Pace {
    pub playing: bool,
    pub rate: f64,
    /// 0 when unknown.
    pub duration_ms: u32,
}

/// A position at a moment (Unix ms).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mark {
    pub pos_ms: u32,
    pub at: i64,
}

impl Mark {
    pub fn now(&self, pace: Pace, now: i64) -> u32 {
        let ran = if pace.playing { (now - self.at).max(0) as f64 * pace.rate } else { 0.0 };
        let pos = (self.pos_ms as f64 + ran) as u32;
        if pace.duration_ms > 0 { pos.min(pace.duration_ms) } else { pos }
    }

    /// `by` ms further on (or back), inside the song.
    pub fn skipped(&self, by: i64, pace: Pace, now: i64) -> Mark {
        let to = (self.now(pace, now) as i64 + by).max(0);
        // Not quite the end, or some players jump back to the start.
        let end = if pace.duration_ms > 0 { (pace.duration_ms as i64 - 500).max(0) } else { u32::MAX as i64 };
        Mark { pos_ms: to.min(end) as u32, at: now }
    }

    pub fn settled(&self, now: i64) -> bool {
        now - self.at >= SETTLE_MS
    }

    /// `self` is where a skip went. Which position to show, given what the player reports?
    pub fn or_reported(&self, reported: Mark, pace: Pace, now: i64) -> Mark {
        if self.settled(now) || reported.now(pace, now).abs_diff(self.now(pace, now)) <= CLOSE_MS { reported } else { *self }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SONG: Pace = Pace { playing: true, rate: 1.0, duration_ms: 200_000 };

    #[test]
    fn skips_from_where_the_song_is_now() {
        let m = Mark { pos_ms: 30_000, at: 1_000 };
        assert_eq!(m.skipped(SKIP_MS, SONG, 6_000).pos_ms, 45_000);
        assert_eq!(m.skipped(-SKIP_MS, SONG, 6_000).pos_ms, 25_000);
        assert_eq!(m.skipped(SKIP_MS, Pace { playing: false, ..SONG }, 6_000).pos_ms, 40_000, "paused songs don't move on");
        assert_eq!(m.skipped(SKIP_MS, Pace { rate: 2.0, ..SONG }, 6_000).pos_ms, 50_000);
    }

    #[test]
    fn stays_inside_the_song() {
        assert_eq!(Mark { pos_ms: 4_000, at: 0 }.skipped(-SKIP_MS, SONG, 0).pos_ms, 0);
        assert_eq!(Mark { pos_ms: 195_000, at: 0 }.skipped(SKIP_MS, SONG, 0).pos_ms, 199_500);
        assert_eq!(Mark { pos_ms: 195_000, at: 0 }.skipped(SKIP_MS, Pace { duration_ms: 0, ..SONG }, 0).pos_ms, 205_000, "length unknown");
    }

    #[test]
    fn quick_presses_add_up_and_old_reports_are_ignored() {
        let old = Mark { pos_ms: 30_000, at: 0 };
        let mut to = old.skipped(SKIP_MS, SONG, 0);
        to = to.skipped(SKIP_MS, SONG, 200);
        to = to.skipped(SKIP_MS, SONG, 400);
        assert_eq!(to.pos_ms, 60_400);
        assert_eq!(to.or_reported(old, SONG, 500), to, "the player hasn't noticed yet");
        let caught_up = Mark { pos_ms: 60_300, at: 600 };
        assert_eq!(to.or_reported(caught_up, SONG, 700), caught_up);
        assert_eq!(to.or_reported(old, SONG, 400 + SETTLE_MS), old, "it never went there: believe the player");
    }
}
