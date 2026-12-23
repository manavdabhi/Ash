//! System pulse: battery, network, disk space, CPU/RAM (only while the card is
//! open) and "download finished" banners. Everything is local and event-driven.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::mood::Pulse;
use ash_core::types::{Banner, BannerKind, BannerPriority, BatteryState, NetworkState, ResourceSample};
use ash_core::imaging;
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::{events, services, win};

pub enum SysMsg {
    Power,
    Network,
    Live(bool),
}

pub struct SystemHandle {
    tx: Sender<SysMsg>,
    live: AtomicBool,
    last_disk_warning: Mutex<Option<Instant>>,
}

impl SystemHandle {
    pub fn channel() -> (SystemHandle, Receiver<SysMsg>) {
        let (tx, rx) = mpsc::channel();
        (SystemHandle { tx, live: AtomicBool::new(false), last_disk_warning: Mutex::new(None) }, rx)
    }
}

/// Battery-threshold bookkeeping so each banner fires once per crossing.
#[derive(Default)]
struct BatteryWatch {
    last: Option<BatteryState>,
    fired_20: bool,
    fired_10: bool,
    fired_full: bool,
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<SysMsg>) {
    start_downloads_watch(ctx.clone());
    let tx = ctx.system.tx.clone();
    ctx::spawn("system", move || {
        win::init_winrt_mta();
        let net_tx = tx.clone();
        let _token = win::network::subscribe(move || {
            let _ = net_tx.send(SysMsg::Network);
        });

        let mut battery = BatteryWatch::default();
        let mut network = win::network::status();
        let mut cpu = win::resources::CpuSampler::default();
        {
            let mut live = ctx.live.lock();
            live.system.battery = win::power::battery();
            live.system.network = network.clone();
            live.system.disk = win::resources::system_disk();
            live.system.saving = saving(&ctx);
        }
        battery.last = ctx.live.lock().system.battery.clone();
        push(&ctx);

        loop {
            let live = ctx.system.live.load(Ordering::Relaxed);
            let wait = if live { Duration::from_secs(1) } else { Duration::from_secs(3600) };
            match rx.recv_timeout(wait) {
                Ok(SysMsg::Power) => {
                    on_battery(&ctx, &mut battery);
                    update_saving(&ctx);
                }
                Ok(SysMsg::Network) => {
                    // Networks flap while (re)connecting; let it settle first.
                    std::thread::sleep(Duration::from_millis(2500));
                    let mut power = false;
                    while let Ok(m) = rx.try_recv() {
                        match m {
                            SysMsg::Power => power = true,
                            SysMsg::Live(on) => ctx.system.live.store(on, Ordering::Relaxed),
                            SysMsg::Network => {}
                        }
                    }
                    if power {
                        on_battery(&ctx, &mut battery);
                    }
                    on_network(&ctx, &mut network);
                }
                Ok(SysMsg::Live(on)) => {
                    ctx.system.live.store(on, Ordering::Relaxed);
                    if on {
                        cpu.sample();
                        ctx.live.lock().system.disk = win::resources::system_disk();
                        push(&ctx);
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if live {
                        let (used, total) = win::resources::memory();
                        let sample = ResourceSample { cpu: cpu.sample(), ram_used: used, ram_total: total };
                        events::emit_overlay(&ctx.app, events::RESOURCES, sample);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}

fn push(ctx: &AppCtx) {
    let state = ctx.live.lock().system.clone();
    events::emit_overlay(&ctx.app, events::SYSTEM, state);
}

/// From the Win32 event thread (power broadcast) or the minute tick.
pub fn on_power_change() {
    if let Some(ctx) = ctx::get() {
        let _ = ctx.system.tx.send(SysMsg::Power);
    }
}

pub fn set_live(ctx: &AppCtx, on: bool) {
    let _ = ctx.system.tx.send(SysMsg::Live(on));
}

fn saving(ctx: &AppCtx) -> bool {
    let (on_battery, saver) = win::power::source();
    let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
    let mode = ctx.settings.read().system.efficiency;
    ash_core::rest::save_power(mode, on_battery, saver, cores, win::resources::memory().1)
}

fn update_saving(ctx: &AppCtx) {
    let now = saving(ctx);
    let changed = std::mem::replace(&mut ctx.live.lock().system.saving, now) != now;
    if changed {
        log::info!("saving power: {now}");
        push(ctx);
    }
}

fn on_battery(ctx: &AppCtx, w: &mut BatteryWatch) {
    let now = win::power::battery();
    if now == w.last {
        return;
    }
    ctx.live.lock().system.battery = now.clone();
    push(ctx);
    let enabled = ctx.settings.read().system.battery_banners;
    if let (Some(b), Some(prev)) = (&now, &w.last) {
        if b.plugged {
            w.fired_20 = false;
            w.fired_10 = false;
            if b.percent >= 100 && prev.percent < 100 && !w.fired_full {
                w.fired_full = true;
                if enabled {
                    services::banner(
                        ctx,
                        Banner::new(BannerKind::Charged, "battery", "Fully charged")
                            .subtitle("100% — you can unplug")
                            .duration(4000),
                    );
                }
            }
        } else {
            w.fired_full = false;
            if b.percent <= 10 && !w.fired_10 {
                w.fired_10 = true;
                w.fired_20 = true;
                ctx.mood.pulse(Pulse::Alert);
                if enabled {
                    // A real alert: the one place Ash uses red.
                    services::banner(
                        ctx,
                        Banner::new(BannerKind::BatteryLow, "battery", "Battery very low")
                            .subtitle(format!("{}% — plug in soon", b.percent))
                            .accent(Some("#EF4444".into()))
                            .priority(BannerPriority::Alert)
                            .duration(5000),
                    );
                }
            } else if b.percent <= 20 && !w.fired_20 {
                w.fired_20 = true;
                ctx.mood.pulse(Pulse::Alert);
                if enabled {
                    services::banner(
                        ctx,
                        Banner::new(BannerKind::Battery, "battery", "Battery low")
                            .subtitle(format!("{}% left", b.percent))
                            .priority(BannerPriority::High)
                            .duration(4500),
                    );
                }
            }
        }
    }
    w.last = now;
}

fn on_network(ctx: &AppCtx, last: &mut NetworkState) {
    let now = win::network::status();
    if now == *last {
        return;
    }
    let was_online = last.online;
    let was_wifi = last.wifi;
    *last = now.clone();
    ctx.live.lock().system.network = now.clone();
    push(ctx);
    if now.online == was_online {
        return;
    }
    let enabled = ctx.settings.read().system.network_banners;
    if !now.online {
        ctx.mood.pulse(Pulse::Alert);
        if enabled {
            let title = if now.connected {
                "No internet access"
            } else if was_wifi {
                "Wi-Fi dropped"
            } else {
                "You're offline"
            };
            services::banner(
                ctx,
                Banner::new(BannerKind::NetworkDown, "network", title)
                    .subtitle("Ash keeps working offline")
                    .priority(BannerPriority::High)
                    .duration(4500),
            );
        }
    } else if enabled {
        services::banner(
            ctx,
            Banner::new(BannerKind::NetworkUp, "network", "Back online")
                .subtitle(if now.wifi { "Wi-Fi connected" } else { "Connected" })
                .duration(3000),
        );
    }
}

/// Every 10 minutes from the tick: warn when the system drive is under 10% free.
pub fn check_disk(ctx: &AppCtx) {
    let Some(disk) = win::resources::system_disk() else { return };
    ctx.live.lock().system.disk = Some(disk.clone());
    if !ctx.settings.read().system.disk_warning || disk.total_bytes == 0 {
        return;
    }
    let ratio = disk.free_bytes as f64 / disk.total_bytes as f64;
    if ratio >= 0.10 {
        return;
    }
    let mut last = ctx.system.last_disk_warning.lock();
    if last.is_some_and(|t| t.elapsed() < Duration::from_secs(6 * 3600)) {
        return;
    }
    *last = Some(Instant::now());
    let gb = disk.free_bytes as f64 / 1e9;
    services::banner(
        ctx,
        Banner::new(BannerKind::Disk, "disk", "Disk space low")
            .subtitle(format!("{} has {gb:.1} GB free ({:.0}%)", disk.drive, ratio * 100.0))
            .priority(BannerPriority::High)
            .duration(5000),
    );
}

// ───────────── downloads ─────────────

const TEMP_EXT: &[&str] = &["crdownload", "part", "partial", "tmp", "download", "opdownload", "!ut", "aria2", "bc!"];

fn is_candidate(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name.is_empty() || name.starts_with('.') || name.starts_with("~$") || name.eq_ignore_ascii_case("desktop.ini") {
        return false;
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    !TEMP_EXT.contains(&ext.as_str())
}

fn start_downloads_watch(ctx: Arc<AppCtx>) {
    use notify::{EventKind, RecursiveMode, Watcher};
    let Some(dir) = win::folders::downloads() else {
        log::warn!("no Downloads folder found");
        return;
    };
    ctx::spawn("downloads", move || {
        let (tx, rx) = mpsc::channel::<PathBuf>();
        let mut watcher = match notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            if let Ok(ev) = res {
                let interesting = matches!(
                    ev.kind,
                    EventKind::Create(_) | EventKind::Modify(notify::event::ModifyKind::Name(_))
                );
                if interesting {
                    for p in ev.paths {
                        let _ = tx.send(p);
                    }
                }
            }
        }) {
            Ok(w) => w,
            Err(e) => {
                log::warn!("downloads watcher failed: {e}");
                return;
            }
        };
        if let Err(e) = watcher.watch(&dir, RecursiveMode::NonRecursive) {
            log::warn!("cannot watch {}: {e}", dir.display());
            return;
        }
        log::info!("watching {}", dir.display());
        let mut announced: HashMap<PathBuf, Instant> = HashMap::new();
        let mut pending: HashMap<PathBuf, (u64, u8, Instant)> = HashMap::new();
        loop {
            let timeout = if pending.is_empty() { Duration::from_secs(3600) } else { Duration::from_millis(700) };
            match rx.recv_timeout(timeout) {
                Ok(p) => {
                    if is_candidate(&p) {
                        pending.entry(p).or_insert((u64::MAX, 0, Instant::now()));
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
            // A download is finished when its size is non-zero and stable.
            let mut done = vec![];
            pending.retain(|p, (size, stable, since)| {
                let Ok(meta) = std::fs::metadata(p) else { return false };
                if !meta.is_file() || since.elapsed() > Duration::from_secs(600) {
                    return false;
                }
                let s = meta.len();
                if s > 0 && s == *size {
                    *stable += 1;
                } else {
                    *stable = 0;
                }
                *size = s;
                if *stable >= 2 && std::fs::File::open(p).is_ok() {
                    done.push(p.clone());
                    return false;
                }
                true
            });
            announced.retain(|_, t| t.elapsed() < Duration::from_secs(60));
            for p in done {
                if announced.insert(p.clone(), Instant::now()).is_none() {
                    download_banner(&ctx, &p);
                }
            }
        }
    });
}

fn download_banner(ctx: &AppCtx, path: &Path) {
    if !ctx.settings.read().system.download_banners {
        return;
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let image = if ["png", "jpg", "jpeg", "gif", "webp", "bmp"].contains(&ext.as_str()) {
        std::fs::read(path).ok().and_then(|b| imaging::decode(&b)).and_then(|i| imaging::thumbnail_data_url(&i, 96))
    } else {
        win::icons::file_icon_png(&path.to_string_lossy()).map(|p| imaging::data_url("image/png", &p))
    };
    services::banner(
        ctx,
        Banner::new(BannerKind::Download, format!("download:{name}"), "Download finished")
            .subtitle(name)
            .image(image)
            .duration(4000),
    );
}
