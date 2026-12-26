//! Sites that can open inside Ash (chats, YouTube, Spotify): the services' own
//! web apps, signed in by you, exactly as in a browser. Ash adds nothing to them and reads nothing
//! from them; it only decides which addresses stay inside.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub struct Site {
    /// For chats the same key as the app's messages have.
    pub key: &'static str,
    pub url: &'static str,
    /// Domains that may load here (their subdomains too): the app and its sign-in.
    domains: &'static [&'static str],
}

const SITES: &[Site] = &[
    Site { key: "discord", url: "https://discord.com/app", domains: &["discord.com"] },
    Site { key: "whatsapp", url: "https://web.whatsapp.com/", domains: &["whatsapp.com"] },
    Site { key: "instagram", url: "https://www.instagram.com/direct/inbox/", domains: &["instagram.com", "facebook.com"] },
    Site { key: "telegram", url: "https://web.telegram.org/a/", domains: &["telegram.org"] },
    Site { key: "messenger", url: "https://www.facebook.com/messages/", domains: &["facebook.com", "messenger.com"] },
    Site { key: "facebook", url: "https://www.facebook.com/messages/", domains: &["facebook.com", "messenger.com"] },
    Site { key: "snapchat", url: "https://www.snapchat.com/web", domains: &["snapchat.com"] },
    Site { key: "x", url: "https://x.com/messages", domains: &["x.com", "twitter.com"] },
    Site { key: "linkedin", url: "https://www.linkedin.com/messaging/", domains: &["linkedin.com"] },
    Site { key: "slack", url: "https://app.slack.com/client", domains: &["slack.com"] },
    Site { key: "teams", url: "https://teams.microsoft.com/v2/", domains: &["teams.microsoft.com", "teams.live.com", "microsoftonline.com", "login.live.com"] },
    Site { key: "youtube", url: "https://www.youtube.com/", domains: &["youtube.com", "youtu.be", GOOGLE] },
    Site { key: "ytmusic", url: "https://music.youtube.com/library/playlists", domains: &["youtube.com", GOOGLE] },
    Site { key: "spotify", url: "https://open.spotify.com/", domains: &["spotify.com", "spotify.link", GOOGLE, "facebook.com", "appleid.apple.com"] },
];

/// Google's sign-in, which also passes through your country's own address
/// (accounts.google.co.in).
const GOOGLE: &str = "accounts.google.*";

fn is_google_signin(host: &str) -> bool {
    let Some(end) = host.strip_prefix("accounts.google.") else { return false };
    let country = |s: &str| s.len() == 2 && s.bytes().all(|b| b.is_ascii_lowercase());
    match end.split_once('.') {
        None => end == "com" || country(end),
        Some((a, b)) => matches!(a, "co" | "com") && country(b),
    }
}

pub fn site(key: &str) -> Option<&'static Site> {
    SITES.iter().find(|s| s.key == key)
}

/// The host of an `https` address, lower case; `None` for anything else.
fn host(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    let authority = rest.split(['/', '?', '#', '\\']).next()?;
    // "https://discord.com@evil.example" goes to evil.example.
    if authority.contains('@') {
        return None;
    }
    let h = authority.split(':').next()?.trim_end_matches('.').to_ascii_lowercase();
    (!h.is_empty()).then_some(h)
}

impl Site {
    /// May this address load inside Ash? Others open in your browser.
    pub fn allows(&self, url: &str) -> bool {
        host(url).is_some_and(|h| self.domains.iter().any(|d| (*d == GOOGLE && is_google_signin(&h)) || h == *d || h.strip_suffix(d).is_some_and(|r| r.ends_with('.'))))
    }
}

/// Unread count from a page's title, as chat apps write it: "(3) Discord".
/// A bare dot ("• Discord") counts as one.
pub fn unread_in_title(title: &str) -> u32 {
    let t = title.trim_start();
    if t.starts_with('•') {
        return 1;
    }
    t.strip_prefix('(')
        .and_then(|r| r.split_once(')'))
        .map(|(n, _)| n.trim_end_matches('+').parse().unwrap_or(0))
        .unwrap_or(0)
}

/// What a chat inside Ash is doing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ChatState {
    pub site: String,
    /// Running, even if not on screen.
    pub open: bool,
    pub loading: bool,
    /// Something can be seen: until then the page stays covered.
    pub ready: bool,
    /// Why it can't be shown, for people.
    pub error: Option<String>,
    pub unread: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_apps_own_addresses_stay_inside() {
        let d = site("discord").unwrap();
        for ok in ["https://discord.com/app", "https://ptb.discord.com/channels/@me", "https://DISCORD.com/login?x=1"] {
            assert!(d.allows(ok), "{ok}");
        }
        for no in [
            "http://discord.com/app",
            "https://notdiscord.com/",
            "https://discord.com.evil.example/",
            "https://discord.com@evil.example/",
            "https://evil.example\\@discord.com/",
            "https://youtube.com/watch?v=1",
            "javascript:alert(1)",
            "file:///C:/x",
            "",
        ] {
            assert!(!d.allows(no), "{no}");
        }
    }

    #[test]
    fn every_site_opens_its_own_page_and_belongs_to_a_known_app() {
        let known: Vec<String> = crate::notifications::known_apps().into_iter().map(|a| a.key).collect();
        for s in SITES {
            assert!(s.allows(s.url), "{}", s.key);
            let plays = matches!(s.key, "youtube" | "ytmusic" | "spotify");
            assert!(plays || known.iter().any(|k| k == s.key), "{}", s.key);
        }
    }

    #[test]
    fn googles_sign_in_stays_inside_and_nothing_like_it() {
        let y = site("youtube").unwrap();
        for ok in ["https://accounts.google.com/v3/signin", "https://accounts.google.co.in/accounts/SetSID", "https://accounts.google.de/x", "https://consent.youtube.com/m"] {
            assert!(y.allows(ok), "{ok}");
        }
        for no in ["https://accounts.google.evil.com/", "https://accounts.google.co.evil/", "https://www.google.com/search?q=x", "https://xaccounts.google.com/"] {
            assert!(!y.allows(no), "{no}");
        }
        assert!(!site("discord").unwrap().allows("https://accounts.google.com/"));
    }

    #[test]
    fn unread_counts() {
        assert_eq!(unread_in_title("(3) Discord | #general | Club"), 3);
        assert_eq!(unread_in_title("(20+) WhatsApp"), 20);
        assert_eq!(unread_in_title("• Discord | Friends"), 1);
        assert_eq!(unread_in_title("Discord | Friends"), 0);
        assert_eq!(unread_in_title("(new) x"), 0);
    }
}
