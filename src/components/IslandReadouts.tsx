import { useEffect, useState } from "react";
import type { IslandReadout } from "@/bindings/IslandReadout";
import { useData } from "@/store/data";
import { bytes } from "@/lib/format";

function Readout({ kind }: { kind: IslandReadout }) {
  const sample = useData(s => s.resources);
  const system = useData(s => s.system);
  const volume = useData(s => s.volume);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (kind !== "clock") return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [kind]);
  let value: number | null | undefined;
  let label: string;
  let display: string | undefined;
  switch (kind) {
    case "cpu": label = "CPU"; value = sample?.cpu; break;
    case "gpu": label = "GPU"; value = sample?.gpu; break;
    case "volume": label = "VOL"; value = volume.muted ? 0 : volume.level; break;
    case "memory": label = "RAM"; value = sample?.ramTotal ? 100 * sample.ramUsed / sample.ramTotal : null; break;
    case "battery": label = "BAT"; value = system.battery?.percent; break;
    case "clock":
      label = "TIME"; display = now.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
      value = now.getSeconds() / 60 * 100; break;
    case "disk":
      label = "FREE";
      if (system.disk?.totalBytes) {
        value = 100 * system.disk.freeBytes / system.disk.totalBytes;
        display = bytes(system.disk.freeBytes);
      }
      break;
    case "off": return <span />;
  }
  const reading = display ?? (value == null ? "—" : Math.round(value) + "%");
  return <span className="island-readout" aria-label={label + " " + reading}>
    <span><small>{label}</small> <b>{reading}</b></span>
    <i>{value != null && <i style={{width: Math.max(0, Math.min(value,100)) + "%"}} />}</i>
  </span>;
}

export function IslandReadouts({ scale, width }: { scale: number; width: number }) {
  const appearance = useData(s => s.settings?.appearance);
  return <div className="island-readouts" style={{scale, width: width - 32}}>
    <Readout kind={appearance?.leftReadout ?? "cpu"} /><Readout kind={appearance?.rightReadout ?? "gpu"} />
  </div>;
}
