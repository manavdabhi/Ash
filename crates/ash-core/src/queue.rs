//! What plays after a saved song. Songs go on to the next one you saved; a
//! playlist or an album is a queue of its own, which its site plays.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::library::{SavedMusic, Service};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum LoopMode {
    #[default]
    Off,
    All,
    One,
}

/// One song (or something that ends), not a list of them.
pub fn is_song(m: &SavedMusic) -> bool {
    match m.service {
        Service::Web => !["/sets/", "/album/", "/albums/", "/playlist/", "/playlists/"].iter().any(|p| m.url.contains(p)),
        _ => matches!(m.kind.as_str(), "song" | "video" | "episode"),
    }
}

/// The order while shuffled. Without shuffle it's the order of the list.
#[derive(Debug, Default)]
pub struct Queue {
    order: Vec<String>,
}

impl Queue {
    pub const fn new() -> Queue {
        Queue { order: Vec::new() }
    }

    /// Mix the songs anew; `first` goes on playing, so it leads.
    pub fn mix(&mut self, songs: &[String], first: &str, mut seed: u64) {
        let mut rest: Vec<String> = songs.iter().filter(|s| *s != first).cloned().collect();
        for i in (1..rest.len()).rev() {
            // SplitMix64: a card game doesn't need more.
            seed = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut z = seed;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            rest.swap(i, ((z ^ (z >> 31)) % (i as u64 + 1)) as usize);
        }
        self.order = songs.iter().filter(|s| *s == first).cloned().chain(rest).collect();
    }

    /// The song `by` places from `now`. `around`: the end leads to the beginning.
    pub fn step(&mut self, songs: &[String], now: &str, by: i32, shuffle: bool, around: bool) -> Option<String> {
        if shuffle {
            // Songs come and go while others play.
            self.order.retain(|s| songs.contains(s));
            let new: Vec<String> = songs.iter().filter(|s| !self.order.contains(s)).cloned().collect();
            self.order.extend(new);
        }
        let list = if shuffle { &self.order } else { songs };
        let len = i32::try_from(list.len()).ok().filter(|l| *l > 0)?;
        let Some(at) = list.iter().position(|s| s == now) else { return list.first().cloned() };
        let to = at as i32 + by;
        if !around && !(0..len).contains(&to) {
            return None;
        }
        list.get(to.rem_euclid(len) as usize).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn songs(n: usize) -> Vec<String> {
        (0..n).map(|i| format!("s{i}")).collect()
    }

    #[test]
    fn one_after_the_other() {
        let (s, mut q) = (songs(3), Queue::default());
        let mut go = |now: &str, by, around| q.step(&s, now, by, false, around);
        assert_eq!(go("s0", 1, false).as_deref(), Some("s1"));
        assert_eq!(go("s2", 1, false), None, "the end is the end");
        assert_eq!(go("s2", 1, true).as_deref(), Some("s0"), "unless it repeats");
        assert_eq!(go("s0", -1, true).as_deref(), Some("s2"));
        assert_eq!(go("gone", 1, false).as_deref(), Some("s0"), "removed while it played");
        assert_eq!(q.step(&[], "s0", 1, false, true), None);
        assert_eq!(q.step(&songs(1), "s0", 1, false, true).as_deref(), Some("s0"));
    }

    #[test]
    fn shuffled_plays_each_once() {
        let (s, mut q) = (songs(20), Queue::default());
        q.mix(&s, "s7", 42);
        let (mut now, mut heard) = ("s7".to_string(), vec!["s7".to_string()]);
        while let Some(next) = q.step(&s, &now, 1, true, false) {
            heard.push(next.clone());
            now = next;
        }
        assert_ne!(heard, s);
        let mut sorted = heard.clone();
        sorted.sort();
        let mut all = s.clone();
        all.sort();
        assert_eq!(sorted, all);
        // One less, one more.
        let mut changed: Vec<String> = s.iter().filter(|x| **x != heard[1]).cloned().collect();
        changed.push("new".into());
        assert_eq!(q.step(&changed, "s7", 1, true, false).as_ref(), Some(&heard[2]));
        assert_eq!(q.step(&changed, "new", 1, true, false), None);
    }

    #[test]
    fn songs_and_lists() {
        let m = |link: &str| {
            let l = crate::library::music_link(link).unwrap();
            is_song(&SavedMusic { id: l.id, service: l.service, kind: l.kind, title: String::new(), by: String::new(), cover: None, url: l.url, first: None })
        };
        for song in ["https://youtu.be/dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ", "spotify:track:4cOdK2wGLETKBW3PvgPWqT", "https://soundcloud.com/forss/flickermood"] {
            assert!(m(song), "{song}");
        }
        for list in ["https://www.youtube.com/playlist?list=PLabc", "https://open.spotify.com/collection/tracks", "spotify:album:1A2b", "https://soundcloud.com/forss/sets/soulhack", "https://c418.bandcamp.com/album/excursions"] {
            assert!(!m(list), "{list}");
        }
    }
}
