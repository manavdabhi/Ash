//! Bluetooth devices: a card with their charge when one connects, a warning
//! when it runs low, and connect / disconnect for sound devices.
//!
//! One thread owns all state; Windows' callbacks and the earbuds' data
//! channels only send it messages.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::bluetooth::{self as core, classify, lowest, plain_name, Drain, FastPair, LowWatch, Report, Samsung};
use ash_core::time;
use ash_core::types::{Banner, BannerKind, BannerPriority, BtDevice, BtKind};
use parking_lot::Mutex;
use windows::Devices::Bluetooth::BluetoothDevice;

use crate::ctx::{self, AppCtx};
use crate::win::bluetooth::{self as win, Channel, Event, Handle};
use crate::{events, services};

pub enum Msg {
    Radio(Event),
    Report { address: String, report: Report },
    /// An AirPods broadcast and its signal strength.
    Apple(i16, Report),
    Connect { address: String, on: bool },
    /// The attempt is over. `linked`: is the device's link up?
    Settled { address: String, on: bool, linked: bool },
    Refresh,
    SettingsChanged,
}

pub struct BluetoothHandle {
    tx: Sender<Msg>,
}

impl BluetoothHandle {
    pub fn channel() -> (Self, Receiver<Msg>) {
        let (tx, rx) = mpsc::channel();
        (Self { tx }, rx)
    }
    pub fn send(&self, m: Msg) {
        let _ = self.tx.send(m);
    }
}

/// The reader of one device's data channel. Dropping it hangs up.
struct Talk {
    alive: Arc<AtomicBool>,
    channel: Arc<Mutex<Option<Channel>>>,
}

impl Drop for Talk {
    fn drop(&mut self) {
        self.alive.store(false, Ordering::SeqCst);
        if let Some(c) = self.channel.lock().take() {
            c.close();
        }
    }
}

/// One of the (up to two) radios of a device.
struct Radio {
    id: String,
    address: String,
    connected: bool,
    handle: Handle,
}

struct Entry {
    dev: BtDevice,
    class: u32,
    radios: Vec<Radio>,
    talk: Option<Talk>,
    drain: Drain,
    low: LowWatch,
    left_at: Option<Instant>,
    /// You disconnected it: leave it alone (no data channel, no "connected"
    /// for a low-energy link that lingers) until its sound comes back.
    released: bool,
}

impl Entry {
    fn is_linked(&self) -> bool {
        self.radios.iter().any(|r| r.connected && !(self.released && matches!(r.handle, Handle::Le(_))))
    }
    fn classic(&self) -> Option<&BluetoothDevice> {
        self.radios.iter().find_map(|r| match &r.handle {
            Handle::Classic(d) => Some(d),
            Handle::Le(_) => None,
        })
    }
    /// AirPods and Beats broadcast instead of using a data channel.
    fn is_apple(&self) -> bool {
        let n = self.dev.name.to_lowercase();
        n.contains("airpods") || n.contains("beats")
    }
}

struct State {
    ctx: Arc<AppCtx>,
    list: Vec<Entry>,
    scan: Option<win::AppleScan>,
    apple_best: Option<(i16, Instant)>,
    /// Look again at these moments: charge arrives a little after connecting.
    checks: Vec<Instant>,
    /// Devices found right after the start were already there: no news.
    news_from: Instant,
    pushed: Vec<BtDevice>,
}

/// True as soon as `done` is; false when time runs out.
fn wait_until(most: Duration, done: impl Fn() -> bool) -> bool {
    let end = Instant::now() + most;
    while !done() {
        if Instant::now() >= end {
            return false;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    true
}

/// First politely (music and calls, as Windows' own button does), then the
/// whole link. Some earbuds call back at once, so look again and repeat.
fn disconnect(address: &str, up: impl Fn() -> bool) {
    win::connect(address, false);
    if !wait_until(Duration::from_millis(1200), || !up()) {
        win::hang_up(address);
        wait_until(Duration::from_secs(2), || !up());
    }
    for _ in 0..2 {
        // Quiet for a while? Then it's really gone.
        if !wait_until(Duration::from_millis(2500), &up) {
            return;
        }
        log::info!("bluetooth: it reconnected by itself; hanging up again");
        win::connect(address, false);
        win::hang_up(address);
        wait_until(Duration::from_secs(2), || !up());
    }
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<Msg>) {
    ctx::spawn("bluetooth", move || {
        crate::win::init_winrt_mta();
        let mut s = State {
            ctx: ctx.clone(),
            list: vec![],
            scan: None,
            apple_best: None,
            checks: vec![],
            news_from: Instant::now() + Duration::from_secs(12),
            pushed: vec![],
        };
        let mut watch = None;
        let mut on = false;
        loop {
            let want = ctx.settings.read().bluetooth.enabled;
            if want != on {
                on = want;
                s.scan = None;
                s.list.clear();
                s.news_from = Instant::now() + Duration::from_secs(12);
                watch = if on {
                    let tx = ctx.bluetooth.tx.clone();
                    win::watch(move |e| {
                        let _ = tx.send(Msg::Radio(e));
                    })
                } else {
                    None
                };
                log::info!("bluetooth: {}", if watch.is_some() { "watching" } else { "off" });
                s.push();
            }
            let now = Instant::now();
            let regular = if s.list.iter().any(|e| e.dev.connected) {
                // Windows doesn't announce charge changes. Look less often while nobody can see it.
                Duration::from_secs(if ctx.overlay.is_visible() { 120 } else { 600 })
            } else { Duration::from_secs(3600) };
            let wait = s.checks.iter().map(|t| t.saturating_duration_since(now)).min().unwrap_or(regular).min(regular);
            match rx.recv_timeout(wait) {
                Ok(_) if !on && watch.is_none() => {}
                Ok(m) => s.on(m),
                Err(RecvTimeoutError::Timeout) => {
                    let now = Instant::now();
                    s.checks.retain(|t| *t > now);
                    s.look();
                }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}

impl State {
    fn at(&mut self, address: &str) -> Option<&mut Entry> {
        self.list.iter_mut().find(|e| e.dev.id == address || e.radios.iter().any(|r| r.address == address))
    }

    fn on(&mut self, m: Msg) {
        match m {
            Msg::Radio(Event::Found(f)) => {
                let name = plain_name(&f.name).to_string();
                if name.is_empty() {
                    return;
                }
                let classic = matches!(f.handle, Handle::Classic(_));
                let i = self
                    .list
                    .iter()
                    .position(|e| e.radios.iter().any(|r| r.address == f.address) || e.dev.name == name)
                    .unwrap_or_else(|| {
                        self.list.push(Entry {
                            dev: BtDevice { id: f.address.clone(), name: name.clone(), ..Default::default() },
                            class: 0,
                            radios: vec![],
                            talk: None,
                            drain: Drain::default(),
                            low: LowWatch::default(),
                            left_at: None,
                            released: false,
                        });
                        self.list.len() - 1
                    });
                let e = &mut self.list[i];
                if classic {
                    e.dev.id = f.address.clone();
                    e.class = f.class;
                }
                e.dev.kind = classify(e.class, &name);
                e.radios.retain(|r| r.id != f.id);
                e.radios.push(Radio { id: f.id, address: f.address, connected: f.connected, handle: f.handle });
                self.settle(i);
            }
            Msg::Radio(Event::Gone { id }) => {
                for e in &mut self.list {
                    e.radios.retain(|r| r.id != id);
                }
                self.list.retain(|e| !e.radios.is_empty());
                self.push();
            }
            Msg::Radio(Event::Connection { id, connected }) => {
                let Some(i) = self.list.iter().position(|e| e.radios.iter().any(|r| r.id == id)) else { return };
                let e = &mut self.list[i];
                if let Some(r) = e.radios.iter_mut().find(|r| r.id == id) {
                    r.connected = connected;
                    // It came back by itself (taken out of its case, say).
                    if connected && !e.dev.busy && matches!(r.handle, Handle::Classic(_)) {
                        e.released = false;
                    }
                }
                self.settle(i);
            }
            Msg::Report { address, report } => {
                if let Some(e) = self.at(&address).filter(|e| e.dev.connected) {
                    report.apply(&mut e.dev);
                    self.judge();
                }
            }
            Msg::Apple(signal, report) => {
                // Someone else's AirPods may be near: believe the closest ones.
                let closer = self.apple_best.is_none_or(|(s, at)| signal >= s - 4 || at.elapsed() > Duration::from_secs(20));
                if signal < -72 || !closer {
                    return;
                }
                self.apple_best = Some((signal, Instant::now()));
                if let Some(e) = self.list.iter_mut().find(|e| e.dev.connected && e.is_apple()) {
                    report.apply(&mut e.dev);
                    self.judge();
                }
            }
            Msg::Connect { address, on } => {
                let Some(e) = self.at(&address) else { return };
                e.dev.busy = true;
                e.released = !on;
                if !on {
                    // Ash's own channel to the earbuds would keep the link up.
                    e.talk = None;
                }
                let id = e.dev.id.clone();
                let device = e.classic().cloned();
                self.push();
                let tx = self.ctx.bluetooth.tx.clone();
                ctx::spawn("bt-connect", move || {
                    crate::win::init_winrt_mta();
                    let up = || device.as_ref().is_some_and(win::is_connected);
                    if on {
                        if win::connect(&id, true) {
                            wait_until(Duration::from_secs(9), up);
                        }
                    } else {
                        disconnect(&id, up);
                    }
                    let _ = tx.send(Msg::Settled { address: id, on, linked: up() });
                });
            }
            Msg::Settled { address, on, linked } => {
                let Some(i) = self.list.iter().position(|e| e.dev.id == address) else { return };
                let e = &mut self.list[i];
                e.dev.busy = false;
                // Go by what the radio says, even if its event got lost.
                for r in e.radios.iter_mut().filter(|r| matches!(r.handle, Handle::Classic(_))) {
                    r.connected = linked;
                }
                if linked {
                    e.released = false;
                }
                let name = e.dev.name.clone();
                self.settle(i);
                if on != linked {
                    let (title, why) = if on {
                        (format!("Couldn't reach {name}"), "Is it on, and near the PC?")
                    } else {
                        (format!("{name} keeps reconnecting"), "Put it in its case, or turn it off")
                    };
                    services::banner(&self.ctx, Banner::new(BannerKind::Info, "bt-fail", title).subtitle(why).duration(3500));
                }
            }
            Msg::Refresh => self.look(),
            Msg::SettingsChanged => {
                let buds = self.ctx.settings.read().bluetooth.buds;
                for i in 0..self.list.len() {
                    if !buds {
                        self.list[i].talk = None;
                    } else if self.list[i].dev.connected {
                        self.talk(i);
                    }
                }
                self.scan_if_needed();
            }
        }
    }

    /// Something about entry `i`'s connection may have changed.
    fn settle(&mut self, i: usize) {
        let e = &mut self.list[i];
        let connected = e.is_linked();
        if connected == e.dev.connected {
            self.push();
            return;
        }
        e.dev.connected = connected;
        // (While disconnecting it may drop and return: `Settled` ends that.)
        if connected {
            e.dev.busy = false;
        }
        let news = Instant::now() >= self.news_from;
        let audio = e.dev.kind.is_audio();
        if connected {
            e.dev.connected_at = Some(time::now_ms());
            // Mice and keyboards nap and return all day; only tell after a real absence.
            let away = Duration::from_secs(if audio { 20 } else { 1800 });
            let back = e.left_at.is_none_or(|t| t.elapsed() > away);
            let banner = news && back && self.ctx.settings.read().bluetooth.connect_banner;
            // Old numbers are from last time.
            (e.dev.battery, e.dev.charging, e.dev.minutes_left) = (None, false, None);
            (e.dev.left, e.dev.right, e.dev.case) = (None, None, None);
            let (id, name) = (e.dev.id.clone(), e.dev.name.clone());
            let now = Instant::now();
            self.checks.extend([1, 3, 7, 15].map(|s| now + Duration::from_secs(s)));
            self.talk(i);
            self.push();
            if banner {
                // The banner draws the charge live from the device list.
                let mut b = Banner::new(BannerKind::Bluetooth, format!("bt:{id}"), name).subtitle("Connected").duration(6500);
                b.click = Some("devices".into());
                services::banner(&self.ctx, b);
            }
        } else {
            e.talk = None;
            e.left_at = Some(Instant::now());
            e.drain = Drain::default();
            e.dev.connected_at = None;
            e.dev.output = false;
            (e.dev.left_in_ear, e.dev.right_in_ear, e.dev.minutes_left) = (None, None, None);
            self.push();
        }
        self.scan_if_needed();
    }

    /// Start listening to an earbud's own data channel.
    fn talk(&mut self, i: usize) {
        let buds = self.ctx.settings.read().bluetooth.buds;
        let e = &mut self.list[i];
        let samsung = e.dev.name.to_lowercase().contains("galaxy buds");
        if !buds || e.released || e.talk.is_some() || e.is_apple() || !(samsung || matches!(e.dev.kind, BtKind::Earbuds | BtKind::Headphones)) {
            return;
        }
        let Some(device) = e.classic().cloned() else { return };
        let talk = Talk { alive: Arc::new(AtomicBool::new(true)), channel: Default::default() };
        let (alive, slot, tx, address) = (talk.alive.clone(), talk.channel.clone(), self.ctx.bluetooth.tx.clone(), e.dev.id.clone());
        e.talk = Some(talk);
        ctx::spawn("bt-buds", move || {
            crate::win::init_winrt_mta();
            // Right after connecting the earbuds are still busy with sound.
            for pause in [2, 6, 20, 60] {
                std::thread::sleep(Duration::from_secs(pause));
                if !alive.load(Ordering::SeqCst) {
                    return;
                }
                let services: &[u128] = if samsung { &core::SAMSUNG_SERVICES } else { &[core::FAST_PAIR_STREAM] };
                let Some(channel) = services.iter().find_map(|s| Channel::open(&device, *s)) else { continue };
                {
                    let mut slot = slot.lock();
                    if !alive.load(Ordering::SeqCst) {
                        channel.close();
                        return;
                    }
                    *slot = Some(channel.clone());
                }
                log::info!("bluetooth: reading left/right charge ({})", if samsung { "Galaxy Buds" } else { "Fast Pair" });
                let (mut fast, mut sam) = (FastPair::default(), Samsung::default());
                let _ = channel.read(|bytes| {
                    for report in if samsung { sam.feed(bytes) } else { fast.feed(bytes) } {
                        let _ = tx.send(Msg::Report { address: address.clone(), report });
                    }
                    alive.load(Ordering::SeqCst)
                });
                slot.lock().take();
            }
        });
    }

    fn scan_if_needed(&mut self) {
        let want = self.ctx.settings.read().bluetooth.buds && self.list.iter().any(|e| e.dev.connected && e.is_apple());
        if !want {
            self.scan = None;
            self.apple_best = None;
        } else if self.scan.is_none() {
            let tx = self.ctx.bluetooth.tx.clone();
            let last = AtomicU64::new(0);
            self.scan = win::AppleScan::start(move |signal, data| {
                // They repeat several times a second; one every two seconds is plenty.
                let now = time::now_ms() as u64;
                if now.saturating_sub(last.load(Ordering::Relaxed)) < 2000 {
                    return;
                }
                if let Some(r) = core::parse_airpods(data) {
                    if signal >= -72 {
                        last.store(now, Ordering::Relaxed);
                    }
                    let _ = tx.send(Msg::Apple(signal, r));
                }
            });
        }
    }

    /// Read what Windows knows: charge, sound outputs.
    fn look(&mut self) {
        let addresses: Vec<String> = self.list.iter().flat_map(|e| e.radios.iter().map(|r| r.address.clone())).collect();
        if addresses.is_empty() {
            return;
        }
        let charge = win::batteries(&addresses);
        let (sound, output) = win::sound(&addresses);
        for e in &mut self.list {
            let mine = |a: &String| e.radios.iter().any(|r| r.address == *a);
            e.dev.can_connect = sound.iter().any(mine);
            e.dev.output = e.dev.connected && output.as_ref().is_some_and(mine);
            // The earbuds' own numbers are better than Windows' single one.
            if e.dev.connected && e.dev.left.is_none() && e.dev.right.is_none() {
                if let Some(v) = e.radios.iter().find_map(|r| charge.get(&r.address)) {
                    e.dev.battery = Some(*v);
                }
            }
        }
        self.judge();
    }

    /// After new numbers: time left, and a word when it runs low.
    fn judge(&mut self) {
        let now = time::now_ms();
        let tell = self.ctx.settings.read().bluetooth.low_banner;
        for e in self.list.iter_mut().filter(|e| e.dev.connected) {
            let c = lowest(&e.dev);
            if let Some(m) = e.drain.minutes_left(now, c) {
                e.dev.minutes_left = Some(m);
            }
            if let (Some(_), Some(c), true) = (e.low.check(c), c, tell) {
                let which = match (e.dev.left == Some(c), e.dev.right == Some(c)) {
                    (true, false) => "Left bud at ",
                    (false, true) => "Right bud at ",
                    _ => "Down to ",
                };
                let mut b = Banner::new(BannerKind::Bluetooth, format!("bt:{}", e.dev.id), e.dev.name.clone())
                    .subtitle(format!("{which}{}%", c.percent))
                    .priority(BannerPriority::High)
                    .duration(6000);
                b.click = Some("devices".into());
                services::banner(&self.ctx, b);
            }
        }
        self.push();
    }

    fn push(&mut self) {
        let mut all: Vec<BtDevice> = self.list.iter().map(|e| e.dev.clone()).collect();
        // Connected first, sound devices before the rest, then by name.
        all.sort_by_key(|d| (!d.connected, !d.kind.is_audio(), d.name.to_lowercase()));
        if all == self.pushed {
            return;
        }
        self.pushed = all.clone();
        self.ctx.live.lock().bluetooth = all.clone();
        events::emit_overlay(&self.ctx.app, events::BLUETOOTH, all);
    }
}
