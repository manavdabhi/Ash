//! Bluetooth devices: what they are and how much charge is left.
//!
//! Windows knows one battery number at most. The left bud, right bud and case
//! come from what the earbuds themselves send:
//! - **Apple** (AirPods, some Beats): a Bluetooth LE advertisement.
//! - **Google Fast Pair** (boAt, realme, OnePlus, Nothing, JBL, Sony, Pixel …):
//!   the *message stream*, <https://developers.google.com/nearby/fast-pair/specifications/extensions/messagestream>.
//! - **Samsung Galaxy Buds**: status messages on their serial channel.
//!
//! This file only decodes bytes; the radio work is in `src-tauri`.

use crate::types::{BtCell, BtDevice, BtKind};

/// What a device told us about itself. `None` = it didn't say.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Report {
    pub left: Option<BtCell>,
    pub right: Option<BtCell>,
    pub case: Option<BtCell>,
    /// One battery for the whole thing (over-ear headphones).
    pub single: Option<BtCell>,
    pub left_in_ear: Option<bool>,
    pub right_in_ear: Option<bool>,
    pub minutes_left: Option<u16>,
    pub firmware: Option<String>,
    pub model: Option<String>,
}

fn cell(percent: u8, charging: bool) -> Option<BtCell> {
    (percent <= 100).then_some(BtCell { percent, charging })
}

impl Report {
    /// Put what was said into the device. A battery reading replaces the
    /// earlier left/right/case as a set: "unknown" means a bud went away.
    pub fn apply(self, d: &mut BtDevice) {
        if self.left.is_some() || self.right.is_some() || self.case.is_some() {
            (d.left, d.right) = (self.left, self.right);
            // The case only reports while it's open; keep its last known charge.
            if self.case.is_some() {
                d.case = self.case;
            }
        }
        if let Some(c) = self.single {
            d.battery = Some(c.percent);
            d.charging = c.charging;
        }
        d.left_in_ear = self.left_in_ear.or(d.left_in_ear);
        d.right_in_ear = self.right_in_ear.or(d.right_in_ear);
        d.minutes_left = self.minutes_left.or(d.minutes_left);
        d.firmware = self.firmware.or(d.firmware.take());
        d.model = self.model.or(d.model.take());
    }
}

// ───────────── Apple ─────────────

pub const APPLE: u16 = 0x004C;

fn apple_model(id: u16) -> Option<&'static str> {
    Some(match id {
        0x2002 => "AirPods",
        0x200F => "AirPods (2nd gen)",
        0x2013 => "AirPods (3rd gen)",
        0x2019 => "AirPods 4",
        0x201B => "AirPods 4 (ANC)",
        0x200E => "AirPods Pro",
        0x2014 | 0x2024 => "AirPods Pro 2",
        0x2027 => "AirPods Pro 3",
        0x200A | 0x201F | 0x202D => "AirPods Max",
        0x2003 => "Powerbeats3",
        0x2005 => "BeatsX",
        0x2006 => "Beats Solo3",
        0x2012 => "Beats Fit Pro",
        _ => return None,
    })
}

/// The "proximity pairing" message (`data` starts after the company id).
/// Charge comes in steps of 10.
pub fn parse_airpods(data: &[u8]) -> Option<Report> {
    if data.len() != 27 || data[0] != 0x07 || data[1] != 25 {
        return None;
    }
    let id = u16::from_le_bytes([data[3], data[4]]);
    let status = data[5];
    let tens = |n: u8, charging: bool| if n <= 10 { cell(n * 10, charging) } else { None };
    let (this, other) = (data[6] & 0x0F, data[6] >> 4);
    let (case, flags) = (data[7] & 0x0F, data[7] >> 4);
    let this = (tens(this, flags & 1 != 0), status & 0x02 != 0);
    let other = (tens(other, flags & 2 != 0), status & 0x08 != 0);
    let model = apple_model(id).map(str::to_string);
    // Over-ear: one battery, no case.
    if matches!(id, 0x200A | 0x201F | 0x202D | 0x2003 | 0x2005 | 0x2006) {
        return Some(Report { single: this.0.or(other.0), model, ..Default::default() });
    }
    // Either bud may be the one talking.
    let (l, r) = if status & 0x20 != 0 { (this, other) } else { (other, this) };
    let ear = |(c, ear): (Option<BtCell>, bool)| c.map(|c| ear && !c.charging);
    Some(Report { left: l.0, right: r.0, case: tens(case, flags & 4 != 0), left_in_ear: ear(l), right_in_ear: ear(r), model, ..Default::default() })
}

// ───────────── Google Fast Pair ─────────────

/// The message stream's fixed RFCOMM service.
pub const FAST_PAIR_STREAM: u128 = 0xdf21fe2c_2515_4fdb_8886_f12c4d67927c;

/// Cuts the byte stream into messages: group, code, 16-bit length, data.
#[derive(Default)]
pub struct FastPair {
    buf: Vec<u8>,
}

impl FastPair {
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<Report> {
        self.buf.extend_from_slice(bytes);
        let mut out = Vec::new();
        while self.buf.len() >= 4 {
            let len = u16::from_be_bytes([self.buf[2], self.buf[3]]) as usize;
            if self.buf.len() < 4 + len {
                break;
            }
            let msg: Vec<u8> = self.buf.drain(..4 + len).collect();
            out.extend(fast_pair(msg[0], msg[1], &msg[4..]));
        }
        out
    }
}

fn fast_pair(group: u8, code: u8, data: &[u8]) -> Option<Report> {
    let level = |b: u8| cell(b & 0x7F, b & 0x80 != 0);
    match (group, code, data) {
        (0x03, 0x03, [one]) => Some(Report { single: level(*one), ..Default::default() }),
        (0x03, 0x03, [l, r, c, ..]) => Some(Report { left: level(*l), right: level(*r), case: level(*c), ..Default::default() }),
        (0x03, 0x04, [m]) => Some(Report { minutes_left: Some(*m as u16), ..Default::default() }),
        (0x03, 0x04, [a, b]) => Some(Report { minutes_left: Some(u16::from_be_bytes([*a, *b])), ..Default::default() }),
        (0x03, 0x09, v) => {
            let s = String::from_utf8_lossy(v).trim_matches(['\0', ' ']).to_string();
            (!s.is_empty() && s.len() < 40).then(|| Report { firmware: Some(s), ..Default::default() })
        }
        _ => None,
    }
}

// ───────────── Samsung ─────────────

/// Serial services of Galaxy Buds, newest first.
pub const SAMSUNG_SERVICES: [u128; 3] = [
    0x2e73a4ad_332d_41fc_90e2_16bef06523f2,
    0x00001101_0000_1000_8000_00805f9b34fb,
    0x00001102_0000_1000_8000_00805f9b34fd,
];

fn crc16(data: &[u8]) -> u16 {
    data.iter().fold(0, |mut crc, b| {
        crc ^= (*b as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 { (crc << 1) ^ 0x1021 } else { crc << 1 };
        }
        crc
    })
}

/// Galaxy Buds frames: start, length, message id, payload, CRC-16, end.
/// The first Galaxy Buds (2019) use different markers and a shorter header.
#[derive(Default)]
pub struct Samsung {
    buf: Vec<u8>,
}

impl Samsung {
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<Report> {
        self.buf.extend_from_slice(bytes);
        let mut out = Vec::new();
        // Take the first whole, valid frame wherever it starts, so stray
        // bytes can't hold up what comes after them.
        while let Some((at, end)) = (0..self.buf.len()).find_map(|i| Some((i, i + frame_len(&self.buf[i..])?))) {
            let f = &self.buf[at..end];
            out.extend(samsung(f[3], &f[4..f.len() - 3], f[0] == 0xFE));
            self.buf.drain(..end);
        }
        // Longer than any frame: the start is junk.
        let extra = self.buf.len().saturating_sub(1100);
        self.buf.drain(..extra);
        out
    }
}

/// Length of the valid frame at the start of `b`, if there is one.
fn frame_len(b: &[u8]) -> Option<usize> {
    let (size, last) = match b {
        [0xFD, a, b, ..] => (u16::from_le_bytes([*a, *b]) as usize & 0x3FF, 0xDD),
        [0xFE, _, n, ..] => (*n as usize, 0xEE),
        _ => return None,
    };
    let end = 3 + size;
    if size < 3 || *b.get(end)? != last {
        return None;
    }
    (crc16(&b[3..end - 2]) == u16::from_le_bytes([b[end - 2], b[end - 1]])).then_some(end + 1)
}

fn samsung(id: u8, p: &[u8], first_gen: bool) -> Option<Report> {
    // 0x60 short status, 0x61 full status (one extra byte in front).
    let p = match id {
        0x60 => p,
        0x61 => p.get(1..)?,
        _ => return None,
    };
    let bud = |b: u8, placed: bool| if b == 0 && !placed { None } else { cell(b, false) };
    if first_gen {
        let [_, l, r, _, _, worn, ..] = *p else { return None };
        return Some(Report {
            left: bud(l, false),
            right: bud(r, false),
            left_in_ear: Some(worn & 0x01 != 0),
            right_in_ear: Some(worn & 0x10 != 0),
            ..Default::default()
        });
    }
    let [_, l, r, _, _, place, case, ..] = *p else { return None };
    let (pl, pr) = (place >> 4, place & 0x0F);
    // Where a bud is: 0 disconnected, 1 in the ear, 2 out, 3 case open, 4 case closed.
    let mut rep = Report {
        left: bud(l, pl != 0),
        right: bud(r, pr != 0),
        case: if case == 0 { None } else { cell(case, false) },
        left_in_ear: Some(pl == 1),
        right_in_ear: Some(pr == 1),
        ..Default::default()
    };
    // The short status of newer buds ends with charging bits.
    if id == 0x60 {
        if let Some(f) = p.get(7) {
            for (c, bit) in [(&mut rep.left, 0x10), (&mut rep.right, 0x04), (&mut rep.case, 0x01)] {
                if let Some(c) = c {
                    c.charging = f & bit != 0;
                }
            }
        }
    }
    Some(rep)
}

// ───────────── what it is ─────────────

/// From the Bluetooth class of device (24 bits), helped by the name.
pub fn classify(class: u32, name: &str) -> BtKind {
    let n = name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| n.contains(w));
    let (major, minor) = ((class >> 8) & 0x1F, (class >> 2) & 0x3F);
    if has(&["watch", "band "]) || (major == 7 && minor == 1) {
        return BtKind::Watch;
    }
    if has(&["airpods max"]) {
        return BtKind::Headphones;
    }
    if major == 4 || major == 0 {
        if has(&["buds", "airpods", "airdopes", "earbud", "tws", "pods", "ear (", "ear(", "earfun", "bullets", "rockerz 2", "wf-"]) {
            return BtKind::Earbuds;
        }
        if has(&["speaker", "soundbar", "stone", "boombox", "flip", "charge 5", "charge 6", "clip ", "echo"]) {
            return BtKind::Speaker;
        }
        if has(&["headphone", "headset", "rockerz", "wh-", "quietcomfort", "major", "tune "]) {
            return BtKind::Headphones;
        }
    }
    match (major, minor) {
        (4, 5 | 7 | 8 | 10) => BtKind::Speaker,
        (4, _) => BtKind::Headphones,
        (1, _) => BtKind::Computer,
        (2, _) => BtKind::Phone,
        // Peripheral: joystick/gamepad in the low bits, keyboard/mouse on top.
        (5, m) if matches!(m & 0x0F, 1 | 2) || has(&["controller", "gamepad"]) => BtKind::Gamepad,
        (5, m) if m & 0x10 != 0 => BtKind::Keyboard,
        (5, m) if m & 0x20 != 0 => BtKind::Mouse,
        _ if has(&["controller", "gamepad", "joy-con"]) => BtKind::Gamepad,
        _ if has(&["keyboard", "keys"]) => BtKind::Keyboard,
        _ if has(&["mouse", "mx master", "mx anywhere", "trackpad"]) => BtKind::Mouse,
        _ if has(&["pen", "stylus"]) => BtKind::Pen,
        _ => BtKind::Other,
    }
}

impl BtKind {
    pub fn is_audio(self) -> bool {
        matches!(self, BtKind::Earbuds | BtKind::Headphones | BtKind::Speaker)
    }
}

/// `AABBCCDDEEFF`, as Windows writes it in device ids.
pub fn address(a: u64) -> String {
    format!("{:012X}", a & 0xFFFF_FFFF_FFFF)
}

/// The two radios of one device are listed apart ("LE_Buds" beside "Buds").
pub fn plain_name(name: &str) -> &str {
    let n = name.trim();
    ["LE_", "LE-", "LE "].iter().find_map(|p| n.strip_prefix(p)).unwrap_or(n)
}

// ───────────── charge over time ─────────────

/// The charge that decides how long it lasts: the emptier bud in use.
pub fn lowest(d: &BtDevice) -> Option<BtCell> {
    let buds = [d.left, d.right].into_iter().flatten().filter(|c| !c.charging).min_by_key(|c| c.percent);
    buds.or(d.battery.map(|percent| BtCell { percent, charging: d.charging }))
}

/// Guesses the time left from how fast the charge has been falling.
#[derive(Debug, Default, Clone)]
pub struct Drain {
    first: Option<(i64, u8)>,
    last: Option<(i64, u8)>,
}

impl Drain {
    pub fn minutes_left(&mut self, now_ms: i64, c: Option<BtCell>) -> Option<u16> {
        let Some(c) = c.filter(|c| !c.charging) else {
            *self = Self::default();
            return None;
        };
        match self.last {
            // Charged in between: start over.
            Some((_, p)) if c.percent > p => *self = Self { first: None, last: Some((now_ms, c.percent)) },
            // The first drop starts the clock; before it we don't know how long the step already lasted.
            Some((_, p)) if c.percent < p => {
                self.last = Some((now_ms, c.percent));
                self.first.get_or_insert((now_ms, c.percent));
            }
            Some(_) => {}
            None => self.last = Some((now_ms, c.percent)),
        }
        let ((t0, p0), (t1, p1)) = (self.first?, self.last?);
        let (used, ms) = (p0.saturating_sub(p1) as i64, t1 - t0);
        (used >= 5 && ms >= 10 * 60_000).then(|| (ms * p1 as i64 / used / 60_000).min(6000) as u16)
    }
}

/// Which "running low" step was reached: 20 or 10, each told once per charge.
#[derive(Debug, Default, Clone)]
pub struct LowWatch {
    told: Option<u8>,
}

impl LowWatch {
    pub fn check(&mut self, c: Option<BtCell>) -> Option<u8> {
        let c = c?;
        if c.charging || c.percent > 25 {
            self.told = None;
            return None;
        }
        let step = match c.percent {
            0..=10 => 10,
            11..=20 => 20,
            _ => return None,
        };
        let news = self.told.is_none_or(|t| step < t);
        if news {
            self.told = Some(step);
        }
        news.then_some(step)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(percent: u8, charging: bool) -> Option<BtCell> {
        Some(BtCell { percent, charging })
    }

    fn airpods(status: u8, buds: u8, case: u8) -> Vec<u8> {
        let mut d = vec![0x07, 25, 0x01, 0x14, 0x20, status, buds, case, 0x00, 0x00, 0x00];
        d.resize(27, 0xAB);
        d
    }

    #[test]
    fn airpods_left_talking() {
        // Left talks: left 90 % in ear, right 40 % charging, case 70 %.
        let r = parse_airpods(&airpods(0x20 | 0x02, 0x49, 0x27)).unwrap();
        assert_eq!((r.left, r.right, r.case), (c(90, false), c(40, true), c(70, false)));
        assert_eq!((r.left_in_ear, r.right_in_ear), (Some(true), Some(false)));
        assert_eq!(r.model.as_deref(), Some("AirPods Pro 2"));
    }

    #[test]
    fn airpods_right_talking_and_unknowns() {
        let r = parse_airpods(&airpods(0x08, 0xF9, 0x4F)).unwrap();
        assert_eq!((r.right, r.left, r.case), (c(90, false), None, None));
        assert_eq!(r.left_in_ear, None);
        assert!(parse_airpods(&[0x10, 5, 1]).is_none(), "other Apple messages");
        assert!(parse_airpods(&[]).is_none());
    }

    #[test]
    fn airpods_max_has_one_battery() {
        let mut d = airpods(0x20, 0xF8, 0x1F);
        (d[3], d[4]) = (0x0A, 0x20);
        let r = parse_airpods(&d).unwrap();
        assert_eq!((r.single, r.left), (c(80, true), None));
    }

    #[test]
    fn fast_pair_documented_examples() {
        let mut f = FastPair::default();
        // Model id, then battery "0x0303000357417F", split across reads.
        assert!(f.feed(&[0x03, 0x01, 0x00, 0x03, 0xAA, 0xBB, 0xCC, 0x03, 0x03, 0x00]).is_empty());
        let r = f.feed(&[0x03, 0x57, 0x41, 0x7F, 0x03, 0x04, 0x00, 0x01, 0xF0]);
        assert_eq!(r.len(), 2);
        assert_eq!((r[0].left, r[0].right, r[0].case), (c(87, false), c(65, false), None));
        assert_eq!(r[1].minutes_left, Some(240));
        let r = f.feed(&[0x03, 0x03, 0x00, 0x03, 0xE4, 0xE4, 0x32]);
        assert_eq!((r[0].left, r[0].case), (c(100, true), c(50, false)));
        assert_eq!(f.feed(b"\x03\x09\x00\x051.2.3")[0].firmware.as_deref(), Some("1.2.3"));
        assert_eq!(f.feed(&[0x03, 0x03, 0x00, 0x01, 0x46])[0].single, c(70, false));
    }

    fn frame(id: u8, payload: &[u8], first_gen: bool) -> Vec<u8> {
        let mut body = vec![id];
        body.extend(payload);
        let crc = crc16(&body);
        let size = (body.len() + 2) as u16;
        let mut f = if first_gen { vec![0xFE, 0, size as u8] } else { vec![0xFD, size as u8, (size >> 8) as u8] };
        f.extend(body);
        f.extend(crc.to_le_bytes());
        f.push(if first_gen { 0xEE } else { 0xDD });
        f
    }

    #[test]
    fn crc_is_ccitt() {
        assert_eq!(crc16(b"123456789"), 0x31C3);
    }

    #[test]
    fn galaxy_buds() {
        let mut s = Samsung::default();
        let mut bytes = vec![0x00, 0xFD, 0x02]; // noise first
        bytes.extend(frame(0x61, &[11, 0, 80, 75, 1, 1, 0x13, 60, 0, 0], false));
        bytes.extend(frame(0x42, &[1, 2], false));
        let (a, b) = bytes.split_at(9);
        assert!(s.feed(a).is_empty());
        let r = s.feed(b);
        assert_eq!(r.len(), 1);
        assert_eq!((r[0].left, r[0].right, r[0].case), (c(80, false), c(75, false), c(60, false)));
        assert_eq!((r[0].left_in_ear, r[0].right_in_ear), (Some(true), Some(false)));
        let r = s.feed(&frame(0x60, &[11, 80, 75, 1, 1, 0x33, 60, 0x14], false));
        assert_eq!((r[0].left, r[0].right, r[0].case), (c(80, true), c(75, true), c(60, false)));
        let mut bad = frame(0x60, &[11, 80, 75, 1, 1, 0x33, 60, 0x14], false);
        bad[5] ^= 1;
        assert!(s.feed(&bad).is_empty(), "a wrong checksum is ignored");
        let r = s.feed(&frame(0x60, &[0, 50, 40, 1, 1, 0x11], true));
        assert_eq!((r.len(), r[0].left, r[0].case, r[0].right_in_ear), (1, c(50, false), None, Some(true)));
    }

    #[test]
    fn kinds() {
        assert_eq!(classify(0x240404, "Galaxy Buds2 Pro (A1B2)"), BtKind::Earbuds);
        assert_eq!(classify(0x240404, "boAt Airdopes 141"), BtKind::Earbuds);
        assert_eq!(classify(0x240418, "WH-1000XM4"), BtKind::Headphones);
        assert_eq!(classify(0x240414, "JBL Go"), BtKind::Speaker);
        assert_eq!(classify(0x5A020C, "Zain's phone"), BtKind::Phone);
        assert_eq!(classify(0x002580, "Logi M720"), BtKind::Mouse);
        assert_eq!(classify(0x002540, "K380"), BtKind::Keyboard);
        assert_eq!(classify(0x002508, "Wireless Controller"), BtKind::Gamepad);
        assert_eq!(classify(0, "MX Master 3"), BtKind::Mouse);
        assert_eq!(classify(0, "Thing"), BtKind::Other);
    }

    #[test]
    fn names_and_addresses() {
        assert_eq!(plain_name("LE_WH-1000XM4"), "WH-1000XM4");
        assert_eq!(plain_name("LEGO"), "LEGO");
        assert_eq!(address(0x0A1B2C3D4E5F), "0A1B2C3D4E5F");
    }

    #[test]
    fn time_left() {
        let min = 60_000;
        let mut d = Drain::default();
        assert_eq!(d.minutes_left(0, c(80, false)), None);
        assert_eq!(d.minutes_left(5 * min, c(79, false)), None);
        assert_eq!(d.minutes_left(20 * min, c(76, false)), None, "too little to judge");
        // 79 → 69 in 50 minutes: 5 minutes per percent.
        assert_eq!(d.minutes_left(55 * min, c(69, false)), Some(345));
        assert_eq!(d.minutes_left(60 * min, c(69, true)), None, "charging");
        assert_eq!(d.minutes_left(90 * min, c(90, false)), None, "starts over");
    }

    #[test]
    fn low_once_per_charge() {
        let mut w = LowWatch::default();
        let steps: Vec<_> = [50, 20, 19, 10, 9, 60, 18].iter().map(|p| w.check(c(*p, false))).collect();
        assert_eq!(steps, [None, Some(20), None, Some(10), None, None, Some(20)]);
        assert_eq!(w.check(c(5, true)), None);
    }

    #[test]
    fn case_keeps_its_last_charge() {
        let mut d = BtDevice::default();
        Report { left: c(80, false), right: c(70, false), case: c(50, false), ..Default::default() }.apply(&mut d);
        Report { left: c(79, false), right: None, case: None, left_in_ear: Some(true), ..Default::default() }.apply(&mut d);
        assert_eq!((d.left, d.right, d.case, d.left_in_ear), (c(79, false), None, c(50, false), Some(true)));
        assert_eq!(lowest(&d), c(79, false));
    }
}
