//! The Viewer's files. The page never names a path to read or write: it gets a
//! number for each file that you opened, and works with that.

use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;

use ash_core::files::{self, DefaultState, FileInfo, OtherApp, PlainSheet, RecentFile, Shelfmark};
use ash_core::time;
use parking_lot::Mutex;
use tauri::{AppHandle, Manager};

use crate::ctx::{self, AppCtx};
use crate::{events, hotkey, overlay, rest, win};

struct Open {
    path: PathBuf,
    /// Out of an archive or a download.
    loose: bool,
    /// As it was when it was read: someone else may write it too.
    modified: i64,
}

static OPEN: Mutex<Option<HashMap<u32, Open>>> = Mutex::new(None);
static NEXT: AtomicU32 = AtomicU32::new(1);
static MARKS: Mutex<Option<Shelfmark>> = Mutex::new(None);
/// Opened before the page was there to show them.
static WAITING: Mutex<Vec<FileInfo>> = Mutex::new(Vec::new());
static LISTENING: AtomicBool = AtomicBool::new(false);

/// How it was before the last save, for this many files.
const BACKUPS: usize = 30;
const READ_MOST: u64 = 1 << 30;

fn marks<R>(ctx: &AppCtx, change: bool, f: impl FnOnce(&mut Shelfmark) -> R) -> R {
    let mut m = MARKS.lock();
    let m = m.get_or_insert_with(|| std::fs::read(&ctx.paths.files).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default());
    let r = f(m);
    if change {
        let tmp = ctx.paths.files.with_extension("tmp");
        let wrote = serde_json::to_vec(m).map_err(std::io::Error::other).and_then(|b| std::fs::write(&tmp, b)).and_then(|()| std::fs::rename(&tmp, &ctx.paths.files));
        if let Err(e) = wrote {
            log::warn!("files: the list couldn't be saved: {e}");
        }
    }
    r
}

fn modified(p: &Path) -> i64 {
    let t = std::fs::metadata(p).and_then(|m| m.modified()).ok();
    t.and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as i64)
}

fn backup(ctx: &AppCtx, p: &Path) -> PathBuf {
    ctx.paths.backups.join(files::key(&p.to_string_lossy()))
}

fn info(ctx: &AppCtx, id: u32, mark: Option<String>) -> Result<FileInfo, String> {
    let (path, loose) = {
        let open = OPEN.lock();
        let o = open.as_ref().and_then(|m| m.get(&id)).ok_or("This file isn't open any more")?;
        (o.path.clone(), o.loose)
    };
    let meta = std::fs::metadata(&path).map_err(|_| "This file isn't there any more".to_string())?;
    let text = path.to_string_lossy().into_owned();
    let (folder, name) = files::split(&text);
    Ok(FileInfo { id, ext: files::ext(&name), name, folder, size: meta.len(), modified: modified(&path), read_only: meta.permissions().readonly(), loose, undo: backup(ctx, &path).is_file(), mark, path: text })
}

fn path_of(id: u32) -> Result<PathBuf, String> {
    OPEN.lock().as_ref().and_then(|m| m.get(&id)).map(|o| o.path.clone()).ok_or_else(|| "This file isn't open any more".into())
}

fn open(ctx: &AppCtx, path: PathBuf, loose: bool) -> Result<FileInfo, String> {
    if !path.is_file() {
        return Err(if path.is_dir() { "That's a folder; open a file in it.".into() } else { "This file isn't there any more".into() });
    }
    let text = path.to_string_lossy().into_owned();
    let known = OPEN.lock().get_or_insert_default().iter().find(|(_, o)| files::same_path(&o.path.to_string_lossy(), &text)).map(|(id, _)| *id);
    let id = known.unwrap_or_else(|| {
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let modified = modified(&path);
        OPEN.lock().get_or_insert_default().insert(id, Open { path, loose, modified });
        id
    });
    let mark = if loose { None } else { marks(ctx, true, |m| m.opened(&text, time::now_ms()).mark.clone()) };
    info(ctx, id, mark)
}

// ───────────── ways in ─────────────

pub fn pick(ctx: &AppCtx, paths: Vec<PathBuf>) -> Vec<FileInfo> {
    paths.into_iter().filter_map(|p| open(ctx, p, false).ok()).collect()
}

/// One that was open before, or is on the shelf.
pub fn again(ctx: &AppCtx, path: &str) -> Result<FileInfo, String> {
    let known = marks(ctx, false, |m| m.recent.iter().any(|r| files::same_path(&r.path, path)));
    if !known && !ctx.db.lock().shelf_list().is_ok_and(|l| l.iter().any(|i| i.path.as_deref() == Some(path))) {
        return Err("This file isn't there any more".into());
    }
    open(ctx, path.into(), false)
}

/// Ash was started again: with a file ("open with Ash"), or just so.
pub fn from_args(app: &AppHandle, args: Vec<String>) {
    let files = paths_in(args);
    if files.is_empty() {
        return hotkey::toggle(app);
    }
    let app = app.clone();
    ctx::spawn("open-files", move || {
        let Some(c) = ctx::get() else { return };
        came(&app, c, files);
    });
}

fn paths_in(args: Vec<String>) -> Vec<PathBuf> {
    args.into_iter().skip(1).filter(|a| !a.starts_with("--")).map(PathBuf::from).filter(|p| p.is_absolute() && p.is_file()).take(20).collect()
}

/// Files that Windows gave to Ash.
fn came(app: &AppHandle, ctx: &Arc<AppCtx>, paths: Vec<PathBuf>) {
    let inside = super::hosted::showing() || super::pages::showing();
    let only_inside = marks(ctx, false, |m| m.only_inside);
    let mine: Vec<PathBuf> = paths
        .into_iter()
        // From an app outside Ash: its usual app has it, if that's what you want.
        .filter(|p| inside || !only_inside || !win::assoc::open_other(&p.to_string_lossy(), &files::ext(&p.to_string_lossy()), None))
        .collect();
    if !mine.is_empty() {
        show(app, ctx, pick(ctx, mine));
    }
}

/// Open the card with these files on it.
pub fn show(app: &AppHandle, ctx: &Arc<AppCtx>, files: Vec<FileInfo>) {
    if files.is_empty() {
        return;
    }
    if !LISTENING.load(Ordering::Acquire) {
        WAITING.lock().extend(files);
        return;
    }
    rest::wake(ctx);
    overlay::set_expanded(ctx, true);
    events::emit_overlay(app, events::FILES, files);
}

/// The page is there: whatever waited for it.
pub fn waiting() -> Vec<FileInfo> {
    LISTENING.store(true, Ordering::Release);
    std::mem::take(&mut *WAITING.lock())
}

/// The Viewer is on the card: files dropped now are for it, not for the Tray.
static HERE: AtomicBool = AtomicBool::new(false);

pub fn here(on: bool) {
    HERE.store(on, Ordering::Release);
}

pub fn dropped(ctx: &Arc<AppCtx>, paths: Vec<String>) -> bool {
    if !HERE.load(Ordering::Acquire) || !ctx.overlay.is_expanded() {
        return false;
    }
    let ctx = ctx.clone();
    ctx::spawn("open-files", move || {
        let files = pick(&ctx, paths.into_iter().map(PathBuf::from).take(20).collect());
        show(&ctx.app.clone(), &ctx, files);
    });
    true
}

/// Something was downloaded on a page in Ash.
pub fn downloaded(app: &AppHandle, path: PathBuf) {
    if !files::viewable(&files::ext(&path.to_string_lossy())) {
        return;
    }
    let app = app.clone();
    ctx::spawn("open-files", move || {
        let Some(c) = ctx::get() else { return };
        match open(c, path, false) {
            Ok(f) => show(&app, c, vec![f]),
            Err(e) => log::info!("files: a download couldn't be opened: {e}"),
        }
    });
}

pub fn start(ctx: &Arc<AppCtx>) {
    let c = ctx.clone();
    ctx::spawn("files", move || {
        let first = pick(&c, paths_in(std::env::args().collect()));
        if !first.is_empty() {
            show(&c.app.clone(), &c, first);
        }
        let _ = std::fs::remove_dir_all(temp());
        if !cfg!(debug_assertions) {
            win::assoc::register(&files::offered());
        }
    });
}

// ───────────── reading and writing ─────────────

pub fn read(id: u32, from: u64, len: u64) -> Result<Vec<u8>, String> {
    let mut f = std::fs::File::open(path_of(id)?).map_err(|e| format!("It can't be read: {e}"))?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    let len = len.min(size.saturating_sub(from));
    if len > READ_MOST {
        return Err("This file is too large to read at once.".into());
    }
    let mut out = Vec::with_capacity(len as usize);
    f.seek(SeekFrom::Start(from)).and_then(|_| f.take(len).read_to_end(&mut out)).map_err(|e| format!("It can't be read: {e}"))?;
    Ok(out)
}

fn put(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".ash-tmp");
    let tmp = PathBuf::from(tmp);
    // Written beside it first: it's either the old file or the new one, never half.
    std::fs::write(&tmp, bytes).and_then(|()| std::fs::rename(&tmp, path)).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("It couldn't be saved: {e}")
    })
}

/// Save over the file. "changed": something else wrote to it since.
pub fn save(ctx: &AppCtx, id: u32, bytes: &[u8], anyway: bool) -> Result<FileInfo, String> {
    let path = path_of(id)?;
    let seen = OPEN.lock().as_ref().and_then(|m| m.get(&id)).map_or(0, |o| o.modified);
    if !anyway && path.exists() && modified(&path) != seen {
        return Err("changed".into());
    }
    if path.exists() {
        std::fs::copy(&path, backup(ctx, &path)).map_err(|e| format!("The old version couldn't be kept, so nothing was saved: {e}"))?;
        tidy(ctx);
    }
    put(&path, bytes)?;
    wrote(ctx, id, &path)
}

fn wrote(ctx: &AppCtx, id: u32, path: &Path) -> Result<FileInfo, String> {
    if let Some(o) = OPEN.lock().as_mut().and_then(|m| m.get_mut(&id)) {
        o.modified = modified(path);
    }
    info(ctx, id, None)
}

/// Back to how it was before it was saved (and forth again).
pub fn undo(ctx: &AppCtx, id: u32) -> Result<FileInfo, String> {
    let path = path_of(id)?;
    let b = backup(ctx, &path);
    let old = std::fs::read(&b).map_err(|_| "There's no earlier version".to_string())?;
    let now = std::fs::read(&path).map_err(|e| e.to_string())?;
    put(&path, &old)?;
    let _ = std::fs::write(&b, now);
    wrote(ctx, id, &path)
}

fn tidy(ctx: &AppCtx) {
    let Ok(dir) = std::fs::read_dir(&ctx.paths.backups) else { return };
    let mut all: Vec<(i64, PathBuf)> = dir.flatten().map(|e| (modified(&e.path()), e.path())).collect();
    all.sort();
    while all.len() > BACKUPS {
        let _ = std::fs::remove_file(all.remove(0).1);
    }
}

/// Written somewhere new; that's the open file from now on.
pub fn saved_as(ctx: &AppCtx, path: PathBuf, bytes: &[u8]) -> Result<FileInfo, String> {
    put(&path, bytes)?;
    let f = open(ctx, path.clone(), false)?;
    wrote(ctx, f.id, &path)
}

/// Where its own folder is (not the one for unpacked things).
pub fn folder_of(id: u32) -> Option<PathBuf> {
    OPEN.lock().as_ref().and_then(|m| m.get(&id)).filter(|o| !o.loose).and_then(|o| Some(o.path.parent()?.to_path_buf()))
}

pub fn close(id: u32) {
    if let Some(m) = OPEN.lock().as_mut() {
        m.remove(&id);
    }
}

// ───────────── around the file ─────────────

pub fn recent(ctx: &AppCtx) -> Vec<RecentFile> {
    marks(ctx, false, |m| m.recent.clone())
}

pub fn forget(ctx: &AppCtx, path: Option<&str>) {
    marks(ctx, true, |m| m.forget(path));
    if path.is_none() {
        if let Ok(d) = std::fs::read_dir(&ctx.paths.backups) {
            d.flatten().for_each(|e| drop(std::fs::remove_file(e.path())));
        }
    }
}

pub fn mark(ctx: &AppCtx, id: u32, mark: Option<String>, cover: Option<String>, read: f64) -> Result<(), String> {
    let path = path_of(id)?.to_string_lossy().into_owned();
    marks(ctx, true, |m| m.mark(&path, mark, cover, read));
    Ok(())
}

/// The next (or the one before) of its kind in the same folder.
pub fn next(ctx: &AppCtx, id: u32, step: i32, look: bool) -> Result<Option<FileInfo>, String> {
    let path = path_of(id)?;
    let (Some(dir), Some(name)) = (path.parent(), path.file_name()) else { return Ok(None) };
    let names = std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    let Some(n) = files::neighbour(names, &name.to_string_lossy(), step) else { return Ok(None) };
    let to = dir.join(&n);
    if look {
        // Only its name, for the button.
        let text = to.to_string_lossy().into_owned();
        let (folder, name) = files::split(&text);
        return Ok(Some(FileInfo { id: 0, ext: files::ext(&name), name, folder, size: 0, modified: 0, read_only: true, loose: false, undo: false, mark: None, path: text }));
    }
    open(ctx, to, false).map(Some)
}

pub fn reveal(id: u32) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let path = path_of(id)?;
    std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", path.display())).spawn().map(drop).map_err(|e| e.to_string())
}

pub fn apps(id: u32) -> Result<Vec<OtherApp>, String> {
    let ext = files::ext(&path_of(id)?.to_string_lossy());
    Ok(win::assoc::others(&ext).into_iter().map(|(name, id)| OtherApp { name, id }).collect())
}

pub fn open_with(id: u32, app: Option<String>) -> Result<(), String> {
    let path = path_of(id)?.to_string_lossy().into_owned();
    win::assoc::open_other(&path, &files::ext(&path), app.as_deref()).then_some(()).ok_or_else(|| "No other app on this PC opens it.".into())
}

pub fn tray(ctx: &AppCtx, id: u32) -> Result<(), String> {
    let path = path_of(id)?.to_string_lossy().into_owned();
    super::shelf::ingest(ctx, vec![win::drop::Dropped::Files(vec![path])]);
    events::emit_overlay(&ctx.app, events::SHELF, ());
    Ok(())
}

/// Films and music are played from the disk, not read into memory first.
pub fn stream(app: &AppHandle, id: u32) -> Result<String, String> {
    let path = path_of(id)?;
    app.asset_protocol_scope().allow_file(&path).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

pub fn sheets(id: u32) -> Result<Vec<PlainSheet>, String> {
    files::sheets(read(id, 0, u64::MAX)?)
}

pub fn picture(id: u32) -> Result<Vec<u8>, String> {
    win::assoc::picture(&path_of(id)?.to_string_lossy(), 2048).ok_or_else(|| "Windows has no picture of it.".into())
}

// ───────────── archives ─────────────

fn temp() -> PathBuf {
    std::env::temp_dir().join("Ash-viewer")
}

/// Something out of an archive, to look at.
pub fn from_bytes(ctx: &AppCtx, name: &str, bytes: &[u8]) -> Result<FileInfo, String> {
    let dir = temp().join(NEXT.fetch_add(1, Ordering::Relaxed).to_string());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(|e| format!("It couldn't be unpacked: {e}"))?;
    open(ctx, path, true)
}

fn unpacked_dir(id: u32) -> Result<PathBuf, String> {
    let path = path_of(id)?;
    Ok(temp().join(format!("a{}-{}", files::key(&path.to_string_lossy()), modified(&path))))
}

/// .rar, .7z and the like: Windows' own `tar` knows them. Names of what's in it.
pub fn unpack(id: u32) -> Result<Vec<(String, u64)>, String> {
    use std::os::windows::process::CommandExt;
    let path = path_of(id)?;
    let dir = unpacked_dir(id)?;
    if !dir.is_dir() {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let root = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| "C:\\Windows".into());
        let done = std::process::Command::new(root.join("System32").join("tar.exe")).arg("-xf").arg(&path).arg("-C").arg(&dir).creation_flags(0x0800_0000).output().map_err(|e| format!("It couldn't be unpacked: {e}"))?;
        if !done.status.success() && walk(&dir, &dir).is_empty() {
            let _ = std::fs::remove_dir_all(&dir);
            log::info!("files: tar: {}", String::from_utf8_lossy(&done.stderr).lines().next().unwrap_or_default());
            return Err("Windows can't unpack this one (it may have a password, or this Windows is too old for its kind).".into());
        }
    }
    Ok(walk(&dir, &dir))
}

fn walk(root: &Path, dir: &Path) -> Vec<(String, u64)> {
    let mut out = vec![];
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        // Links could lead anywhere.
        let Ok(t) = e.file_type() else { continue };
        if t.is_dir() {
            out.extend(walk(root, &e.path()));
        } else if t.is_file() {
            if let Ok(r) = e.path().strip_prefix(root) {
                out.push((r.to_string_lossy().replace('\\', "/"), e.metadata().map_or(0, |m| m.len())));
            }
        }
        if out.len() > 20_000 {
            break;
        }
    }
    out
}

pub fn unpacked(id: u32, name: &str) -> Result<Vec<u8>, String> {
    let dir = unpacked_dir(id)?;
    // Only what's really in there.
    let (name, _) = walk(&dir, &dir).into_iter().find(|(n, _)| n == name).ok_or("That isn't in it")?;
    std::fs::read(dir.join(name)).map_err(|e| e.to_string())
}

// ───────────── the default app ─────────────

pub fn default_state(ctx: &AppCtx, everywhere: Option<bool>) -> DefaultState {
    let only = match everywhere {
        Some(e) => marks(ctx, true, |m| {
            m.only_inside = !e;
            !e
        }),
        None => marks(ctx, false, |m| m.only_inside),
    };
    let all = files::offered();
    DefaultState { mine: all.iter().filter(|e| win::assoc::is_mine(e)).map(|e| e.to_string()).collect(), all: all.iter().map(|e| e.to_string()).collect(), everywhere: !only }
}

/// Windows' own page, at Ash.
pub fn default_open() {
    win::assoc::register(&files::offered());
    win::shell::open_url("ms-settings:defaultapps?registeredAppUser=Ash");
}
