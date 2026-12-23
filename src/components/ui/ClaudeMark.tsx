// A small starburst that stands for Claude at work, and its running clock.

import { useEffect, useRef, useState } from "react";
import type { ClaudeSession } from "@/bindings/ClaudeSession";
import { useBeat, useCalm } from "@/lib/beat";
import { clock } from "@/lib/format";

export const CLAUDE_COLOR = "#e08a5f";

export function ClaudeMark({ size = 16, spin = false, color = CLAUDE_COLOR }: { size?: number; spin?: boolean; color?: string }) {
  const calm = useCalm();
  const beat = useBeat(spin && !calm);
  // When it stops, it stays as it is rather than winding all the way back.
  const turn = useRef(0);
  if (beat) turn.current = beat;
  return (
    <svg className="cmark" style={{ transform: `rotate(${turn.current * 45}deg)` }} width={size} height={size} viewBox="-12 -12 24 24" fill="none" stroke={color} strokeWidth="3.1" strokeLinecap="round">
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <line key={a} x1="0" y1="-3" x2="0" y2={a % 90 ? -8.6 : -10} transform={`rotate(${a})`} />
      ))}
    </svg>
  );
}

/** Seconds since this turn began; stops when it does. */
export function useElapsed(s: ClaudeSession): string {
  const running = s.phase === "working" || s.phase === "waiting";
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running, s.startedAt]);
  return clock(((running ? now : s.updatedAt) - s.startedAt) / 1000);
}

export function Elapsed({ session, className }: { session: ClaudeSession; className?: string }) {
  return <span className={className}>{useElapsed(session)}</span>;
}
