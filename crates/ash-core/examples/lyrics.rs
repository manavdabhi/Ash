//! Tries lyrics matching by hand:
//! `lyrics guess <title> <artist>` prints what to search for,
//! `lyrics best <title> <artist> <secs> < results.json` prints the pick.
use ash_core::lyrics::{guesses, rate, text_of};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a[0] == "guess" {
        for g in guesses(&a[1], &a[2]) {
            println!("{}\t{}", g.title, g.artist.unwrap_or_default());
        }
        return;
    }
    let found: Vec<serde_json::Value> = serde_json::from_reader(std::io::stdin()).unwrap_or_default();
    let secs = a[3].parse().unwrap_or(0);
    let best = found.iter().filter_map(|h| Some((rate(h, &a[1], &a[2], secs)?, h))).max_by(|x, y| x.0.total_cmp(&y.0));
    match best {
        Some((r, h)) => println!("{r:.2} {} / {} {}s timed={}", h["trackName"], h["artistName"], h["duration"], text_of(h, secs).is_some_and(|t| t.trim_start().starts_with('['))),
        None => println!("-"),
    }
}
