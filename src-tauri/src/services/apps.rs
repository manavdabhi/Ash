//! "Allow?" questions from the AI desktop apps you connected (Claude, ChatGPT,
//! Gemini, Antigravity): shown on the island, answered in the app.
//!
//! None of them tells other programs about its questions, so Ash looks: every
//! moment or so while a connected app is working, for a card with a yes and a
//! no. Nothing it reads is stored or sent anywhere. Apps you haven't connected
//! are never looked at, and with none connected nothing runs at all.

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::approvals::{AiApp, AppQuestion, AppsState};
use ash_core::claude::PermissionChoice;
use ash_core::types::{Banner, BannerKind};
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::win::uia::{self, Found, Press, Reader};
use crate::{events, rest, services, win};

pub enum Msg {
    SettingsChanged,
    Decide { id: u32, choice: PermissionChoice },
    Open { id: u32 },
}

pub struct AppsHandle(Mutex<Sender<Msg>>);

impl AppsHandle {
    pub fn channel() -> (AppsHandle, Receiver<Msg>) {
        let (tx, rx) = mpsc::channel();
        (AppsHandle(Mutex::new(tx)), rx)
    }
    pub fn send(&self, m: Msg) {
        let _ = self.0.lock().send(m);
    }
}

/// How often to look while an app is open, and how often for one to open.
const LOOK: Duration = Duration::from_millis(1100);
const WAIT: Duration = Duration::from_secs(5);
/// An app that used less than this since the last look showed nothing new.
const STILL_MS: u64 = 25;
/// Covered and minimised apps show a question at next to no cost, so after
/// this long the slightest work is reason enough.
const AT_LEAST: Duration = Duration::from_secs(4);
/// Long conversations take longer to read: rest this many times as long.
const REST: u32 = 12;

struct Shown {
    window: isize,
    q: AppQuestion,
}

struct Watcher {
    ctx: Arc<AppCtx>,
    reader: Option<Reader>,
    shown: Vec<Shown>,
    open: Vec<AiApp>,
    last_id: u32,
    /// Processor time the apps had used at the last look.
    used: u64,
    looked: Instant,
    took: Duration,
    /// Look once more after an app went quiet: that's when it's waiting.
    settle: bool,
    failed: HashMap<isize, u32>,
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<Msg>) {
    ctx::spawn("apps", move || {
        win::init_winrt_mta();
        let mut w = Watcher { ctx, reader: None, shown: vec![], open: vec![], last_id: 0, used: 0, looked: Instant::now(), took: Duration::ZERO, settle: true, failed: HashMap::new() };
        loop {
            let apps = w.connected();
            let msg = if apps.is_empty() {
                w.clear();
                rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
            } else {
                rx.recv_timeout(if w.open.is_empty() || rest::view().away { WAIT } else { LOOK })
            };
            match msg {
                Ok(Msg::SettingsChanged) => w.settle = true,
                Ok(Msg::Decide { id, choice }) => w.decide(id, choice),
                Ok(Msg::Open { id }) => {
                    if let Some(s) = w.shown.iter().find(|s| s.q.id == id) {
                        uia::show(s.window);
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            let apps = w.connected();
            if !apps.is_empty() && !rest::view().away {
                w.look(&apps);
            }
        }
    });
}

impl Watcher {
    fn connected(&self) -> Vec<AiApp> {
        let s = &self.ctx.settings.read().apps;
        AiApp::ALL.into_iter().filter(|a| a.enabled(s)).collect()
    }

    fn clear(&mut self) {
        self.reader = None;
        if !self.open.is_empty() || !self.shown.is_empty() {
            self.open.clear();
            self.shown.clear();
            self.push();
        }
    }

    fn push(&self) {
        let state = AppsState { open: self.open.clone(), questions: self.shown.iter().map(|s| s.q.clone()).collect() };
        self.ctx.live.lock().apps = state.clone();
        events::emit(&self.ctx.app, events::APPS, state);
    }

    fn look(&mut self, apps: &[AiApp]) {
        let processes = uia::processes(apps);
        let used = uia::busy_ms(processes.keys().copied());
        let since = used.abs_diff(self.used);
        let ago = self.looked.elapsed();
        let worked = since > STILL_MS;
        let look = worked || self.settle || !self.shown.is_empty() || (since > 0 && ago >= AT_LEAST);
        if !look || ago < self.took * REST {
            return;
        }
        self.settle = worked;
        let began = Instant::now();
        let windows = uia::windows_of(apps, &processes);
        let mut open: Vec<AiApp> = windows.iter().map(|w| w.0).collect();
        open.dedup();
        let mut changed = open != self.open;
        self.open = open;
        let before = self.shown.len();
        self.shown.retain(|s| windows.iter().any(|w| w.1 == s.window));
        changed |= before != self.shown.len();
        self.failed.retain(|h, _| windows.iter().any(|w| w.1 == *h));
        for (app, window) in windows {
            // A window that can't be read isn't asked over and over.
            if self.failed.get(&window).is_some_and(|n| *n > 3) {
                continue;
            }
            changed |= self.read(app, window);
        }
        self.took = began.elapsed();
        // Looking makes the apps work a little too; that's no reason to look again.
        self.used = uia::busy_ms(processes.keys().copied());
        self.looked = Instant::now();
        log::debug!("apps: looked for {} ms after {since} ms of work", self.took.as_millis());
        if changed {
            self.push();
        }
    }

    fn question(&mut self, window: isize) -> Option<Found> {
        if self.reader.is_none() {
            match Reader::new() {
                Ok(r) => self.reader = Some(r),
                Err(e) => {
                    log::warn!("apps: UI Automation isn't available: {e}");
                    return None;
                }
            }
        }
        match self.reader.as_ref()?.question(window) {
            Ok(q) => {
                self.failed.remove(&window);
                q
            }
            Err(e) => {
                log::debug!("apps: cannot read a window: {e}");
                *self.failed.entry(window).or_default() += 1;
                None
            }
        }
    }

    /// Returns whether anything changed.
    fn read(&mut self, app: AiApp, window: isize) -> bool {
        // Claude Code's own link already asks (and answers) on the island.
        let linked = app == AiApp::Claude && self.ctx.live.lock().claude.sessions.iter().any(|s| s.permission.is_some());
        let at = self.shown.iter().position(|s| s.window == window);
        let mut now = if linked { None } else { self.question(window) };
        if let (Some(f), Some(i)) = (&now, at) {
            if same(f, &self.shown[i].q) {
                return false;
            }
        }
        if now.is_some() {
            // Still being written? Take what stands there a moment later.
            std::thread::sleep(Duration::from_millis(220));
            now = self.question(window);
        }
        match (now, at) {
            (None, None) => false,
            (None, Some(i)) => {
                self.shown.remove(i);
                true
            }
            (Some(f), at) => {
                self.last_id += 1;
                let q = AppQuestion { id: self.last_id, app, title: f.title, detail: f.detail, yes: f.yes, no: f.no, always: f.always };
                log::info!("apps: {} asks for a yes or no", app.name());
                match at {
                    Some(i) => self.shown[i].q = q,
                    None => self.shown.push(Shown { window, q }),
                }
                true
            }
        }
    }

    fn decide(&mut self, id: u32, choice: PermissionChoice) {
        let Some(i) = self.shown.iter().position(|s| s.q.id == id) else { return };
        let (window, q) = (self.shown[i].window, self.shown[i].q.clone());
        let what = match choice {
            PermissionChoice::Allow => Press::Yes,
            PermissionChoice::Always => Press::Always,
            PermissionChoice::Deny => Press::No,
        };
        // Only the very question you saw gets your answer.
        let ok = match self.question(window) {
            Some(f) if same(&f, &q) => match f.press(what) {
                Ok(()) => self.gone(window, &q),
                Err(e) => {
                    log::warn!("apps: could not press a button in {}: {e}", q.app.name());
                    false
                }
            },
            // Answered in the app meanwhile, or it asks something else now.
            _ => {
                self.shown.retain(|s| s.q.id != id);
                self.push();
                return;
            }
        };
        log::info!("apps: {} answered: {}", q.app.name(), if ok { "yes" } else { "no reaction" });
        self.shown.retain(|s| s.q.id != id);
        self.settle = true;
        self.push();
        if !ok {
            let name = q.app.name();
            services::banner(
                &self.ctx,
                Banner::new(BannerKind::Info, "apps-fail", format!("{name} didn't take the answer")).subtitle("Please answer there").duration(4000),
            );
            uia::show(window);
        }
    }

    /// Did the question go away after the press?
    fn gone(&mut self, window: isize, q: &AppQuestion) -> bool {
        let until = Instant::now() + Duration::from_millis(2500);
        while Instant::now() < until {
            std::thread::sleep(Duration::from_millis(150));
            if !self.question(window).is_some_and(|f| same(&f, q)) {
                return true;
            }
        }
        false
    }
}

fn same(f: &Found, q: &AppQuestion) -> bool {
    f.same(&q.title, &q.detail, &q.yes, &q.no, q.always.as_deref())
}
