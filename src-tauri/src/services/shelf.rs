//! Shelf: drop files, links, text or images on the pill to keep them handy.
//! Files are kept as references; text, links and images as copies.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use ash_core::clipboard::classify_text;
use ash_core::db::NewShelfItem;
use ash_core::mood::Pulse;
use ash_core::types::{ClipKind, DropEvent, DropPhase, ShelfItem, ShelfKind};
use ash_core::{imaging, time};
use parking_lot::Mutex;

use crate::ctx::{self, AppCtx};
use crate::win::drop::{DropMsg, Dropped};
use crate::win::foreground::file_name;
use crate::{events, win};

pub struct ShelfService {
    last_over: Mutex<(Instant, i32, i32)>,
}

impl Default for ShelfService {
    fn default() -> Self {
        Self { last_over: Mutex::new((Instant::now(), 0, 0)) }
    }
}

const IMAGE_EXT: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tif", "tiff"];

/// Register the native drop target on the overlay. Must run on the main thread.
pub fn register_drop_target(ctx: Arc<AppCtx>) {
    let hwnd = ctx.overlay.hwnd();
    if hwnd == 0 {
        return;
    }
    let handler_ctx = ctx.clone();
    let n = win::drop::register(hwnd, Arc::new(move |msg| handle(&handler_ctx, msg)));
    log::info!("drop target registered on {n} window(s)");
}

fn emit(ctx: &AppCtx, phase: DropPhase, sx: i32, sy: i32, kinds: Vec<String>, caught: u32) {
    let (x, y) = ctx.overlay.to_logical(sx, sy);
    events::emit_overlay(&ctx.app, events::DROP, DropEvent { phase, x, y, kinds, caught });
}

fn handle(ctx: &Arc<AppCtx>, msg: DropMsg) -> bool {
    match msg {
        DropMsg::Enter { x, y, kinds } => {
            if ctx.overlay.internal_drag() {
                return false;
            }
            emit(ctx, DropPhase::Enter, x, y, kinds, 0);
        }
        DropMsg::Over { x, y } => {
            let mut last = ctx.shelf.last_over.lock();
            if (x, y) != (last.1, last.2) && last.0.elapsed() >= Duration::from_millis(16) {
                *last = (Instant::now(), x, y);
                drop(last);
                emit(ctx, DropPhase::Over, x, y, vec![], 0);
            }
        }
        DropMsg::Leave => emit(ctx, DropPhase::Leave, 0, 0, vec![], 0),
        DropMsg::Drop { x, y, items } => {
            if let [Dropped::Files(paths)] = items.as_slice() {
                if super::files::dropped(ctx, paths.clone()) {
                    emit(ctx, DropPhase::Drop, x, y, vec![], 0);
                    return true;
                }
            }
            let count: u32 = items
                .iter()
                .map(|i| match i {
                    Dropped::Files(f) => f.len() as u32,
                    _ => 1,
                })
                .sum();
            emit(ctx, DropPhase::Drop, x, y, vec![], count);
            let ctx = ctx.clone();
            // Thumbnails and copies happen off the UI thread.
            ctx::spawn("shelf-ingest", move || {
                let added = ingest(&ctx, items);
                if added > 0 {
                    ctx.mood.pulse(Pulse::Happy);
                }
                events::emit_overlay(&ctx.app, events::SHELF, ());
            });
        }
    }
    true
}

/// Add dropped things to the shelf. Returns how many items were stored.
pub fn ingest(ctx: &AppCtx, items: Vec<Dropped>) -> usize {
    let now = time::now_ms();
    let mut new_items = vec![];
    for item in items {
        match item {
            Dropped::Files(paths) => {
                for p in paths {
                    if let Some(i) = file_item(&p, now) {
                        new_items.push(i);
                    }
                }
            }
            Dropped::Url(url) => new_items.push(text_item(url, now)),
            Dropped::Text(text) => new_items.push(text_item(text, now)),
            Dropped::Png(png) => new_items.extend(image_item(ctx, &png, None, now)),
            Dropped::Dib(dib) => {
                if let Some(img) = imaging::decode_dib(&dib) {
                    if let Some(png) = imaging::encode_png(&img) {
                        new_items.extend(image_item(ctx, &png, Some(img), now));
                    }
                }
            }
        }
    }
    let db = ctx.db.lock();
    new_items.iter().filter(|i| db.shelf_add(i).is_ok()).count()
}

fn file_item(path: &str, now: i64) -> Option<NewShelfItem> {
    let meta = std::fs::metadata(path).ok()?;
    let is_dir = meta.is_dir();
    let ext = Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let thumb = if !is_dir && IMAGE_EXT.contains(&ext.as_str()) && meta.len() < 40 * 1024 * 1024 {
        std::fs::read(path).ok().and_then(|b| imaging::decode(&b)).and_then(|i| imaging::thumbnail_data_url(&i, 160))
    } else {
        None
    };
    let thumb = thumb.or_else(|| win::icons::file_icon_png(path).map(|png| imaging::data_url("image/png", &png)));
    Some(NewShelfItem {
        kind: if is_dir { ShelfKind::Folder } else { ShelfKind::File },
        name: file_name(path),
        path: Some(path.to_string()),
        text: None,
        thumb,
        size: (!is_dir).then_some(meta.len()),
        owned: false,
        created_ms: now,
    })
}

fn text_item(text: String, now: i64) -> NewShelfItem {
    let is_link = classify_text(&text).kind == ClipKind::Link;
    let trimmed = text.trim().to_string();
    let name = if is_link {
        let rest = trimmed.split("://").nth(1).unwrap_or(&trimmed);
        rest.split('/').next().unwrap_or(rest).trim_start_matches("www.").to_string()
    } else {
        let first = trimmed.lines().next().unwrap_or("").trim();
        let mut n: String = first.chars().take(60).collect();
        if first.chars().count() > 60 {
            n.push('…');
        }
        n
    };
    NewShelfItem {
        kind: if is_link { ShelfKind::Link } else { ShelfKind::Text },
        name,
        path: None,
        text: Some(if is_link { trimmed } else { text }),
        thumb: None,
        size: None,
        owned: false,
        created_ms: now,
    }
}

fn image_item(
    ctx: &AppCtx,
    png: &[u8],
    decoded: Option<imaging::image::DynamicImage>,
    now: i64,
) -> Option<NewShelfItem> {
    let img = decoded.or_else(|| imaging::decode(png))?;
    let path = ctx.paths.shelf.join(format!("image-{now}.png"));
    std::fs::write(&path, png).ok()?;
    Some(NewShelfItem {
        kind: ShelfKind::Image,
        name: format!("Image {}", chrono::Local::now().format("%H:%M")),
        path: Some(path.to_string_lossy().into_owned()),
        text: None,
        thumb: imaging::thumbnail_data_url(&img, 160),
        size: Some(png.len() as u64),
        owned: true,
        created_ms: now,
    })
}

// ───────────── commands ─────────────

pub fn list(ctx: &AppCtx) -> Vec<ShelfItem> {
    ctx.db.lock().shelf_list().unwrap_or_default()
}

pub fn remove(ctx: &AppCtx, id: i64) {
    if let Ok(Some(owned)) = ctx.db.lock().shelf_remove(id) {
        let _ = std::fs::remove_file(owned);
    }
    events::emit_overlay(&ctx.app, events::SHELF, ());
}

pub fn clear(ctx: &AppCtx) {
    if let Ok(files) = ctx.db.lock().clear(ash_core::db::ClearScope::Shelf) {
        for f in files {
            let _ = std::fs::remove_file(f);
        }
    }
    events::emit_overlay(&ctx.app, events::SHELF, ());
}

/// Copy a shelf item to the clipboard.
pub fn copy(ctx: &AppCtx, id: i64) -> bool {
    let Some(item) = list(ctx).into_iter().find(|i| i.id == id) else { return false };
    let owner = win::msgloop::hwnd();
    match item.kind {
        ShelfKind::Text | ShelfKind::Link => {
            item.text.as_deref().is_some_and(|t| super::clipboard::write_text(ctx, t))
        }
        ShelfKind::Image => item
            .path
            .and_then(|p| std::fs::read(p).ok())
            .is_some_and(|png| win::clipboard::write_image(owner, &png)),
        ShelfKind::File | ShelfKind::Folder => {
            item.path.is_some_and(|p| win::clipboard::write_files(owner, &[p]))
        }
    }
}

/// Show a file in Explorer, or open a link in the default browser.
pub fn reveal(ctx: &AppCtx, id: i64) {
    let Some(item) = list(ctx).into_iter().find(|i| i.id == id) else { return };
    match (item.kind, item.path, item.text) {
        (ShelfKind::Link, _, Some(url)) if url.starts_with("http") || url.starts_with("mailto:") => {
            let _ = std::process::Command::new("explorer.exe").arg(url).spawn();
        }
        (_, Some(path), _) => {
            let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{path}")).spawn();
        }
        _ => {}
    }
}
