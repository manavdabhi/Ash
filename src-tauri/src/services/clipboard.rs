//! Clipboard history: last N entries (text, links, colours, images, files),
//! pins, copy-again. Stored only in Ash's local database.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;

use ash_core::clipboard::{classify_text, content_hash, preview, MAX_TEXT_CHARS};
use ash_core::db::NewClip;
use ash_core::settings::exe_in;
use ash_core::types::{Banner, BannerKind, BannerPriority, ClipItem, ClipKind};
use ash_core::{imaging, time};

use crate::ctx::{self, AppCtx};
use crate::win::clipboard::{RawClip, ReadResult};
use crate::win::foreground::file_name;
use crate::{events, services, win};

pub struct Job {
    data: RawClip,
    owner: Option<String>,
}

pub struct ClipboardService {
    tx: Sender<Job>,
    /// Clipboard sequence number produced by Ash's own copy-again.
    self_seq: AtomicU32,
}

impl ClipboardService {
    pub fn channel() -> (ClipboardService, Receiver<Job>) {
        let (tx, rx) = mpsc::channel();
        (ClipboardService { tx, self_seq: AtomicU32::new(0) }, rx)
    }
}

pub fn start(ctx: Arc<AppCtx>, rx: Receiver<Job>) {
    if !ctx.settings.read().clipboard.keep_after_restart {
        if let Ok(files) = ctx.db.lock().clip_clear_unpinned() {
            remove_files(&files);
        }
    }
    ctx::spawn("clipboard", move || {
        while let Ok(job) = rx.recv() {
            store(&ctx, job);
        }
    });
}

/// `WM_CLIPBOARDUPDATE` on the Win32 event thread: read fast, process elsewhere.
pub fn on_clipboard_update() {
    let Some(ctx) = ctx::get() else { return };
    let settings = ctx.settings.read().clipboard.clone();
    if !settings.enabled {
        return;
    }
    if win::clipboard::sequence() == ctx.clipboard.self_seq.load(Ordering::Relaxed) {
        return;
    }
    match win::clipboard::read(win::msgloop::hwnd(), MAX_TEXT_CHARS) {
        ReadResult::Private => log::debug!("clipboard entry marked private; skipped"),
        ReadResult::Empty => {}
        ReadResult::Content { data, owner_exe } => {
            if owner_exe.as_deref().is_some_and(|o| exe_in(&settings.exclude_apps, o)) {
                return;
            }
            let _ = ctx.clipboard.tx.send(Job { data, owner: owner_exe });
        }
    }
}

fn store(ctx: &AppCtx, job: Job) {
    let now = time::now_ms();
    let clip = match job.data {
        RawClip::Text(text) => {
            let c = classify_text(&text);
            let trimmed = if c.kind == ClipKind::Text { text.clone() } else { text.trim().to_string() };
            NewClip {
                kind: c.kind,
                preview: preview(&trimmed),
                hash: content_hash(c.kind.as_str(), trimmed.as_bytes()),
                length: trimmed.chars().count() as u32,
                text: Some(trimmed),
                color: c.color,
                image_path: None,
                thumb: None,
                source_app: job.owner,
                created_ms: now,
            }
        }
        RawClip::Files(files) => {
            file_banner(ctx, &files);
            let names: Vec<String> = files.iter().map(|f| file_name(f)).collect();
            let mut p = names.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
            if names.len() > 3 {
                p.push_str(&format!(" +{}", names.len() - 3));
            }
            let json = serde_json::to_string(&files).unwrap_or_default();
            NewClip {
                kind: ClipKind::Files,
                preview: p,
                hash: content_hash("files", json.as_bytes()),
                length: files.len() as u32,
                text: Some(json),
                color: None,
                image_path: None,
                thumb: None,
                source_app: job.owner,
                created_ms: now,
            }
        }
        RawClip::Png(bytes) => match image_clip(ctx, &bytes, None, job.owner, now) {
            Some(c) => c,
            None => return,
        },
        RawClip::Dib(dib) => {
            let Some(img) = imaging::decode_dib(&dib) else { return };
            let Some(png) = imaging::encode_png(&img) else { return };
            match image_clip(ctx, &png, Some(img), job.owner, now) {
                Some(c) => c,
                None => return,
            }
        }
    };
    let size = ctx.settings.read().clipboard.history_size as usize;
    let removed = {
        let db = ctx.db.lock();
        if let Err(e) = db.clip_upsert(&clip) {
            log::warn!("clipboard insert failed: {e}");
            return;
        }
        db.clip_prune(size).unwrap_or_default()
    };
    remove_files(&removed);
    events::emit_overlay(&ctx.app, events::CLIPBOARD, ());
}

fn image_clip(
    ctx: &AppCtx,
    png: &[u8],
    decoded: Option<imaging::image::DynamicImage>,
    owner: Option<String>,
    now: i64,
) -> Option<NewClip> {
    use imaging::image::GenericImageView;
    let img = decoded.or_else(|| imaging::decode(png))?;
    let (w, h) = img.dimensions();
    if (w as u64) * (h as u64) > 60_000_000 {
        return None;
    }
    let hash = content_hash("image", png);
    let path = ctx.paths.clips.join(format!("{hash}.png"));
    if !path.exists() {
        std::fs::write(&path, png).ok()?;
    }
    Some(NewClip {
        kind: ClipKind::Image,
        text: None,
        preview: format!("Image · {w}×{h}"),
        color: None,
        image_path: Some(path.to_string_lossy().into_owned()),
        thumb: imaging::thumbnail_data_url(&img, 160),
        source_app: owner,
        hash,
        length: 0,
        created_ms: now,
    })
}

fn file_banner(ctx: &AppCtx, files: &[String]) {
    if !ctx.settings.read().system.clipboard_file_banners {
        return;
    }
    let title = if files.len() == 1 { "File copied".to_string() } else { format!("{} files copied", files.len()) };
    let subtitle = files.iter().take(2).map(|f| file_name(f)).collect::<Vec<_>>().join(", ");
    services::banner(
        ctx,
        Banner::new(BannerKind::Clipboard, "clipboard-files", title)
            .subtitle(subtitle)
            .priority(BannerPriority::Low)
            .duration(3000),
    );
}

fn remove_files(paths: &[String]) {
    for p in paths {
        let _ = std::fs::remove_file(p);
    }
}

// ───────────── commands ─────────────

pub fn list(ctx: &AppCtx) -> Vec<ClipItem> {
    let n = ctx.settings.read().clipboard.history_size as usize;
    ctx.db.lock().clip_list(n + 200).unwrap_or_default()
}

/// Put an entry back on the clipboard (and move it to the top).
pub fn copy(ctx: &AppCtx, id: i64) -> bool {
    let Some(row) = ctx.db.lock().clip_get(id).ok().flatten() else { return false };
    let owner = win::msgloop::hwnd();
    let ok = match (row.kind, &row.text, &row.image_path) {
        (ClipKind::Files, Some(json), _) => {
            let files: Vec<String> = serde_json::from_str(json).unwrap_or_default();
            win::clipboard::write_files(owner, &files)
        }
        (ClipKind::Image, _, Some(path)) => {
            std::fs::read(path).map(|png| win::clipboard::write_image(owner, &png)).unwrap_or(false)
        }
        (_, Some(text), _) => win::clipboard::write_text(owner, text),
        _ => false,
    };
    if ok {
        ctx.clipboard.self_seq.store(win::clipboard::sequence(), Ordering::Relaxed);
        let _ = ctx.db.lock().clip_touch(row.id, time::now_ms());
        events::emit_overlay(&ctx.app, events::CLIPBOARD, ());
    }
    ok
}

/// Ash itself writes text to the clipboard (e.g. shelf "copy").
pub fn write_text(ctx: &AppCtx, text: &str) -> bool {
    let ok = win::clipboard::write_text(win::msgloop::hwnd(), text);
    if ok {
        ctx.clipboard.self_seq.store(win::clipboard::sequence(), Ordering::Relaxed);
    }
    ok
}

pub fn pin(ctx: &AppCtx, id: i64, pinned: bool) {
    let _ = ctx.db.lock().clip_set_pinned(id, pinned);
    events::emit_overlay(&ctx.app, events::CLIPBOARD, ());
}

pub fn delete(ctx: &AppCtx, id: i64) {
    if let Ok(Some(p)) = ctx.db.lock().clip_delete(id) {
        let _ = std::fs::remove_file(p);
    }
    events::emit_overlay(&ctx.app, events::CLIPBOARD, ());
}

pub fn clear(ctx: &AppCtx) {
    if let Ok(files) = ctx.db.lock().clip_clear_unpinned() {
        remove_files(&files);
    }
    events::emit_overlay(&ctx.app, events::CLIPBOARD, ());
}

pub fn apply_settings(ctx: &AppCtx) {
    let n = ctx.settings.read().clipboard.history_size as usize;
    if let Ok(files) = ctx.db.lock().clip_prune(n) {
        remove_files(&files);
    }
    events::emit_overlay(&ctx.app, events::CLIPBOARD, ());
}

/// The last text you copied, in full (for "Explain", "Translate"…).
pub fn last_text(ctx: &AppCtx) -> Option<String> {
    let db = ctx.db.lock();
    let item = db.clip_list(30).ok()?.into_iter().filter(|c| matches!(c.kind, ClipKind::Text | ClipKind::Link)).max_by_key(|c| c.created_at)?;
    db.clip_get(item.id).ok()??.text
}
