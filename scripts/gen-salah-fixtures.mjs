// Generates reference prayer times with adhan-js (the library Ash's Rust port
// follows) so `cargo test -p ash-core` can check the port to the second.
//
//   TZ=UTC node scripts/gen-salah-fixtures.mjs
//
// TZ=UTC matters: adhan reads the *local* date components of the Date it is
// given, so we pin the process to UTC and pass UTC-midnight dates.
import * as adhan from "adhan";
import { writeFileSync } from "node:fs";

if (new Date().getTimezoneOffset() !== 0) {
  console.error("Run with TZ=UTC");
  process.exit(1);
}

const METHODS = [
  "MuslimWorldLeague", "Egyptian", "Karachi", "UmmAlQura", "Dubai", "MoonsightingCommittee",
  "NorthAmerica", "Kuwait", "Qatar", "Singapore", "Tehran", "Turkey",
];
const CITIES = {
  surat: [21.1702, 72.8311], makkah: [21.4225, 39.8262], london: [51.5074, -0.1278],
  newyork: [40.7128, -74.006], jakarta: [-6.2088, 106.8456], cairo: [30.0444, 31.2357],
  oslo: [59.9139, 10.7522], sydney: [-33.8688, 151.2093], karachi: [24.8607, 67.0011],
  tehran: [35.6892, 51.389], istanbul: [41.0082, 28.9784], dubai: [25.2048, 55.2708],
  auckland: [-36.8485, 174.7633], honolulu: [21.3069, -157.8583],
};
const RULES = { mid: "middleofthenight", seventh: "seventhofthenight", twilight: "twilightangle" };
const ADJUST = [null, { fajr: 2, sunrise: -1, dhuhr: 3, asr: 0, maghrib: 2, isha: -4 }];

const cases = [];
function add(city, method, madhab, rule, adjIndex, year, step) {
  const [lat, lon] = CITIES[city];
  const p = adhan.CalculationMethod[method]();
  p.madhab = madhab === "hanafi" ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  p.highLatitudeRule = RULES[rule];
  if (ADJUST[adjIndex]) p.adjustments = { ...ADJUST[adjIndex] };
  const days = [];
  for (let d = 0; d < 366; d += step) {
    const date = new Date(Date.UTC(year, 0, 1 + d));
    if (date.getUTCFullYear() !== year) break;
    const t = new adhan.PrayerTimes(new adhan.Coordinates(lat, lon), date, p);
    days.push([
      date.toISOString().slice(0, 10),
      ...[t.fajr, t.sunrise, t.dhuhr, t.asr, t.maghrib, t.isha].map((x) => x.getTime()),
    ]);
  }
  cases.push({ city, lat, lon, method, madhab, rule, adjIndex, days });
}

// Ash's default, every day of the year.
add("surat", "Karachi", "hanafi", "mid", 0, 2026, 1);
add("surat", "Karachi", "shafi", "mid", 0, 2026, 5);
add("surat", "Karachi", "hanafi", "mid", 1, 2026, 13);
add("surat", "Karachi", "hanafi", "mid", 0, 2028, 30); // leap year
// Every method in several places.
const names = Object.keys(CITIES);
METHODS.forEach((m, i) => {
  for (let k = 0; k < 4; k++) {
    const city = names[(i * 3 + k) % names.length];
    add(city, m, k % 2 ? "hanafi" : "shafi", "mid", 0, 2026, 9);
  }
});
// High-latitude rules.
for (const city of ["london", "oslo"]) {
  for (const rule of ["seventh", "twilight"]) add(city, "MuslimWorldLeague", "shafi", rule, 0, 2026, 7);
  add(city, "Karachi", "hanafi", "seventh", 1, 2026, 7);
}

writeFileSync(
  new URL("../crates/ash-core/tests/fixtures/adhan.json", import.meta.url),
  JSON.stringify({ generator: "adhan-js 4.4.6", adjustments: ADJUST, cases }),
);
console.log(`wrote ${cases.length} cases, ${cases.reduce((n, c) => n + c.days.length, 0)} days`);
