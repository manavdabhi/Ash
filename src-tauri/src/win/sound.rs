//! A soft local chime (bundled WAV, played asynchronously by Windows).

use windows::core::PCWSTR;
use windows::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};

static CHIME: &[u8] = include_bytes!("../../resources/chime.wav");

pub fn play_chime() {
    unsafe {
        // With SND_MEMORY the "name" is a pointer to the WAV image in memory.
        let _ = PlaySoundW(PCWSTR(CHIME.as_ptr() as *const u16), None, SND_MEMORY | SND_ASYNC | SND_NODEFAULT);
    }
}
