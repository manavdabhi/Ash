//! The focus timer: start, pause, resume, add time, stop. Pure state machine;
//! the app crate runs it on a thread and turns `tick` results into a banner,
//! a chime and a recorded session.

use crate::types::TimerState;

const MIN: i64 = 60_000;

/// A finished (or stopped) focus session, to record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Session {
    pub start_ms: i64,
    pub end_ms: i64,
    pub planned_ms: i64,
    /// Ran to the end (not stopped early).
    pub completed: bool,
    pub label: String,
}

#[derive(Debug, Clone)]
struct Run {
    label: String,
    started_at: i64,
    total_ms: i64,
    ends_at: i64,
    paused_at: Option<i64>,
}

#[derive(Debug, Default)]
pub struct FocusTimer {
    run: Option<Run>,
}

impl FocusTimer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_running(&self) -> bool {
        self.run.as_ref().is_some_and(|r| r.paused_at.is_none())
    }

    pub fn is_active(&self) -> bool {
        self.run.is_some()
    }

    /// Start a new session (replacing any running one, which is recorded as stopped).
    pub fn start(&mut self, now: i64, minutes: u32, label: &str) -> Option<Session> {
        let replaced = self.stop(now);
        let total = minutes.clamp(1, 600) as i64 * MIN;
        self.run = Some(Run {
            label: if label.trim().is_empty() { "Focus".into() } else { label.trim().to_string() },
            started_at: now,
            total_ms: total,
            ends_at: now + total,
            paused_at: None,
        });
        replaced
    }

    pub fn pause(&mut self, now: i64) {
        if let Some(r) = self.run.as_mut() {
            if r.paused_at.is_none() {
                r.paused_at = Some(now);
            }
        }
    }

    pub fn resume(&mut self, now: i64) {
        if let Some(r) = self.run.as_mut() {
            if let Some(p) = r.paused_at.take() {
                r.ends_at += now - p;
            }
        }
    }

    /// Add (or with a negative number, remove) minutes. At least one minute stays.
    pub fn add(&mut self, now: i64, minutes: i32) {
        if let Some(r) = self.run.as_mut() {
            let reference = r.paused_at.unwrap_or(now);
            let remaining = (r.ends_at - reference + minutes as i64 * MIN).max(MIN);
            let delta = remaining - (r.ends_at - reference);
            r.ends_at += delta;
            r.total_ms = (r.total_ms + delta).max(MIN);
        }
    }

    /// Stop early. Returns the session to record, if one was active.
    pub fn stop(&mut self, now: i64) -> Option<Session> {
        let r = self.run.take()?;
        let end = r.paused_at.unwrap_or(now);
        Some(Session {
            start_ms: r.started_at,
            end_ms: end.max(r.started_at),
            planned_ms: r.total_ms,
            completed: false,
            label: r.label,
        })
    }

    /// Call when the deadline passes; returns the finished session.
    pub fn tick(&mut self, now: i64) -> Option<Session> {
        let r = self.run.as_ref()?;
        if r.paused_at.is_some() || now < r.ends_at {
            return None;
        }
        let r = self.run.take()?;
        Some(Session { start_ms: r.started_at, end_ms: r.ends_at, planned_ms: r.total_ms, completed: true, label: r.label })
    }

    /// When the running session ends (None while paused or idle).
    pub fn deadline(&self) -> Option<i64> {
        self.run.as_ref().filter(|r| r.paused_at.is_none()).map(|r| r.ends_at)
    }

    pub fn state(&self, now: i64, focus_today_secs: u32, sessions_today: u32) -> TimerState {
        match &self.run {
            None => TimerState { focus_today_secs, sessions_today, ..TimerState::default() },
            Some(r) => {
                let reference = r.paused_at.unwrap_or(now);
                TimerState {
                    active: true,
                    paused: r.paused_at.is_some(),
                    label: r.label.clone(),
                    started_at: r.started_at,
                    ends_at: r.ends_at,
                    total_ms: r.total_ms.max(0) as u32,
                    remaining_ms: (r.ends_at - reference).max(0) as u32,
                    focus_today_secs,
                    sessions_today,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_to_the_end() {
        let mut t = FocusTimer::new();
        t.start(0, 25, "");
        assert!(t.is_running());
        assert_eq!(t.deadline(), Some(25 * MIN));
        assert_eq!(t.tick(24 * MIN), None);
        let s = t.tick(25 * MIN).unwrap();
        assert!(s.completed);
        assert_eq!(s.label, "Focus");
        assert!(!t.is_active());
    }

    #[test]
    fn pause_moves_the_deadline() {
        let mut t = FocusTimer::new();
        t.start(0, 10, "Write");
        t.pause(4 * MIN);
        assert_eq!(t.deadline(), None);
        assert_eq!(t.state(30 * MIN, 0, 0).remaining_ms as i64, 6 * MIN);
        t.resume(30 * MIN);
        assert_eq!(t.deadline(), Some(36 * MIN));
    }

    #[test]
    fn add_and_remove_time() {
        let mut t = FocusTimer::new();
        t.start(0, 10, "");
        t.add(0, 5);
        assert_eq!(t.deadline(), Some(15 * MIN));
        t.add(0, -30);
        assert_eq!(t.deadline(), Some(MIN), "at least a minute stays");
    }

    #[test]
    fn stop_records_partial_session() {
        let mut t = FocusTimer::new();
        t.start(0, 25, "");
        let s = t.stop(7 * MIN).unwrap();
        assert!(!s.completed);
        assert_eq!(s.end_ms, 7 * MIN);
        assert!(t.stop(8 * MIN).is_none());
    }
}
