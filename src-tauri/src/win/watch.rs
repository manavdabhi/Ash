//! Hear about new and changed files in one folder. The thread sleeps inside
//! Windows until something happens (the usual crate for this wakes up ten
//! times a second per folder).

use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, ReadDirectoryChangesW, FILE_ACTION, FILE_ACTION_REMOVED, FILE_ACTION_RENAMED_OLD_NAME,
    FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_NOTIFY_CHANGE, FILE_NOTIFY_CHANGE_FILE_NAME,
    FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE, FILE_NOTIFY_INFORMATION, FILE_SHARE_DELETE, FILE_SHARE_READ,
    FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows::Win32::System::IO::CancelSynchronousIo;

use super::{pcwstr, wide};

/// Stops watching when dropped.
pub struct FolderWatch {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

/// Which changes to report.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum What {
    /// Files that appear or get a new name.
    Names,
    /// Those, and files being written to.
    Writes,
}

struct Dir(HANDLE);
// A file handle may be used from any thread.
unsafe impl Send for Dir {}

/// Call `on` with the file's path. Several quick changes may arrive as one;
/// `None` means there were too many to list.
pub fn folder(dir: &Path, what: What, on: impl Fn(Option<PathBuf>) + Send + 'static) -> Result<FolderWatch, String> {
    let handle = unsafe {
        CreateFileW(
            pcwstr(&wide(&dir.to_string_lossy())),
            FILE_LIST_DIRECTORY.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
            None,
        )
    }
    .map_err(|e| e.to_string())?;
    let filter = match what {
        What::Names => FILE_NOTIFY_CHANGE_FILE_NAME,
        What::Writes => FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_SIZE,
    };
    let stop = Arc::new(AtomicBool::new(false));
    let (dir, stopped, handle) = (dir.to_path_buf(), stop.clone(), Dir(handle));
    let thread = std::thread::Builder::new()
        .name("folder-watch".into())
        .spawn(move || {
            let handle = handle;
            run(&dir, handle.0, filter, &stopped, on);
            let _ = unsafe { CloseHandle(handle.0) };
        })
        .map_err(|e| e.to_string())?;
    Ok(FolderWatch { stop, thread: Some(thread) })
}

fn run(dir: &Path, handle: HANDLE, filter: FILE_NOTIFY_CHANGE, stop: &AtomicBool, on: impl Fn(Option<PathBuf>)) {
    // u32s: Windows wants the buffer aligned.
    let mut buf = vec![0u32; 4096];
    while !stop.load(Ordering::Relaxed) {
        let mut len = 0u32;
        let res = unsafe {
            ReadDirectoryChangesW(
                handle,
                buf.as_mut_ptr() as *mut _,
                (buf.len() * 4) as u32,
                false,
                filter,
                Some(&mut len),
                None,
                None,
            )
        };
        if stop.load(Ordering::Relaxed) {
            return;
        }
        if let Err(e) = res {
            // The folder is gone, or the drive is.
            log::warn!("stopped watching {}: {e}", dir.display());
            return;
        }
        if len == 0 {
            on(None);
            continue;
        }
        let bytes = unsafe { std::slice::from_raw_parts(buf.as_ptr() as *const u8, (len as usize).min(buf.len() * 4)) };
        for (action, name) in records(bytes) {
            if action != FILE_ACTION_REMOVED && action != FILE_ACTION_RENAMED_OLD_NAME {
                on(Some(dir.join(name)));
            }
        }
    }
}

/// Walk the variable-length records Windows wrote.
fn records(mut b: &[u8]) -> Vec<(FILE_ACTION, String)> {
    const HEAD: usize = std::mem::offset_of!(FILE_NOTIFY_INFORMATION, FileName);
    let mut out = vec![];
    while b.len() >= HEAD {
        let u = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
        let (next, action, len) = (u(0) as usize, u(4), u(8) as usize);
        let Some(name) = b.get(HEAD..HEAD + len) else { break };
        let name: Vec<u16> = name.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        out.push((FILE_ACTION(action), String::from_utf16_lossy(&name)));
        if next == 0 || next > b.len() {
            break;
        }
        b = &b[next..];
    }
    out
}

impl Drop for FolderWatch {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        let Some(t) = self.thread.take() else { return };
        // Usually it's waiting inside Windows; if it was just between two
        // waits, try again.
        for _ in 0..20 {
            if t.is_finished() {
                return;
            }
            let _ = unsafe { CancelSynchronousIo(HANDLE(t.as_raw_handle())) };
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}
