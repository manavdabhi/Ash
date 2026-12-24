//! Bluetooth through Windows' own APIs: which devices are paired and
//! connected, the charge Windows knows, the small data channels earbuds use
//! for left/right/case charge, and connecting a sound device.

use std::collections::HashMap;
use std::sync::Arc;

use ash_core::bluetooth as core;
use windows::core::{GUID, HSTRING};
use windows::Devices::Bluetooth::Advertisement::{
    BluetoothLEAdvertisementReceivedEventArgs, BluetoothLEAdvertisementWatcher, BluetoothLEManufacturerData, BluetoothLEScanningMode,
};
use windows::Devices::Bluetooth::Rfcomm::RfcommServiceId;
use windows::Devices::Bluetooth::{BluetoothCacheMode, BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationUpdate, DeviceWatcher};
use windows::Foundation::TypedEventHandler;
use windows::Networking::Sockets::StreamSocket;
use windows::Storage::Streams::{DataReader, InputStreamOptions};
use windows::Win32::Devices::Bluetooth::{BluetoothFindFirstRadio, BluetoothFindRadioClose, BLUETOOTH_FIND_RADIO_PARAMS};
use windows::Win32::Devices::DeviceAndDriverInstallation::{
    CM_Get_DevNode_PropertyW, CM_Get_Device_ID_ListW, CM_Get_Device_ID_List_SizeW, CM_Locate_DevNodeW, CM_GETIDLIST_FILTER_ENUMERATOR,
    CM_GETIDLIST_FILTER_PRESENT, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS,
};
use windows::Win32::Devices::Properties::{DEVPROPTYPE, DEVPROP_TYPE_BYTE};
use windows::Win32::Foundation::{CloseHandle, DEVPROPKEY, HANDLE, PROPERTYKEY};
use windows::Win32::Media::Audio::{
    eAll, eMultimedia, eRender, IDeviceTopology, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE, DEVICE_STATE_ACTIVE,
    DEVICE_STATE_NOTPRESENT, DEVICE_STATE_UNPLUGGED,
};
use windows::Win32::Media::KernelStreaming::{
    IKsControl, KSIDENTIFIER, KSIDENTIFIER_0, KSIDENTIFIER_0_0, KSPROPERTY_ONESHOT_DISCONNECT, KSPROPERTY_ONESHOT_RECONNECT, KSPROPERTY_TYPE_GET,
    KSPROPSETID_BtAudio,
};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL, STGM_READ};
use windows::Win32::System::Variant::VT_CLSID;
use windows::Win32::System::IO::DeviceIoControl;

use super::{pcwstr, wide};

// ───────────── paired devices ─────────────

#[derive(Clone)]
pub enum Handle {
    Classic(BluetoothDevice),
    // Held so the connection events keep coming.
    Le(#[allow(dead_code)] BluetoothLEDevice),
}

/// One radio of a paired device (a device can have both).
pub struct Found {
    /// Windows' device id, to recognise it when it's unpaired.
    pub id: String,
    pub address: String,
    pub name: String,
    pub class: u32,
    pub connected: bool,
    pub handle: Handle,
}

pub enum Event {
    Found(Found),
    Gone { id: String },
    Connection { id: String, connected: bool },
}

type Sink = Arc<dyn Fn(Event) + Send + Sync>;

/// Keep it: dropping stops the notifications.
pub struct Watch(Vec<DeviceWatcher>);

impl Drop for Watch {
    fn drop(&mut self) {
        for w in &self.0 {
            let _ = w.Stop();
        }
    }
}

fn open_classic(id: &HSTRING, sink: &Sink) -> windows::core::Result<Found> {
    let d = BluetoothDevice::FromIdAsync(id)?.join()?;
    let (s, key) = (sink.clone(), id.to_string());
    d.ConnectionStatusChanged(&TypedEventHandler::new(move |d: windows::core::Ref<BluetoothDevice>, _| {
        if let Some(d) = d.as_ref() {
            s(Event::Connection { id: key.clone(), connected: d.ConnectionStatus()? == BluetoothConnectionStatus::Connected });
        }
        Ok(())
    }))?;
    Ok(Found {
        id: id.to_string(),
        address: core::address(d.BluetoothAddress()?),
        name: d.Name()?.to_string(),
        class: d.ClassOfDevice().and_then(|c| c.RawValue()).unwrap_or(0),
        connected: d.ConnectionStatus()? == BluetoothConnectionStatus::Connected,
        handle: Handle::Classic(d),
    })
}

fn open_le(id: &HSTRING, sink: &Sink) -> windows::core::Result<Found> {
    let d = BluetoothLEDevice::FromIdAsync(id)?.join()?;
    let (s, key) = (sink.clone(), id.to_string());
    d.ConnectionStatusChanged(&TypedEventHandler::new(move |d: windows::core::Ref<BluetoothLEDevice>, _| {
        if let Some(d) = d.as_ref() {
            s(Event::Connection { id: key.clone(), connected: d.ConnectionStatus()? == BluetoothConnectionStatus::Connected });
        }
        Ok(())
    }))?;
    Ok(Found {
        id: id.to_string(),
        address: core::address(d.BluetoothAddress()?),
        name: d.Name()?.to_string(),
        class: 0,
        connected: d.ConnectionStatus()? == BluetoothConnectionStatus::Connected,
        handle: Handle::Le(d),
    })
}

/// Report every paired device, now and later. `None`: no Bluetooth here.
pub fn watch(sink: impl Fn(Event) + Send + Sync + 'static) -> Option<Watch> {
    let sink: Sink = Arc::new(sink);
    let mut watchers = Vec::new();
    let selectors = [BluetoothDevice::GetDeviceSelectorFromPairingState(true), BluetoothLEDevice::GetDeviceSelectorFromPairingState(true)];
    for (i, sel) in selectors.into_iter().enumerate() {
        let w = (|| {
            let w = DeviceInformation::CreateWatcherAqsFilter(&sel?)?;
            let s = sink.clone();
            w.Added(&TypedEventHandler::new(move |_, info: windows::core::Ref<DeviceInformation>| {
                let Some(info) = info.as_ref() else { return Ok(()) };
                let id = info.Id()?;
                match if i == 0 { open_classic(&id, &s) } else { open_le(&id, &s) } {
                    Ok(f) => s(Event::Found(f)),
                    Err(e) => log::debug!("bluetooth: cannot open {id}: {e}"),
                }
                Ok(())
            }))?;
            let s = sink.clone();
            w.Removed(&TypedEventHandler::new(move |_, info: windows::core::Ref<DeviceInformationUpdate>| {
                if let Some(info) = info.as_ref() {
                    s(Event::Gone { id: info.Id()?.to_string() });
                }
                Ok(())
            }))?;
            // Without a listener here Windows sends no removals either.
            w.Updated(&TypedEventHandler::new(|_, _| Ok(())))?;
            w.Start()?;
            windows::core::Result::Ok(w)
        })();
        match w {
            Ok(w) => watchers.push(w),
            Err(e) => log::info!("bluetooth: no {} devices: {e}", if i == 0 { "classic" } else { "low-energy" }),
        }
    }
    (!watchers.is_empty()).then_some(Watch(watchers))
}

// ───────────── the charge Windows knows ─────────────

/// The value behind the battery number in Windows' Bluetooth settings.
const BATTERY: DEVPROPKEY = DEVPROPKEY { fmtid: GUID::from_u128(0x104ea319_6ee2_4701_bd47_8ddbf425bbe5), pid: 2 };

fn device_ids(enumerator: &str) -> Vec<String> {
    let filter = wide(enumerator);
    let flags = CM_GETIDLIST_FILTER_ENUMERATOR | CM_GETIDLIST_FILTER_PRESENT;
    let mut len = 0u32;
    unsafe {
        if CM_Get_Device_ID_List_SizeW(&mut len, pcwstr(&filter), flags) != CR_SUCCESS || len == 0 {
            return vec![];
        }
        let mut buf = vec![0u16; len as usize];
        if CM_Get_Device_ID_ListW(pcwstr(&filter), &mut buf, flags) != CR_SUCCESS {
            return vec![];
        }
        buf.split(|c| *c == 0).filter(|s| !s.is_empty()).map(String::from_utf16_lossy).collect()
    }
}

fn battery_of(instance: &str) -> Option<u8> {
    let id = wide(instance);
    let mut node = 0u32;
    let (mut kind, mut value, mut size) = (DEVPROPTYPE::default(), 0u8, 1u32);
    unsafe {
        if CM_Locate_DevNodeW(&mut node, pcwstr(&id), CM_LOCATE_DEVNODE_NORMAL) != CR_SUCCESS {
            return None;
        }
        let r = CM_Get_DevNode_PropertyW(node, &BATTERY, &mut kind, Some(&mut value), &mut size, 0);
        (r == CR_SUCCESS && kind == DEVPROP_TYPE_BYTE && value <= 100).then_some(value)
    }
}

/// Charge by address, for the addresses asked about.
pub fn batteries(addresses: &[String]) -> HashMap<String, u8> {
    let mut out = HashMap::new();
    for id in ["BTHENUM", "BTHLE", "BTHLEDEVICE"].iter().flat_map(|e| device_ids(e)) {
        let upper = id.to_uppercase();
        let Some(a) = addresses.iter().find(|a| upper.contains(a.as_str())) else { continue };
        if !out.contains_key(a) {
            if let Some(v) = battery_of(&id) {
                out.insert(a.clone(), v);
            }
        }
    }
    out
}

// ───────────── earbuds' data channels ─────────────

/// An open serial-style channel to a device.
#[derive(Clone)]
pub struct Channel(StreamSocket);

impl Channel {
    /// Connect to a service the device offers. `None` if it doesn't have it.
    pub fn open(d: &BluetoothDevice, service: u128) -> Option<Channel> {
        let id = RfcommServiceId::FromUuid(GUID::from_u128(service)).ok()?;
        let found = d.GetRfcommServicesForIdWithCacheModeAsync(&id, BluetoothCacheMode::Uncached).ok()?.join().ok()?;
        let s = found.Services().ok()?.into_iter().next()?;
        let socket = StreamSocket::new().ok()?;
        let r = (|| socket.ConnectAsync(&s.ConnectionHostName()?, &s.ConnectionServiceName()?)?.join())();
        match r {
            Ok(()) => Some(Channel(socket)),
            Err(e) => {
                log::info!("bluetooth: the earbuds' data channel is busy or refused: {e}");
                None
            }
        }
    }

    /// Read until the channel closes or `on_data` returns false.
    pub fn read(&self, mut on_data: impl FnMut(&[u8]) -> bool) -> windows::core::Result<()> {
        let r = DataReader::CreateDataReader(&self.0.InputStream()?)?;
        r.SetInputStreamOptions(InputStreamOptions::Partial)?;
        loop {
            let n = r.LoadAsync(512)?.join()?;
            if n == 0 {
                return Ok(());
            }
            let mut buf = vec![0u8; n as usize];
            r.ReadBytes(&mut buf)?;
            if !on_data(&buf) {
                return Ok(());
            }
        }
    }

    /// Ends a `read` that is waiting on another thread.
    pub fn close(&self) {
        let _ = self.0.Close();
    }
}

/// Listens for what AirPods broadcast. Receives only; sends nothing.
pub struct AppleScan(BluetoothLEAdvertisementWatcher);

impl AppleScan {
    /// `on_message(signal strength, message)`
    pub fn start(on_message: impl Fn(i16, &[u8]) + Send + Sync + 'static) -> Option<AppleScan> {
        let r = (|| {
            let w = BluetoothLEAdvertisementWatcher::new()?;
            w.SetScanningMode(BluetoothLEScanningMode::Passive)?;
            let any = BluetoothLEManufacturerData::new()?;
            any.SetCompanyId(core::APPLE)?;
            w.AdvertisementFilter()?.Advertisement()?.ManufacturerData()?.Append(&any)?;
            w.Received(&TypedEventHandler::new(move |_, args: windows::core::Ref<BluetoothLEAdvertisementReceivedEventArgs>| {
                let Some(args) = args.as_ref() else { return Ok(()) };
                for m in args.Advertisement()?.GetManufacturerDataByCompanyId(core::APPLE)? {
                    let b = m.Data()?;
                    let mut bytes = vec![0u8; b.Length()? as usize];
                    DataReader::FromBuffer(&b)?.ReadBytes(&mut bytes)?;
                    on_message(args.RawSignalStrengthInDBm()?, &bytes);
                }
                Ok(())
            }))?;
            w.Start()?;
            windows::core::Result::Ok(w)
        })();
        r.map_err(|e| log::info!("bluetooth: cannot listen for AirPods: {e}")).ok().map(AppleScan)
    }
}

impl Drop for AppleScan {
    fn drop(&mut self) {
        let _ = self.0.Stop();
    }
}

// ───────────── sound devices ─────────────

/// A sound endpoint and the Bluetooth hardware behind it.
struct Endpoint {
    /// Same for all endpoints of one physical device.
    container: Option<GUID>,
    /// Path of the driver filter; holds the address for music (A2DP).
    filter: String,
}

fn enumerator() -> Option<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok() }
}

fn describe(d: &IMMDevice) -> Option<Endpoint> {
    /// PKEY_Device_ContainerId
    const CONTAINER: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0x8c7ed206_3f8a_4827_b3ab_ae9e1faefc6c), pid: 2 };
    unsafe {
        let topology: IDeviceTopology = d.Activate(CLSCTX_ALL, None).ok()?;
        let id = topology.GetConnector(0).ok()?.GetDeviceIdConnectedTo().ok()?;
        let filter = id.to_string().unwrap_or_default();
        CoTaskMemFree(Some(id.0 as *const _));
        let container = d.OpenPropertyStore(STGM_READ).and_then(|s| s.GetValue(&CONTAINER)).ok().and_then(|v| {
            let v = &v.Anonymous.Anonymous;
            (v.vt == VT_CLSID && !v.Anonymous.puuid.is_null()).then(|| *v.Anonymous.puuid)
        });
        Some(Endpoint { container, filter })
    }
}

fn endpoints(e: &IMMDeviceEnumerator) -> Vec<Endpoint> {
    let states = DEVICE_STATE(DEVICE_STATE_ACTIVE.0 | DEVICE_STATE_UNPLUGGED.0 | DEVICE_STATE_NOTPRESENT.0);
    unsafe {
        let Ok(list) = e.EnumAudioEndpoints(eAll, states) else { return vec![] };
        (0..list.GetCount().unwrap_or(0))
            .filter_map(|i| describe(&list.Item(i).ok()?))
            .filter(|x| x.filter.to_lowercase().contains("bth"))
            .collect()
    }
}

impl Endpoint {
    fn is_at(&self, address: &str) -> bool {
        self.filter.to_uppercase().contains(address)
    }
}

/// Which addresses have a sound output, and which one Windows plays through.
pub fn sound(addresses: &[String]) -> (Vec<String>, Option<String>) {
    let Some(e) = enumerator() else { return (vec![], None) };
    let all = endpoints(&e);
    let has: Vec<String> = addresses.iter().filter(|a| all.iter().any(|x| x.is_at(a))).cloned().collect();
    let now = unsafe { e.GetDefaultAudioEndpoint(eRender, eMultimedia).ok().and_then(|d| describe(&d)) };
    let out = now.and_then(|n| {
        has.iter().find(|a| n.is_at(a) || (n.container.is_some() && all.iter().any(|x| x.is_at(a) && x.container == n.container))).cloned()
    });
    (has, out)
}

/// Connect or disconnect a paired sound device, as the button in Windows'
/// Bluetooth settings does. The result shows up as a connection event.
pub fn connect(address: &str, on: bool) -> bool {
    let Some(e) = enumerator() else { return false };
    let all = endpoints(&e);
    let container = all.iter().find(|x| x.is_at(address)).and_then(|x| x.container);
    let what = if on { KSPROPERTY_ONESHOT_RECONNECT } else { KSPROPERTY_ONESHOT_DISCONNECT };
    let mut done = false;
    // Music and calls are separate endpoints; tell both.
    for x in all.iter().filter(|x| x.is_at(address) || (container.is_some() && x.container == container)) {
        let r = unsafe {
            let id = wide(&x.filter);
            e.GetDevice(pcwstr(&id)).and_then(|d| d.Activate::<IKsControl>(CLSCTX_ALL, None)).and_then(|ks| {
                let p = KSIDENTIFIER {
                    Anonymous: KSIDENTIFIER_0 { Anonymous: KSIDENTIFIER_0_0 { Set: KSPROPSETID_BtAudio, Id: what.0 as u32, Flags: KSPROPERTY_TYPE_GET } },
                };
                let mut returned = 0u32;
                ks.KsProperty(&p, std::mem::size_of::<KSIDENTIFIER>() as u32, std::ptr::null_mut(), 0, &mut returned)
            })
        };
        match r {
            Ok(()) => done = true,
            Err(e) => log::info!("bluetooth: {} refused: {e}", if on { "connect" } else { "disconnect" }),
        }
    }
    done
}

/// Hang up on a device entirely, whatever services are still open: the radio
/// itself ends the link. Works for anything that isn't Bluetooth LE.
pub fn hang_up(address: &str) -> bool {
    /// CTL_CODE(FILE_DEVICE_BLUETOOTH, 3, METHOD_BUFFERED, FILE_ANY_ACCESS)
    const IOCTL_BTH_DISCONNECT_DEVICE: u32 = 0x0041_000C;
    let Ok(address) = u64::from_str_radix(address, 16) else { return false };
    let params = BLUETOOTH_FIND_RADIO_PARAMS { dwSize: std::mem::size_of::<BLUETOOTH_FIND_RADIO_PARAMS>() as u32 };
    let mut radio = HANDLE::default();
    unsafe {
        let find = match BluetoothFindFirstRadio(&params, &mut radio) {
            Ok(f) => f,
            Err(e) => {
                log::info!("bluetooth: no radio to hang up with: {e}");
                return false;
            }
        };
        let mut returned = 0;
        let r = DeviceIoControl(
            radio,
            IOCTL_BTH_DISCONNECT_DEVICE,
            Some(&address as *const u64 as *const _),
            std::mem::size_of::<u64>() as u32,
            None,
            0,
            Some(&mut returned),
            None,
        );
        let _ = CloseHandle(radio);
        let _ = BluetoothFindRadioClose(find);
        if let Err(e) = &r {
            log::info!("bluetooth: hanging up refused: {e}");
        }
        r.is_ok()
    }
}

/// Is this classic device's link up right now?
pub fn is_connected(d: &BluetoothDevice) -> bool {
    d.ConnectionStatus().is_ok_and(|s| s == BluetoothConnectionStatus::Connected)
}
