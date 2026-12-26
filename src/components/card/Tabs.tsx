// The bar under an open card: a floating strip of black glass that slides out
// from beneath it. The chosen tab opens up to show its name and the highlight
// glides between them. When the card has no face of its own, Ash sits at the
// bar's left end.

import {
  Activity,
  AppWindow,
  AudioLines,
  Bluetooth,
  CalendarDays,
  Clapperboard,
  Clipboard,
  Cpu,
  Home,
  Inbox,
  MessageCircle,
  Keyboard,
  NotebookPen,
  Palette,
  Settings2,
  Sparkles,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { motion, useTransform, type MotionValue } from "motion/react";
import type { WheelEvent } from "react";
import { useRef } from "react";
import { api } from "@/lib/backend";
import { fadeIn, fadeOut, growH, reduced, shrinkH, touch } from "@/lib/springs";
import { showModule, stepModule } from "@/overlay/controller";
import { DOCK } from "@/overlay/layout";
import { useData } from "@/store/data";
import { MODULES, useUi, type ModuleId } from "@/store/ui";
import { ClaudeMark } from "../ui/ClaudeMark";
import { DiscordMark } from "../ui/DiscordMark";

export const MODULE_META: Record<ModuleId, { label: string; icon: LucideIcon }> = {
  home: { label: "Home", icon: Home },
  claude: { label: "Claude", icon: ((p: { size?: number }) => <ClaudeMark size={p.size} color="currentColor" />) as unknown as LucideIcon },
  media: { label: "Music", icon: AudioLines },
  ask: { label: "Ask", icon: Sparkles },
  focus: { label: "Focus", icon: Timer },
  inbox: { label: "Inbox", icon: MessageCircle },
  calendar: { label: "Calendar", icon: CalendarDays },
  shelf: { label: "Tray", icon: Inbox },
  clips: { label: "Clips", icon: Clipboard },
  notes: { label: "Notes", icon: NotebookPen },
  type: { label: "Typewriter", icon: Keyboard },
  discord: { label: "Discord", icon: ((p: { size?: number }) => <DiscordMark size={p.size} />) as unknown as LucideIcon },
  apps: { label: "Apps", icon: AppWindow },
  video: { label: "Video", icon: Clapperboard },
  activity: { label: "Activity", icon: Activity },
  devices: { label: "Devices", icon: Bluetooth },
  system: { label: "System", icon: Cpu },
};

export function Tabs() {
  const active = useUi((s) => s.module);
  const unread = useData((s) => s.unread);
  const waiting = useData((s) => s.apps.questions.length > 0 || s.claude.sessions.some((c) => c.phase === "waiting"));
  const news = useData((s) => (s.chats.discord?.unread ?? 0) > 0);
  return (
    <nav className="tabs" aria-label="Cards">
      {MODULES.map((id, i) => {
        const { label, icon: Icon } = MODULE_META[id];
        const on = id === active;
        const dot = !on && ((id === "inbox" && unread > 0) || (id === "claude" && waiting) || (id === "discord" && news));
        return (
          <motion.button
            key={id}
            layout="position"
            className={`tab${on ? " is-on" : ""}`}
            title={i < 9 ? `${label}  (${i + 1})` : label}
            aria-pressed={on}
            whileHover={{ scale: on ? 1 : 1.18 }}
            whileTap={{ scale: 0.9 }}
            transition={touch}
            onClick={() => showModule(id)}
          >
            {on && <motion.span layoutId="tab-on" className="tab__on" transition={{ type: "spring", stiffness: 620, damping: 40 }} />}
            <Icon size={15.5} strokeWidth={on ? 2.3 : 1.9} />
            {on ? <span className="tab__label">{label}</span> : null}
            {dot ? <i className="tab__dot" /> : null}
          </motion.button>
        );
      })}
      {active === "home" ? (
        <button className="tab tab--set tab--look" title="Choose a look" onClick={() => useUi.setState((s) => ({ choosingLook: !s.choosingLook }))}>
          <Palette size={14} />
        </button>
      ) : null}
      <button className="tab tab--set" title="Settings (or right-click)" onClick={() => api.openSettings()}>
        <Settings2 size={14} />
      </button>
    </nav>
  );
}

interface DockProps {
  /** The card's bottom edge, as it moves. */
  h: MotionValue<number>;
  k: number;
  /** Ash's eyes are sitting in the bar. */
  eyes: boolean;
  reduce: boolean;
}

export function Dock({ h, k, eyes, reduce }: DockProps) {
  const top = useTransform(h, (v) => v + DOCK.gap * k);
  const wheel = useRef({ acc: 0, until: 0 });
  const onWheel = (e: WheelEvent) => {
    const w = wheel.current;
    const now = performance.now();
    if (now < w.until) return;
    w.acc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(w.acc) < 50) return;
    stepModule(w.acc > 0 ? 1 : -1);
    wheel.current = { acc: 0, until: now + 220 };
  };
  const away = reduce ? 0 : -(DOCK.h + 10) * k;
  return (
    <motion.div className="dock" style={{ top }} exit={{ opacity: 0, transition: fadeOut }}>
      <motion.div
        className="dock__bar"
        style={{ width: DOCK.w, height: DOCK.h, marginLeft: -DOCK.w / 2, zoom: k }}
        initial={{ y: away, scale: reduce ? 1 : 0.9, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1, transition: { default: { ...(reduce ? reduced : growH), delay: 0.07 }, opacity: { ...fadeIn, delay: 0.07 } } }}
        exit={{ y: away, scale: reduce ? 1 : 0.92, transition: shrinkH }}
        onWheel={onWheel}
        onContextMenu={(e) => {
          e.preventDefault();
          api.openSettings().catch(() => {});
        }}
      >
        <motion.span className="dock__eyes" initial={false} animate={{ width: eyes ? 53 : 6 }} transition={reduce ? reduced : growH} />
        <Tabs />
      </motion.div>
    </motion.div>
  );
}
