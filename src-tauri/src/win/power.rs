//! Battery status.

use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

use ash_core::types::BatteryState;

/// `None` on desktops (no battery) or when Windows doesn't know.
pub fn battery() -> Option<BatteryState> {
    let mut s = SYSTEM_POWER_STATUS::default();
    unsafe { GetSystemPowerStatus(&mut s) }.ok()?;
    // BatteryFlag 128 = no system battery, 255 = unknown.
    if s.BatteryFlag == 128 || s.BatteryFlag == 255 || s.BatteryLifePercent == 255 {
        return None;
    }
    let plugged = s.ACLineStatus == 1;
    Some(BatteryState {
        percent: s.BatteryLifePercent.min(100),
        plugged,
        // Bit 8 = charging. Some laptops stop charging at 100% while plugged.
        charging: s.BatteryFlag & 8 != 0 || (plugged && s.BatteryLifePercent < 100),
        minutes_left: (s.BatteryLifeTime != u32::MAX && !plugged).then_some(s.BatteryLifeTime / 60),
    })
}

/// (running on battery, battery saver on)
pub fn source() -> (bool, bool) {
    let mut s = SYSTEM_POWER_STATUS::default();
    if unsafe { GetSystemPowerStatus(&mut s) }.is_err() {
        return (false, false);
    }
    (s.ACLineStatus == 0, s.SystemStatusFlag == 1)
}
