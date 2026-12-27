//! The ad blocker: public filter lists (the ones uBlock Origin and Brave use),
//! matched by Brave's engine. Ash downloads the lists as plain data; nothing
//! in them is ever run as a program.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::Engine;

/// (file name, address)
pub const LISTS: &[(&str, &str)] = &[
    ("easylist.txt", "https://easylist.to/easylist/easylist.txt"),
    ("easyprivacy.txt", "https://easylist.to/easylist/easyprivacy.txt"),
    ("ublock.txt", "https://ublockorigin.github.io/uAssets/filters/filters.min.txt"),
    ("cookies.txt", "https://ublockorigin.github.io/uAssets/thirdparties/easylist-cookies.txt"),
];

/// Lists older than this are fetched again.
pub const FRESH_MS: i64 = 3 * 24 * 3600 * 1000;

/// Is this really a filter list, and not a café's sign-in page?
pub fn looks_like_list(text: &str) -> bool {
    let head: String = text.chars().take(4000).collect();
    text.len() > 20_000 && !head.to_ascii_lowercase().contains("<html") && (head.contains("[Adblock") || head.lines().any(|l| l.starts_with('!')))
}

pub struct Blocker {
    engine: Engine,
}

/// What to hide on a page.
#[derive(Default)]
pub struct Looks {
    pub hide: Vec<String>,
    /// Rules the page must not get, by its own exceptions.
    pub except: HashSet<String>,
    /// The page is exempt from the general rules.
    pub only_own: bool,
}

/// Places where nothing is blocked: signing in must always work.
fn left_alone(source: &str) -> bool {
    url::Url::parse(source).is_ok_and(|u| crate::sites::is_signin(&u))
}

impl Blocker {
    pub fn from_lists<'a>(lists: impl IntoIterator<Item = &'a str>) -> Blocker {
        let mut set = FilterSet::new(false);
        for l in lists {
            set.add_filter_list(l.to_string(), ParseOptions::default());
        }
        Blocker { engine: Engine::new_with_filter_set(set) }
    }

    /// From what's in `dir`: the prepared engine if it's newer than the lists,
    /// otherwise the lists themselves (and the prepared engine is written).
    pub fn load(dir: &Path) -> Option<Blocker> {
        let made = |p: &PathBuf| std::fs::metadata(p).and_then(|m| m.modified()).ok();
        let ready = dir.join(format!("engine-{}.dat", env!("CARGO_PKG_VERSION")));
        let lists: Vec<PathBuf> = LISTS.iter().map(|(n, _)| dir.join(n)).filter(|p| p.exists()).collect();
        if made(&ready).is_some_and(|t| lists.iter().all(|l| made(l).is_some_and(|m| m <= t))) {
            let mut engine = Engine::default();
            if std::fs::read(&ready).is_ok_and(|b| engine.deserialize(&b).is_ok()) {
                return Some(Blocker { engine });
            }
        }
        let texts: Vec<String> = lists.iter().filter_map(|p| std::fs::read_to_string(p).ok()).collect();
        if texts.is_empty() {
            return None;
        }
        let b = Blocker::from_lists(texts.iter().map(String::as_str));
        if let Err(e) = std::fs::write(&ready, b.engine.serialize()) {
            log::info!("ad blocker: couldn't keep the prepared lists: {e}");
        }
        Some(b)
    }

    /// Block this request? `kind` as in the lists: "script", "image", "xhr"…
    pub fn blocks(&self, url: &str, source: &str, kind: &str) -> bool {
        if left_alone(source) || left_alone(url) {
            return false;
        }
        Request::new(url, source, kind, "GET").is_ok_and(|r| {
            let m = self.engine.check_network_request(&r);
            m.important || (m.filter.is_some() && m.exception.is_none())
        })
    }

    /// What to hide on a page right from the start.
    pub fn looks(&self, url: &str) -> Looks {
        if left_alone(url) {
            return Looks { only_own: true, ..Looks::default() };
        }
        let r = self.engine.url_cosmetic_resources(url);
        Looks { hide: r.hide_selectors.into_iter().filter(|s| safe_selector(s)).collect(), except: r.exceptions, only_own: r.generichide }
    }

    /// Rules for the classes and ids found on a page.
    pub fn looks_for(&self, classes: &[String], ids: &[String], page: &Looks) -> Vec<String> {
        if page.only_own {
            return Vec::new();
        }
        self.engine.hidden_class_id_selectors(classes, ids, &page.except).into_iter().filter(|s| safe_selector(s)).collect()
    }
}

/// A selector and nothing else: it ends up in a style sheet.
fn safe_selector(s: &str) -> bool {
    !s.contains(['{', '}', '\n', '\r']) && !s.contains("/*") && s.len() < 1000
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = "||ads.example^$third-party\n||tracker.example/pixel$image\n@@||ads.example/ok.js\n##.ad-box\n###top-ad\nshop.example##.promo\nshop.example#@#.ad-box\n##div[class^=\"adv\"]\nbad.example##a } body { x\n";

    #[test]
    fn blocks_what_the_lists_say() {
        let b = Blocker::from_lists([LIST]);
        assert!(b.blocks("https://ads.example/a.js", "https://news.example/", "script"));
        assert!(!b.blocks("https://ads.example/ok.js", "https://news.example/", "script"));
        assert!(!b.blocks("https://ads.example/a.js", "https://ads.example/", "script"), "its own page");
        assert!(b.blocks("https://tracker.example/pixel?1", "https://news.example/", "image"));
        assert!(!b.blocks("https://tracker.example/pixel?1", "https://news.example/", "script"));
        assert!(!b.blocks("https://news.example/a.js", "https://news.example/", "script"));
        assert!(!b.blocks("https://ads.example/a.js", "https://accounts.google.com/signin", "script"), "signing in always works");
        assert!(!b.blocks("nonsense", "", "script"));
    }

    #[test]
    fn hides_what_the_lists_say() {
        let b = Blocker::from_lists([LIST]);
        let news = b.looks("https://news.example/x");
        assert_eq!(news.hide, ["div[class^=\"adv\"]"]);
        assert_eq!(b.looks_for(&["ad-box".into(), "x".into()], &["top-ad".into()], &news), [".ad-box", "#top-ad"]);
        let shop = b.looks("https://shop.example/");
        assert!(shop.hide.contains(&".promo".to_string()));
        assert!(b.looks_for(&["ad-box".into()], &[], &shop).is_empty(), "the shop's exception");
        assert!(b.looks("https://bad.example/").hide.iter().all(|s| !s.contains('}')));
    }

    #[test]
    fn prepared_lists_are_used_again() {
        let dir = std::env::temp_dir().join(format!("ash-lists-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(Blocker::load(&dir).is_none());
        std::fs::write(dir.join(LISTS[0].0), LIST).unwrap();
        for _ in 0..2 {
            assert!(Blocker::load(&dir).unwrap().blocks("https://ads.example/a.js", "https://news.example/", "script"));
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_lists_are_taken_for_lists() {
        assert!(looks_like_list(&format!("[Adblock Plus 2.0]\n{}", "||a^\n".repeat(9000))));
        assert!(!looks_like_list(&format!("<!doctype html><html>{}", "! x".repeat(9000))));
        assert!(!looks_like_list("! short"));
    }
}
