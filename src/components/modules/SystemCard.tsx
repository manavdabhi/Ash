// System pulse: battery (with a charge ring), network, CPU, RAM and disk.
// CPU/RAM stream from Rust only while this card is on screen.

import { Cpu, CircuitBoard, HardDrive, MemoryStick, Plug, Wifi, WifiOff, Globe } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { api } from "@/lib/backend";
import { bytes } from "@/lib/format";
import { meter } from "@/lib/springs";
import { useData } from "@/store/data";
import { VolumeBar } from "../ui/VolumeBar";

function Ring({ percent, charging, low }: { percent: number; charging: boolean; low: boolean }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const color = low ? "#ef4444" : "var(--ash-glow)";
  return (
    <div className="ring">
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="rgba(167,139,250,0.14)" strokeWidth="6" />
        <motion.circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - percent / 100) }}
          transition={meter}
          transform="rotate(-90 48 48)"
          style={{ filter: `drop-shadow(0 0 6px ${low ? "rgba(239,68,68,.6)" : "rgba(167,139,250,.6)"})` }}
        />
      </svg>
      {charging && <div className="ring__orbit" />}
      <div className="ring__label">
        <b>{percent}%</b>
        <small>{charging ? "Charging" : "Battery"}</small>
      </div>
    </div>
  );
}

function Meter({ value, warn }: { value: number; warn?: boolean }) {
  return (
    <div className={`meter${warn ? " meter--warn" : ""}`}>
      <motion.span initial={false} animate={{ scaleX: Math.max(0.01, Math.min(1, value)) }} transition={meter} />
    </div>
  );
}

export function SystemCard() {
  const system = useData((s) => s.system);
  const res = useData((s) => s.resources);

  const visible = useData((s) => s.visible);
  const [temps, setTemps] = useState<Awaited<ReturnType<typeof api.temperatures>> | null>(null);
  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    let timer = 0;
    async function refresh() {
      const reading = await api.temperatures().catch(() => ({ cpu: null, gpu: null, storage: null, zone: null }));
      if (!mounted) return;
      setTemps(reading);
      timer = window.setTimeout(refresh, 30000);
    }
    void refresh();
    return () => { mounted = false; window.clearTimeout(timer); };
  }, [visible]);

  const b = system.battery;
  const disk = system.disk;
  const diskFree = disk && disk.totalBytes ? disk.freeBytes / disk.totalBytes : 1;
  const net = system.network;
  const NetIcon = !net.connected ? WifiOff : net.wifi ? Wifi : Globe;

  return (
    <div className="system">
      <section className="system__battery">
        {b ? (
          <>
            <Ring percent={b.percent} charging={b.charging} low={!b.plugged && b.percent <= 10} />
            <div className="muted small">
              {b.plugged ? (b.charging ? "Plugged in" : "Plugged in · full") : b.minutesLeft ? `${Math.floor(b.minutesLeft / 60)}h ${b.minutesLeft % 60}m left` : "On battery"}
            </div>
          </>
        ) : (
          <div className="system__nobattery">
            <Plug size={26} />
            <span className="muted small">Plugged in · no battery</span>
          </div>
        )}
      </section>
      <section className="system__rows">
        <VolumeBar />
        <div className="row">
          <NetIcon size={14} />
          <span className="row__label">Network</span>
          <span className={`row__value${net.online ? "" : " is-off"}`}>
            {net.online ? (net.wifi ? "Online · Wi-Fi" : "Online") : net.connected ? "No internet" : "Offline"}
          </span>
        </div>
        <div className="row">
          <Cpu size={14} />
          <span className="row__label">CPU</span>
          <Meter value={(res?.cpu ?? 0) / 100} />
          <span className="row__value">{res ? `${Math.round(res.cpu)}%` : "…"}</span>
        </div>
        <div className="row" title="Busiest GPU engine across all adapters">
          <CircuitBoard size={14} />
          <span className="row__label">GPU</span>
          {res?.gpu != null ? <Meter value={res.gpu / 100} /> : <span />}
          <span className="row__value">{!res ? "…" : res.gpu == null ? "Unavailable" : `${Math.round(res.gpu)}%`}</span>
        </div>
        <div className="row">
          <MemoryStick size={14} />
          <span className="row__label">Memory</span>
          <Meter value={res && res.ramTotal ? res.ramUsed / res.ramTotal : 0} />
          <span className="row__value">{res ? `${bytes(res.ramUsed)} / ${bytes(res.ramTotal)}` : "…"}</span>
        </div>
        <div className="row">
          <HardDrive size={14} />
          <span className="row__label">Disk {disk?.drive ?? ""}</span>
          <Meter value={1 - diskFree} warn={diskFree < 0.1} />
          <span className={`row__value${diskFree < 0.1 ? " is-warn" : ""}`}>{disk ? `${bytes(disk.freeBytes)} free` : "…"}</span>
        </div>
      </section>
      <section className="thermals" aria-label="Component temperatures">
        <h3>Temperatures</h3>
        {(["cpu", "gpu", "storage", "zone"] as const).map((id) => <div key={id}>
          <span>{{cpu: "CPU", gpu: "GPU", storage: "Storage", zone: "ACPI zone"}[id]}</span>
          <strong>{temps?.[id] != null ? <>{Math.round(temps[id])}<small> °C</small></> :
            <small>{temps ? "Unavailable" : "Reading…"}</small>}</strong>
        </div>)}
      </section>
    </div>
  );
}
