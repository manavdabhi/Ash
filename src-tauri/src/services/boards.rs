//! The Artboard's boards: a file each, written when they change.

use std::path::PathBuf;

use crate::ctx::AppCtx;

const ORDER: &str = "order.json";
/// With pictures on it a board can get large, but not this large.
const MOST: usize = 80 << 20;

fn file(ctx: &AppCtx, id: &str) -> Result<PathBuf, String> {
    let ok = !id.is_empty() && id.len() <= 40 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    ok.then(|| ctx.paths.boards.join(format!("{id}.json"))).ok_or_else(|| "That's not a board".into())
}

fn write(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, bytes).and_then(|()| std::fs::rename(&tmp, path)).map_err(|e| format!("Couldn't be saved: {e}"))
}

/// All boards, in the order you gave them.
pub fn list(ctx: &AppCtx) -> Vec<String> {
    let order: Vec<String> = std::fs::read(ctx.paths.boards.join(ORDER)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let Ok(dir) = std::fs::read_dir(&ctx.paths.boards) else { return vec![] };
    let mut ids: Vec<String> = dir
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json") && p.file_name().is_some_and(|n| n != ORDER))
        .filter_map(|p| Some(p.file_stem()?.to_str()?.to_string()))
        .collect();
    ids.sort_by_key(|id| (order.iter().position(|o| o == id).unwrap_or(usize::MAX), id.clone()));
    ids.iter().filter_map(|id| std::fs::read_to_string(file(ctx, id).ok()?).ok()).collect()
}

pub fn save(ctx: &AppCtx, id: &str, text: &str) -> Result<(), String> {
    if text.len() > MOST {
        return Err("There's too much on this board to save it. Take a picture off.".into());
    }
    write(&file(ctx, id)?, text.as_bytes())
}

pub fn order(ctx: &AppCtx, ids: &[String]) -> Result<(), String> {
    write(&ctx.paths.boards.join(ORDER), &serde_json::to_vec(ids).map_err(|e| e.to_string())?)
}

pub fn delete(ctx: &AppCtx, id: &str) -> Result<(), String> {
    match std::fs::remove_file(file(ctx, id)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}
