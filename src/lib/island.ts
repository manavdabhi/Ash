import type { IslandReadout } from "@/bindings/IslandReadout";
const labels: Record<IslandReadout, string> = {
  cpu: "CPU usage", gpu: "GPU usage", memory: "Memory usage", disk: "Disk space free",
  clock: "Local time", battery: "Battery level", volume: "Volume", off: "Off",
};
export const readoutOptions = (Object.keys(labels) as IslandReadout[]).map(value => ({ value, label: labels[value] }));
export const eyeOptions = (["classic", "round", "pixel", "diamond", "crescent", "slit"] as const)
  .map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
