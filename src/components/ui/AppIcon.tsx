// A small tile that stands for each AI app (its initial, not its logo).

import type { AiApp } from "@/bindings/AiApp";
import { ClaudeMark } from "./ClaudeMark";

const LOOK: Record<AiApp, [string, string]> = {
  claude: ["#b85c38", "C"],
  chatgpt: ["#0f766e", "G"],
  gemini: ["#3b63d8", "✦"],
  antigravity: ["#6d28d9", "A"],
};

export function AppIcon({ app, size = 26 }: { app: AiApp; size?: number }) {
  const [color, letter] = LOOK[app];
  return (
    <i className="appicon" style={{ width: size, height: size, borderRadius: size * 0.3, background: color, fontSize: size * 0.5 }}>
      {app === "claude" ? <ClaudeMark size={size * 0.62} color="#fff" /> : letter}
    </i>
  );
}
