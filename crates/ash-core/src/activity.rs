//! Screen-time accounting.
//!
//! The Windows layer reports two things: "this app is now in front" (from a
//! foreground-change hook) and a 1-second tick carrying how long the user has
//! been idle. [`Tracker`] turns that into app sessions written through a
//! [`SessionSink`] (SQLite in the app, a fake in tests).
//!
//! Privacy: only the executable, its display name and (optionally) the window
//! title are recorded, never window contents or keystrokes.
//!
//! Definitions:
//! - **Session**: a continuous stretch of one app in front while the user is
//!   active. Idle time (no input for `idle` minutes), the lock screen, excluded
//!   apps and pauses are never counted.
//! - **Focus**: time in the current app; switching away for less than a minute
//!   (a quick Alt-Tab) doesn't break it.
//! - **Continuous screen time**: time since the last real break (idle ≥ the
//!   idle threshold). Drives the "take a short break" nudge.

use crate::settings::{exe_in, ActivitySettings};
use crate::types::{ActivityNow, AppRef};

/// The app currently in front, as reported by the OS layer.
#[derive(Debug, Clone, PartialEq)]
pub struct Foreground {
    /// File name, e.g. `Code.exe`.
    pub exe: String,
    /// Full executable path.
    pub path: String,
    /// Friendly name from the file's version info, e.g. `Visual Studio Code`.
    pub name: String,
    pub title: Option<String>,
}

/// Where sessions go. Implemented by the SQLite layer.
pub trait SessionSink {
    /// Insert or update the app row and return its id.
    fn app_id(&mut self, fg: &Foreground) -> i64;
    /// Insert a session row (end = start) and return its id.
    fn start_session(&mut self, app_id: i64, title: Option<&str>, start_ms: i64) -> i64;
    /// Move a session's end (and update its title).
    fn update_session(&mut self, session_id: i64, end_ms: i64, title: Option<&str>);
}

#[derive(Debug, Clone)]
pub struct TrackerConfig {
    pub enabled: bool,
    pub track_titles: bool,
    pub exclude: Vec<String>,
    pub work_apps: Vec<String>,
    pub idle_ms: i64,
    pub nudge: bool,
    pub break_ms: i64,
    /// After a nudge, remind again after this long if the user keeps going.
    pub renudge_ms: i64,
    pub focus_ms: i64,
}

impl TrackerConfig {
    pub fn from_settings(s: &ActivitySettings) -> Self {
        TrackerConfig {
            enabled: s.enabled,
            track_titles: s.track_titles,
            exclude: s.exclude_apps.clone(),
            work_apps: s.work_apps.clone(),
            idle_ms: s.idle_minutes as i64 * 60_000,
            nudge: s.break_nudge,
            break_ms: s.break_minutes as i64 * 60_000,
            renudge_ms: 30 * 60_000,
            focus_ms: s.focus_minutes as i64 * 60_000,
        }
    }
}

impl Default for TrackerConfig {
    fn default() -> Self {
        Self::from_settings(&ActivitySettings::default())
    }
}

/// Things the host should react to.
#[derive(Debug, Clone, PartialEq)]
pub enum TrackerEvent {
    IdleChanged(bool),
    FocusedWorkChanged(bool),
    Nudge { minutes: u32 },
    /// The visible state changed (app switch, idle…): push a fresh snapshot.
    Changed,
}

/// Quick switches shorter than this don't break focus.
const FOCUS_GRACE_MS: i64 = 60_000;
/// How often the open session's end time is written to the database.
/// (Seldom, so a sleeping disk can stay asleep; switching apps writes at once.)
const FLUSH_MS: i64 = 300_000;

#[derive(Debug, Clone)]
struct Current {
    app: AppRef,
    exe: String,
    session_id: i64,
    start: i64,
    title: Option<String>,
    last_flush: i64,
}

#[derive(Debug, Clone)]
struct Focus {
    app: AppRef,
    exe: String,
    start: i64,
    /// Set while another app (or nothing) is in front.
    away_since: Option<i64>,
}

#[derive(Debug)]
pub struct Tracker {
    cfg: TrackerConfig,
    paused: bool,
    idle: bool,
    locked: bool,
    fg: Option<Foreground>,
    current: Option<Current>,
    focus: Option<Focus>,
    continuous_start: Option<i64>,
    last_nudge: Option<i64>,
    longest_focus_ms: i64,
    focused_work: bool,
}

impl Tracker {
    pub fn new(cfg: TrackerConfig) -> Self {
        Tracker {
            cfg,
            paused: false,
            idle: false,
            locked: false,
            fg: None,
            current: None,
            focus: None,
            continuous_start: None,
            last_nudge: None,
            longest_focus_ms: 0,
            focused_work: false,
        }
    }

    pub fn config(&self) -> &TrackerConfig {
        &self.cfg
    }

    pub fn set_config(&mut self, cfg: TrackerConfig, now: i64, sink: &mut dyn SessionSink) {
        self.cfg = cfg;
        self.reconcile(now, sink);
    }

    pub fn set_paused(&mut self, paused: bool, now: i64, sink: &mut dyn SessionSink) {
        self.paused = paused;
        self.reconcile(now, sink);
    }

    pub fn is_paused(&self) -> bool {
        self.paused
    }

    /// Lock screen / sleep: stop counting immediately.
    pub fn set_locked(&mut self, locked: bool, now: i64, sink: &mut dyn SessionSink) {
        self.locked = locked;
        if locked {
            self.continuous_start = None;
            self.last_nudge = None;
            self.end_focus(now);
        }
        self.reconcile(now, sink);
    }

    /// The foreground window changed (`None` = desktop, shell, Ash itself).
    pub fn on_foreground(
        &mut self,
        now: i64,
        fg: Option<Foreground>,
        sink: &mut dyn SessionSink,
    ) -> Vec<TrackerEvent> {
        let changed = self.fg.as_ref().map(|f| (&f.exe, &f.title)) != fg.as_ref().map(|f| (&f.exe, &f.title));
        self.fg = fg;
        let before = self.current.as_ref().map(|c| c.app.id);
        self.reconcile(now, sink);
        let after = self.current.as_ref().map(|c| c.app.id);
        if before != after || changed {
            vec![TrackerEvent::Changed]
        } else {
            vec![]
        }
    }

    /// Called every second with the time since the last keyboard/mouse input.
    pub fn on_tick(&mut self, now: i64, idle_for_ms: i64, sink: &mut dyn SessionSink) -> Vec<TrackerEvent> {
        let mut events = vec![];
        let idle = idle_for_ms >= self.cfg.idle_ms;
        if idle != self.idle {
            self.idle = idle;
            if idle {
                // Close the session at the moment of the last input, not now.
                let last_input = now - idle_for_ms;
                if let Some(cur) = self.current.take() {
                    sink.update_session(cur.session_id, last_input.max(cur.start), cur.title.as_deref());
                }
                self.end_focus(last_input);
                self.continuous_start = None;
                self.last_nudge = None;
            } else {
                self.reconcile(now, sink);
            }
            events.push(TrackerEvent::IdleChanged(idle));
            events.push(TrackerEvent::Changed);
        }

        // Periodic flush of the open session.
        if let Some(cur) = self.current.as_mut() {
            if now - cur.last_flush >= FLUSH_MS {
                sink.update_session(cur.session_id, now, cur.title.as_deref());
                cur.last_flush = now;
            }
        }

        // Focus hand-over after a grace period away.
        if let Some(f) = &self.focus {
            if let Some(away) = f.away_since {
                if now - away >= FOCUS_GRACE_MS {
                    self.end_focus(away);
                    self.focus = self.current.as_ref().map(|c| Focus {
                        app: c.app.clone(),
                        exe: c.exe.clone(),
                        start: c.start,
                        away_since: None,
                    });
                    events.push(TrackerEvent::Changed);
                }
            }
        }
        if let Some(f) = &self.focus {
            if f.away_since.is_none() {
                self.longest_focus_ms = self.longest_focus_ms.max(now - f.start);
            }
        }

        // Focused-work mood input.
        let focused_work = !self.idle
            && self.focus.as_ref().is_some_and(|f| {
                f.away_since.is_none()
                    && now - f.start >= self.cfg.focus_ms
                    && exe_in(&self.cfg.work_apps, &f.exe)
            });
        if focused_work != self.focused_work {
            self.focused_work = focused_work;
            events.push(TrackerEvent::FocusedWorkChanged(focused_work));
        }

        // Break nudge.
        if self.cfg.nudge && !self.idle {
            if let Some(cs) = self.continuous_start {
                let due = match self.last_nudge {
                    None => now - cs >= self.cfg.break_ms,
                    Some(last) => now - last >= self.cfg.renudge_ms,
                };
                if due {
                    self.last_nudge = Some(now);
                    events.push(TrackerEvent::Nudge { minutes: ((now - cs) / 60_000) as u32 });
                }
            }
        }
        events
    }

    /// Write the open session's end now (before reading stats or quitting).
    pub fn flush(&mut self, now: i64, sink: &mut dyn SessionSink) {
        if let Some(cur) = self.current.as_mut() {
            sink.update_session(cur.session_id, now, cur.title.as_deref());
            cur.last_flush = now;
        }
    }

    /// Close everything (app exit).
    pub fn stop(&mut self, now: i64, sink: &mut dyn SessionSink) {
        if let Some(cur) = self.current.take() {
            sink.update_session(cur.session_id, now, cur.title.as_deref());
        }
    }

    /// New local day: reset "longest focus today".
    pub fn reset_day(&mut self) {
        self.longest_focus_ms = 0;
    }

    pub fn longest_focus_ms(&self) -> i64 {
        self.longest_focus_ms
    }

    pub fn is_idle(&self) -> bool {
        self.idle
    }

    pub fn focused_work(&self) -> bool {
        self.focused_work
    }

    /// Current focus run: (app, seconds).
    pub fn focus(&self, now: i64) -> Option<(AppRef, u32)> {
        self.focus.as_ref().map(|f| {
            let end = f.away_since.unwrap_or(now);
            (f.app.clone(), ((end - f.start).max(0) / 1000) as u32)
        })
    }

    /// Live state for the UI. `today_secs` comes from the database.
    pub fn snapshot(&self, now: i64, today_secs: u32) -> ActivityNow {
        let app = self.current.as_ref().map(|c| c.app.clone());
        let focus_secs = match (&self.current, &self.focus) {
            (Some(c), Some(f)) if f.app.id == c.app.id => ((now - f.start).max(0) / 1000) as u32,
            (Some(c), _) => ((now - c.start).max(0) / 1000) as u32,
            _ => 0,
        };
        ActivityNow {
            tracking: self.cfg.enabled && !self.paused,
            paused: self.paused,
            idle: self.idle || self.locked,
            app,
            focus_secs,
            continuous_secs: self.continuous_start.map(|s| ((now - s).max(0) / 1000) as u32).unwrap_or(0),
            today_secs,
            sampled_at: now,
        }
    }

    /// Finish the current focus run at `end`, remembering the longest one today.
    fn end_focus(&mut self, end: i64) {
        if let Some(f) = self.focus.take() {
            let until = f.away_since.unwrap_or(end).min(end);
            self.longest_focus_ms = self.longest_focus_ms.max(until - f.start);
        }
    }

    /// Bring the open session in line with the current inputs.
    fn reconcile(&mut self, now: i64, sink: &mut dyn SessionSink) {
        let allowed = self.cfg.enabled && !self.paused && !self.idle && !self.locked;
        let desired = self.fg.clone().filter(|fg| allowed && !exe_in(&self.cfg.exclude, &fg.exe));
        let title = desired
            .as_ref()
            .and_then(|fg| if self.cfg.track_titles { fg.title.clone() } else { None });

        match (&mut self.current, &desired) {
            (Some(cur), Some(fg)) if cur.exe.eq_ignore_ascii_case(&fg.exe) => {
                // Same app; just remember the latest title.
                cur.title = title;
            }
            _ => {
                if let Some(cur) = self.current.take() {
                    sink.update_session(cur.session_id, now, cur.title.as_deref());
                }
                if let Some(fg) = &desired {
                    let id = sink.app_id(fg);
                    let session_id = sink.start_session(id, title.as_deref(), now);
                    self.current = Some(Current {
                        app: AppRef { id, name: fg.name.clone(), exe: fg.exe.clone() },
                        exe: fg.exe.clone(),
                        session_id,
                        start: now,
                        title,
                        last_flush: now,
                    });
                }
            }
        }

        // Focus bookkeeping.
        match (&mut self.focus, &self.current) {
            (None, Some(c)) => {
                self.focus =
                    Some(Focus { app: c.app.clone(), exe: c.exe.clone(), start: now, away_since: None })
            }
            (Some(f), Some(c)) if f.app.id == c.app.id => f.away_since = None,
            (Some(f), _) => {
                if f.away_since.is_none() {
                    f.away_since = Some(now)
                }
            }
            (None, None) => {}
        }

        if self.current.is_some() && self.continuous_start.is_none() {
            self.continuous_start = Some(now);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[derive(Default)]
    struct FakeSink {
        apps: HashMap<String, i64>,
        sessions: Vec<(i64, i64, i64)>, // app, start, end
    }

    impl SessionSink for FakeSink {
        fn app_id(&mut self, fg: &Foreground) -> i64 {
            let n = self.apps.len() as i64 + 1;
            *self.apps.entry(fg.exe.to_lowercase()).or_insert(n)
        }
        fn start_session(&mut self, app_id: i64, _t: Option<&str>, start: i64) -> i64 {
            self.sessions.push((app_id, start, start));
            self.sessions.len() as i64
        }
        fn update_session(&mut self, id: i64, end: i64, _t: Option<&str>) {
            self.sessions[(id - 1) as usize].2 = end;
        }
    }

    fn fg(exe: &str) -> Option<Foreground> {
        Some(Foreground { exe: exe.into(), path: format!("C:\\{exe}"), name: exe.into(), title: None })
    }

    const MIN: i64 = 60_000;

    #[test]
    fn switching_apps_records_sessions() {
        let mut s = FakeSink::default();
        let mut t = Tracker::new(TrackerConfig::default());
        t.on_foreground(0, fg("Code.exe"), &mut s);
        t.on_foreground(10 * MIN, fg("chrome.exe"), &mut s);
        t.stop(15 * MIN, &mut s);
        assert_eq!(s.sessions, vec![(1, 0, 10 * MIN), (2, 10 * MIN, 15 * MIN)]);
    }

    #[test]
    fn idle_closes_session_at_last_input() {
        let mut s = FakeSink::default();
        let mut t = Tracker::new(TrackerConfig::default());
        t.on_foreground(0, fg("Code.exe"), &mut s);
        // 20 minutes later, idle for 6 minutes (threshold 5).
        let ev = t.on_tick(20 * MIN, 6 * MIN, &mut s);
        assert!(ev.contains(&TrackerEvent::IdleChanged(true)));
        assert_eq!(s.sessions[0].2, 14 * MIN);
        // Input again: a new session starts.
        let ev = t.on_tick(21 * MIN, 0, &mut s);
        assert!(ev.contains(&TrackerEvent::IdleChanged(false)));
        assert_eq!(s.sessions.len(), 2);
        assert_eq!(s.sessions[1].1, 21 * MIN);
    }

    #[test]
    fn excluded_and_paused_are_not_recorded() {
        let mut s = FakeSink::default();
        let cfg = TrackerConfig { exclude: vec!["KeePass.exe".into()], ..Default::default() };
        let mut t = Tracker::new(cfg);
        t.on_foreground(0, fg("keepass.exe"), &mut s);
        assert!(s.sessions.is_empty());
        t.on_foreground(MIN, fg("Code.exe"), &mut s);
        t.set_paused(true, 2 * MIN, &mut s);
        t.on_foreground(3 * MIN, fg("chrome.exe"), &mut s);
        assert_eq!(s.sessions, vec![(1, MIN, 2 * MIN)]);
        assert!(!t.snapshot(3 * MIN, 0).tracking);
    }

    #[test]
    fn quick_switch_keeps_focus() {
        let mut s = FakeSink::default();
        let mut t = Tracker::new(TrackerConfig::default());
        t.on_foreground(0, fg("Code.exe"), &mut s);
        t.on_foreground(30 * MIN, fg("chrome.exe"), &mut s);
        t.on_tick(30 * MIN + 20_000, 0, &mut s);
        t.on_foreground(30 * MIN + 30_000, fg("Code.exe"), &mut s);
        t.on_tick(31 * MIN, 0, &mut s);
        let snap = t.snapshot(31 * MIN, 0);
        assert_eq!(snap.focus_secs, 31 * 60);
    }

    #[test]
    fn long_switch_moves_focus() {
        let mut s = FakeSink::default();
        let mut t = Tracker::new(TrackerConfig::default());
        t.on_foreground(0, fg("Code.exe"), &mut s);
        t.on_foreground(30 * MIN, fg("chrome.exe"), &mut s);
        t.on_tick(32 * MIN, 0, &mut s);
        let (app, secs) = t.focus(32 * MIN).unwrap();
        assert_eq!(app.exe, "chrome.exe");
        assert_eq!(secs, 2 * 60);
        assert_eq!(t.longest_focus_ms(), 30 * MIN);
    }

    #[test]
    fn focused_work_after_threshold() {
        let mut s = FakeSink::default();
        let mut t = Tracker::new(TrackerConfig::default());
        t.on_foreground(0, fg("Code.exe"), &mut s);
        assert!(t.on_tick(10 * MIN, 0, &mut s).is_empty());
        let ev = t.on_tick(25 * MIN, 0, &mut s);
        assert!(ev.contains(&TrackerEvent::FocusedWorkChanged(true)));
        // A non-work app never triggers it.
        let mut t2 = Tracker::new(TrackerConfig::default());
        t2.on_foreground(0, fg("chrome.exe"), &mut s);
        assert!(!t2.on_tick(60 * MIN, 0, &mut s).contains(&TrackerEvent::FocusedWorkChanged(true)));
    }

    #[test]
    fn nudge_after_break_minutes_then_every_30() {
        let mut s = FakeSink::default();
        let mut t = Tracker::new(TrackerConfig::default());
        t.on_foreground(0, fg("chrome.exe"), &mut s);
        assert!(!t.on_tick(89 * MIN, 0, &mut s).iter().any(|e| matches!(e, TrackerEvent::Nudge { .. })));
        assert!(t.on_tick(90 * MIN, 0, &mut s).contains(&TrackerEvent::Nudge { minutes: 90 }));
        assert!(!t.on_tick(100 * MIN, 0, &mut s).iter().any(|e| matches!(e, TrackerEvent::Nudge { .. })));
        assert!(t.on_tick(120 * MIN, 0, &mut s).contains(&TrackerEvent::Nudge { minutes: 120 }));
        // A real break resets the clock.
        t.on_tick(130 * MIN, 6 * MIN, &mut s);
        t.on_tick(131 * MIN, 0, &mut s);
        assert_eq!(t.snapshot(131 * MIN, 0).continuous_secs, 0);
    }

    #[test]
    fn titles_only_when_enabled() {
        struct TitleSink(Vec<Option<String>>);
        impl SessionSink for TitleSink {
            fn app_id(&mut self, _: &Foreground) -> i64 {
                1
            }
            fn start_session(&mut self, _: i64, t: Option<&str>, _: i64) -> i64 {
                self.0.push(t.map(String::from));
                1
            }
            fn update_session(&mut self, _: i64, _: i64, _: Option<&str>) {}
        }
        let cfg = TrackerConfig { track_titles: false, ..Default::default() };
        let mut t = Tracker::new(cfg);
        let mut s = TitleSink(vec![]);
        let mut f = fg("Code.exe").unwrap();
        f.title = Some("secret.txt".into());
        t.on_foreground(0, Some(f), &mut s);
        assert_eq!(s.0, vec![None]);
    }
}
