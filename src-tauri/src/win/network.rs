//! Network status from Windows' own connectivity tracking.
//!
//! Ash makes no network requests: Windows already knows whether the machine
//! has internet access (its Network Connectivity Status Indicator) and tells us
//! through `NetworkInformation`.

use windows::Networking::Connectivity::{NetworkConnectivityLevel, NetworkInformation, NetworkStatusChangedEventHandler};

use ash_core::types::NetworkState;

pub fn status() -> NetworkState {
    let Ok(profile) = NetworkInformation::GetInternetConnectionProfile() else {
        return NetworkState { online: false, connected: false, wifi: false };
    };
    let level = profile.GetNetworkConnectivityLevel().unwrap_or(NetworkConnectivityLevel::None);
    NetworkState {
        online: level == NetworkConnectivityLevel::InternetAccess,
        connected: level != NetworkConnectivityLevel::None,
        wifi: profile.IsWlanConnectionProfile().unwrap_or(false),
    }
}

/// Call `f` whenever Windows reports a network change. Keep the returned token
/// alive for as long as you want notifications.
pub fn subscribe<F: Fn() + Send + Sync + 'static>(f: F) -> Option<i64> {
    let handler = NetworkStatusChangedEventHandler::new(move |_| {
        f();
        Ok(())
    });
    NetworkInformation::NetworkStatusChanged(&handler).ok()
}
