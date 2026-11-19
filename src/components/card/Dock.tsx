// Bottom icon row: Today · Inbox · Activity · Media · Shelf · Salah · System.

import { Activity, CalendarDays, Cpu, Layers, MessageCircle, Moon, Music, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { showModule } from "@/overlay/controller";
import { useData } from "@/store/data";
import { MODULES, useUi, type ModuleId } from "@/store/ui";

export const MODULE_META: Record<ModuleId, { label: string; icon: LucideIcon }> = {
  today: { label: "Today", icon: CalendarDays },
  inbox: { label: "Inbox", icon: MessageCircle },
  activity: { label: "Activity", icon: Activity },
  media: { label: "Media", icon: Music },
  shelf: { label: "Shelf", icon: Layers },
  salah: { label: "Salah", icon: Moon },
  system: { label: "System", icon: Cpu },
};

export function Dock() {
  const active = useUi((s) => s.module);
  const unread = useData((s) => s.unread);
  return (
    <nav className="dock" aria-label="Modules">
      {MODULES.map((id, i) => {
        const { label, icon: Icon } = MODULE_META[id];
        const on = id === active;
        return (
          <button
            key={id}
            className={`dock__btn${on ? " is-on" : ""}`}
            title={`${label}  (${i + 1})`}
            aria-pressed={on}
            onClick={() => showModule(id)}
          >
            {on && (
              <motion.span
                layoutId="dock-active"
                className="dock__active"
                transition={{ type: "spring", stiffness: 1100, damping: 58 }}
              />
            )}
            <Icon size={17} strokeWidth={on ? 2.2 : 1.8} />
            {id === "inbox" && unread > 0 && !on ? <span className="dock__dot" /> : null}
          </button>
        );
      })}
    </nav>
  );
}
