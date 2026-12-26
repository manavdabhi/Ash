// Lays a window (a page, another app) exactly over a pane of the open card,
// once the card has stopped moving, and takes it away again.

import { useEffect, type RefObject } from "react";
import type { Rect } from "@/bindings/Rect";
import { useUi } from "@/store/ui";

/** Settled once it hasn't moved for this many frames. */
const STILL_FRAMES = 4;

export function usePane(pane: RefObject<HTMLElement | null>, lay: (r: Rect) => void, away: () => void, what: unknown, on = true) {
  const full = useUi((s) => s.full);
  const moving = useUi((s) => s.moving);
  const win = useUi((s) => s.win);
  useEffect(() => {
    if (moving || !on) return;
    let frame = 0;
    let still = 0;
    let last = "";
    const look = () => {
      const b = pane.current?.getBoundingClientRect();
      if (!b) return;
      const at = [b.x, b.y, b.width, b.height].map((v) => v.toFixed(1)).join();
      still = at === last ? still + 1 : 0;
      last = at;
      if (still < STILL_FRAMES) frame = requestAnimationFrame(look);
      else lay({ x: b.x, y: b.y, w: b.width, h: b.height });
    };
    frame = requestAnimationFrame(look);
    return () => {
      cancelAnimationFrame(frame);
      away();
    };
    // `lay` and `away` are made anew each time; what they lay is in `what`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [what, full, moving, win, on]);
}
