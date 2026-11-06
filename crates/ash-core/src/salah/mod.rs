//! Prayer times, calculated fully offline.
//!
//! A faithful Rust port of the Adhan library's algorithm (adhan-js 4.x, MIT),
//! including every calculation method, both Asr conventions, the high-latitude
//! rules and polar-circle resolution. `tests/salah_reference.rs` checks the
//! output against values produced by adhan-js itself, to the second.
//!
//! Times are computed as UTC instants for the *local date of the place*; the UI
//! formats them in the place's time zone.

pub mod astro;

use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use astro::SolarTime;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum CalcMethod {
    /// Muslim World League (18° / 17°)
    MuslimWorldLeague,
    /// Egyptian General Authority of Survey (19.5° / 17.5°)
    Egyptian,
    /// University of Islamic Sciences, Karachi (18° / 18°)
    Karachi,
    /// Umm al-Qura University, Makkah (18.5°, Isha 90 min after Maghrib)
    UmmAlQura,
    /// Dubai (18.2° / 18.2°)
    Dubai,
    /// Moonsighting Committee (18° / 18° with seasonal adjustment)
    MoonsightingCommittee,
    /// ISNA (15° / 15°)
    NorthAmerica,
    /// Kuwait (18° / 17.5°)
    Kuwait,
    /// Qatar (18°, Isha 90 min after Maghrib)
    Qatar,
    /// Singapore (20° / 18°)
    Singapore,
    /// Institute of Geophysics, University of Tehran (17.7° / 14°, Maghrib 4.5°)
    Tehran,
    /// Diyanet, Turkey (18° / 17°)
    Turkey,
}

impl CalcMethod {
    pub const ALL: [CalcMethod; 12] = [
        CalcMethod::Karachi,
        CalcMethod::MuslimWorldLeague,
        CalcMethod::Egyptian,
        CalcMethod::UmmAlQura,
        CalcMethod::Dubai,
        CalcMethod::MoonsightingCommittee,
        CalcMethod::NorthAmerica,
        CalcMethod::Kuwait,
        CalcMethod::Qatar,
        CalcMethod::Singapore,
        CalcMethod::Tehran,
        CalcMethod::Turkey,
    ];

    /// The method's standard parameters (as in adhan's `CalculationMethod`).
    pub fn params(self) -> Params {
        let mut p = Params::new(self, 0.0, 0.0);
        match self {
            CalcMethod::MuslimWorldLeague => {
                (p.fajr_angle, p.isha_angle) = (18.0, 17.0);
                p.method_adjustments.dhuhr = 1;
            }
            CalcMethod::Egyptian => {
                (p.fajr_angle, p.isha_angle) = (19.5, 17.5);
                p.method_adjustments.dhuhr = 1;
            }
            CalcMethod::Karachi => {
                (p.fajr_angle, p.isha_angle) = (18.0, 18.0);
                p.method_adjustments.dhuhr = 1;
            }
            CalcMethod::UmmAlQura => {
                p.fajr_angle = 18.5;
                p.isha_interval = 90;
            }
            CalcMethod::Dubai => {
                (p.fajr_angle, p.isha_angle) = (18.2, 18.2);
                p.method_adjustments =
                    Adjust { sunrise: -3, dhuhr: 3, asr: 3, maghrib: 3, ..Adjust::default() };
            }
            CalcMethod::MoonsightingCommittee => {
                (p.fajr_angle, p.isha_angle) = (18.0, 18.0);
                p.method_adjustments = Adjust { dhuhr: 5, maghrib: 3, ..Adjust::default() };
            }
            CalcMethod::NorthAmerica => {
                (p.fajr_angle, p.isha_angle) = (15.0, 15.0);
                p.method_adjustments.dhuhr = 1;
            }
            CalcMethod::Kuwait => (p.fajr_angle, p.isha_angle) = (18.0, 17.5),
            CalcMethod::Qatar => {
                p.fajr_angle = 18.0;
                p.isha_interval = 90;
            }
            CalcMethod::Singapore => {
                (p.fajr_angle, p.isha_angle) = (20.0, 18.0);
                p.method_adjustments.dhuhr = 1;
                p.rounding = Rounding::Up;
            }
            CalcMethod::Tehran => {
                (p.fajr_angle, p.isha_angle) = (17.7, 14.0);
                p.maghrib_angle = 4.5;
            }
            CalcMethod::Turkey => {
                (p.fajr_angle, p.isha_angle) = (18.0, 17.0);
                p.method_adjustments =
                    Adjust { sunrise: -7, dhuhr: 5, asr: 4, maghrib: 7, ..Adjust::default() };
            }
        }
        p
    }
}

/// Asr juristic convention.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Madhab {
    /// Shafi'i, Maliki, Hanbali: shadow length 1×.
    Shafi,
    /// Hanafi: shadow length 2×.
    Hanafi,
}

impl Madhab {
    pub fn shadow_length(self) -> f64 {
        match self {
            Madhab::Shafi => 1.0,
            Madhab::Hanafi => 2.0,
        }
    }
}

/// How Fajr/Isha are bounded where twilight lasts all night.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum HighLatitudeRule {
    /// Adhan's recommendation: seventh of the night above 48°, otherwise middle of the night.
    Recommended,
    MiddleOfTheNight,
    SeventhOfTheNight,
    TwilightAngle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Rounding {
    Nearest,
    Up,
    None,
}

/// Twilight definition for the Moonsighting Committee's Isha.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Shafaq {
    General,
    Ahmer,
    Abyad,
}

/// What to do inside the polar circle when the sun doesn't rise or set.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PolarResolution {
    /// Use the nearest latitude (in 0.5° steps) where the sun rises and sets.
    AqrabBalad,
    /// Use the nearest day on which the sun rises and sets.
    AqrabYaum,
    /// Leave times undefined.
    Unresolved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Prayer {
    Fajr,
    Sunrise,
    Dhuhr,
    Asr,
    Maghrib,
    Isha,
}

impl Prayer {
    pub const ALL: [Prayer; 6] =
        [Prayer::Fajr, Prayer::Sunrise, Prayer::Dhuhr, Prayer::Asr, Prayer::Maghrib, Prayer::Isha];
    /// The five obligatory prayers (no sunrise).
    pub const FIVE: [Prayer; 5] =
        [Prayer::Fajr, Prayer::Dhuhr, Prayer::Asr, Prayer::Maghrib, Prayer::Isha];

    pub fn as_str(self) -> &'static str {
        match self {
            Prayer::Fajr => "fajr",
            Prayer::Sunrise => "sunrise",
            Prayer::Dhuhr => "dhuhr",
            Prayer::Asr => "asr",
            Prayer::Maghrib => "maghrib",
            Prayer::Isha => "isha",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Prayer::Fajr => "Fajr",
            Prayer::Sunrise => "Sunrise",
            Prayer::Dhuhr => "Dhuhr",
            Prayer::Asr => "Asr",
            Prayer::Maghrib => "Maghrib",
            Prayer::Isha => "Isha",
        }
    }

    pub fn parse(s: &str) -> Option<Prayer> {
        Prayer::ALL.into_iter().find(|p| p.as_str() == s)
    }
}

/// Minute adjustments per prayer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Adjust {
    pub fajr: i32,
    pub sunrise: i32,
    pub dhuhr: i32,
    pub asr: i32,
    pub maghrib: i32,
    pub isha: i32,
}

/// Full calculation parameters (mirrors adhan's `CalculationParameters`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Params {
    pub method: CalcMethod,
    pub fajr_angle: f64,
    pub isha_angle: f64,
    /// Minutes after Maghrib; when > 0, `isha_angle` is ignored.
    pub isha_interval: i32,
    pub maghrib_angle: f64,
    pub madhab: Madhab,
    pub high_latitude_rule: HighLatitudeRule,
    pub adjustments: Adjust,
    pub method_adjustments: Adjust,
    pub rounding: Rounding,
    pub shafaq: Shafaq,
    pub polar: PolarResolution,
}

impl Params {
    fn new(method: CalcMethod, fajr_angle: f64, isha_angle: f64) -> Self {
        Params {
            method,
            fajr_angle,
            isha_angle,
            isha_interval: 0,
            maghrib_angle: 0.0,
            madhab: Madhab::Shafi,
            high_latitude_rule: HighLatitudeRule::MiddleOfTheNight,
            adjustments: Adjust::default(),
            method_adjustments: Adjust::default(),
            rounding: Rounding::Nearest,
            shafaq: Shafaq::General,
            polar: PolarResolution::Unresolved,
        }
    }

    /// (fajr, isha) portions of the night for the high-latitude safety bounds.
    fn night_portions(&self, latitude: f64) -> (f64, f64) {
        let rule = match self.high_latitude_rule {
            HighLatitudeRule::Recommended if latitude > 48.0 => HighLatitudeRule::SeventhOfTheNight,
            HighLatitudeRule::Recommended => HighLatitudeRule::MiddleOfTheNight,
            r => r,
        };
        match rule {
            HighLatitudeRule::SeventhOfTheNight => (1.0 / 7.0, 1.0 / 7.0),
            HighLatitudeRule::TwilightAngle => (self.fajr_angle / 60.0, self.isha_angle / 60.0),
            _ => (0.5, 0.5),
        }
    }
}

/// One day's prayer times as Unix milliseconds (UTC instants).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PrayerTimes {
    pub fajr: i64,
    pub sunrise: i64,
    pub dhuhr: i64,
    pub asr: i64,
    pub maghrib: i64,
    pub isha: i64,
    /// Rounded sunset (without Maghrib adjustments).
    pub sunset: i64,
}

impl PrayerTimes {
    pub fn get(&self, p: Prayer) -> i64 {
        match p {
            Prayer::Fajr => self.fajr,
            Prayer::Sunrise => self.sunrise,
            Prayer::Dhuhr => self.dhuhr,
            Prayer::Asr => self.asr,
            Prayer::Maghrib => self.maghrib,
            Prayer::Isha => self.isha,
        }
    }
}

const MOONSIGHTING_HIGH_LATITUDE: f64 = 55.0;

/// Equivalent of JS `TimeComponents(num).utcDate(y, m, d)` → Unix ms.
/// Returns `None` for NaN (the event doesn't happen that day).
fn utc_ms(date: NaiveDate, hours_f: f64) -> Option<i64> {
    if !hours_f.is_finite() {
        return None;
    }
    let hours = hours_f.floor();
    let minutes = ((hours_f - hours) * 60.0).floor();
    let seconds = ((hours_f - (hours + minutes / 60.0)) * 60.0 * 60.0).floor();
    let days = date.signed_duration_since(NaiveDate::from_ymd_opt(1970, 1, 1)?).num_days();
    Some(days * 86_400_000 + (hours as i64) * 3_600_000 + (minutes as i64) * 60_000 + (seconds as i64) * 1000)
}

/// JS `new Date(t + seconds * 1000)` (truncates to whole ms).
fn add_secs(ms: i64, seconds: f64) -> i64 {
    (ms as f64 + seconds * 1000.0).trunc() as i64
}

/// adhan's `roundedMinute`: looks only at the whole-seconds field.
fn rounded_minute(ms: i64, rounding: Rounding) -> i64 {
    let seconds = ms.div_euclid(1000).rem_euclid(60);
    let offset = match rounding {
        Rounding::Up => 60 - seconds,
        Rounding::None => 0,
        Rounding::Nearest => {
            if seconds >= 30 {
                60 - seconds
            } else {
                -seconds
            }
        }
    };
    ms + offset * 1000
}

fn solar_time(date: NaiveDate, lat: f64, lon: f64) -> SolarTime {
    SolarTime::new(date.year(), date.month(), date.day(), lat, lon)
}

/// Polar-circle resolution: returns (today, tomorrow) solar times to use.
fn resolve_polar(
    resolution: PolarResolution,
    date: NaiveDate,
    lat: f64,
    lon: f64,
) -> Option<(SolarTime, SolarTime)> {
    const STEP: f64 = 0.5;
    const UNSAFE_LATITUDE: f64 = 65.0;
    match resolution {
        PolarResolution::Unresolved => None,
        PolarResolution::AqrabYaum => {
            // Search outwards day by day (alternating direction), up to half a year.
            let mut days_added: i64 = 1;
            let mut direction: i64 = 1;
            while days_added <= (365.0f64 / 2.0).ceil() as i64 {
                let test = date + chrono::Duration::days(direction * days_added);
                let tomorrow = test + chrono::Duration::days(1);
                let st = solar_time(test, lat, lon);
                let st_t = solar_time(tomorrow, lat, lon);
                if st.is_valid() && st_t.is_valid() {
                    return Some((st, st_t));
                }
                if direction < 0 {
                    days_added += 1;
                }
                direction = -direction;
            }
            None
        }
        PolarResolution::AqrabBalad => {
            let tomorrow = date + chrono::Duration::days(1);
            let mut latitude = lat - lat.signum() * STEP;
            loop {
                let st = solar_time(date, latitude, lon);
                let st_t = solar_time(tomorrow, latitude, lon);
                if st.is_valid() && st_t.is_valid() {
                    return Some((st, st_t));
                }
                if latitude.abs() >= UNSAFE_LATITUDE {
                    latitude -= latitude.signum() * STEP;
                } else {
                    return None;
                }
            }
        }
    }
}

/// Calculate the prayer times for `date` (the place's local date) at `lat`/`lon`.
/// Returns `None` only when the times are genuinely undefined (polar day/night
/// with no resolution).
pub fn compute(date: NaiveDate, lat: f64, lon: f64, params: &Params) -> Option<PrayerTimes> {
    let tomorrow = date.succ_opt()?;
    let mut st = solar_time(date, lat, lon);
    let mut st_tomorrow = solar_time(tomorrow, lat, lon);

    let mut dhuhr = utc_ms(date, st.transit);
    let mut sunrise = utc_ms(date, st.sunrise);
    let mut sunset = utc_ms(date, st.sunset);

    if (sunrise.is_none() || sunset.is_none() || st_tomorrow.sunrise.is_nan())
        && params.polar != PolarResolution::Unresolved
    {
        if let Some((a, b)) = resolve_polar(params.polar, date, lat, lon) {
            st = a;
            st_tomorrow = b;
        }
        dhuhr = utc_ms(date, st.transit);
        sunrise = utc_ms(date, st.sunrise);
        sunset = utc_ms(date, st.sunset);
    }

    let dhuhr = dhuhr?;
    let sunrise = sunrise?;
    let sunset = sunset?;
    let asr = utc_ms(date, st.afternoon(params.madhab.shadow_length()))?;
    let tomorrow_sunrise = utc_ms(tomorrow, st_tomorrow.sunrise)?;
    let night_secs = (tomorrow_sunrise - sunset) as f64 / 1000.0;
    let (fajr_portion, isha_portion) = params.night_portions(lat);
    let is_mc = params.method == CalcMethod::MoonsightingCommittee;
    let day_of_year = date.ordinal();
    let year = date.year();

    // ── Fajr
    let mut fajr = utc_ms(date, st.hour_angle(-params.fajr_angle, false));
    if is_mc && lat >= MOONSIGHTING_HIGH_LATITUDE {
        fajr = Some(add_secs(sunrise, -(night_secs / 7.0)));
    }
    let safe_fajr = if is_mc {
        add_secs(sunrise, astro::season_adjusted_morning_twilight_secs(lat, day_of_year, year))
    } else {
        add_secs(sunrise, -(fajr_portion * night_secs))
    };
    let fajr = match fajr {
        Some(f) if safe_fajr <= f => f,
        _ => safe_fajr,
    };

    // ── Isha
    let isha = if params.isha_interval > 0 {
        add_secs(sunset, params.isha_interval as f64 * 60.0)
    } else {
        let mut isha = utc_ms(date, st.hour_angle(-params.isha_angle, true));
        if is_mc && lat >= MOONSIGHTING_HIGH_LATITUDE {
            isha = Some(add_secs(sunset, night_secs / 7.0));
        }
        let safe_isha = if is_mc {
            add_secs(
                sunset,
                astro::season_adjusted_evening_twilight_secs(lat, day_of_year, year, params.shafaq),
            )
        } else {
            add_secs(sunset, isha_portion * night_secs)
        };
        match isha {
            Some(i) if safe_isha >= i => i,
            _ => safe_isha,
        }
    };

    // ── Maghrib (Tehran uses an angle, bounded by sunset and Isha)
    let mut maghrib = sunset;
    if params.maghrib_angle != 0.0 {
        if let Some(angle_based) = utc_ms(date, st.hour_angle(-params.maghrib_angle, true)) {
            if sunset < angle_based && isha > angle_based {
                maghrib = angle_based;
            }
        }
    }

    let adj = |user: i32, method: i32| (user + method) as f64 * 60.0;
    let (a, m) = (params.adjustments, params.method_adjustments);
    let r = params.rounding;
    Some(PrayerTimes {
        fajr: rounded_minute(add_secs(fajr, adj(a.fajr, m.fajr)), r),
        sunrise: rounded_minute(add_secs(sunrise, adj(a.sunrise, m.sunrise)), r),
        dhuhr: rounded_minute(add_secs(dhuhr, adj(a.dhuhr, m.dhuhr)), r),
        asr: rounded_minute(add_secs(asr, adj(a.asr, m.asr)), r),
        maghrib: rounded_minute(add_secs(maghrib, adj(a.maghrib, m.maghrib)), r),
        isha: rounded_minute(add_secs(isha, adj(a.isha, m.isha)), r),
        sunset: rounded_minute(sunset, r),
    })
}

/// [`compute`] plus a safety net for extreme latitudes.
///
/// Above ~65° in winter the sun can stay so low that Asr's shadow condition is
/// never met; the astronomical formula (in adhan too) then yields an Asr after
/// Maghrib or on the next day. For display we keep the ordering sane by placing
/// Asr at two thirds of the way from Dhuhr to Maghrib in that case, and make
/// sure every time is strictly after the previous one.
pub fn compute_for_display(date: NaiveDate, lat: f64, lon: f64, params: &Params) -> Option<PrayerTimes> {
    let mut t = compute(date, lat, lon, params)?;
    const MIN: i64 = 60_000;
    if t.asr <= t.dhuhr || t.asr >= t.maghrib {
        let span = (t.maghrib - t.dhuhr).max(2 * MIN);
        t.asr = t.dhuhr + span * 2 / 3;
        t.asr -= t.asr.rem_euclid(MIN);
    }
    // Strictly increasing, one minute apart at least.
    let mut prev = t.fajr;
    for v in [&mut t.sunrise, &mut t.dhuhr, &mut t.asr, &mut t.maghrib, &mut t.isha] {
        if *v <= prev {
            *v = prev + MIN;
        }
        prev = *v;
    }
    Some(t)
}

/// Build parameters from Ash's settings. Ash defaults polar resolution to
/// "nearest latitude" so times are always defined.
pub fn params_from_settings(s: &crate::settings::SalahSettings) -> Params {
    let mut p = s.method.params();
    p.madhab = s.madhab;
    p.high_latitude_rule = s.high_latitude_rule;
    p.polar = PolarResolution::AqrabBalad;
    p.adjustments = Adjust {
        fajr: s.adjustments.fajr,
        sunrise: s.adjustments.sunrise,
        dhuhr: s.adjustments.dhuhr,
        asr: s.adjustments.asr,
        maghrib: s.adjustments.maghrib,
        isha: s.adjustments.isha,
    };
    p
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hm_in_ist(ms: i64) -> String {
        let t = chrono::DateTime::from_timestamp_millis(ms + 19_800_000).unwrap();
        t.format("%H:%M").to_string()
    }

    #[test]
    fn surat_karachi_hanafi_sanity() {
        let mut p = CalcMethod::Karachi.params();
        p.madhab = Madhab::Hanafi;
        let d = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
        let t = compute(d, 21.1702, 72.8311, &p).unwrap();
        // Values cross-checked with adhan-js 4.4.6.
        assert_eq!(hm_in_ist(t.fajr), "05:57");
        assert_eq!(hm_in_ist(t.sunrise), "07:16");
        assert_eq!(hm_in_ist(t.dhuhr), "12:43");
        assert_eq!(hm_in_ist(t.asr), "16:33");
        assert_eq!(hm_in_ist(t.maghrib), "18:08");
        assert_eq!(hm_in_ist(t.isha), "19:27");
    }

    #[test]
    fn order_is_monotonic_everywhere() {
        let p = params_from_settings(&crate::settings::SalahSettings::default());
        for (lat, lon) in [(21.17, 72.83), (69.65, 18.96), (-54.8, -68.3), (78.2, 15.6), (0.0, 0.0)] {
            let mut d = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
            for _ in 0..365 {
                let t = compute_for_display(d, lat, lon, &p).expect("polar resolution keeps times defined");
                assert!(t.fajr < t.sunrise && t.sunrise < t.dhuhr, "{lat} {d}");
                assert!(t.dhuhr < t.asr && t.asr <= t.maghrib && t.maghrib < t.isha, "{lat} {d}");
                d = d.succ_opt().unwrap();
            }
        }
    }

    #[test]
    fn rounding_matches_adhan() {
        assert_eq!(rounded_minute(29_000, Rounding::Nearest), 0);
        assert_eq!(rounded_minute(30_000, Rounding::Nearest), 60_000);
        assert_eq!(rounded_minute(0, Rounding::Up), 60_000); // adhan quirk
        assert_eq!(rounded_minute(12_500, Rounding::None), 12_500);
    }
}
