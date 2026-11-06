import { MapPin, Search, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CalcMethod } from "@/bindings/CalcMethod";
import type { CityResult } from "@/bindings/CityResult";
import type { HighLatitudeRule } from "@/bindings/HighLatitudeRule";
import type { Madhab } from "@/bindings/Madhab";
import type { PrayerAdjustments } from "@/bindings/PrayerAdjustments";
import { api } from "@/lib/backend";
import { Row, Section, Select, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

const METHODS: { value: CalcMethod; label: string }[] = [
  { value: "Karachi", label: "University of Islamic Sciences, Karachi" },
  { value: "MuslimWorldLeague", label: "Muslim World League" },
  { value: "Egyptian", label: "Egyptian General Authority of Survey" },
  { value: "UmmAlQura", label: "Umm al-Qura University, Makkah" },
  { value: "Dubai", label: "Dubai" },
  { value: "MoonsightingCommittee", label: "Moonsighting Committee" },
  { value: "NorthAmerica", label: "ISNA (North America)" },
  { value: "Kuwait", label: "Kuwait" },
  { value: "Qatar", label: "Qatar" },
  { value: "Singapore", label: "Singapore" },
  { value: "Tehran", label: "Institute of Geophysics, Tehran" },
  { value: "Turkey", label: "Diyanet, Turkey" },
];

function CitySearch() {
  const update = useSettings((st) => st.update);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<CityResult[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = window.setTimeout(() => {
      api.citySearch(q).then((r) => {
        setResults(r);
        setOpen(true);
      });
    }, 160);
  }, [q]);

  const pick = (c: CityResult) => {
    update((x) => {
      x.salah.city = `${c.name}${c.country ? `, ${c.country}` : ""}`;
      x.salah.latitude = c.latitude;
      x.salah.longitude = c.longitude;
      x.salah.timezone = c.timezone;
    });
    setQ("");
    setOpen(false);
  };

  return (
    <div className="s-citysearch">
      <div className="s-input-icon">
        <Search size={14} />
        <input
          className="s-input"
          placeholder="Search a city (works offline) — e.g. Surat, or “London, Canada”"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => results.length && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) pick(results[0]);
            if (e.key === "Escape") setOpen(false);
          }}
        />
      </div>
      {open && results.length > 0 && (
        <ul className="s-results">
          {results.map((c) => (
            <li key={`${c.name}-${c.latitude}-${c.longitude}`}>
              <button onClick={() => pick(c)}>
                <MapPin size={13} />
                <span className="s-results__name">{c.name}</span>
                <span className="s-results__meta">
                  {c.country} · {c.latitude.toFixed(2)}, {c.longitude.toFixed(2)} · {c.timezone}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Salah() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const p = s.salah;
  const adj: (keyof PrayerAdjustments)[] = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
  return (
    <>
      <Section title="Location" hint="Prayer times are calculated on this PC — no internet needed.">
        <div className="s-block">
          <div className="s-place">
            <MapPin size={15} />
            <b>{p.city}</b>
            <span>
              {p.latitude.toFixed(4)}°, {p.longitude.toFixed(4)}° · {p.timezone}
            </span>
          </div>
          <CitySearch />
        </div>
        <Row label="Manual coordinates" hint="Latitude, longitude and IANA time zone (e.g. Asia/Kolkata).">
          <div className="s-coords">
            <input
              className="s-input s-input--num"
              type="number"
              step="0.0001"
              value={p.latitude}
              onChange={(e) => update((x) => void ((x.salah.latitude = Number(e.target.value)), (x.salah.city = "Custom location")))}
            />
            <input
              className="s-input s-input--num"
              type="number"
              step="0.0001"
              value={p.longitude}
              onChange={(e) => update((x) => void ((x.salah.longitude = Number(e.target.value)), (x.salah.city = "Custom location")))}
            />
            <input className="s-input s-input--tz" value={p.timezone} onChange={(e) => update((x) => void (x.salah.timezone = e.target.value))} />
          </div>
        </Row>
      </Section>
      <Section title="Calculation">
        <Row label="Method">
          <Select value={p.method} options={METHODS} onChange={(v) => update((x) => void (x.salah.method = v))} />
        </Row>
        <Row label="Asr" hint="Hanafi uses a shadow twice the object's length (later Asr).">
          <Select<Madhab>
            value={p.madhab}
            options={[
              { value: "hanafi", label: "Hanafi" },
              { value: "shafi", label: "Shafi'i, Maliki, Hanbali" },
            ]}
            onChange={(v) => update((x) => void (x.salah.madhab = v))}
          />
        </Row>
        <Row label="High-latitude rule" hint="Only matters far north or south, where twilight can last all night.">
          <Select<HighLatitudeRule>
            value={p.highLatitudeRule}
            options={[
              { value: "recommended", label: "Recommended" },
              { value: "middleOfTheNight", label: "Middle of the night" },
              { value: "seventhOfTheNight", label: "Seventh of the night" },
              { value: "twilightAngle", label: "Twilight angle" },
            ]}
            onChange={(v) => update((x) => void (x.salah.highLatitudeRule = v))}
          />
        </Row>
        <div className="s-block">
          <div className="s-row__label">Adjustments (minutes)</div>
          <div className="s-adjust">
            {adj.map((k) => (
              <label key={k}>
                <span>{k[0].toUpperCase() + k.slice(1)}</span>
                <Stepper value={p.adjustments[k]} min={-60} max={60} onChange={(v) => update((x) => void (x.salah.adjustments[k] = v))} />
              </label>
            ))}
          </div>
        </div>
      </Section>
      <Section title="Reminders">
        <Row label="Show prayer times">
          <Toggle value={p.enabled} onChange={(v) => update((x) => void (x.salah.enabled = v))} />
        </Row>
        <Row label="Heads-up before each prayer">
          <div className="s-inline">
            <Toggle value={p.reminderEnabled} onChange={(v) => update((x) => void (x.salah.reminderEnabled = v))} />
            <Stepper value={p.reminderMinutes} min={1} max={60} suffix=" min" onChange={(v) => update((x) => void (x.salah.reminderMinutes = v))} />
          </div>
        </Row>
        <Row label="“It's time for …” banner" hint="At the exact time of each prayer.">
          <Toggle value={p.atTimeBanner} onChange={(v) => update((x) => void (x.salah.atTimeBanner = v))} />
        </Row>
        <Row label="Soft chime with the banner">
          <div className="s-inline">
            <button className="s-btn" onClick={() => api.previewChime().catch(() => {})}>
              <Volume2 size={13} /> Preview
            </button>
            <Toggle value={p.sound} onChange={(v) => update((x) => void (x.salah.sound = v))} />
          </div>
        </Row>
      </Section>
    </>
  );
}
