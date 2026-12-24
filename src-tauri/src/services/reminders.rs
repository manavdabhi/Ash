//! Reminders and countdowns: a small scheduler that wakes at the next due
//! time (and at least every 30 s, so sleep/resume and clock changes are safe),
//! shows the banners and keeps the database in step.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::Duration;

use ash_core::reminders::{countdown_alert_at, day_end, due_actions, visible, Action};
use ash_core::time;
use ash_core::types::{Banner, BannerKind, BannerPriority, NewReminder, Reminder, ReminderKind};
use chrono::TimeZone;

use crate::ctx::{self, AppCtx};
use crate::{events, services, win};

pub enum RemCmd {
    Changed,
}

#[derive(Clone)]
pub struct RemindersHandle(Sender<RemCmd>);

impl RemindersHandle {
    pub fn channel() -> (RemindersHandle, Receiver<RemCmd>) {
        let (tx, rx) = mpsc::channel();
        (RemindersHandle(tx), rx)
    }
    pub fn changed(&self) {
        let _ = self.0.send(RemCmd::Changed);
    }
}

fn clock(ms: i64) -> String {
    chrono::Local
        .timestamp_millis_opt(ms)
        .single()
        .map(|t| t.format("%-I:%M %p").to_string())
        .unwrap_or_default()
}

fn apply(ctx: &AppCtx, items: &[Reminder], actions: Vec<Action>) -> bool {
    let settings = ctx.settings.read().reminders.clone();
    let find = |id: i64| items.iter().find(|r| r.id == id);
    let mut changed = false;
    let mut chime = false;
    for a in actions {
        changed = true;
        match a {
            Action::Fire { id, missed } => {
                let Some(r) = find(id) else { continue };
                let subtitle = if missed { format!("Missed at {}", clock(r.due_at)) } else { "Reminder".to_string() };
                services::banner(
                    ctx,
                    Banner::new(BannerKind::Reminder, format!("reminder:{id}"), r.title.clone())
                        .subtitle(subtitle)
                        .priority(BannerPriority::High)
                        .duration(6000),
                );
                chime |= !missed && settings.chime;
            }
            Action::Announce { id } => {
                let Some(r) = find(id) else { continue };
                services::banner(
                    ctx,
                    Banner::new(BannerKind::Countdown, format!("countdown:{id}"), format!("Today: {}", r.title))
                        .subtitle("The day is here")
                        .priority(BannerPriority::Normal)
                        .duration(5000),
                );
            }
            Action::MarkDone { id } => {
                let _ = ctx.db.lock().reminder_set_done(id, true);
            }
            Action::Reschedule { id, due } => {
                let _ = ctx.db.lock().reminder_reschedule(id, due);
            }
        }
    }
    if chime {
        win::sound::play_chime();
    }
    changed
}

/// The next instant something can happen.
fn next_event(items: &[Reminder], now: i64, hour: u32) -> Option<i64> {
    items
        .iter()
        .flat_map(|r| match r.kind {
            ReminderKind::Reminder if !r.done => vec![r.due_at],
            ReminderKind::Reminder => vec![],
            ReminderKind::Countdown => vec![countdown_alert_at(r.due_at, hour), day_end(r.due_at)],
        })
        .filter(|t| *t > now)
        .min()
}

/// Look again: the clock changed, or the PC was asleep.
pub fn changed() {
    if let Some(ctx) = crate::ctx::get() {
        ctx.reminders.changed();
    }
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<RemCmd>) {
    ctx::spawn("reminders", move || loop {
        let now = time::now_ms();
        let hour = ctx.settings.read().reminders.countdown_hour;
        let items = ctx.db.lock().reminders_all().unwrap_or_default();
        let actions = due_actions(&items, now, hour);
        if apply(&ctx, &items, actions) {
            events::emit_overlay(&ctx.app, events::REMINDERS, ());
        }
        let items = ctx.db.lock().reminders_all().unwrap_or_default();
        let wait = next_event(&items, now, hour).map(|t| (t - now).clamp(200, 600_000)).unwrap_or(600_000);
        match rx.recv_timeout(Duration::from_millis(wait as u64)) {
            Ok(RemCmd::Changed) | Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
    });
}

// ───────────── commands ─────────────

pub fn list(ctx: &AppCtx) -> Vec<Reminder> {
    visible(&ctx.db.lock().reminders_all().unwrap_or_default(), time::now_ms())
}

pub fn add(ctx: &AppCtx, r: NewReminder) -> Result<Reminder, String> {
    let title: String = r.title.trim().chars().take(120).collect();
    if title.is_empty() {
        return Err("What should Ash remind you about?".into());
    }
    let now = time::now_ms();
    if r.kind == ReminderKind::Reminder && r.due_at < now - 60_000 {
        return Err("That time has already passed.".into());
    }
    let saved = ctx.db.lock().reminder_add(&NewReminder { title, ..r }, now).map_err(|e| e.to_string())?;
    ctx.reminders.changed();
    events::emit_overlay(&ctx.app, events::REMINDERS, ());
    Ok(saved)
}

pub fn delete(ctx: &AppCtx, id: i64) {
    let _ = ctx.db.lock().reminder_delete(id);
    ctx.reminders.changed();
    events::emit_overlay(&ctx.app, events::REMINDERS, ());
}
