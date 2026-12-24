// The tab row at the top of an open card. The chosen one opens up to show its
// name; the highlight glides between them.

import {
  Activity,
  AudioLines,
  Bluetooth,
  CalendarDays,
  Clipboard,
  Cpu,
  Home,
  Inbox,
  MessageCircle,
  NotebookPen,
  Palette,
  Settings2,
  Sparkles,
  Timer,
  type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { api } from "@/lib/backend";
import { touch } from "@/lib/springs";
import { showModule } from "@/overlay/controller";
import { useData } from "@/store/data";
import { MODULES, useUi, type ModuleId } from "@/store/ui";
import { ClaudeMark } from "../ui/ClaudeMark";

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
  activity: { label: "Activity", icon: Activity },
  devices: { label: "Devices", icon: Bluetooth },
  system: { label: "System", icon: Cpu },
};

export function Tabs() {
  const active = useUi((s) => s.module);
  const unread = useData((s) => s.unread);
  const waiting = useData((s) => s.apps.questions.length > 0 || s.claude.sessions.some((c) => c.phase === "waiting"));
  return (
    <nav className="tabs" aria-label="Cards">
      {MODULES.map((id, i) => {
        const { label, icon: Icon } = MODULE_META[id];
        const on = id === active;
        const dot = !on && ((id === "inbox" && unread > 0) || (id === "claude" && waiting));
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
            <Icon size={16} strokeWidth={on ? 2.3 : 1.9} />
            {on ? <span className="tab__label">{label}</span> : null}
            {dot ? <i className="tab__dot" /> : null}
          </motion.button>
        );
      })}
      {active === "home" ? (
        <button className="tab tab--set tab--look" title="Choose a look" onClick={() => useUi.setState((s) => ({ choosingLook: !s.choosingLook }))}>
          <Palette size={15} />
        </button>
      ) : null}
      <button className="tab tab--set" title="Settings (or right-click)" onClick={() => api.openSettings()}>
        <Settings2 size={15} />
      </button>
    </nav>
  );
}
