//! The eyes' personality engine: a small rule system (no AI).
//!
//! Rust decides *which* mood is active from a handful of inputs; the UI maps
//! each mood to eye parameters (openness, lid curve, glow …) and springs
//! between them, so moods blend instead of snapping.
//!
//! Priority, highest first:
//! 1. `Alert` pulse (battery low, Wi-Fi dropped, prayer in 5 min) – a few seconds
//! 2. Ashley activity (`Listening` / `Thinking` / `Working`)
//! 3. `Happy` pulse (file caught, prayer marked, Ashley done) – a few seconds
//! 4. `Sleepy` (idle, or after midnight)
//! 5. `Focused` (long session in a work app)
//! 6. `Calm`

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Mood {
    Calm,
    Happy,
    Focused,
    Sleepy,
    Alert,
    Listening,
    Thinking,
    Working,
}

/// What Ashley (the sibling voice agent) reports over the local hook.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AshleyState {
    Idle,
    Listening,
    Thinking,
    Working,
    Done,
}

/// Short-lived moods triggered by events.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pulse {
    Happy,
    Alert,
}

impl Pulse {
    pub fn default_duration(self) -> Duration {
        match self {
            Pulse::Happy => Duration::from_millis(2600),
            Pulse::Alert => Duration::from_millis(3200),
        }
    }
}

/// If Ashley says "thinking" and then goes quiet (crash, closed), forget it
/// after this long so the eyes don't stay stuck.
const ASHLEY_STALE: Duration = Duration::from_secs(120);

#[derive(Debug, Default)]
pub struct MoodEngine {
    idle: bool,
    late_night: bool,
    focused_work: bool,
    focus_timer: bool,
    ashley: Option<(AshleyState, Instant)>,
    happy_until: Option<Instant>,
    alert_until: Option<Instant>,
}

impl MoodEngine {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_idle(&mut self, idle: bool) {
        self.idle = idle;
    }

    pub fn set_late_night(&mut self, late: bool) {
        self.late_night = late;
    }

    pub fn set_focused_work(&mut self, focused: bool) {
        self.focused_work = focused;
    }

    /// A focus timer is running: the eyes look focused.
    pub fn set_focus_timer(&mut self, running: bool) {
        self.focus_timer = running;
    }

    /// Ashley reported a state. `Done` becomes a brief happy pulse.
    pub fn set_ashley(&mut self, state: AshleyState, now: Instant) {
        match state {
            AshleyState::Idle => self.ashley = None,
            AshleyState::Done => {
                self.ashley = None;
                self.pulse(Pulse::Happy, now, Duration::from_millis(2000));
            }
            s => self.ashley = Some((s, now)),
        }
    }

    pub fn pulse(&mut self, pulse: Pulse, now: Instant, duration: Duration) {
        let until = now + duration;
        match pulse {
            Pulse::Happy => self.happy_until = Some(until),
            Pulse::Alert => self.alert_until = Some(until),
        }
    }

    /// The mood right now.
    pub fn resolve(&self, now: Instant) -> Mood {
        if self.alert_until.is_some_and(|t| now < t) {
            return Mood::Alert;
        }
        if let Some((state, at)) = self.ashley {
            if now.duration_since(at) < ASHLEY_STALE {
                match state {
                    AshleyState::Listening => return Mood::Listening,
                    AshleyState::Thinking => return Mood::Thinking,
                    AshleyState::Working => return Mood::Working,
                    AshleyState::Idle | AshleyState::Done => {}
                }
            }
        }
        if self.happy_until.is_some_and(|t| now < t) {
            return Mood::Happy;
        }
        if self.idle || self.late_night {
            return Mood::Sleepy;
        }
        if self.focused_work || self.focus_timer {
            return Mood::Focused;
        }
        Mood::Calm
    }

    /// The next instant at which [`resolve`](Self::resolve) may change on its
    /// own (a pulse ending, Ashley going stale). `None` if nothing is pending.
    pub fn next_change(&self, now: Instant) -> Option<Instant> {
        let mut candidates = vec![];
        if let Some(t) = self.alert_until.filter(|t| *t > now) {
            candidates.push(t);
        }
        if let Some(t) = self.happy_until.filter(|t| *t > now) {
            candidates.push(t);
        }
        if let Some((_, at)) = self.ashley {
            let stale = at + ASHLEY_STALE;
            if stale > now {
                candidates.push(stale);
            }
        }
        candidates.into_iter().min()
    }
}

/// "Late night" for the sleepy mood: from midnight until 5 AM local time.
pub fn is_late_night(hour: u32) -> bool {
    hour < 5
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_is_calm() {
        let e = MoodEngine::new();
        assert_eq!(e.resolve(Instant::now()), Mood::Calm);
    }

    #[test]
    fn priorities() {
        let now = Instant::now();
        let mut e = MoodEngine::new();
        e.set_focused_work(true);
        assert_eq!(e.resolve(now), Mood::Focused);
        e.set_idle(true);
        assert_eq!(e.resolve(now), Mood::Sleepy);
        e.pulse(Pulse::Happy, now, Duration::from_secs(2));
        assert_eq!(e.resolve(now), Mood::Happy);
        e.set_ashley(AshleyState::Thinking, now);
        assert_eq!(e.resolve(now), Mood::Thinking);
        e.pulse(Pulse::Alert, now, Duration::from_secs(3));
        assert_eq!(e.resolve(now), Mood::Alert);
        // After the alert ends, Ashley wins again.
        assert_eq!(e.resolve(now + Duration::from_millis(3100)), Mood::Thinking);
    }

    #[test]
    fn pulses_expire() {
        let now = Instant::now();
        let mut e = MoodEngine::new();
        e.pulse(Pulse::Happy, now, Duration::from_secs(2));
        assert_eq!(e.next_change(now), Some(now + Duration::from_secs(2)));
        assert_eq!(e.resolve(now + Duration::from_secs(3)), Mood::Calm);
        assert_eq!(e.next_change(now + Duration::from_secs(3)), None);
    }

    #[test]
    fn ashley_done_is_happy_then_calm() {
        let now = Instant::now();
        let mut e = MoodEngine::new();
        e.set_ashley(AshleyState::Listening, now);
        assert_eq!(e.resolve(now), Mood::Listening);
        e.set_ashley(AshleyState::Done, now);
        assert_eq!(e.resolve(now), Mood::Happy);
        assert_eq!(e.resolve(now + Duration::from_secs(3)), Mood::Calm);
    }

    #[test]
    fn ashley_goes_stale() {
        let now = Instant::now();
        let mut e = MoodEngine::new();
        e.set_ashley(AshleyState::Working, now);
        assert_eq!(e.resolve(now + Duration::from_secs(60)), Mood::Working);
        assert_eq!(e.resolve(now + Duration::from_secs(121)), Mood::Calm);
    }

    #[test]
    fn focus_timer_looks_focused_but_idle_wins() {
        let now = Instant::now();
        let mut e = MoodEngine::new();
        e.set_focus_timer(true);
        assert_eq!(e.resolve(now), Mood::Focused);
        e.set_idle(true);
        assert_eq!(e.resolve(now), Mood::Sleepy);
    }

    #[test]
    fn late_night_window() {
        assert!(is_late_night(0));
        assert!(is_late_night(4));
        assert!(!is_late_night(5));
        assert!(!is_late_night(23));
    }
}
