//! Putting WebView2 to sleep, and asking Windows to run Ash efficiently.
//! Everything here is best effort: an older WebView2 or Windows just skips it.

use tauri::webview::PlatformWebview;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    CallDevToolsProtocolMethodCompletedHandler, HistoryChangedEventHandler, NavigationCompletedEventHandler, ProcessFailedEventHandler,
    TrySuspendCompletedHandler, WebMessageReceivedEventHandler, WebResourceRequestedEventHandler,
};
use windows::core::{w, Interface, PWSTR};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Com::CoTaskMemFree;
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

/// A page inside Ash came on or went off screen: no drawing and less memory while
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

/// What a page inside Ash needs beyond a plain web view.
pub struct Hooks {
    /// Prefer dark pages; `true` in `force_dark`: make light ones dark, too.
    pub dark: bool,
    pub force_dark: bool,
    /// (address, page it's for, kind as in filter lists): stop this request?
    pub blocks: fn(&str, &str, &str) -> bool,
    /// A message from the script Ash put into the page, and the page's address.
    pub says: Box<dyn Fn(serde_json::Value, String)>,
    /// Whether there's a page to go back to.
    pub back: Box<dyn Fn(bool)>,
}

/// A string WebView2 hands over.
unsafe fn text(get: impl FnOnce(*mut PWSTR) -> windows::core::Result<()>) -> String {
    let mut p = PWSTR::null();
    if get(&mut p).is_err() || p.is_null() {
        return String::new();
    }
    let s = p.to_string().unwrap_or_default();
    CoTaskMemFree(Some(p.0 as *const _));
    s
}

pub fn hook(w: &PlatformWebview, hooks: Hooks) {
    let Hooks { dark, force_dark, blocks, says, back } = hooks;
    let environment = w.environment();
    unsafe {
        let Ok(core) = w.controller().CoreWebView2() else { return };
        let mut token = Default::default();
        if let Ok(p) = core.cast::<ICoreWebView2_13>().and_then(|c| c.Profile()) {
            let _ = p.SetPreferredColorScheme(if dark { COREWEBVIEW2_PREFERRED_COLOR_SCHEME_DARK } else { COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO });
        }
        if dark && force_dark {
            let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|r, _| {
                if let Err(e) = r {
                    log::info!("webview: can't darken pages: {e}");
                }
                Ok(())
            }));
            let _ = core.CallDevToolsProtocolMethod(w!("Emulation.setAutoDarkModeOverride"), w!("{\"enabled\":true}"), &done);
        }
        // Frames of other sites count too, where WebView2 can (2024 and newer).
        let all = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
        let filter = match core.cast::<ICoreWebView2_22>() {
            Ok(c) => c.AddWebResourceRequestedFilterWithRequestSourceKinds(w!("*"), all, COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL),
            Err(_) => core.AddWebResourceRequestedFilter(w!("*"), all),
        };
        if let Err(e) = filter {
            log::warn!("webview: can't look at requests: {e}");
        }
        let requested = WebResourceRequestedEventHandler::create(Box::new(move |view, args| {
            let (Some(view), Some(a)) = (view, args) else { return Ok(()) };
            let r = a.Request()?;
            let url = text(|p| r.Uri(p));
            if !url.starts_with("http") || url.starts_with("https://tauri.localhost") || url.starts_with("https://ipc.localhost") || url.starts_with("https://asset.localhost") {
                return Ok(());
            }
            let headers = r.Headers()?;
            let mut context = Default::default();
            a.ResourceContext(&mut context)?;
            let kind = match context {
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT if text(|p| headers.GetHeader(w!("Sec-Fetch-Dest"), p)) == "iframe" => "subdocument",
                // The page itself was asked for by a person.
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => return Ok(()),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => "stylesheet",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => "image",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => "media",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => "font",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => "script",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST | COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH => "xhr",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_WEBSOCKET => "websocket",
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => "ping",
                _ => "other",
            };
            let from = match text(|p| headers.GetHeader(w!("Referer"), p)) {
                r if !r.is_empty() => r,
                _ => text(|p| view.Source(p)),
            };
            if blocks(&url, &from, kind) {
                a.SetResponse(&environment.CreateWebResourceResponse(None, 403, w!("Blocked by Ash"), w!(""))?)?;
            }
            Ok(())
        }));
        let _ = core.add_WebResourceRequested(&requested, &mut token);
        let message = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            let Some(a) = args else { return Ok(()) };
            let said = text(|p| a.TryGetWebMessageAsString(p));
            // The others are Tauri's own.
            if let Some(json) = said.strip_prefix("ash:").filter(|j| j.len() < 1 << 20) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(json) {
                    says(v, text(|p| a.Source(p)));
                }
            }
            Ok(())
        }));
        let _ = core.add_WebMessageReceived(&message, &mut token);
        let history = HistoryChangedEventHandler::create(Box::new(move |view, _| {
            let mut on = windows::core::BOOL(0);
            if let Some(v) = view {
                v.CanGoBack(&mut on)?;
            }
            back(on.as_bool());
            Ok(())
        }));
        let _ = core.add_HistoryChanged(&history, &mut token);
    }
}

pub fn go_back(w: &PlatformWebview) {
    unsafe {
        if let Ok(core) = w.controller().CoreWebView2() {
            let _ = core.GoBack();
        }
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
