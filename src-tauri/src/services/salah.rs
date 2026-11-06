//! Salah: today's times for the chosen place, reminders, the at-time banner
//! (with an optional soft chime) and the "Prayed" record.
//!
//! The scheduler re-checks the wall clock at least every 30 seconds, so sleep,
//! hibernate and clock changes can't make it miss or double-fire a reminder.
//! Reminders more than two minutes stale (e.g. after waking a laptop) are skipped.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::Duration;

use ash_core::mood::Pulse;
use ash_core::salah::{self, Prayer};
use ash_core::types::{Banner, BannerKind, BannerPriority, PrayerSlot, SalahDay, SalahHistoryDay};
use ash_core::{time, Settings};
use chrono::{NaiveDate, TimeZone};
use chrono_tz::Tz;

use crate::ctx::{self, AppCtx};
use crate::{events, services, win};

pub enum SalahCmd {
    Recompute,
}

#[derive(Clone)]
pub struct SalahHandle(Sender<SalahCmd>);

impl SalahHandle {
    pub fn channel() -> (SalahHandle, Receiver<SalahCmd>) {
        let (tx, rx) = mpsc::channel();
        (SalahHandle(tx), rx)
    }
    pub fn recompute(&self) {
        let _ = self.0.send(SalahCmd::Recompute);
    }
}

fn tz_of(settings: &Settings) -> Tz {
    settings.salah.timezone.parse().unwrap_or(chrono_tz::Asia::Kolkata)
}

/// The place's local date right now.
pub fn current_date(settings: &Settings) -> NaiveDate {
    tz_of(settings).from_utc_datetime(&chrono::Utc::now().naive_utc()).date_naive()
}

fn times(settings: &Settings, date: NaiveDate) -> Option<salah::PrayerTimes> {
    let s = &settings.salah;
    salah::compute_for_display(date, s.latitude, s.longitude, &salah::params_from_settings(s))
}

/// Build today's card data.
pub fn compute_day(ctx: &AppCtx) -> Option<SalahDay> {
    let settings = ctx.settings();
    if !settings.salah.enabled {
        return None;
    }
    let date = current_date(&settings);
    let t = times(&settings, date)?;
    let next_fajr = date.succ_opt().and_then(|d| times(&settings, d)).map(|n| n.fajr).unwrap_or(t.fajr + 86_400_000);
    let key = time::date_key(date);
    let prayed = ctx.db.lock().prayers_on(&key).unwrap_or_default();
    let slots: Vec<PrayerSlot> = Prayer::ALL
        .iter()
        .map(|&p| PrayerSlot { prayer: p, at: t.get(p), prayed_at: prayed.get(&p).copied() })
        .collect();
    Some(SalahDay {
        date: key,
        city: settings.salah.city.clone(),
        timezone: settings.salah.timezone.clone(),
        prayed_count: Prayer::FIVE.iter().filter(|p| prayed.contains_key(p)).count() as u8,
        slots,
        next_fajr,
        sunset: t.sunset,
    })
}

fn push(ctx: &AppCtx) {
    let day = compute_day(ctx);
    ctx.live.lock().salah = day.clone();
    events::emit_overlay(&ctx.app, events::SALAH, day);
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Reminder,
    Alert5,
    AtTime,
}

/// Upcoming notification instants for the five prayers of `date` and the next day.
fn schedule(settings: &Settings, date: NaiveDate) -> Vec<(i64, Prayer, Kind)> {
    let s = &settings.salah;
    let mut out = vec![];
    for d in [Some(date), date.succ_opt()].into_iter().flatten() {
        let Some(t) = times(settings, d) else { continue };
        for p in Prayer::FIVE {
            let at = t.get(p);
            if s.reminder_enabled && s.reminder_minutes > 5 {
                out.push((at - s.reminder_minutes as i64 * 60_000, p, Kind::Reminder));
            }
            out.push((at - 5 * 60_000, p, Kind::Alert5));
            if s.at_time_banner {
                out.push((at, p, Kind::AtTime));
            }
        }
    }
    out.sort_by_key(|e| e.0);
    out
}

fn fire(ctx: &AppCtx, settings: &Settings, prayer: Prayer, kind: Kind) {
    match kind {
        Kind::Reminder => services::banner(
            ctx,
            Banner::new(BannerKind::SalahSoon, "salah", format!("{} in {} min", prayer.label(), settings.salah.reminder_minutes))
                .subtitle(settings.salah.city.clone())
                .duration(4500),
        ),
        Kind::Alert5 => {
            ctx.mood.pulse(Pulse::Alert);
            if settings.salah.reminder_enabled && settings.salah.reminder_minutes <= 5 {
                services::banner(
                    ctx,
                    Banner::new(BannerKind::SalahSoon, "salah", format!("{} in 5 min", prayer.label()))
                        .subtitle(settings.salah.city.clone())
                        .duration(4500),
                );
            }
        }
        Kind::AtTime => {
            services::banner(
                ctx,
                Banner::new(BannerKind::Salah, "salah", format!("It's time for {}", prayer.label()))
                    .subtitle(settings.salah.city.clone())
                    .priority(BannerPriority::High)
                    .duration(5000),
            );
            if settings.salah.sound {
                win::sound::play_chime();
            }
        }
    }
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<SalahCmd>) {
    ctx::spawn("salah", move || {
        let mut last_check = time::now_ms();
        let mut last_date = None;
        loop {
            let settings = ctx.settings();
            let date = current_date(&settings);
            if last_date != Some(date) {
                last_date = Some(date);
                push(&ctx);
            }
            let now = time::now_ms();
            let events = if settings.salah.enabled { schedule(&settings, date) } else { vec![] };
            // Fire everything due since the last check, unless it's stale.
            for (at, p, k) in events.iter().filter(|(at, ..)| *at > last_check && *at <= now) {
                if now - at < 120_000 {
                    fire(&ctx, &settings, *p, *k);
                }
            }
            last_check = now;
            let next = events.iter().map(|e| e.0).find(|t| *t > now).unwrap_or(now + 3_600_000);
            let wait = (next - now).clamp(200, 30_000) as u64;
            match rx.recv_timeout(Duration::from_millis(wait)) {
                Ok(SalahCmd::Recompute) => {
                    push(&ctx);
                    last_date = Some(current_date(&ctx.settings()));
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}

/// Tick or untick a prayer for today (the place's date).
pub fn mark(ctx: &AppCtx, prayer: Prayer, prayed: bool) {
    if prayer == Prayer::Sunrise {
        return;
    }
    let date = time::date_key(current_date(&ctx.settings()));
    let ts = prayed.then(time::now_ms);
    if let Err(e) = ctx.db.lock().prayer_set(&date, prayer, ts) {
        log::warn!("could not save prayer tick: {e}");
        return;
    }
    if prayed {
        ctx.mood.pulse(Pulse::Happy);
    }
    push(ctx);
}

/// The last `days` days (oldest first) for the weekly history view.
pub fn history(ctx: &AppCtx, days: u32) -> Vec<SalahHistoryDay> {
    let today = current_date(&ctx.settings());
    let from = today.checked_sub_days(chrono::Days::new(days.saturating_sub(1) as u64)).unwrap_or(today);
    let marks = ctx.db.lock().prayers_between(&time::date_key(from), &time::date_key(today)).unwrap_or_default();
    (0..days)
        .filter_map(|i| from.checked_add_days(chrono::Days::new(i as u64)))
        .map(|d| {
            let key = time::date_key(d);
            let done = marks.get(&key).cloned().unwrap_or_default();
            SalahHistoryDay { prayed: Prayer::FIVE.iter().map(|p| done.contains(p)).collect(), date: key }
        })
        .collect()
}
