//! The ad blocker: fetches the filter lists now and then, keeps the engine
//! ready while a page is open, and answers what to block (see
//! `ash_core::adblock`). Nothing about the pages you visit leaves this PC.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use ash_core::adblock::{self, Blocker, Looks};
use ash_core::sites::Shield;
use ash_core::time::now_ms;
use parking_lot::RwLock;
use tauri::Manager;

use crate::ctx::{self, AppCtx};
use crate::{events, net};

static ENGINE: RwLock<Option<Arc<Blocker>>> = RwLock::new(None);
static BLOCKED: AtomicU64 = AtomicU64::new(0);
static UPDATING: AtomicBool = AtomicBool::new(false);
/// Last try, so a PC that's offline isn't asked again and again.
static TRIED: AtomicI64 = AtomicI64::new(0);
const AGAIN: i64 = 3600 * 1000;

fn dir(ctx: &AppCtx) -> Option<PathBuf> {
    let d = ctx.app.path().app_local_data_dir().ok()?.join("filters");
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// When the oldest list was fetched. `None`: one is missing.
fn updated(ctx: &AppCtx) -> Option<i64> {
    let d = dir(ctx)?;
    let at = |n: &str| Some(std::fs::metadata(d.join(n)).ok()?.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as i64);
    adblock::LISTS.iter().map(|(n, _)| at(n)).collect::<Option<Vec<_>>>()?.into_iter().min()
}

pub fn state(ctx: &AppCtx) -> Shield {
    Shield { blocked: BLOCKED.load(Ordering::Relaxed), updated: updated(ctx), updating: UPDATING.load(Ordering::SeqCst) }
}

/// Once after the start, so that the first page you open is clean already.
pub fn start(ctx: Arc<AppCtx>) {
    if ctx.settings.read().web.block_ads && updated(&ctx).is_none() {
        ctx::spawn("ad-lists", move || {
            std::thread::sleep(Duration::from_secs(20));
            update(&ctx);
        });
    }
}

/// A page is about to open: have the engine ready, and see to old lists.
pub fn ready(ctx: &Arc<AppCtx>) {
    if !ctx.settings.read().web.block_ads {
        return;
    }
    load(ctx);
    let now = now_ms();
    let old = updated(ctx).is_none_or(|t| now - t > adblock::FRESH_MS);
    if old && now - TRIED.load(Ordering::SeqCst) > AGAIN {
        let c = ctx.clone();
        ctx::spawn("ad-lists", move || update(&c));
    }
}

fn load(ctx: &AppCtx) {
    let mut e = ENGINE.write();
    if e.is_none() {
        *e = dir(ctx).and_then(|d| Blocker::load(&d)).map(Arc::new);
    }
}

/// The last page closed, or the blocker was switched off.
pub fn rest() {
    if ENGINE.write().take().is_some() {
        log::info!("ad blocker: resting, {} stopped so far", BLOCKED.load(Ordering::Relaxed));
    }
}

/// Fetch the lists now. The ones that fail stay as they are.
pub fn update(ctx: &AppCtx) {
    if UPDATING.swap(true, Ordering::SeqCst) {
        return;
    }
    TRIED.store(now_ms(), Ordering::SeqCst);
    events::emit(&ctx.app, events::SHIELD, state(ctx));
    let mut fresh = 0;
    if let Some(d) = dir(ctx) {
        for (name, url) in adblock::LISTS {
            let Some(text) = net::fetch(url, 16 << 20, Duration::from_secs(60)).and_then(|b| String::from_utf8(b).ok()) else { continue };
            let tmp = d.join(format!("{name}.new"));
            if adblock::looks_like_list(&text) && std::fs::write(&tmp, text).and_then(|_| std::fs::rename(&tmp, d.join(name))).is_ok() {
                fresh += 1;
            }
        }
    }
    log::info!("ad blocker: {fresh} of {} lists fetched", adblock::LISTS.len());
    if fresh > 0 && super::pages::any_open() {
        rest();
        load(ctx);
    }
    UPDATING.store(false, Ordering::SeqCst);
    events::emit(&ctx.app, events::SHIELD, state(ctx));
}

pub fn blocks(url: &str, source: &str, kind: &str) -> bool {
    let e = ENGINE.read().clone();
    let stop = e.is_some_and(|e| e.blocks(url, source, kind));
    if stop {
        BLOCKED.fetch_add(1, Ordering::Relaxed);
    }
    stop
}

pub fn looks(url: &str) -> Option<Looks> {
    ENGINE.read().as_ref().map(|e| e.looks(url))
}

pub fn looks_for(classes: &[String], ids: &[String], page: &Looks) -> Vec<String> {
    ENGINE.read().as_ref().map(|e| e.looks_for(classes, ids, page)).unwrap_or_default()
}
