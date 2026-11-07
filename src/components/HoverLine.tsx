// The compact live line shown on hover: the current song, or the app in front
// with its focus time, or just the time and date.

import { MessageCircle } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { duration } from "@/lib/format";
import { content } from "@/lib/springs";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { fmtRemaining, TimerRing, useTimerRemaining } from "./ui/timer";
import { useAppIcon } from "./ui/useAppIcon";
import { Equalizer } from "./Equalizer";

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  const time = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const date = now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return (
    <>
      <span className="line__main">{time}</span>
      <span className="line__meta">{date}</span>
    </>
  );
}

function TimerLine() {
  const t = useData((s) => s.timer);
  const remaining = useTimerRemaining(1000);
  return (
    <>
      <TimerRing progress={t.totalMs ? 1 - remaining / t.totalMs : 0} size={16} paused={t.paused} />
      <span className="line__main">{t.label}</span>
      <span className="line__meta">{t.paused ? `Paused · ${fmtRemaining(remaining)}` : `${fmtRemaining(remaining)} left`}</span>
    </>
  );
}

export function HoverLine() {
  const media = useData((s) => s.media);
  const activity = useData((s) => s.activity);
  const timerActive = useData((s) => s.timer.active);
  const draft = useUi((s) => s.timerDraft);
  const icon = useAppIcon(activity.app?.id ?? null);
  const unread = useData((s) => s.unread);

  let body: React.ReactNode;
  if (draft !== null) {
    body = (
      <>
        <TimerRing progress={draft / 180} size={16} />
        <span className="line__main line__draft">{draft} min focus</span>
        <span className="line__meta">scroll · click to start</span>
      </>
    );
  } else if (timerActive) {
    body = <TimerLine />;
  } else if (media.active && media.title && media.playing) {
    body = (
      <>
        {media.art ? <img className="line__art" src={media.art} alt="" /> : null}
        <span className="line__main">{media.title}</span>
        {media.artist ? <span className="line__sub">{media.artist}</span> : null}
        <Equalizer inline />
      </>
    );
  } else if (activity.app && !activity.idle) {
    body = (
      <>
        {icon ? <img className="line__icon" src={icon} alt="" /> : <span className="line__dot" />}
        <span className="line__main">{activity.app.name}</span>
        <span className="line__meta">
          {activity.paused ? "Paused" : `Focused ${duration(activity.focusSecs)}`}
        </span>
      </>
    );
  } else {
    body = <Clock />;
  }

  return (
    <motion.div
      layout="position"
      className="line"
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0, transition: { ...content, delay: 0.05 } }}
      exit={{ opacity: 0, transition: { duration: 0.08 } }}
    >
      {body}
      {unread > 0 && draft === null ? (
        <span className="line__unread" title="Click to open the inbox">
          <MessageCircle size={10} /> {unread}
        </span>
      ) : null}
    </motion.div>
  );
}
