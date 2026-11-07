// A round app badge: the app's initial (or an icon) on its brand colour.
// Ash draws its own badges instead of loading app logos, so nothing is fetched.

import type { LucideIcon } from "lucide-react";
import { parseHex, rgba } from "@/lib/format";

function isLight(hex: string) {
  const p = parseHex(hex);
  if (!p) return false;
  const [r, g, b] = p.map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.62;
}

export function AppBadge({
  name,
  accent,
  size = 30,
  icon: Icon,
  className,
}: {
  name: string;
  accent?: string | null;
  size?: number;
  icon?: LucideIcon;
  className?: string;
}) {
  const color = accent || "#8b5cf6";
  const letter = (name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? "•").toUpperCase();
  return (
    <span
      className={`appbadge${className ? ` ${className}` : ""}`}
      title={name || undefined}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.46),
        color: isLight(color) ? "#0a0a0f" : "#ffffff",
        background: `linear-gradient(160deg, ${rgba(color, 0.98)}, ${rgba(color, 0.7)})`,
        boxShadow: `0 0 ${Math.round(size * 0.4)}px ${rgba(color, 0.35)}`,
      }}
    >
      {Icon ? <Icon size={Math.round(size * 0.5)} strokeWidth={2.2} /> : letter}
    </span>
  );
}
