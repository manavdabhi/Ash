//! Listens to what the default speakers are playing (never the microphone),
//! so the bars and eyes can move with it. Samples go straight to the
//! analyser and are dropped.

use std::mem::ManuallyDrop;
use std::sync::mpsc::{channel, Sender};
use std::time::Duration;

use windows::core::{implement, Interface, IUnknown, HRESULT};
use windows::Win32::Foundation::E_FAIL;
use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, ActivateAudioInterfaceAsync, IActivateAudioInterfaceAsyncOperation, IActivateAudioInterfaceCompletionHandler,
    IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
    AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, AUDIOCLIENT_ACTIVATION_PARAMS,
    AUDIOCLIENT_ACTIVATION_PARAMS_0, AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS,
    PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE, VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
};
use windows::Win32::System::Com::StructuredStorage::{PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, BLOB, CLSCTX_ALL};
use windows::Win32::System::Variant::VT_BLOB;

fn speakers() -> windows::core::Result<IMMDevice> {
    unsafe {
        let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        e.GetDefaultAudioEndpoint(eRender, eMultimedia)
    }
}

/// How loud the speakers are right now (0 to 1), by Windows' own meter.
pub fn meter() -> f32 {
    let peak = || unsafe { speakers()?.Activate::<IAudioMeterInformation>(CLSCTX_ALL, None)?.GetPeakValue() };
    peak().unwrap_or(0.0)
}

/// Tells the waiting thread that Windows is done.
#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Done(Sender<()>);

impl IActivateAudioInterfaceCompletionHandler_Impl for Done_Impl {
    fn ActivateCompleted(&self, _: windows::core::Ref<IActivateAudioInterfaceAsyncOperation>) -> windows::core::Result<()> {
        let _ = self.0.send(());
        Ok(())
    }
}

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
            let client: IAudioClient = speakers()?.Activate(CLSCTX_ALL, None)?;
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

    /// The same, taken from the apps on their way to the speakers. For sound
    /// cards whose driver only hands out silence (Windows 10 2004 or newer).
    pub fn open_apps() -> windows::core::Result<Loopback> {
        const RATE: u32 = 48_000;
        unsafe {
            let mut what = AUDIOCLIENT_ACTIVATION_PARAMS {
                ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
                Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
                    ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                        TargetProcessId: std::process::id(),
                        ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE,
                    },
                },
            };
            let blob = BLOB { cbSize: std::mem::size_of_val(&what) as u32, pBlobData: &mut what as *mut _ as *mut u8 };
            // Points at `what`, so it must not be freed as a PROPVARIANT would be.
            let params = ManuallyDrop::new(PROPVARIANT {
                Anonymous: PROPVARIANT_0 {
                    Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 { vt: VT_BLOB, Anonymous: PROPVARIANT_0_0_0 { blob }, ..Default::default() }),
                },
            });
            let (tx, rx) = channel();
            let handler: IActivateAudioInterfaceCompletionHandler = Done(tx).into();
            let op = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*params), &handler)?;
            rx.recv_timeout(Duration::from_secs(3)).map_err(|_| windows::core::Error::from(E_FAIL))?;
            let (mut result, mut client): (HRESULT, Option<IUnknown>) = (E_FAIL, None);
            op.GetActivateResult(&mut result, &mut client)?;
            result.ok()?;
            let client: IAudioClient = client.ok_or(windows::core::Error::from(E_FAIL))?.cast()?;
            let f = WAVEFORMATEX {
                wFormatTag: 3,
                nChannels: 2,
                nSamplesPerSec: RATE,
                nAvgBytesPerSec: RATE * 8,
                nBlockAlign: 8,
                wBitsPerSample: 32,
                cbSize: 0,
            };
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, &f, None)?;
            let capture: IAudioCaptureClient = client.GetService()?;
            client.Start()?;
            Ok(Loopback { client, capture, rate: RATE, channels: 2, float: true, bytes: 4 })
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
