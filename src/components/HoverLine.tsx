// The compact live line shown on hover: the current song, or the app in front
// with its focus time, or just the time and date.

import type { Box } from "./box";
import { MessageCircle } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { duration } from "@/lib/format";
import { blurIn } from "@/lib/springs";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { fmtRemaining, TimerRing, useTimerRemaining } from "./ui/timer";
import { liveSession } from "@/overlay/live";
import { ClaudeMark, Elapsed } from "./ui/ClaudeMark";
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

export function HoverLine({ box }: { box: Box }) {
  const media = useData((s) => s.media);
  const activity = useData((s) => s.activity);
  const timerActive = useData((s) => s.timer.active);
  const draft = useUi((s) => s.timerDraft);
  const icon = useAppIcon(activity.app?.id ?? null);
  const unread = useData((s) => s.unread);
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);

  const session = useData((s) => liveSession(s));

  let body: React.ReactNode;
  if (draft !== null) {
    body = (
      <>
        <TimerRing progress={draft / 180} size={16} />
        <span className="line__main line__draft">{draft} min focus</span>
        <span className="line__meta">scroll · click to start</span>
      </>
    );
  } else if (session) {
    body = (
      <>
        <ClaudeMark size={15} spin={session.phase === "working"} />
        <span className="line__main">{session.action}</span>
        <span className="line__sub">{session.project}</span>
        <Elapsed session={session} className="line__meta" />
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
      className="in line"
      style={box}
      {...blurIn(reduce, { delay: 0.03, x: -5, scale: 0.98, blur: 4 })}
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
