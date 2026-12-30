import { useData } from "@/store/data";

function Gauge({ label, value }: { label: string; value?: number | null }) {
  const percent = value == null ? null : Math.round(Math.min(100, Math.max(0, value)));
  return (
    <span className="usage-gauge" role="img" aria-label={`${label} usage: ${percent == null ? "unavailable" : percent + "%"}`}>
      <svg viewBox="0 0 30 30" aria-hidden="true">
        <circle className="usage-track" cx="15" cy="15" r="13" />
        {percent != null && percent > 0 && <circle className="usage-arc" cx="15" cy="15" r="13" pathLength="100" strokeDasharray={`${percent} 100`} />}
      </svg>
      <b>{percent ?? "–"}</b><small>{label}</small>
    </span>
  );
}

export function UsageRings({ scale }: { scale: number }) {
  const sample = useData((s) => s.resources);
  return <div className="usage-rings" style={{ scale }}>
    <Gauge label="CPU" value={sample?.cpu} /><Gauge label="GPU" value={sample?.gpu} />
  </div>;
}
