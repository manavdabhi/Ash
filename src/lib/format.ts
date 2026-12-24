// Small formatting helpers shared by the overlay and settings.

/** 3725 → "1h 2m", 125 → "2m", 40 → "<1m" */
export function duration(secs: number): string {
  if (secs < 60) return secs <= 0 ? "0m" : "<1m";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** 3725 → "1:02:05", 125 → "2:05" */
export function clock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Milliseconds → "3:07" track time. */
export function trackTime(ms: number): string {
  return clock(ms / 1000);
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** A date in words. Formatters are slow to make, so each is made once. */
export function fmtDate(d: Date, options: Intl.DateTimeFormatOptions, locale?: string): string {
  const key = (locale ?? "") + JSON.stringify(options);
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat(locale, options)));
  return f.format(d);
}

const timeFormats = new Map<string, Intl.DateTimeFormat>();

/** Unix ms → "5:42 PM" in a given IANA time zone (default: this PC). */
export function timeOfDay(ms: number, timeZone?: string): string {
  const key = timeZone ?? "";
  let f = timeFormats.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone });
    } catch {
      f = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
    }
    timeFormats.set(key, f);
  }
  return f.format(new Date(ms));
}

export function bytes(n: number): string {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} TB`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)} MB`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} KB`;
  return `${n} B`;
}

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Mix two hex colours: t=0 → a, t=1 → b. */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  if (!pa || !pb) return a;
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, alpha: number): string {
  const p = parseHex(hex) ?? [139, 92, 246];
  return `rgba(${p[0]}, ${p[1]}, ${p[2]}, ${alpha})`;
}
