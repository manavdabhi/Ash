// Bluetooth devices: the one in use with everything it tells about itself,
// and the other paired ones beside it, a tap away from connecting.

import { Bluetooth, Clock, Cpu, Settings2, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import type { BtDevice } from "@/bindings/BtDevice";
import type { BtKind } from "@/bindings/BtKind";
import { api } from "@/lib/backend";
import { content, touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { BtCells, BtIcon, mainCharge, parts } from "../ui/Bluetooth";

const KIND: Record<BtKind, string> = {
  earbuds: "Earbuds",
  headphones: "Headphones",
  speaker: "Speaker",
  phone: "Phone",
  computer: "Computer",
  watch: "Watch",
  keyboard: "Keyboard",
  mouse: "Mouse",
  gamepad: "Controller",
  pen: "Pen",
  other: "Bluetooth device",
};

function left(min: number) {
  if (min < 60) return `About ${Math.max(5, Math.round(min / 5) * 5)} min left`;
  const h = Math.floor(min / 60);
  const half = min % 60 >= 30 && h < 10;
  return `About ${h}${half ? "½" : ""} h left`;
}

function Main({ d }: { d: BtDevice }) {
  const cells = parts(d);
  const facts = [
    d.output ? { icon: Volume2, text: "Sound plays here" } : null,
    d.minutesLeft ? { icon: Clock, text: left(d.minutesLeft) } : null,
    d.firmware ? { icon: Cpu, text: `Firmware ${d.firmware}` } : null,
  ].filter((f) => f !== null);
  return (
    <motion.section key={d.id} className="bt__main" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={content}>
      <header>
        <span className="banner__icon">
          <BtIcon kind={d.kind} size={20} />
        </span>
        <div>
          <b>{d.name}</b>
          <small>{d.busy ? "Disconnecting…" : (d.model && d.model !== d.name ? d.model : KIND[d.kind]) + " · Connected"}</small>
        </div>
        {d.canConnect ? (
          <button className="pillbtn" disabled={d.busy} onClick={() => api.btConnect(d.id, false).catch(() => {})}>
            Disconnect
          </button>
        ) : null}
      </header>
      {cells.length ? <BtCells device={d} size={58} /> : <p className="muted small bt__none">It doesn't tell Windows its charge.</p>}
      {facts.length ? (
        <footer>
          {facts.map((f) => (
            <span key={f.text}>
              <f.icon size={11} /> {f.text}
            </span>
          ))}
        </footer>
      ) : null}
    </motion.section>
  );
}

function Other({ d, pick }: { d: BtDevice; pick: () => void }) {
  const charge = d.connected ? mainCharge(d) : null;
  return (
    <div className={`bt__row${d.connected ? " is-on" : ""}`} onClick={d.connected ? pick : undefined}>
      <BtIcon kind={d.kind} size={15} />
      <span title={d.name}>{d.name}</span>
      {d.connected ? (
        <em>{charge === null ? "On" : `${charge}%`}</em>
      ) : d.busy ? (
        <em className="dots">
          <i />
          <i />
          <i />
        </em>
      ) : d.canConnect ? (
        <motion.button className="linkbtn" whileTap={{ scale: 0.92 }} transition={touch} onClick={() => api.btConnect(d.id, true).catch(() => {})}>
          Connect
        </motion.button>
      ) : (
        <em className="muted">Off</em>
      )}
    </div>
  );
}

export function DevicesCard() {
  const all = useData((s) => s.bluetooth);
  const enabled = useData((s) => s.settings?.bluetooth.enabled ?? true);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    api.btRefresh().catch(() => {});
  }, []);
  const on = all.filter((d) => d.connected);
  const main = on.find((d) => d.id === picked) ?? on.find((d) => d.output) ?? on[0];
  const rest = all.filter((d) => d !== main);

  if (!all.length) {
    return (
      <div className="bt bt--empty">
        <Bluetooth size={26} />
        <b>{enabled ? "No Bluetooth devices yet" : "Bluetooth is off in Ash's settings"}</b>
        <span className="muted small">{enabled ? "Pair your earbuds in Windows once, and they show up here." : "Turn it on under Settings → System."}</span>
        <button className="pillbtn" onClick={() => (enabled ? api.openBluetoothSettings() : api.openSettings()).catch(() => {})}>
          <Settings2 size={12} /> {enabled ? "Open Bluetooth settings" : "Open settings"}
        </button>
      </div>
    );
  }
  return (
    <div className={`bt${main ? "" : " bt--list"}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        {main ? <Main key={main.id} d={main} /> : null}
      </AnimatePresence>
      <section className="bt__rest">
        <small className="eyebrow">{main ? "Also paired" : "Nothing connected"}</small>
        <div className="bt__rows">
          {rest.map((d) => (
            <Other key={d.id} d={d} pick={() => setPicked(d.id)} />
          ))}
          {rest.length ? null : <span className="muted small">Nothing else</span>}
        </div>
        <button className="linkbtn" onClick={() => api.openBluetoothSettings().catch(() => {})}>
          <Settings2 size={11} /> Pair a new one
        </button>
      </section>
    </div>
  );
}
