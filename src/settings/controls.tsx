// Small form controls for the settings window, in Ash's purple-black style.

import { Plus, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Section({ title, children, hint }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="s-section">
      <h3>{title}</h3>
      {hint ? <p className="s-hint">{hint}</p> : null}
      <div className="s-group">{children}</div>
    </section>
  );
}

export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="s-row">
      <div className="s-row__text">
        <div className="s-row__label">{label}</div>
        {hint ? <div className="s-row__hint">{hint}</div> : null}
      </div>
      <div className="s-row__control">{children}</div>
    </div>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={value}
      aria-label={label}
      className={`s-toggle${value ? " is-on" : ""}`}
      onClick={() => onChange(!value)}
    >
      <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 34 }} />
    </button>
  );
}

export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="s-slider">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ["--pct" as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span>{format ? format(value) : value}</span>
    </div>
  );
}

export function Select<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <select className="s-select" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="s-stepper">
      <button onClick={() => set(value - step)} aria-label="Decrease">
        −
      </button>
      <span>
        {value > 0 && min < 0 ? `+${value}` : value}
        {suffix ? <small>{suffix}</small> : null}
      </span>
      <button onClick={() => set(value + step)} aria-label="Increase">
        +
      </button>
    </div>
  );
}

/** Editable list of executable names. */
export function ExeList({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    let name = draft.trim().replace(/^"|"$/g, "");
    if (!name) return;
    name = name.split(/[\\/]/).pop()!;
    if (!/\.exe$/i.test(name)) name += ".exe";
    if (!value.some((v) => v.toLowerCase() === name.toLowerCase())) onChange([...value, name]);
    setDraft("");
  };
  return (
    <div className="s-exelist">
      <div className="s-chips">
        {value.map((v) => (
          <span key={v} className="s-chip">
            {v}
            <button aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}>
              <X size={11} />
            </button>
          </span>
        ))}
        {value.length === 0 ? <span className="s-row__hint">None yet</span> : null}
      </div>
      <div className="s-exelist__add">
        <input
          className="s-input"
          value={draft}
          placeholder={placeholder ?? "app.exe"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button className="s-btn" onClick={add}>
          <Plus size={13} /> Add
        </button>
      </div>
    </div>
  );
}

const KEY_NAMES: Record<string, string> = {
  " ": "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Escape: "Escape",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

/** Click, then press a key combination. */
export function HotkeyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [recording, setRecording] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecording(false);
        return;
      }
      let key = KEY_NAMES[e.key] ?? e.key;
      if (/^F\d{1,2}$/.test(e.key)) key = e.key;
      else if (e.code.startsWith("Key")) key = e.code.slice(3);
      else if (e.code.startsWith("Digit")) key = e.code.slice(5);
      const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
      const isFn = /^F\d{1,2}$/.test(key);
      if (!isFn && mods.length === 0) return; // plain letters would hijack typing
      onChange([...mods, key].join("+"));
      setRecording(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, onChange]);
  return (
    <button ref={ref} className={`s-hotkey${recording ? " is-recording" : ""}`} onClick={() => setRecording((r) => !r)}>
      {recording ? "Press keys…" : value.split("+").map((k) => <kbd key={k}>{k}</kbd>)}
    </button>
  );
}

/** A button that asks for a second click before doing something destructive. */
export function ConfirmButton({ label, onConfirm, danger }: { label: string; onConfirm: () => void; danger?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button
      className={`s-btn${danger ? " s-btn--danger" : ""}${armed ? " is-armed" : ""}`}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? "Click again to confirm" : label}
    </button>
  );
}
