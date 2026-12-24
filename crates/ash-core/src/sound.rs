//! Turns the sound that's playing into what the bars and the eyes move to:
//! sixteen bands and the beat, fifty times a second.
//!
//! The samples pass through and are gone: nothing is recorded or kept.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

pub const BANDS: usize = 16;
/// Frames per second.
pub const RATE: u32 = 50;
const SIZE: usize = 2048;

/// One moment of music. Everything is 0–100.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SoundFrame {
    /// Low to high.
    pub bands: Vec<u8>,
    pub level: u8,
    /// Above 0 on a beat: how hard it hits.
    pub beat: u8,
}

pub struct Analyzer {
    rate: f32,
    ring: VecDeque<f32>,
    /// Samples until the next frame.
    due: usize,
    hop: usize,
    window: Vec<f32>,
    edges: Vec<usize>,
    /// The loudest each band has been lately, in dB: quiet songs move as much as loud ones.
    top: [f32; BANDS],
    bass_before: [f32; 2],
    flux: VecDeque<f32>,
    since_beat: u32,
}

/// How far below its loudest a band still shows.
const RANGE: f32 = 26.0;
const FLOOR: f32 = -70.0;

impl Analyzer {
    pub fn new(rate: u32) -> Self {
        let rate = rate.max(8000) as f32;
        // Leans towards the newest samples, so the picture isn't behind the sound.
        let peak = SIZE * 3 / 4;
        let window = (0..SIZE)
            .map(|i| {
                let x = if i < peak { i as f32 / peak as f32 } else { (SIZE - i) as f32 / (SIZE - peak) as f32 };
                0.5 - 0.5 * (std::f32::consts::PI * x).cos()
            })
            .collect();
        // Evenly spaced to the ear, from 45 Hz to 12 kHz.
        let (low, high) = (45.0f32, 12_000f32.min(rate * 0.45));
        let mut edges: Vec<usize> = (0..=BANDS)
            .map(|i| (low * (high / low).powf(i as f32 / BANDS as f32) / rate * SIZE as f32).round() as usize)
            .collect();
        for i in 1..edges.len() {
            edges[i] = edges[i].max(edges[i - 1] + 1).min(SIZE / 2);
        }
        let hop = (rate / RATE as f32) as usize;
        Self {
            rate,
            ring: std::iter::repeat_n(0.0, SIZE).collect(),
            due: hop,
            hop,
            window,
            edges,
            top: [-45.0; BANDS],
            bass_before: [FLOOR; 2],
            flux: VecDeque::new(),
            since_beat: u32::MAX / 2,
        }
    }

    /// Feed mono samples (-1 to 1); `out` gets every frame they complete.
    pub fn feed(&mut self, samples: impl IntoIterator<Item = f32>, mut out: impl FnMut(SoundFrame)) {
        for s in samples {
            self.ring.pop_front();
            self.ring.push_back(if s.is_finite() { s } else { 0.0 });
            self.due -= 1;
            if self.due == 0 {
                self.due = self.hop;
                out(self.frame());
            }
        }
    }

    fn frame(&mut self) -> SoundFrame {
        let mut re: Vec<f32> = self.ring.iter().zip(&self.window).map(|(s, w)| s * w).collect();
        let mut im = vec![0.0; SIZE];
        fft(&mut re, &mut im);
        let power = |a: usize, b: usize| -> f32 {
            let sum: f32 = (a..b).map(|i| re[i] * re[i] + im[i] * im[i]).sum();
            10.0 * (sum / (SIZE * SIZE) as f32 * 8.0 + 1e-12).log10()
        };
        let mut f = SoundFrame { bands: vec![0; BANDS], ..Default::default() };
        let mut sum = 0.0;
        for i in 0..BANDS {
            let db = power(self.edges[i], self.edges[i + 1]);
            // Rises at once, falls 3 dB a second; never so low that hiss dances.
            self.top[i] = db.max(self.top[i] - 3.0 / RATE as f32).max(-52.0);
            let v = ((db - self.top[i]) / RANGE + 1.0).clamp(0.0, 1.0);
            f.bands[i] = (v * 100.0) as u8;
            sum += v;
        }
        f.level = (sum / BANDS as f32 * 100.0) as u8;

        // ── the beat: the bass suddenly getting louder than it was
        let hz = |h: f32| (h / self.rate * SIZE as f32).round().max(1.0) as usize;
        let bass = power(hz(40.0), hz(160.0) + 1).max(FLOOR);
        let rise = (bass - self.bass_before[0].min(self.bass_before[1])).max(0.0);
        self.bass_before = [self.bass_before[1], bass];
        let mean = self.flux.iter().sum::<f32>() / self.flux.len().max(1) as f32;
        self.flux.push_back(rise);
        if self.flux.len() > RATE as usize {
            self.flux.pop_front();
        }
        self.since_beat = self.since_beat.saturating_add(1);
        let loud = f.bands[..4].iter().max().copied().unwrap_or(0);
        if rise > 2.0 && rise > mean * 2.2 && bass > -48.0 && loud >= 55 && self.since_beat > RATE / 4 {
            self.since_beat = 0;
            f.beat = (45.0 + rise * 5.0).min(100.0) as u8;
        }
        f
    }
}

/// In-place radix-2 FFT.
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let (ws, wc) = (-2.0 * std::f32::consts::PI / len as f32).sin_cos();
        for start in (0..n).step_by(len) {
            let (mut cr, mut ci) = (1.0f32, 0.0f32);
            for k in start..start + len / 2 {
                let o = k + len / 2;
                let (tr, ti) = (re[o] * cr - im[o] * ci, re[o] * ci + im[o] * cr);
                (re[o], im[o]) = (re[k] - tr, im[k] - ti);
                re[k] += tr;
                im[k] += ti;
                (cr, ci) = (cr * wc - ci * ws, cr * ws + ci * wc);
            }
        }
        len <<= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::TAU;

    const SR: u32 = 48_000;

    fn run(secs: f32, gain: f32, f: impl Fn(f32) -> f32) -> Vec<SoundFrame> {
        let mut a = Analyzer::new(SR);
        let mut out = vec![];
        a.feed((0..(secs * SR as f32) as usize).map(|i| f(i as f32 / SR as f32) * gain), |x| out.push(x));
        out
    }

    /// A kick drum every `every` seconds over a steady chord.
    fn song(t: f32, every: f32) -> f32 {
        let p = t % every;
        let kick = (TAU * (55.0 * p + 1.5 * (1.0 - (-p * 30.0).exp()))).sin() * (-p * 14.0).exp() * 0.7;
        let chord: f32 = [220.0, 277.2, 329.6, 1320.0, 5000.0].iter().map(|f| (TAU * f * t).sin()).sum::<f32>() * 0.04;
        kick + chord
    }

    #[test]
    fn a_tone_lights_its_own_band() {
        let low = run(1.0, 0.3, |t| (TAU * 60.0 * t).sin());
        let high = run(1.0, 0.3, |t| (TAU * 6000.0 * t).sin());
        let peak = |f: &SoundFrame| f.bands.iter().enumerate().max_by_key(|x| x.1).unwrap().0;
        assert_eq!(low.len(), RATE as usize);
        assert!(peak(&low[45]) <= 2, "{:?}", low[45]);
        assert!(peak(&high[45]) >= 12, "{:?}", high[45]);
    }

    #[test]
    fn finds_the_beat_on_time_loud_or_quiet() {
        for gain in [1.0, 0.05] {
            let every = 0.5;
            let beats: Vec<f32> = run(8.0, gain, |t| song(t, every))
                .iter()
                .enumerate()
                .filter(|(_, f)| f.beat > 0)
                .map(|(i, _)| (i + 1) as f32 / RATE as f32)
                .collect();
            // The first moments teach it what this song is like.
            let late: Vec<f32> = beats.iter().filter(|t| **t > 1.0).map(|t| t % every).collect();
            assert!((13..=15).contains(&late.len()), "gain {gain}: {beats:?}");
            assert!(late.iter().all(|d| *d <= 0.05), "within 50 ms: {late:?}");
        }
    }

    #[test]
    fn steady_sound_has_no_beat_and_silence_is_still() {
        let hum = run(4.0, 0.3, |t| (TAU * 80.0 * t).sin());
        assert!(hum[10..].iter().all(|f| f.beat == 0));
        let quiet = run(2.0, 0.0, |_| 1.0);
        assert!(quiet.iter().all(|f| f.level == 0 && f.beat == 0), "{:?}", quiet[50]);
    }

    #[test]
    fn a_quiet_song_moves_as_much_as_a_loud_one() {
        let range = |g| {
            let f = run(6.0, g, |t| song(t, 0.5));
            let v: Vec<u8> = f[150..].iter().map(|x| x.bands[1]).collect();
            v.iter().max().unwrap() - v.iter().min().unwrap()
        };
        let (loud, quiet) = (range(1.0), range(0.08));
        assert!(loud > 60 && quiet > 60, "{loud} {quiet}");
    }

    /// The song `scripts/try.ps1` plays on real Windows: a kick twice a second.
    #[test]
    fn hears_the_try_out_song() {
        use std::f32::consts::TAU;
        for rate in [44_100u32, 48_000] {
            for gain in [1.0, 0.1, 0.02] {
                let mut a = Analyzer::new(rate);
                let song = (0..rate * 6).map(|i| {
                    let s = (i % (rate / 2)) as f32 / rate as f32;
                    gain * (0.7 * (TAU * 60.0 * s).sin() * (-14.0 * s).exp() + 0.05 * (TAU * 440.0 * s).sin())
                });
                let mut beats = 0;
                a.feed(song, |f| beats += (f.beat > 0) as u32);
                assert!((10..=13).contains(&beats), "{beats} beats at {rate} Hz, gain {gain}");
            }
        }
    }
}
