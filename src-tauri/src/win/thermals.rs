use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Default, serde::Deserialize, serde::Serialize)]
pub struct Temperatures {
    cpu: Option<f32>,
    gpu: Option<f32>,
    storage: Option<f32>,
    zone: Option<f32>,
}

/// A single, bounded background probe shared by callers opening the System card.
pub fn temperatures() -> Temperatures {
    static CACHE: OnceLock<Mutex<Option<(Instant, Temperatures)>>> = OnceLock::new();
    let mut cache = CACHE.get_or_init(|| Mutex::new(None)).lock().unwrap_or_else(|e| e.into_inner());
    if cache.as_ref().is_none_or(|(t, _)| t.elapsed() > Duration::from_secs(25)) {
        let mut sample = read_temperatures().unwrap_or_default();
        sample.gpu = sample.gpu.into_iter().chain(gpu_temperature()).reduce(f32::max);
        *cache = Some((Instant::now(), sample));
    }
    cache.as_ref().unwrap().1
}

fn read_temperatures() -> Option<Temperatures> {
    let system = std::path::PathBuf::from(std::env::var_os("SystemRoot")?);
    let mut child = Command::new(system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", include_str!("temperatures.ps1")])
        .creation_flags(0x08000000)
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if child.try_wait().ok()?.is_some() {
            let output = child.wait_with_output().ok()?;
            return last_reading(&output.stdout);
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            return last_reading(&child.wait_with_output().ok()?.stdout);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}
fn last_reading(output: &[u8]) -> Option<Temperatures> {
    output.split(|byte| *byte == b'\n').rev().find_map(|line| serde_json::from_slice(line).ok())
}

/// Query the adapter's primary physical GPU sensor in tenths of a degree Celsius.
fn gpu_temperature() -> Option<f32> {
    use windows::Wdk::Graphics::Direct3D::{
        D3DKMTCloseAdapter, D3DKMTEnumAdapters, D3DKMTQueryAdapterInfo, D3DKMT_ADAPTER_PERFDATA,
        D3DKMT_CLOSEADAPTER, D3DKMT_ENUMADAPTERS, D3DKMT_QUERYADAPTERINFO, KMTQAITYPE_ADAPTERPERFDATA,
    };
    let mut adapters = D3DKMT_ENUMADAPTERS::default();
    let mut hottest: Option<f32> = None;
    unsafe {
        if D3DKMTEnumAdapters(&mut adapters).is_err() { return None; }
        for adapter in adapters.Adapters.iter().take(adapters.NumAdapters as usize) {
            let mut data = D3DKMT_ADAPTER_PERFDATA::default();
            let mut query = D3DKMT_QUERYADAPTERINFO {
                hAdapter: adapter.hAdapter,
                Type: KMTQAITYPE_ADAPTERPERFDATA,
                pPrivateDriverData: std::ptr::from_mut(&mut data).cast(),
                PrivateDriverDataSize: std::mem::size_of_val(&data) as u32,
            };
            let status = D3DKMTQueryAdapterInfo(&mut query);
            let _ = D3DKMTCloseAdapter(&D3DKMT_CLOSEADAPTER { hAdapter: adapter.hAdapter });
            if status.is_ok() && (1..=1500).contains(&data.Temperature) {
                let celsius = data.Temperature as f32 / 10.0;
                hottest = Some(hottest.map_or(celsius, |v| v.max(celsius)));
            }
        }
    }
    hottest
}
