//! CPU, RAM and disk figures (no polling here; callers decide when to sample).

use windows::Win32::Foundation::FILETIME;
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::SystemInformation::{GetSystemWindowsDirectoryW, GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;

use ash_core::types::DiskState;

use super::{from_wide, pcwstr, wide};

fn ft(f: FILETIME) -> u64 {
    ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64
}

/// CPU usage between successive calls to [`CpuSampler::sample`].
#[derive(Default)]
pub struct CpuSampler {
    prev: Option<(u64, u64, u64)>,
}

impl CpuSampler {
    /// Percent busy since the previous sample (0 on the first call).
    pub fn sample(&mut self) -> f32 {
        let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
        if unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.is_err() {
            return 0.0;
        }
        let now = (ft(idle), ft(kernel), ft(user));
        let pct = match self.prev {
            Some((pi, pk, pu)) => {
                let idle_d = now.0.saturating_sub(pi) as f64;
                // Kernel time includes idle time.
                let total = (now.1.saturating_sub(pk) + now.2.saturating_sub(pu)) as f64;
                if total > 0.0 {
                    ((1.0 - idle_d / total) * 100.0).clamp(0.0, 100.0) as f32
                } else {
                    0.0
                }
            }
            None => 0.0,
        };
        self.prev = Some(now);
        pct
    }
}

/// (used, total) physical memory in bytes.
pub fn memory() -> (u64, u64) {
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    if unsafe { GlobalMemoryStatusEx(&mut m) }.is_ok() {
        (m.ullTotalPhys - m.ullAvailPhys, m.ullTotalPhys)
    } else {
        (0, 0)
    }
}

/// Free space on the drive Windows is installed on.
pub fn system_disk() -> Option<DiskState> {
    let mut buf = [0u16; 260];
    let n = unsafe { GetSystemWindowsDirectoryW(Some(&mut buf)) } as usize;
    let windir = from_wide(&buf[..n.min(buf.len())]);
    let drive = windir.get(..3).unwrap_or("C:\\").to_string();
    let wdrive = wide(&drive);
    let (mut free, mut total) = (0u64, 0u64);
    unsafe { GetDiskFreeSpaceExW(pcwstr(&wdrive), Some(&mut free), Some(&mut total), None) }.ok()?;
    Some(DiskState { drive: drive.trim_end_matches('\\').to_string(), free_bytes: free, total_bytes: total })
}

use windows::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhOpenQueryW, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA, PDH_FMT_COUNTERVALUE_ITEM_W,
    PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
};

/// WDDM exposes one counter per process per engine. Sum processes sharing an
/// engine, then report the busiest engine, as in Task Manager.
pub struct GpuSampler {
    query: PDH_HQUERY,
    counter: PDH_HCOUNTER,
}

impl GpuSampler {
    pub fn open() -> Option<Self> {
        let mut query = PDH_HQUERY::default();
        unsafe {
            if PdhOpenQueryW(None, 0, &mut query) != 0 {
                return None;
            }
            let mut sampler = Self { query, counter: PDH_HCOUNTER::default() };
            let path = windows::core::w!(r"\GPU Engine(*)\Utilization Percentage");
            if PdhAddEnglishCounterW(query, path, 0, &mut sampler.counter) != 0 {
                return None;
            }
            PdhCollectQueryData(query);
            Some(sampler)
        }
    }

    pub fn sample(&self) -> Option<f32> {
        let (mut size, mut count) = (0, 0);
        unsafe {
            if PdhCollectQueryData(self.query) != 0
                || PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut size, &mut count, None) != PDH_MORE_DATA
            {
                return None;
            }
            // PDH places the item array and its UTF-16 names in the same buffer.
            let mut items = vec![PDH_FMT_COUNTERVALUE_ITEM_W::default(); (size as usize).div_ceil(std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>())];
            if PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut size, &mut count, Some(items.as_mut_ptr())) != 0 {
                return None;
            }
            let mut engines = std::collections::HashMap::new();
            for item in items.get(..count as usize)? {
                let value = item.FmtValue;
                if !matches!(value.CStatus, PDH_CSTATUS_VALID_DATA | PDH_CSTATUS_NEW_DATA) {
                    continue;
                }
                let Ok(name) = item.szName.to_string() else { continue };
                if let Some((_, engine)) = name.split_once("_luid_") {
                    *engines.entry(engine.to_owned()).or_insert(0.0) += value.Anonymous.doubleValue;
                }
            }
            engines.into_values().reduce(f64::max).map(|v| v.clamp(0.0, 100.0) as f32)
        }
    }
}

impl Drop for GpuSampler {
    fn drop(&mut self) {
        unsafe { PdhCloseQuery(self.query); }
    }
}
