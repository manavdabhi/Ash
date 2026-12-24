// Bluetooth devices drawn small: an icon by kind, and a ring per battery
// (left bud, case, right bud, or the one number a device gives).

import { BatteryMedium, Bluetooth, Gamepad2, Headphones, Keyboard, Laptop, Mouse, PenLine, Smartphone, Speaker, Watch, Zap, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import type { BtCell } from "@/bindings/BtCell";
import type { BtDevice } from "@/bindings/BtDevice";
import type { BtKind } from "@/bindings/BtKind";
import { meter } from "@/lib/springs";

const ICONS: Record<Exclude<BtKind, "earbuds">, LucideIcon> = {
  headphones: Headphones,
  speaker: Speaker,
  phone: Smartphone,
  computer: Laptop,
  watch: Watch,
  keyboard: Keyboard,
  mouse: Mouse,
  gamepad: Gamepad2,
  pen: PenLine,
  other: Bluetooth,
};

const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
/** One earbud: a round head, its tip and a stem. Mirrored for the right side. */
const BUD = "M10.4 4.4a3.7 3.7 0 1 0-3.9 6.2v7.6a1.55 1.55 0 0 0 3.1 0V11a3.7 3.7 0 0 0 .8-6.6Z";

export function BtIcon({ kind, size = 18 }: { kind: BtKind; size?: number }) {
  if (kind !== "earbuds") {
    const Icon = ICONS[kind];
    return <Icon size={size} strokeWidth={1.9} />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...STROKE}>
      <path d={BUD} transform="translate(-1.6 0)" />
      <path d={BUD} transform="translate(25.6 0) scale(-1 1)" />
    </svg>
  );
}

function PartIcon({ part, size, kind }: { part: Part; size: number; kind: BtKind }) {
  if (part === "one") return kind === "earbuds" ? <BtIcon kind={kind} size={size} /> : <BatteryMedium size={size} strokeWidth={1.9} />;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...STROKE}>
      {part === "case" ? (
        <>
          <rect x="3.5" y="6" width="17" height="13" rx="5.5" />
          <path d="M3.5 11h17M11 14.2h2" />
        </>
      ) : (
        <path d={BUD} transform={part === "left" ? "translate(1.2 -3) scale(1.3)" : "translate(22.8 -3) scale(-1.3 1.3)"} strokeWidth={1.5} />
      )}
    </svg>
  );
}

type Part = "left" | "case" | "right" | "one";
const NAME: Record<Part, string> = { left: "Left", case: "Case", right: "Right", one: "Battery" };

const SHORT: Partial<Record<Part, string>> = { left: "L", right: "R" };

/** The batteries a device tells about, in the order you'd hold them. */
export function parts(d: BtDevice): { part: Part; cell: BtCell | null; inEar: boolean | null }[] {
  if (d.left || d.right || d.case) {
    return [
      { part: "left", cell: d.left, inEar: d.leftInEar },
      { part: "case", cell: d.case, inEar: null },
      { part: "right", cell: d.right, inEar: d.rightInEar },
    ];
  }
  return d.battery === null ? [] : [{ part: "one", cell: { percent: d.battery, charging: d.charging }, inEar: null }];
}

/** Lowest charge in use, for lists. */
export function mainCharge(d: BtDevice): number | null {
  const buds = [d.left, d.right].filter((c): c is BtCell => !!c).map((c) => c.percent);
  return buds.length ? Math.min(...buds) : d.battery;
}

function Cell({ part, cell, inEar, size, kind }: { part: Part; cell: BtCell | null; inEar: boolean | null; size: number; kind: BtKind }) {
  const w = size > 50 ? 5 : 3.5;
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  const low = !!cell && !cell.charging && cell.percent <= 10;
  return (
    <div className={`btcell${low ? " is-low" : ""}${cell ? "" : " is-off"}`} aria-label={`${NAME[part]} ${cell ? `${cell.percent}%${cell.charging ? ", charging" : ""}` : "not connected"}`}>
      <span className="btcell__ring" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(167,139,250,0.16)" strokeWidth={w} />
          {cell ? (
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth={w}
              strokeLinecap="round"
              strokeDasharray={c}
              initial={{ strokeDashoffset: c }}
              animate={{ strokeDashoffset: c * (1 - cell.percent / 100) }}
              transition={meter}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          ) : null}
        </svg>
        <PartIcon part={part} size={Math.round(size * 0.46)} kind={kind} />
        {cell?.charging ? (
          <i className="btcell__bolt">
            <Zap size={size > 50 ? 11 : 8} fill="currentColor" strokeWidth={0} />
          </i>
        ) : null}
      </span>
      <b>
        {size <= 50 && SHORT[part] ? <i>{SHORT[part]}</i> : null}
        {cell ? `${cell.percent}%` : "–"}
      </b>
      {size > 50 ? <small>{NAME[part] + (inEar ? " · in ear" : "")}</small> : null}
    </div>
  );
}

export function BtCells({ device, size }: { device: BtDevice; size: number }) {
  const list = parts(device);
  if (!list.length) return null;
  return (
    <div className={`btcells${size > 50 ? " btcells--big" : ""}`}>
      {list.map((p) => (
        <Cell key={p.part} {...p} size={size} kind={device.kind} />
      ))}
    </div>
  );
}
