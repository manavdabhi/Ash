//! When Ash may sleep, and what waits for it meanwhile.
//!
//! The UI lives in a WebView, by far the heaviest part of Ash. Whenever it
//! can't be seen (fullscreen app, locked, display off, tucked away) the app
//! puts it to sleep and keeps its events here. Pure rules; the app applies
//! the resulting [`View`].

use serde_json::Value;

/// Reasons not to show anything at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Why {
    Fullscreen,
    Locked,
    Suspended,
    DisplayOff,
}

/// What should be on screen and running right now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct View {
    /// Somebody can see Ash, or call it out.
    pub present: bool,
    /// Nobody is at the screen (locked, asleep or display off).
    pub away: bool,
    /// The UI is running.
    pub awake: bool,
    /// The overlay window is on screen.
    pub window: bool,
    /// The small light that marks a tucked, sleeping island.
    pub glint: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Delivery {
    /// The UI is awake: send it.
    Send,
    /// Kept (or not worth keeping) until the UI wakes.
    Held,
    /// Kept, and worth waking a tucked island for.
    Wake,
}

/// These call a tucked island out of its sleep.
const WAKES: &[&str] = &["banner", "claude", "inbox", "toggle", "settings", "drop", "cursor"];
/// Worthless later.
const TRANSIENT: &[&str] = &["drop", "cursor", "resources"];
/// Each one counts; of the others only the newest is kept.
const EACH: &[&str] = &["banner", "ask", "toggle"];
const MAX_HELD: usize = 60;

#[derive(Debug)]
struct Held {
    name: String,
    value: Value,
    at: i64,
}

#[derive(Debug, Default)]
pub struct Rest {
    fullscreen: bool,
    locked: bool,
    suspended: bool,
    display_off: bool,
    dozing: bool,
    /// The UI is up again but hasn't been given what it missed yet.
    catching_up: bool,
    held: Vec<Held>,
}

impl Rest {
    pub const fn new() -> Self {
        Rest {
            fullscreen: false,
            locked: false,
            suspended: false,
            display_off: false,
            dozing: false,
            catching_up: false,
            held: Vec::new(),
        }
    }

    pub fn view(&self) -> View {
        let away = self.locked || self.suspended || self.display_off;
        let present = !away && !self.fullscreen;
        View {
            present,
            away,
            awake: present && !self.dozing,
            window: !self.fullscreen && !self.dozing,
            glint: self.dozing && !self.fullscreen,
        }
    }

    fn change(&mut self, f: impl FnOnce(&mut Self)) -> (View, View) {
        let before = self.view();
        f(self);
        let after = self.view();
        if !before.awake && after.awake {
            self.catching_up = true;
        }
        (before, after)
    }

    /// Returns the view before and after.
    pub fn set(&mut self, why: Why, on: bool) -> (View, View) {
        self.change(|r| match why {
            Why::Fullscreen => r.fullscreen = on,
            Why::Locked => r.locked = on,
            Why::Suspended => r.suspended = on,
            Why::DisplayOff => r.display_off = on,
        })
    }

    /// A tucked island falls asleep, or is called out again.
    pub fn doze(&mut self, on: bool) -> (View, View) {
        self.change(|r| r.dozing = on)
    }

    /// Is the UI taking events directly?
    pub fn open(&self) -> bool {
        self.view().awake && !self.catching_up
    }

    /// An event for the UI while it isn't [`open`](Self::open). `name` is the
    /// part after `ash://`.
    pub fn hold(&mut self, name: &str, value: Value, now: i64) -> Delivery {
        if self.open() {
            return Delivery::Send;
        }
        let wakes = self.dozing && self.view().present && WAKES.contains(&name);
        // (Unless it's what wakes the island: then it's news in a moment.)
        if wakes || !TRANSIENT.contains(&name) {
            if !EACH.contains(&name) {
                self.held.retain(|h| h.name != name);
            }
            if self.held.len() >= MAX_HELD {
                self.held.remove(0);
            }
            self.held.push(Held { name: name.into(), value, at: now });
        }
        if wakes {
            Delivery::Wake
        } else {
            Delivery::Held
        }
    }

    /// The UI runs again: everything it missed that still matters, in order.
    /// From here on events go straight to it.
    pub fn catch_up(&mut self, now: i64) -> Vec<(String, Value)> {
        if !self.view().awake {
            return vec![];
        }
        self.catching_up = false;
        std::mem::take(&mut self.held)
            .into_iter()
            .filter(|h| h.name != "banner" || now - h.at <= max_age(&h.value))
            .map(|h| (h.name, h.value))
            .collect()
    }
}

/// How long a banner may wait (same rule as `src/overlay/banners.ts`).
fn max_age(banner: &Value) -> i64 {
    match banner["priority"].as_str() {
        Some("high" | "alert") => 180_000,
        Some("low") => 15_000,
        _ => 45_000,
    }
}

/// Should Ash hold back on decoration? (`ram_bytes` 0 = unknown.)
pub fn save_power(mode: crate::settings::Efficiency, on_battery: bool, saver: bool, cores: usize, ram_bytes: u64) -> bool {
    use crate::settings::Efficiency::*;
    match mode {
        Always => true,
        Off => false,
        // 4.5 GB: "4 GB" machines report a little less, 8 GB ones much more.
        Auto => on_battery || saver || cores <= 2 || (ram_bytes > 0 && ram_bytes < 4_500_000_000),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::Efficiency;
    use serde_json::json;

    #[test]
    fn hidden_for_any_reason_until_all_are_gone() {
        let mut r = Rest::new();
        assert!(r.open());
        r.set(Why::DisplayOff, true);
        r.set(Why::Locked, true);
        assert!(r.view().away && !r.view().awake);
        r.set(Why::DisplayOff, false);
        assert!(!r.view().awake, "still locked");
        let (before, after) = r.set(Why::Locked, false);
        assert!(!before.awake && after.awake);
    }

    #[test]
    fn a_tucked_island_leaves_only_its_light() {
        let mut r = Rest::new();
        r.doze(true);
        let v = r.view();
        assert!(v.present && v.glint && !v.window && !v.awake);
        r.set(Why::Fullscreen, true);
        assert!(!r.view().glint, "nothing over a fullscreen app");
        r.set(Why::Fullscreen, false);
        assert!(r.view().glint && !r.view().awake, "back to dozing");
    }

    #[test]
    fn important_things_wake_a_dozing_island_only() {
        let mut r = Rest::new();
        assert_eq!(r.hold("media", json!(1), 0), Delivery::Send);
        r.doze(true);
        assert_eq!(r.hold("media", json!(1), 0), Delivery::Held);
        assert_eq!(r.hold("cursor", json!({}), 0), Delivery::Wake);
        assert_eq!(r.hold("banner", json!({}), 0), Delivery::Wake);
        r.set(Why::Locked, true);
        assert_eq!(r.hold("banner", json!({}), 0), Delivery::Held);
    }

    #[test]
    fn the_cursor_that_wakes_it_is_not_forgotten() {
        let mut r = Rest::new();
        r.doze(true);
        r.hold("cursor", json!({"inside": true}), 0);
        r.doze(false);
        assert_eq!(r.catch_up(5), vec![("cursor".into(), json!({"inside": true}))]);
    }

    #[test]
    fn catches_up_with_the_newest_state_in_order() {
        let mut r = Rest::new();
        r.set(Why::Fullscreen, true);
        for i in 0..5 {
            r.hold("media", json!(i), 0);
        }
        r.hold("timer", json!("a"), 0);
        r.hold("media", json!(9), 0);
        r.hold("cursor", json!({}), 0);
        assert!(r.catch_up(0).is_empty(), "not while hidden");
        r.set(Why::Fullscreen, false);
        // Between waking and catching up nothing may overtake what waited.
        assert_eq!(r.hold("timer", json!("b"), 0), Delivery::Held);
        assert_eq!(r.catch_up(0), vec![("media".into(), json!(9)), ("timer".into(), json!("b"))]);
        assert!(r.open());
    }

    #[test]
    fn stale_banners_are_dropped() {
        let mut r = Rest::new();
        r.set(Why::Locked, true);
        r.hold("banner", json!({"key": "song", "priority": "low"}), 0);
        r.hold("banner", json!({"key": "call", "priority": "high"}), 0);
        r.set(Why::Locked, false);
        let left = r.catch_up(60_000);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].1["key"], "call");
    }

    #[test]
    fn never_grows_without_end() {
        let mut r = Rest::new();
        r.set(Why::Locked, true);
        for i in 0..500 {
            r.hold("banner", json!({ "key": i }), 0);
        }
        r.set(Why::Locked, false);
        assert_eq!(r.catch_up(0).len(), MAX_HELD);
    }

    #[test]
    fn saves_power_on_battery_and_small_machines() {
        const GB: u64 = 1 << 30;
        assert!(!save_power(Efficiency::Auto, false, false, 12, 16 * GB));
        assert!(save_power(Efficiency::Auto, true, false, 12, 16 * GB));
        assert!(save_power(Efficiency::Auto, false, true, 12, 16 * GB));
        assert!(save_power(Efficiency::Auto, false, false, 2, 8 * GB));
        assert!(save_power(Efficiency::Auto, false, false, 4, 4 * GB));
        assert!(save_power(Efficiency::Always, false, false, 12, 16 * GB));
        assert!(!save_power(Efficiency::Off, true, true, 2, 4 * GB));
    }
}
