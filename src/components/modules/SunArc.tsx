// The sun's path through the day with the prayer times marked on it, and the
// sun's current position gliding along the curve.

import { motion } from "motion/react";
import type { PrayerSlot } from "@/bindings/PrayerSlot";

interface Props {
  slots: PrayerSlot[];
  now: number;
  width?: number;
  height?: number;
}

// Label placement chosen so neighbouring labels (Asr/Maghrib, Maghrib/Isha) don't collide.
const LABEL_ABOVE: Record<string, boolean> = {
  fajr: true,
  sunrise: false,
  dhuhr: true,
  asr: true,
  maghrib: false,
  isha: true,
};

const LABEL: Record<string, string> = {
  fajr: "Fajr",
  sunrise: "Sunrise",
  dhuhr: "Dhuhr",
  asr: "Asr",
  maghrib: "Maghrib",
  isha: "Isha",
};

export function SunArc({ slots, now, width = 300, height = 104 }: Props) {
  const at = (p: string) => slots.find((s) => s.prayer === p)?.at ?? 0;
  const fajr = at("fajr");
  const sunrise = at("sunrise");
  const noon = at("dhuhr");
  const sunset = at("maghrib");
  const isha = at("isha");
  if (!fajr || !isha) return null;

  const pad = 10;
  const start = fajr - 75 * 60_000;
  const end = isha + 75 * 60_000;
  const horizon = height * 0.66;
  const amp = horizon - 14;
  const depth = height - horizon - 8;

  const x = (t: number) => pad + ((t - start) / (end - start)) * (width - pad * 2);
  // 1 at noon, 0 at sunrise/sunset, negative at night: a smooth altitude proxy.
  const alt = (t: number) => {
    const p = t < noon ? (noon - t) / Math.max(1, noon - sunrise) : (t - noon) / Math.max(1, sunset - noon);
    return Math.cos(Math.min(p, 2) * (Math.PI / 2));
  };
  const y = (t: number) => {
    const a = alt(t);
    return a >= 0 ? horizon - a * amp : horizon - a * depth;
  };

  const points: string[] = [];
  for (let i = 0; i <= 72; i++) {
    const t = start + ((end - start) * i) / 72;
    points.push(`${x(t).toFixed(1)},${y(t).toFixed(1)}`);
  }
  const path = `M${points.join(" L")}`;
  const nowIn = now >= start && now <= end;
  const nowClamped = Math.min(end, Math.max(start, now));

  return (
    <svg className="sunarc" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Sun path and prayer times">
      <defs>
        <linearGradient id="arc-stroke" x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f5f3ff" />
          <stop offset={horizon / height} stopColor="#a78bfa" />
          <stop offset="1" stopColor="#4c1d95" />
        </linearGradient>
        <linearGradient id="arc-night" x1="0" y1={horizon} x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="rgba(91,33,182,0.18)" />
          <stop offset="1" stopColor="rgba(91,33,182,0)" />
        </linearGradient>
        <radialGradient id="sun-glow">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.35" stopColor="#ddd6fe" />
          <stop offset="1" stopColor="rgba(167,139,250,0)" />
        </radialGradient>
      </defs>
      <rect x="0" y={horizon} width={width} height={height - horizon} fill="url(#arc-night)" />
      <line x1={pad} x2={width - pad} y1={horizon} y2={horizon} stroke="rgba(167,139,250,0.28)" strokeDasharray="2 4" />
      <path d={path} fill="none" stroke="url(#arc-stroke)" strokeWidth="2" strokeLinecap="round" opacity="0.9" />
      {slots.map((s) => {
        const px = x(s.at);
        const py = y(s.at);
        const above = LABEL_ABOVE[s.prayer] ?? true;
        const past = s.at <= now;
        return (
          <g key={s.prayer} opacity={past ? 1 : 0.75}>
            <circle cx={px} cy={py} r={s.prayer === "sunrise" ? 2.5 : 3.4} fill={s.prayedAt ? "#c4b5fd" : "#0a0a0f"} stroke="#a78bfa" strokeWidth="1.4" />
            <text x={px} y={above ? py - 8 : py + 15} textAnchor="middle" className="sunarc__label">
              {LABEL[s.prayer]}
            </text>
          </g>
        );
      })}
      {nowIn && (
        <motion.g
          initial={false}
          animate={{ x: x(nowClamped), y: y(nowClamped) }}
          transition={{ type: "spring", stiffness: 60, damping: 18 }}
        >
          <circle r="11" fill="url(#sun-glow)" opacity="0.8" />
          <circle r="3.6" fill="#fff" />
        </motion.g>
      )}
    </svg>
  );
}
