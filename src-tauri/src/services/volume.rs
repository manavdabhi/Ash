//! Volume: follows the default speakers and lets the island change them.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::time::Duration;

use ash_core::types::VolumeState;

use crate::ctx::{self, AppCtx};
use crate::win::volume::{default_id, watch_default, Endpoint};
use crate::{events, win};

pub enum VolMsg {
    Changed(VolumeState),
    Set(VolumeState),
    /// Another output is the default now (headphones in or out).
    Device,
}

pub struct VolumeHandle(Sender<VolMsg>);

impl VolumeHandle {
    pub fn channel() -> (VolumeHandle, Receiver<VolMsg>) {
        let (tx, rx) = mpsc::channel();
        (VolumeHandle(tx), rx)
    }
    pub fn set(&self, v: VolumeState) {
        let _ = self.0.send(VolMsg::Set(v));
    }
}

fn open(tx: &Sender<VolMsg>) -> Option<Endpoint> {
    let tx = tx.clone();
    Endpoint::open(Box::new(move |v| {
        let _ = tx.send(VolMsg::Changed(v));
    }))
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<VolMsg>) {
    let tx = ctx.volume.0.clone();
    ctx::spawn("volume", move || {
        win::shell::init_com();
        let mut ep = open(&tx);
        let dev_tx = tx.clone();
        let watch = watch_default(Box::new(move || {
            let _ = dev_tx.send(VolMsg::Device);
        }));
        // The callback is the trigger; without it, look now and then.
        let wait = Duration::from_secs(if watch.is_some() { 3600 } else { 15 });
        let push = |v: VolumeState| {
            let changed = std::mem::replace(&mut ctx.live.lock().volume, v) != v;
            if changed {
                events::emit_overlay(&ctx.app, events::VOLUME, v);
            }
        };
        // Set quietly: the first reading isn't a change.
        if let Some(e) = &ep {
            ctx.live.lock().volume = e.state();
        }
        loop {
            match rx.recv_timeout(wait) {
                Ok(VolMsg::Changed(v)) => push(v),
                Ok(VolMsg::Set(v)) => {
                    // Only the newest of a burst of slider moves matters.
                    let mut v = v;
                    while let Ok(m) = rx.try_recv() {
                        if let VolMsg::Set(n) = m {
                            v = n;
                        }
                    }
                    if let Some(e) = &ep {
                        e.set(v);
                    }
                }
                Ok(VolMsg::Device) | Err(mpsc::RecvTimeoutError::Timeout) => {
                    // Headphones plugged in or out: follow the new default.
                    if default_id() != ep.as_ref().map(|e| e.id.clone()) {
                        ep = open(&tx);
                        if let Some(e) = &ep {
                            ctx.live.lock().volume = e.state();
                        }
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}
