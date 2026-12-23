//! "Ask": answered by a model on this PC through Ollama, or by your Claude
//! Code if you choose that in Settings.

use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::ollama::{full_name, Ollama, Problem};
use ash_core::settings::AskEngine;
use ash_core::types::{AskChunk, AskNeed, AskPull, AskStatus, AskTurn};
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::{events, services};

#[derive(Default)]
pub struct AskService {
    /// The question being answered; 0 = none.
    current: AtomicU32,
    /// Held while starting Ollama, so it's only started once.
    starting: Mutex<()>,
    pulling: Mutex<bool>,
}

fn find_ollama() -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(l) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(PathBuf::from(l).join("Programs").join("Ollama"));
    }
    if let Some(p) = std::env::var_os("ProgramFiles") {
        dirs.push(PathBuf::from(p).join("Ollama"));
    }
    dirs.into_iter().map(|d| d.join("ollama.exe")).find(|p| p.is_file())
}

/// Make sure Ollama answers; start it quietly if it's installed but not running.
fn wake(ctx: &AppCtx, o: &Ollama, port: u16) -> Result<(), Problem> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    if o.running() {
        return Ok(());
    }
    let _one = ctx.ask.starting.lock();
    if o.running() {
        return Ok(());
    }
    let exe = find_ollama().ok_or(Problem::NotRunning)?;
    log::info!("ask: starting Ollama");
    Command::new(exe)
        .arg("serve")
        .env("OLLAMA_HOST", format!("127.0.0.1:{port}"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| Problem::Other(format!("Couldn't start Ollama: {e}")))?;
    let until = Instant::now() + Duration::from_secs(20);
    while Instant::now() < until {
        std::thread::sleep(Duration::from_millis(250));
        if o.running() {
            return Ok(());
        }
    }
    Err(Problem::Other("Ollama is taking too long to start. Try again in a moment.".into()))
}

fn emit(ctx: &AppCtx, id: u32, text: &str, done: bool, error: Option<String>, need: Option<AskNeed>) {
    events::emit_overlay(&ctx.app, events::ASK, AskChunk { id, text: text.into(), done, error, need });
}

pub fn ask(ctx: &Arc<AppCtx>, id: u32, prompt: String, history: Vec<AskTurn>) -> Result<(), String> {
    stop(ctx);
    let cfg = ctx.settings.read().ask.clone();
    if cfg.engine == AskEngine::Claude {
        let before: Vec<String> = history.iter().map(|t| format!("User: {}\nYou: {}", t.q, t.a)).collect();
        let prompt = if before.is_empty() { prompt } else { format!("Earlier in this conversation:\n{}\n\nUser: {prompt}", before.join("\n\n")) };
        return services::claude::ask(ctx, id, prompt);
    }
    ctx.ask.current.store(id, Ordering::SeqCst);
    let ctx = ctx.clone();
    ctx::spawn("ask", move || {
        let o = Ollama::new(cfg.port);
        let mine = || ctx.ask.current.load(Ordering::SeqCst) == id;
        let r = wake(&ctx, &o, cfg.port).and_then(|()| {
            o.chat(&full_name(&cfg.model), &history, &prompt, |t| {
                let go = mine();
                if go {
                    emit(&ctx, id, t, false, None, None);
                }
                go
            })
        });
        if !mine() {
            return;
        }
        ctx.ask.current.store(0, Ordering::SeqCst);
        match r {
            Ok(()) => emit(&ctx, id, "", true, None, None),
            Err(Problem::NotRunning) => emit(&ctx, id, "", true, Some("Ollama isn't installed on this PC yet. It's free: ollama.com/download".into()), Some(AskNeed::Ollama)),
            Err(Problem::NoModel) => emit(&ctx, id, "", true, Some(format!("{} isn't downloaded yet.", cfg.model)), Some(AskNeed::Model)),
            Err(Problem::Other(e)) => {
                log::warn!("ask: {e}");
                emit(&ctx, id, "", true, Some(e), None)
            }
        }
    });
    Ok(())
}

pub fn stop(ctx: &AppCtx) {
    ctx.ask.current.store(0, Ordering::SeqCst);
    services::claude::stop_ask(ctx);
}

/// Called as you start typing: load the model now, so the answer comes sooner.
pub fn warm(ctx: &Arc<AppCtx>) {
    let cfg = ctx.settings.read().ask.clone();
    if cfg.engine != AskEngine::Local {
        return;
    }
    let ctx = ctx.clone();
    ctx::spawn("ask-warm", move || {
        let o = Ollama::new(cfg.port);
        if wake(&ctx, &o, cfg.port).is_ok() {
            o.warm(&full_name(&cfg.model));
        }
    });
}

pub fn status(ctx: &AppCtx) -> AskStatus {
    let cfg = ctx.settings.read().ask.clone();
    let models = Ollama::new(cfg.port).models();
    let running = models.is_ok();
    let models = models.unwrap_or_default();
    AskStatus { installed: running || find_ollama().is_some(), running, has_model: models.contains(&full_name(&cfg.model)), models }
}

/// Download the chosen model, telling the UI how far it is.
pub fn pull(ctx: &Arc<AppCtx>) {
    if std::mem::replace(&mut *ctx.ask.pulling.lock(), true) {
        return;
    }
    let cfg = ctx.settings.read().ask.clone();
    let ctx = ctx.clone();
    ctx::spawn("ask-pull", move || {
        let say = |percent, done, error| events::emit(&ctx.app, events::MODEL, AskPull { model: cfg.model.clone(), percent, done, error });
        say(None, false, None);
        let o = Ollama::new(cfg.port);
        let mut last = None;
        let r = wake(&ctx, &o, cfg.port).and_then(|()| {
            o.pull(&full_name(&cfg.model), |p, _| {
                if p.is_some() && p != last {
                    last = p;
                    say(p, false, None);
                }
            })
        });
        *ctx.ask.pulling.lock() = false;
        let error = r.err().map(|e| match e {
            Problem::NotRunning => "Ollama isn't installed on this PC yet (ollama.com/download)".to_string(),
            Problem::NoModel => format!("Ollama doesn't know a model called {}", cfg.model),
            Problem::Other(e) => e,
        });
        say(last, true, error);
    });
}
