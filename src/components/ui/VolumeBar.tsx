// A thick, draggable volume bar with a mute button. Used by the island when
// the volume changes and by the System card.

import { Volume, Volume1, Volume2, VolumeX } from "lucide-react";
import { motion } from "motion/react";
import { useRef, type PointerEvent as RPointerEvent } from "react";
import { changeVolume } from "@/overlay/controller";
import { useData } from "@/store/data";

export function VolumeBar() {
  const v = useData((s) => s.volume);
  const track = useRef<HTMLDivElement>(null);
  const Icon = v.muted || v.level === 0 ? VolumeX : v.level < 34 ? Volume : v.level < 67 ? Volume1 : Volume2;
  const set = (e: RPointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    changeVolume({ level: Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100), muted: false });
  };
  return (
    <div className="vol no-slide" onClick={(e) => e.stopPropagation()}>
      <button className="vol__btn" title={v.muted ? "Unmute" : "Mute"} onClick={() => changeVolume({ ...v, muted: !v.muted })}>
        <Icon size={15} />
      </button>
      <div
        ref={track}
        className="vol__track"
        role="slider"
        aria-label="Volume"
        aria-valuenow={v.level}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          set(e);
        }}
        onPointerMove={(e) => e.buttons & 1 && set(e)}
      >
        <motion.span initial={false} animate={{ scaleX: v.muted ? 0 : v.level / 100 }} transition={{ type: "spring", stiffness: 700, damping: 42 }} />
      </div>
      <span className="vol__n">{v.muted ? "0" : v.level}</span>
    </div>
  );
}
