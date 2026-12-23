// Demo Bluetooth devices for the browser preview:
// `__ash.bluetooth("buds" | "low" | "one" | "off" | "none")`.

import type { BtDevice } from "@/bindings/BtDevice";
import { makeBanner } from "@/overlay/banners";

type Emit = (event: string, payload: unknown) => void;

const base: BtDevice = {
  id: "",
  name: "",
  kind: "other",
  connected: false,
  busy: false,
  battery: null,
  charging: false,
  left: null,
  right: null,
  case: null,
  leftInEar: null,
  rightInEar: null,
  minutesLeft: null,
  firmware: null,
  model: null,
  output: false,
  canConnect: false,
  connectedAt: null,
};

const paired = (): BtDevice[] => [
  { ...base, id: "A1", name: "Airdopes 141", kind: "earbuds", canConnect: true },
  { ...base, id: "A2", name: "WH-1000XM4", kind: "headphones", canConnect: true },
  { ...base, id: "A3", name: "JBL Go 3", kind: "speaker", canConnect: true },
  { ...base, id: "A4", name: "MX Master 3", kind: "mouse", connected: true, battery: 55 },
  { ...base, id: "A5", name: "Galaxy A54", kind: "phone" },
];

export function createMockBluetooth(emit: Emit) {
  let list = paired();
  const push = () => {
    list = [...list].sort((a, b) => Number(b.connected) - Number(a.connected));
    emit("ash://bluetooth", structuredClone(list));
  };
  const set = (id: string, patch: Partial<BtDevice>) => {
    list = list.map((d) => (d.id === id ? { ...d, ...patch } : d));
    push();
  };
  const connect = (id: string) => {
    const off = { ...base, ...list.find((d) => d.id === id)!, busy: false, connected: true, output: true, connectedAt: Date.now() };
    set(id, off);
    emit("ash://banner", makeBanner({ key: `bt:${id}`, kind: "bluetooth", title: off.name, subtitle: "Connected", durationMs: 6500, click: "devices" }));
    // The charge arrives a moment after the connection.
    window.setTimeout(() => {
      if (id === "A1")
        set(id, { left: { percent: 80, charging: false }, right: { percent: 75, charging: false }, case: { percent: 60, charging: true }, leftInEar: true, rightInEar: false, minutesLeft: 250, firmware: "2.1.0" });
      else set(id, { battery: 70, minutesLeft: 1260 });
    }, 700);
  };
  const demo = (what: string) => {
    if (what === "buds") connect("A1");
    else if (what === "one") connect("A2");
    else if (what === "low") {
      set("A1", { connected: true, output: true, left: { percent: 9, charging: false }, right: { percent: 24, charging: false }, case: null });
      emit("ash://banner", makeBanner({ key: "bt:A1", kind: "bluetooth", title: "Airdopes 141", subtitle: "Left bud at 9%", priority: "high", durationMs: 6000, click: "devices" }));
    } else if (what === "off") {
      list = paired().map((d) => ({ ...d, connected: false, battery: null }));
      push();
    } else if (what === "none") {
      list = [];
      push();
    }
  };
  const call = (cmd: string, a: Record<string, unknown>): { handled: boolean; value?: unknown } => {
    if (cmd === "bt_connect") {
      const id = a.id as string;
      set(id, { busy: true });
      window.setTimeout(() => (a.on ? connect(id) : set(id, { ...base, ...paired().find((d) => d.id === id), connected: false })), 900);
      return { handled: true };
    }
    return { handled: cmd === "bt_refresh" || cmd === "open_bluetooth_settings" };
  };
  return { call, demo, list: () => list };
}
