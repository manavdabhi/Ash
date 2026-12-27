//! Fetching small things from the web: titles, pictures, filter lists.

use std::time::Duration;

/// The whole answer, if it isn't longer than `most`. Only https.
pub fn fetch(url: &str, most: u64, wait: Duration) -> Option<Vec<u8>> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(wait))
        .https_only(true)
        .user_agent(concat!("Mozilla/5.0 (compatible; Ash/", env!("CARGO_PKG_VERSION"), ")"))
        .tls_config(ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build())
        .build()
        .into();
    match agent.get(url).call().and_then(|mut r| r.body_mut().with_config().limit(most).read_to_vec()) {
        Ok(b) => Some(b),
        Err(e) => {
            log::info!("net: nothing from {}: {e}", url.split('/').nth(2).unwrap_or("?"));
            None
        }
    }
}
