// Bottom icon row: Today · Activity · Media · Shelf · Salah · System.

import { Activity, CalendarDays, Cpu, Layers, Moon, Music, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { showModule } from "@/overlay/controller";
import { MODULES, useUi, type ModuleId } from "@/store/ui";

export const MODULE_META: Record<ModuleId, { label: string; icon: LucideIcon }> = {
  today: { label: "Today", icon: CalendarDays },
  activity: { label: "Activity", icon: Activity },
  media: { label: "Media", icon: Music },
  shelf: { label: "Shelf", icon: Layers },
  salah: { label: "Salah", icon: Moon },
  system: { label: "System", icon: Cpu },
};

export function Dock() {
  const active = useUi((s) => s.module);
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
                transition={{ type: "spring", stiffness: 520, damping: 38 }}
              />
            )}
            <Icon size={17} strokeWidth={on ? 2.2 : 1.8} />
          </button>
        );
      })}
    </nav>
  );
}
