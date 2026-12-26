// The buttons at the right of a card that holds something large.

import { Maximize2, Minimize2, Pin } from "lucide-react";
import { setFull, setPinned } from "@/overlay/controller";
import { useUi } from "@/store/ui";

export function CardTools() {
  const full = useUi((s) => s.full);
  const pinned = useUi((s) => s.pinned);
  return (
    <>
      <button className={`icon-btn${pinned ? " is-on" : ""}`} title={pinned ? "Close when I click elsewhere" : "Keep open while I work"} aria-pressed={pinned} onClick={() => setPinned(!pinned)}>
        <Pin size={14} />
      </button>
      <button className="icon-btn" title={full ? "Smaller" : "Full size"} onClick={() => setFull(!full)}>
        {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
      </button>
    </>
  );
}
