//! Astronomical formulas from Jean Meeus, *Astronomical Algorithms* (2nd ed.),
//! as used by the Adhan library. Angles are in degrees unless noted.
//!
//! This is a line-by-line port of `Astronomical.js` / `SolarCoordinates.js` /
//! `SolarTime.js` from adhan-js (MIT, Batoul Apps). Keeping the structure
//! identical makes it easy to verify against the reference implementation.

pub fn to_rad(d: f64) -> f64 {
    d * std::f64::consts::PI / 180.0
}

pub fn to_deg(r: f64) -> f64 {
    r * 180.0 / std::f64::consts::PI
}

pub fn normalize_to_scale(num: f64, max: f64) -> f64 {
    num - max * (num / max).floor()
}

pub fn unwind_angle(angle: f64) -> f64 {
    normalize_to_scale(angle, 360.0)
}

/// JavaScript `Math.round`: halves round towards +∞.
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

pub fn quadrant_shift_angle(angle: f64) -> f64 {
    if (-180.0..=180.0).contains(&angle) {
        return angle;
    }
    angle - 360.0 * js_round(angle / 360.0)
}

pub fn mean_solar_longitude(t: f64) -> f64 {
    unwind_angle(280.4664567 + 36000.76983 * t + 0.0003032 * t.powi(2))
}

pub fn mean_lunar_longitude(t: f64) -> f64 {
    unwind_angle(218.3165 + 481267.8813 * t)
}

pub fn ascending_lunar_node_longitude(t: f64) -> f64 {
    unwind_angle(125.04452 - 1934.136261 * t + 0.0020708 * t.powi(2) + t.powf(3.0) / 450000.0)
}

pub fn mean_solar_anomaly(t: f64) -> f64 {
    unwind_angle(357.52911 + 35999.05029 * t - 0.0001537 * t.powi(2))
}

pub fn solar_equation_of_the_center(t: f64, mean_anomaly: f64) -> f64 {
    let m = to_rad(mean_anomaly);
    let term1 = (1.914602 - 0.004817 * t - 0.000014 * t.powi(2)) * m.sin();
    let term2 = (0.019993 - 0.000101 * t) * (2.0 * m).sin();
    let term3 = 0.000289 * (3.0 * m).sin();
    term1 + term2 + term3
}

pub fn apparent_solar_longitude(t: f64, mean_longitude: f64) -> f64 {
    let longitude = mean_longitude + solar_equation_of_the_center(t, mean_solar_anomaly(t));
    let omega = 125.04 - 1934.136 * t;
    let lambda = longitude - 0.00569 - 0.00478 * to_rad(omega).sin();
    unwind_angle(lambda)
}

pub fn mean_obliquity_of_the_ecliptic(t: f64) -> f64 {
    23.439291 - 0.013004167 * t - 0.0000001639 * t.powi(2) + 0.0000005036 * t.powf(3.0)
}

pub fn apparent_obliquity_of_the_ecliptic(t: f64, mean_obliquity: f64) -> f64 {
    let o = 125.04 - 1934.136 * t;
    mean_obliquity + 0.00256 * to_rad(o).cos()
}

pub fn mean_sidereal_time(t: f64) -> f64 {
    let jd = t * 36525.0 + 2451545.0;
    let theta = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * t.powi(2)
        - t.powf(3.0) / 38710000.0;
    unwind_angle(theta)
}

pub fn nutation_in_longitude(l0: f64, lp: f64, omega: f64) -> f64 {
    let term1 = (-17.2 / 3600.0) * to_rad(omega).sin();
    let term2 = (1.32 / 3600.0) * (2.0 * to_rad(l0)).sin();
    let term3 = (0.23 / 3600.0) * (2.0 * to_rad(lp)).sin();
    let term4 = (0.21 / 3600.0) * (2.0 * to_rad(omega)).sin();
    term1 - term2 - term3 + term4
}

pub fn nutation_in_obliquity(l0: f64, lp: f64, omega: f64) -> f64 {
    let term1 = (9.2 / 3600.0) * to_rad(omega).cos();
    let term2 = (0.57 / 3600.0) * (2.0 * to_rad(l0)).cos();
    let term3 = (0.1 / 3600.0) * (2.0 * to_rad(lp)).cos();
    let term4 = (0.09 / 3600.0) * (2.0 * to_rad(omega)).cos();
    term1 + term2 + term3 - term4
}

pub fn altitude_of_celestial_body(latitude: f64, declination: f64, hour_angle: f64) -> f64 {
    let term1 = to_rad(latitude).sin() * to_rad(declination).sin();
    let term2 = to_rad(latitude).cos() * to_rad(declination).cos() * to_rad(hour_angle).cos();
    to_deg((term1 + term2).asin())
}

pub fn approximate_transit(longitude: f64, sidereal_time: f64, right_ascension: f64) -> f64 {
    let lw = -longitude;
    let m0 = normalize_to_scale((right_ascension + lw - sidereal_time) / 360.0, 1.0);
    // Near the date line m0 can land on the wrong calendar day; compare with a
    // longitude-based estimate and shift by a whole day if needed.
    let expected = normalize_to_scale((12.0 - longitude / 15.0) / 24.0, 1.0);
    if m0 - expected > 0.5 {
        m0 - 1.0
    } else if expected - m0 > 0.5 {
        m0 + 1.0
    } else {
        m0
    }
}

pub fn interpolate(y2: f64, y1: f64, y3: f64, n: f64) -> f64 {
    let a = y2 - y1;
    let b = y3 - y2;
    let c = b - a;
    y2 + (n / 2.0) * (a + b + n * c)
}

pub fn interpolate_angles(y2: f64, y1: f64, y3: f64, n: f64) -> f64 {
    let a = unwind_angle(y2 - y1);
    let b = unwind_angle(y3 - y2);
    let c = b - a;
    y2 + (n / 2.0) * (a + b + n * c)
}

pub fn corrected_transit(
    m0: f64,
    longitude: f64,
    sidereal_time: f64,
    ra: f64,
    prev_ra: f64,
    next_ra: f64,
) -> f64 {
    let lw = -longitude;
    let theta = unwind_angle(sidereal_time + 360.985647 * m0);
    let a = unwind_angle(interpolate_angles(ra, prev_ra, next_ra, m0));
    let h = quadrant_shift_angle(theta - lw - a);
    let dm = h / -360.0;
    (m0 + dm) * 24.0
}

#[allow(clippy::too_many_arguments)]
pub fn corrected_hour_angle(
    m0: f64,
    h0: f64,
    latitude: f64,
    longitude: f64,
    after_transit: bool,
    sidereal_time: f64,
    ra: f64,
    prev_ra: f64,
    next_ra: f64,
    decl: f64,
    prev_decl: f64,
    next_decl: f64,
) -> f64 {
    let lw = -longitude;
    let term1 = to_rad(h0).sin() - to_rad(latitude).sin() * to_rad(decl).sin();
    let term2 = to_rad(latitude).cos() * to_rad(decl).cos();
    // NaN when the sun never reaches this altitude today (high latitudes).
    let big_h0 = to_deg((term1 / term2).acos());
    let m = if after_transit { m0 + big_h0 / 360.0 } else { m0 - big_h0 / 360.0 };
    let theta = unwind_angle(sidereal_time + 360.985647 * m);
    let a = unwind_angle(interpolate_angles(ra, prev_ra, next_ra, m));
    let delta = interpolate(decl, prev_decl, next_decl, m);
    let h = theta - lw - a;
    let alt = altitude_of_celestial_body(latitude, delta, h);
    let term3 = alt - h0;
    let term4 = 360.0 * to_rad(delta).cos() * to_rad(latitude).cos() * to_rad(h).sin();
    let dm = term3 / term4;
    (m + dm) * 24.0
}

/// Julian Day for a Gregorian date at `hours` UT.
pub fn julian_day(year: i32, month: u32, day: u32, hours: f64) -> f64 {
    let (y, m) = if month > 2 { (year, month as i32) } else { (year - 1, month as i32 + 12) };
    let d = day as f64 + hours / 24.0;
    let a = (y as f64 / 100.0).trunc();
    let b = (2.0 - a + (a / 4.0).trunc()).trunc();
    let i0 = (365.25 * (y as f64 + 4716.0)).trunc();
    let i1 = (30.6001 * (m as f64 + 1.0)).trunc();
    i0 + i1 + d + b - 1524.5
}

pub fn julian_century(jd: f64) -> f64 {
    (jd - 2451545.0) / 36525.0
}

pub fn is_leap_year(year: i32) -> bool {
    if year % 4 != 0 {
        return false;
    }
    !(year % 100 == 0 && year % 400 != 0)
}

pub fn days_since_solstice(day_of_year: u32, year: i32, latitude: f64) -> i32 {
    let northern_offset = 10;
    let southern_offset = if is_leap_year(year) { 173 } else { 172 };
    let days_in_year = if is_leap_year(year) { 366 } else { 365 };
    let doy = day_of_year as i32;
    if latitude >= 0.0 {
        let mut d = doy + northern_offset;
        if d >= days_in_year {
            d -= days_in_year;
        }
        d
    } else {
        let mut d = doy - southern_offset;
        if d < 0 {
            d += days_in_year;
        }
        d
    }
}

fn season_interp(a: f64, b: f64, c: f64, d: f64, dyy: i32) -> f64 {
    let dyy = dyy as f64;
    if dyy < 91.0 {
        a + (b - a) / 91.0 * dyy
    } else if dyy < 137.0 {
        b + (c - b) / 46.0 * (dyy - 91.0)
    } else if dyy < 183.0 {
        c + (d - c) / 46.0 * (dyy - 137.0)
    } else if dyy < 229.0 {
        d + (c - d) / 46.0 * (dyy - 183.0)
    } else if dyy < 275.0 {
        c + (b - c) / 46.0 * (dyy - 229.0)
    } else {
        b + (a - b) / 91.0 * (dyy - 275.0)
    }
}

/// Moonsighting Committee: minutes before sunrise for Fajr. Returns seconds offset.
pub fn season_adjusted_morning_twilight_secs(latitude: f64, day_of_year: u32, year: i32) -> f64 {
    let lat = latitude.abs();
    let a = 75.0 + 28.65 / 55.0 * lat;
    let b = 75.0 + 19.44 / 55.0 * lat;
    let c = 75.0 + 32.74 / 55.0 * lat;
    let d = 75.0 + 48.1 / 55.0 * lat;
    let adj = season_interp(a, b, c, d, days_since_solstice(day_of_year, year, latitude));
    js_round(adj * -60.0)
}

/// Moonsighting Committee: minutes after sunset for Isha. Returns seconds offset.
pub fn season_adjusted_evening_twilight_secs(
    latitude: f64,
    day_of_year: u32,
    year: i32,
    shafaq: super::Shafaq,
) -> f64 {
    use super::Shafaq;
    let lat = latitude.abs();
    let (a, b, c, d) = match shafaq {
        Shafaq::Ahmer => (
            62.0 + 17.4 / 55.0 * lat,
            62.0 - 7.16 / 55.0 * lat,
            62.0 + 5.12 / 55.0 * lat,
            62.0 + 19.44 / 55.0 * lat,
        ),
        Shafaq::Abyad => (
            75.0 + 25.6 / 55.0 * lat,
            75.0 + 7.16 / 55.0 * lat,
            75.0 + 36.84 / 55.0 * lat,
            75.0 + 81.84 / 55.0 * lat,
        ),
        Shafaq::General => (
            75.0 + 25.6 / 55.0 * lat,
            75.0 + 2.05 / 55.0 * lat,
            75.0 - 9.21 / 55.0 * lat,
            75.0 + 6.14 / 55.0 * lat,
        ),
    };
    let adj = season_interp(a, b, c, d, days_since_solstice(day_of_year, year, latitude));
    js_round(adj * 60.0)
}

/// Position of the sun for a Julian Day.
#[derive(Debug, Clone, Copy)]
pub struct SolarCoordinates {
    pub declination: f64,
    pub right_ascension: f64,
    pub apparent_sidereal_time: f64,
}

impl SolarCoordinates {
    pub fn new(jd: f64) -> Self {
        let t = julian_century(jd);
        let l0 = mean_solar_longitude(t);
        let lp = mean_lunar_longitude(t);
        let omega = ascending_lunar_node_longitude(t);
        let lambda = to_rad(apparent_solar_longitude(t, l0));
        let theta0 = mean_sidereal_time(t);
        let d_psi = nutation_in_longitude(l0, lp, omega);
        let d_epsilon = nutation_in_obliquity(l0, lp, omega);
        let epsilon0 = mean_obliquity_of_the_ecliptic(t);
        let epsilon_app = to_rad(apparent_obliquity_of_the_ecliptic(t, epsilon0));
        let declination = to_deg((epsilon_app.sin() * lambda.sin()).asin());
        let right_ascension =
            unwind_angle(to_deg((epsilon_app.cos() * lambda.sin()).atan2(lambda.cos())));
        let apparent_sidereal_time =
            theta0 + (d_psi * 3600.0 * to_rad(epsilon0 + d_epsilon).cos()) / 3600.0;
        SolarCoordinates { declination, right_ascension, apparent_sidereal_time }
    }
}

/// Sun events for one day at one place, as fractional UT hours (may be NaN).
#[derive(Debug, Clone, Copy)]
pub struct SolarTime {
    pub latitude: f64,
    pub longitude: f64,
    solar: SolarCoordinates,
    prev: SolarCoordinates,
    next: SolarCoordinates,
    approx_transit: f64,
    pub transit: f64,
    pub sunrise: f64,
    pub sunset: f64,
}

impl SolarTime {
    pub fn new(year: i32, month: u32, day: u32, latitude: f64, longitude: f64) -> Self {
        let jd = julian_day(year, month, day, 0.0);
        let solar = SolarCoordinates::new(jd);
        let prev = SolarCoordinates::new(jd - 1.0);
        let next = SolarCoordinates::new(jd + 1.0);
        let m0 = approximate_transit(longitude, solar.apparent_sidereal_time, solar.right_ascension);
        let solar_altitude = -50.0 / 60.0;
        let transit = corrected_transit(
            m0,
            longitude,
            solar.apparent_sidereal_time,
            solar.right_ascension,
            prev.right_ascension,
            next.right_ascension,
        );
        let mut st = SolarTime {
            latitude,
            longitude,
            solar,
            prev,
            next,
            approx_transit: m0,
            transit,
            sunrise: f64::NAN,
            sunset: f64::NAN,
        };
        st.sunrise = st.hour_angle(solar_altitude, false);
        st.sunset = st.hour_angle(solar_altitude, true);
        st
    }

    pub fn hour_angle(&self, angle: f64, after_transit: bool) -> f64 {
        corrected_hour_angle(
            self.approx_transit,
            angle,
            self.latitude,
            self.longitude,
            after_transit,
            self.solar.apparent_sidereal_time,
            self.solar.right_ascension,
            self.prev.right_ascension,
            self.next.right_ascension,
            self.solar.declination,
            self.prev.declination,
            self.next.declination,
        )
    }

    /// Asr: the time when an object's shadow is `shadow_length` times its height
    /// plus its noon shadow.
    pub fn afternoon(&self, shadow_length: f64) -> f64 {
        let tangent = (self.latitude - self.solar.declination).abs();
        let inverse = shadow_length + to_rad(tangent).tan();
        let angle = to_deg((1.0 / inverse).atan());
        self.hour_angle(angle, true)
    }

    pub fn is_valid(&self) -> bool {
        !self.sunrise.is_nan() && !self.sunset.is_nan()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn julian_day_reference() {
        // Meeus example 7.a: 1957 Oct 4.81 → 2436116.31
        let jd = julian_day(1957, 10, 4, 0.81 * 24.0);
        assert!((jd - 2436116.31).abs() < 1e-6);
    }

    #[test]
    fn js_rounding() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(js_round(-2.6), -3.0);
    }
}
