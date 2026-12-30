import type { CSSProperties } from "react";
import { mixHex, parseHex } from "./format";

export const palettes = [
  { name: "Ultraviolet", accent: "#8b5cf6", light: "#ef9fff", surface: "#241b3d" },
  { name: "Glacier", accent: "#38bdf8", light: "#97ffe8", surface: "#102f45" },
  { name: "Tidepool", accent: "#14b8a6", light: "#b3f9ac", surface: "#11372f" },
  { name: "Ember", accent: "#f59e0b", light: "#ff928b", surface: "#39251c" },
  { name: "Rosewood", accent: "#f472b6", light: "#ffcbb7", surface: "#3b2036" },
  { name: "Canopy", accent: "#84cc16", light: "#dbff94", surface: "#29351c" },
];

export function themeStyle(color = palettes[0].accent): CSSProperties {
  const palette = palettes.find((p) => p.accent === color.toLowerCase());
  const surface = palette?.surface ?? mixHex("#10141d", color, 0.24);
  const light = palette?.light ?? mixHex(color, "#ffffff", 0.58);
  return {
    "--chosen-accent": color,
    "--accent-rgb": parseHex(color)?.join(", "),
    "--glow-rgb": parseHex(mixHex(color, "#ffffff", 0.35))?.join(", "),
    "--surface": surface,
    "--light": light,
    "--base": mixHex(surface, "#06080c", 0.7),
  } as CSSProperties;
}
