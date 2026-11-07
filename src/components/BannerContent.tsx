// A Live Activity banner: the pill expands briefly to say something.

import {
  Bell,
  CalendarClock,
  Target,
  BatteryFull,
  BatteryLow,
  BatteryWarning,
  Clipboard,
  Clock,
  Coffee,
  Download,
  HardDrive,
  Inbox,
  Info,
  Moon,
  Music,
  Sparkles,
  Sun,
  Wifi,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import type { BannerKind } from "@/bindings/BannerKind";
import { content } from "@/lib/springs";
import { useUi } from "@/store/ui";

const ICONS: Record<BannerKind, LucideIcon> = {
  media: Music,
  salah: Moon,
  salahSoon: Clock,
  battery: BatteryLow,
  batteryLow: BatteryWarning,
  charged: BatteryFull,
  networkDown: WifiOff,
  networkUp: Wifi,
  download: Download,
  disk: HardDrive,
  clipboard: Clipboard,
  shelf: Inbox,
  nudge: Coffee,
  ashley: Sparkles,
  greeting: Sun,
  reminder: Bell,
  countdown: CalendarClock,
  focus: Target,
  info: Info,
};

export function BannerContent() {
  const banner = useUi((s) => s.banner);
  if (!banner) return null;
  const Icon = ICONS[banner.kind] ?? Info;
  const alert = banner.priority === "alert";
  return (
    <motion.div
      layout="position"
      className={`banner${alert ? " banner--alert" : ""}`}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0, transition: { ...content, delay: 0.06 } }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
    >
      {banner.image ? (
        <img className="banner__image" src={banner.image} alt="" />
      ) : (
        <span className="banner__icon" style={banner.accent ? { color: banner.accent } : undefined}>
          <Icon size={17} strokeWidth={2} />
        </span>
      )}
      <div className="banner__text">
        <div className="banner__title">{banner.title}</div>
        {banner.subtitle ? <div className="banner__sub">{banner.subtitle}</div> : null}
      </div>
    </motion.div>
  );
}
