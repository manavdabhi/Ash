//! The default speakers' volume: read, set, and a callback when it changes.

use ash_core::types::VolumeState;
use windows::core::{implement, PCWSTR};
use windows::Win32::Media::Audio::Endpoints::{
    IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl,
};
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, EDataFlow, ERole, IMMDeviceEnumerator, IMMNotificationClient, IMMNotificationClient_Impl,
    MMDeviceEnumerator, AUDIO_VOLUME_NOTIFICATION_DATA, DEVICE_STATE,
};
use windows::Win32::Foundation::PROPERTYKEY;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL};

#[implement(IMMNotificationClient)]
struct DeviceCallback(Box<dyn Fn() + Send + Sync>);

impl IMMNotificationClient_Impl for DeviceCallback_Impl {
    fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> windows::core::Result<()> {
        Ok(())
    }
    fn OnDeviceAdded(&self, _: &PCWSTR) -> windows::core::Result<()> {
        Ok(())
    }
    fn OnDeviceRemoved(&self, _: &PCWSTR) -> windows::core::Result<()> {
        Ok(())
    }
    fn OnDefaultDeviceChanged(&self, flow: EDataFlow, role: ERole, _: &PCWSTR) -> windows::core::Result<()> {
        if flow == eRender && role == eMultimedia {
            (self.0)();
        }
        Ok(())
    }
    fn OnPropertyValueChanged(&self, _: &PCWSTR, _: &PROPERTYKEY) -> windows::core::Result<()> {
        Ok(())
    }
}

/// Calls back when another output becomes the default. Keep the result alive.
pub fn watch_default(on_change: Box<dyn Fn() + Send + Sync>) -> Option<(IMMDeviceEnumerator, IMMNotificationClient)> {
    unsafe {
        let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let cb: IMMNotificationClient = DeviceCallback(on_change).into();
        e.RegisterEndpointNotificationCallback(&cb).ok()?;
        Some((e, cb))
    }
}

type OnChange = Box<dyn Fn(VolumeState) + Send + Sync>;

#[implement(IAudioEndpointVolumeCallback)]
struct Callback(OnChange);

impl IAudioEndpointVolumeCallback_Impl for Callback_Impl {
    fn OnNotify(&self, data: *mut AUDIO_VOLUME_NOTIFICATION_DATA) -> windows::core::Result<()> {
        if let Some(d) = unsafe { data.as_ref() } {
            (self.0)(VolumeState { level: percent(d.fMasterVolume), muted: d.bMuted.as_bool() });
        }
        Ok(())
    }
}

fn percent(v: f32) -> u8 {
    (v.clamp(0.0, 1.0) * 100.0).round() as u8
}

/// The current default output device.
pub struct Endpoint {
    pub id: String,
    volume: IAudioEndpointVolume,
    callback: Option<IAudioEndpointVolumeCallback>,
}

fn default_device() -> Option<(String, windows::Win32::Media::Audio::IMMDevice)> {
    unsafe {
        let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let d = e.GetDefaultAudioEndpoint(eRender, eMultimedia).ok()?;
        let id = d.GetId().ok()?;
        let s = id.to_string().unwrap_or_default();
        CoTaskMemFree(Some(id.0 as *const _));
        Some((s, d))
    }
}

pub fn default_id() -> Option<String> {
    default_device().map(|(id, _)| id)
}

impl Endpoint {
    pub fn open(on_change: OnChange) -> Option<Endpoint> {
        let (id, d) = default_device()?;
        let volume: IAudioEndpointVolume = unsafe { d.Activate(CLSCTX_ALL, None).ok()? };
        let cb: IAudioEndpointVolumeCallback = Callback(on_change).into();
        let ok = unsafe { volume.RegisterControlChangeNotify(&cb) }.is_ok();
        Some(Endpoint { id, volume, callback: ok.then_some(cb) })
    }

    pub fn state(&self) -> VolumeState {
        unsafe {
            VolumeState {
                level: percent(self.volume.GetMasterVolumeLevelScalar().unwrap_or(0.0)),
                muted: self.volume.GetMute().map(|b| b.as_bool()).unwrap_or(false),
            }
        }
    }

    pub fn set(&self, v: VolumeState) {
        unsafe {
            let _ = self.volume.SetMasterVolumeLevelScalar(v.level.min(100) as f32 / 100.0, std::ptr::null());
            let _ = self.volume.SetMute(v.muted, std::ptr::null());
        }
    }
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        if let Some(cb) = &self.callback {
            let _ = unsafe { self.volume.UnregisterControlChangeNotify(cb) };
        }
    }
}
