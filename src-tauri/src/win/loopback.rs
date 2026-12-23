//! Listens to what the default speakers are playing (never the microphone),
//! so the bars and eyes can move with it. Samples go straight to the
//! analyser and are dropped.

use windows::Win32::Media::Audio::{
    eMultimedia, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT,
    AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};

pub struct Loopback {
    client: IAudioClient,
    capture: IAudioCaptureClient,
    pub rate: u32,
    channels: usize,
    float: bool,
    bytes: usize,
}

impl Loopback {
    pub fn open() -> windows::core::Result<Loopback> {
        unsafe {
            let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let client: IAudioClient = e.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate(CLSCTX_ALL, None)?;
            let format = client.GetMixFormat()?;
            let f: WAVEFORMATEX = std::ptr::read_unaligned(format);
            // 3 = float, either directly or as the first part of an extensible format's id.
            let float = f.wFormatTag == 3
                || (f.wFormatTag == 0xFFFE && std::ptr::read_unaligned(format as *const WAVEFORMATEXTENSIBLE).SubFormat.data1 == 3);
            let r = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, format, None);
            CoTaskMemFree(Some(format as *const _));
            r?;
            let capture: IAudioCaptureClient = client.GetService()?;
            client.Start()?;
            Ok(Loopback {
                client,
                capture,
                rate: f.nSamplesPerSec,
                channels: f.nChannels.max(1) as usize,
                float,
                bytes: (f.wBitsPerSample / 8).max(1) as usize,
            })
        }
    }

    /// Everything played since the last call, as mono samples. An error means
    /// the speakers changed: open again.
    pub fn read(&self, out: &mut Vec<f32>) -> windows::core::Result<()> {
        unsafe {
            while self.capture.GetNextPacketSize()? > 0 {
                let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0u32, 0u32);
                self.capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() {
                    out.extend(std::iter::repeat_n(0.0, frames as usize));
                } else {
                    let all = std::slice::from_raw_parts(data, frames as usize * self.channels * self.bytes);
                    for frame in all.chunks_exact(self.channels * self.bytes) {
                        // Front left and right carry the music.
                        let n = self.channels.min(2);
                        let sum: f32 = frame.chunks_exact(self.bytes).take(n).map(|s| self.sample(s)).sum();
                        out.push(sum / n as f32);
                    }
                }
                self.capture.ReleaseBuffer(frames)?;
            }
        }
        Ok(())
    }

    fn sample(&self, b: &[u8]) -> f32 {
        match (self.float, b) {
            (true, &[a, b, c, d]) => f32::from_le_bytes([a, b, c, d]),
            (false, &[a, b]) => i16::from_le_bytes([a, b]) as f32 / 32_768.0,
            (false, &[a, b, c]) => i32::from_le_bytes([0, a, b, c]) as f32 / 2_147_483_648.0,
            (false, &[a, b, c, d]) => i32::from_le_bytes([a, b, c, d]) as f32 / 2_147_483_648.0,
            _ => 0.0,
        }
    }
}

impl Drop for Loopback {
    fn drop(&mut self) {
        let _ = unsafe { self.client.Stop() };
    }
}
