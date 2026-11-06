//! Checks Ash's prayer-time port against adhan-js output, to the second.
//! Regenerate the fixture with `TZ=UTC node scripts/gen-salah-fixtures.mjs`.

use ash_core::salah::{self, Adjust, CalcMethod, HighLatitudeRule, Madhab};
use chrono::NaiveDate;
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixture {
    adjustments: Vec<Option<AdjustJson>>,
    cases: Vec<Case>,
}

#[derive(Deserialize, Clone, Copy)]
struct AdjustJson {
    fajr: i32,
    sunrise: i32,
    dhuhr: i32,
    asr: i32,
    maghrib: i32,
    isha: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    city: String,
    lat: f64,
    lon: f64,
    method: CalcMethod,
    madhab: Madhab,
    rule: String,
    adj_index: usize,
    days: Vec<(String, i64, i64, i64, i64, i64, i64)>,
}

#[test]
fn matches_adhan_js_to_the_second() {
    let fixture: Fixture =
        serde_json::from_str(include_str!("fixtures/adhan.json")).expect("fixture parses");
    let mut checked = 0;
    let mut failures = vec![];
    for case in &fixture.cases {
        let mut p = case.method.params();
        p.madhab = case.madhab;
        p.high_latitude_rule = match case.rule.as_str() {
            "seventh" => HighLatitudeRule::SeventhOfTheNight,
            "twilight" => HighLatitudeRule::TwilightAngle,
            _ => HighLatitudeRule::MiddleOfTheNight,
        };
        if let Some(a) = fixture.adjustments[case.adj_index] {
            p.adjustments = Adjust {
                fajr: a.fajr,
                sunrise: a.sunrise,
                dhuhr: a.dhuhr,
                asr: a.asr,
                maghrib: a.maghrib,
                isha: a.isha,
            };
        }
        for (date, f, s, d, a, m, i) in &case.days {
            let day = NaiveDate::parse_from_str(date, "%Y-%m-%d").unwrap();
            let t = salah::compute(day, case.lat, case.lon, &p).expect("times defined");
            let ours = [t.fajr, t.sunrise, t.dhuhr, t.asr, t.maghrib, t.isha];
            let theirs = [*f, *s, *d, *a, *m, *i];
            for (k, (o, r)) in ours.iter().zip(theirs.iter()).enumerate() {
                checked += 1;
                if o != r {
                    failures.push(format!(
                        "{} {:?} {:?} {} {} prayer#{k}: ours {o} adhan {r} (Δ {} s)",
                        case.city,
                        case.method,
                        case.madhab,
                        case.rule,
                        date,
                        (o - r) / 1000
                    ));
                }
            }
        }
    }
    assert!(checked > 15_000, "fixture too small: {checked}");
    assert!(failures.is_empty(), "{} of {checked} differ:\n{}", failures.len(), failures.join("\n"));
}
