//! Putting WebView2 to sleep, and asking Windows to run Ash efficiently.
//! Everything here is best effort: an older WebView2 or Windows just skips it.

use tauri::webview::PlatformWebview;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE, COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED,
    ICoreWebView2Environment8, ICoreWebView2_19, ICoreWebView2_3, ICoreWebView2_8, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};
use webview2_com::{NavigationCompletedEventHandler, ProcessFailedEventHandler, TrySuspendCompletedHandler};
use windows::core::Interface;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, ProcessPowerThrottling, SetProcessInformation, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
    PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE, PROCESS_SET_INFORMATION,
};

/// Stop drawing, scripts and timers.
pub fn sleep(w: &PlatformWebview) {
    unsafe {
        let c = w.controller();
        if let Err(e) = c.SetIsVisible(false) {
            log::warn!("webview: could not hide: {e}");
            return;
        }
        let Ok(core) = c.CoreWebView2().and_then(|v| v.cast::<ICoreWebView2_3>()) else { return };
        let done = TrySuspendCompletedHandler::create(Box::new(|res, ok| {
            log::info!("webview: asleep ({})", if res.is_ok() && ok { "suspended" } else { "hidden only" });
            Ok(())
        }));
        if let Err(e) = core.TrySuspend(&done) {
            log::info!("webview: suspend refused: {e}");
        }
    }
}

/// A chat page came on or went off screen: no drawing and less memory while
/// it's off, but calls and sounds go on.
pub fn set_seen(w: &PlatformWebview, on: bool) {
    unsafe {
        let c = w.controller();
        let _ = c.SetIsVisible(on);
        if let Ok(core) = c.CoreWebView2().and_then(|v| v.cast::<ICoreWebView2_19>()) {
            let level =
                if on { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW };
            let _ = core.SetMemoryUsageTargetLevel(level);
        }
    }
}

/// What became of a page.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fate {
    Loaded,
    /// WebView2's reason (COREWEBVIEW2_WEB_ERROR_STATUS).
    Failed(i32),
    Crashed(i32),
}

/// Tell when a page has loaded, or why it hasn't.
pub fn watch(w: &PlatformWebview, tell: impl Fn(Fate) + Clone + 'static) {
    unsafe {
        let Ok(core) = w.controller().CoreWebView2() else { return };
        let mut token = Default::default();
        let t = tell.clone();
        let done = NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            let Some(a) = args else { return Ok(()) };
            let mut ok = windows::core::BOOL(0);
            let mut why = Default::default();
            a.IsSuccess(&mut ok)?;
            a.WebErrorStatus(&mut why)?;
            if ok.as_bool() {
                t(Fate::Loaded);
            } else if why != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                // Cancelled: another page took its place, or the link went to the browser.
                t(Fate::Failed(why.0));
            }
            Ok(())
        }));
        if let Err(e) = core.add_NavigationCompleted(&done, &mut token) {
            log::warn!("webview: can't tell when pages load: {e}");
        }
        let failed = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(a) = args else { return Ok(()) };
            let mut kind = Default::default();
            a.ProcessFailedKind(&mut kind)?;
            // The others (graphics, sound…) come back by themselves.
            if [
                COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
            ]
            .contains(&kind)
            {
                tell(Fate::Crashed(kind.0));
            }
            Ok(())
        }));
        let _ = core.add_ProcessFailed(&failed, &mut token);
    }
}

/// Is the page making sound? Yes if WebView2 can't say.
pub fn is_audible(w: &PlatformWebview) -> bool {
    unsafe {
        let mut on = windows::core::BOOL(1);
        match w.controller().CoreWebView2().and_then(|v| v.cast::<ICoreWebView2_8>()) {
            Ok(core) => core.IsDocumentPlayingAudio(&mut on).is_err() || on.as_bool(),
            Err(_) => true,
        }
    }
}

pub fn wake(w: &PlatformWebview) {
    unsafe {
        let c = w.controller();
        if let Ok(core) = c.CoreWebView2().and_then(|v| v.cast::<ICoreWebView2_3>()) {
            let _ = core.Resume();
        }
        if let Err(e) = c.SetIsVisible(true) {
            log::warn!("webview: could not show: {e}");
        }
    }
    log::debug!("webview: awake");
}

/// Efficient cores and clock speeds, and a smaller memory footprint.
pub fn set_eased(w: &PlatformWebview, on: bool) {
    unsafe {
        if let Ok(core) = w.controller().CoreWebView2().and_then(|v| v.cast::<ICoreWebView2_19>()) {
            let level =
                if on { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
            let _ = core.SetMemoryUsageTargetLevel(level);
        }
        let state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            StateMask: if on { PROCESS_POWER_THROTTLING_EXECUTION_SPEED } else { 0 },
        };
        let set = |h| {
            SetProcessInformation(
                h,
                ProcessPowerThrottling,
                &state as *const _ as *const _,
                std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
            )
        };
        let _ = set(GetCurrentProcess());
        let Ok(list) = w.environment().cast::<ICoreWebView2Environment8>().and_then(|e| e.GetProcessInfos()) else { return };
        let mut n = 0;
        let _ = list.Count(&mut n);
        for i in 0..n {
            let mut pid = 0;
            let Ok(p) = list.GetValueAtIndex(i) else { continue };
            if p.ProcessId(&mut pid).is_err() {
                continue;
            }
            if let Ok(h) = OpenProcess(PROCESS_SET_INFORMATION, false, pid as u32) {
                let _ = set(h);
                let _ = CloseHandle(h);
            }
        }
    }
}
