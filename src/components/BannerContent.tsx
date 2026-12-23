// A Live Activity banner: the pill expands briefly to say something.
// Plain banners are one line; messages, codes, meetings, calls and Ashley's
// "about to send" card grow taller with a preview and buttons.

import type { Box } from "./box";
import {
  Bell,
  CalendarClock,
  Target,
  BatteryFull,
  BatteryLow,
  BatteryWarning,
  Bluetooth,
  Clipboard,
  Coffee,
  Download,
  HardDrive,
  Inbox,
  Info,
  KeyRound,
  MessageCircle,
  Music,
  Phone,
  PhoneMissed,
  Send,
  Sparkles,
  Sun,
  Video,
  Wifi,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { BannerKind } from "@/bindings/BannerKind";
import { blurIn } from "@/lib/springs";
import { useData } from "@/store/data";
import { onBannerAction } from "@/overlay/controller";
import { isRichBanner } from "@/overlay/layout";
import { useUi, type ShownBanner } from "@/store/ui";
import { AppBadge } from "./ui/AppBadge";
import { BtCells, BtIcon } from "./ui/Bluetooth";
import { ClaudeMark } from "./ui/ClaudeMark";

const ICONS: Record<BannerKind, LucideIcon> = {
  media: Music,
  claude: ClaudeMark as unknown as LucideIcon,
  bluetooth: Bluetooth,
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
  message: MessageCircle,
  code: KeyRound,
  meeting: Video,
  call: Phone,
  missedCall: PhoneMissed,
  away: Inbox,
  ashleyConfirm: Send,
};

/** Seconds left on Ashley's countdown; holds while the cursor rests on the pill. */
function useCountdown(totalMs: number) {
  const inside = useUi((s) => s.inside);
  const left = useRef(totalMs);
  const [, tick] = useState(0);
  useEffect(() => {
    if (inside) return;
    const start = performance.now();
    const from = left.current;
    const id = window.setInterval(() => {
      left.current = Math.max(0, from - (performance.now() - start));
      tick((n) => n + 1);
    }, 100);
    return () => window.clearInterval(id);
  }, [inside]);
  return { left: left.current, held: inside };
}

function ConfirmCountdown({ totalMs }: { totalMs: number }) {
  const { left, held } = useCountdown(totalMs);
  const secs = Math.ceil(left / 1000);
  return (
    <>
      <div className="banner__sub">{held ? "Holding while you look" : secs > 0 ? `Sending in ${secs}s` : "Sending…"}</div>
      <div className="banner__progress" style={{ transform: `scaleX(${totalMs ? left / totalMs : 0})` }} />
    </>
  );
}

function Lead({ banner }: { banner: ShownBanner }) {
  const Icon = ICONS[banner.kind] ?? Info;
  if (banner.image) {
    return (
      <span className="banner__lead">
        <img className="banner__image banner__image--round" src={banner.image} alt="" />
        {banner.badge ? <AppBadge name={banner.badge} accent={banner.accent} size={16} className="banner__corner" /> : null}
      </span>
    );
  }
  if (banner.badge && banner.kind !== "ashleyConfirm") {
    return (
      <span className="banner__lead">
        <AppBadge name={banner.badge} accent={banner.accent} size={38} icon={banner.kind === "message" ? undefined : Icon} />
      </span>
    );
  }
  return (
    <span className="banner__icon" style={banner.accent ? { color: banner.accent } : undefined}>
      <Icon size={17} strokeWidth={2} />
    </span>
  );
}

export function BannerContent({ box }: { box: Box }) {
  const banner = useUi((s) => s.banner);
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  const device = useData((s) => (banner?.kind === "bluetooth" ? s.bluetooth.find((d) => `bt:${d.id}` === banner.key) : undefined));
  if (!banner) return null;
  const alert = banner.priority === "alert";
  const rich = isRichBanner(banner);
  const confirm = banner.kind === "ashleyConfirm";
  const actions = banner.actions ?? [];
  return (
    <motion.div
      style={box}
      className={`in banner${alert ? " banner--alert" : ""}${rich ? " banner--rich" : ""} banner--${banner.kind}`}
      {...blurIn(reduce, { delay: 0.02, y: 3 })}
    >
      {device ? (
        <span className="banner__icon banner__icon--bt">
          <BtIcon kind={device.kind} size={24} />
        </span>
      ) : (
        <Lead banner={banner} />
      )}
      <div className="banner__text">
        <div className="banner__row">
          <span className="banner__title">{banner.title}</span>
          {banner.count > 1 ? <span className="banner__count">{banner.count}</span> : null}
          {confirm && banner.badge ? <span className="banner__app">{banner.badge}</span> : null}
        </div>
        {confirm ? <ConfirmCountdown totalMs={banner.durationMs} /> : null}
        {!confirm && banner.subtitle ? <div className="banner__sub">{banner.subtitle}</div> : null}
        {banner.body ? <div className="banner__body">{confirm ? `“${banner.body}”` : banner.body}</div> : null}
      </div>
      {device ? <BtCells device={device} size={42} /> : null}
      {actions.length > 0 ? (
        <div className="banner__actions">
          {actions.map((a) => (
            <button
              key={a.id}
              className={`bbtn${a.primary ? " bbtn--primary" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                onBannerAction(a.id);
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
    </motion.div>
  );
}
