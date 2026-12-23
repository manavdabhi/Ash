// Home: your day in one look. Four looks to choose from (clock, dials,
// colours, all apps); the chooser shows each one live, scaled down.

import { Bell, ChevronLeft, ChevronRight, MessageCircle, Pause, Play, Timer } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import type { HomeLook } from "@/bindings/HomeLook";
import type { Reminder } from "@/bindings/Reminder";
import { api } from "@/lib/backend";
import { duration, mixHex, rgba, timeOfDay } from "@/lib/format";
import { touch } from "@/lib/springs";
import { patchSettings, showModule } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi, type ModuleId } from "@/store/ui";
import { daysUntil } from "@/today/parse";
import { MODULE_META } from "../card/Tabs";
import { ClaudeMark } from "../ui/ClaudeMark";
import { useList, useNow } from "../ui/hooks";
import { fmtRemaining, TimerRing, useTimerRemaining } from "../ui/timer";

function useNext(now: number): Reminder | null {
  const items = useList(api.remindersList, useData((s) => s.remindersVersion));
  return items?.filter((r) => !r.done && r.dueAt > now - 86_400_000).sort((a, b) => a.dueAt - b.dueAt)[0] ?? null;
}

const nextWhen = (r: Reminder, now: number) =>
  r.kind === "countdown" ? daysUntil(r.dueAt, new Date(now)) : r.dueAt - now < 86_400_000 ? timeOfDay(r.dueAt) : daysUntil(new Date(r.dueAt).setHours(0, 0, 0, 0), new Date(now));

function useClaudeLine() {
  const s = useData((d) => d.claude.sessions[0]);
  const connected = useData((d) => d.claude.connected);
  if (!s) return { big: "Claude", small: connected ? "Ready when you are" : "Connect", s: null };
  return { big: s.phase === "done" ? "Done" : s.phase === "waiting" ? "Needs you" : s.phase === "failed" ? "Stopped" : s.action, small: s.message && s.phase === "done" ? s.message : s.project, s };
}

function PlayBtn({ size = 30 }: { size?: number }) {
  const playing = useData((s) => s.media.playing);
  const can = useData((s) => s.media.canToggle && s.media.active);
  return (
    <motion.button
      className="round"
      style={{ width: size, height: size }}
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.88 }}
      transition={touch}
      disabled={!can}
      onClick={(e) => {
        e.stopPropagation();
        api.media("toggle");
      }}
      title={playing ? "Pause" : "Play"}
    >
      {playing ? <Pause size={size * 0.44} fill="currentColor" /> : <Play size={size * 0.44} fill="currentColor" />}
    </motion.button>
  );
}

function FocusBtn({ size = 30 }: { size?: number }) {
  const t = useData((s) => s.timer);
  const mins = useData((s) => s.settings?.focus.defaultMinutes ?? 25);
  const on = t.active && !t.paused;
  return (
    <motion.button
      className="round"
      style={{ width: size, height: size }}
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.88 }}
      transition={touch}
      onClick={(e) => {
        e.stopPropagation();
        if (!t.active) api.timerStart(mins);
        else if (t.paused) api.timerResume();
        else api.timerPause();
      }}
      title={on ? "Pause" : "Start focusing"}
    >
      {on ? <Pause size={size * 0.44} fill="currentColor" /> : <Play size={size * 0.44} fill="currentColor" />}
    </motion.button>
  );
}

function useFocusText() {
  const t = useData((s) => s.timer);
  const mins = useData((s) => s.settings?.focus.defaultMinutes ?? 25);
  const left = useTimerRemaining(1000);
  return { big: t.active ? fmtRemaining(left) : `${mins}:00`, small: t.active ? (t.paused ? "Paused" : `Until ${timeOfDay(t.endsAt)}`) : t.focusTodaySecs ? `${duration(t.focusTodaySecs)} today` : "Focus", progress: t.active && t.totalMs ? 1 - left / t.totalMs : 0 };
}

// ───────────── clock ─────────────

function ClockLook() {
  const now = useNow(1000);
  const d = new Date(now);
  const media = useData((s) => s.media);
  const claude = useClaudeLine();
  const focus = useFocusText();
  const active = useData((s) => s.timer.active);
  const unread = useData((s) => s.unread);
  const next = useNext(now);
  const rows: { id: ModuleId; icon: ReactNode; title: string; sub: string }[] = [
    { id: "media", icon: media.art ? <img src={media.art} alt="" /> : <MODULE_META.media.icon size={14} />, title: media.active && media.title ? media.title : "Nothing playing", sub: media.active ? [media.playing ? null : "Paused", media.artist].filter(Boolean).join(" · ") : "Music" },
    { id: "claude", icon: <ClaudeMark size={14} spin={claude.s?.phase === "working"} />, title: claude.big, sub: claude.small },
    active
      ? { id: "focus", icon: <TimerRing progress={focus.progress} size={16} stroke={3} />, title: focus.big, sub: focus.small }
      : unread > 0
        ? { id: "inbox", icon: <MessageCircle size={14} />, title: `${unread} unread`, sub: "Inbox" }
        : next
          ? { id: "calendar", icon: <Bell size={14} />, title: next.title, sub: nextWhen(next, now) }
          : { id: "focus", icon: <Timer size={14} />, title: "Focus", sub: focus.small === "Focus" ? "Scroll on the pill to start" : focus.small },
  ];
  const [time, ap] = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).split(" ");
  return (
    <div className="hclock">
      <div className="hclock__left">
        <div className="hclock__time">
          {time.split("").map((c, i) => (
            <span key={i} className="flip">
              <AnimatePresence initial={false} mode="popLayout">
                <motion.i key={c} initial={{ y: "70%", opacity: 0, filter: "blur(4px)" }} animate={{ y: 0, opacity: 1, filter: "blur(0px)" }} exit={{ y: "-70%", opacity: 0, filter: "blur(4px)" }} transition={{ type: "spring", stiffness: 300, damping: 26 }}>
                  {c}
                </motion.i>
              </AnimatePresence>
            </span>
          ))}
          <small>{ap}</small>
        </div>
        <b>{d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</b>
        <span className="muted small">{next ? `${next.title} · ${nextWhen(next, now)}` : "Nothing coming up"}</span>
      </div>
      <span className="miniface">
        <i />
        <i />
      </span>
      <div className="hclock__right">
        {rows.map((r) => (
          <motion.button key={r.id} className="hrow" whileHover={{ x: 3 }} whileTap={{ scale: 0.97 }} transition={touch} onClick={() => showModule(r.id)}>
            <span className="hrow__icon">{r.icon}</span>
            <span className="hrow__text">
              <b>{r.title}</b>
              <small>{r.sub}</small>
            </span>
          </motion.button>
        ))}
      </div>
    </div>
  );
}

// ───────────── dials ─────────────

function Dial({ id, ring, progress, children }: { id: ModuleId; ring: string; progress: number; children: ReactNode }) {
  const r = 69;
  const c = 2 * Math.PI * r;
  return (
    <motion.div className="dial" role="button" tabIndex={-1} whileHover={{ scale: 1.05, y: -2 }} whileTap={{ scale: 0.96 }} transition={touch} onClick={() => showModule(id)}>
      <svg viewBox="0 0 146 146">
        <circle cx="73" cy="73" r={r} stroke="rgba(255,255,255,.07)" strokeWidth="4" fill="none" />
        <motion.circle cx="73" cy="73" r={r} stroke={ring} strokeWidth="4" fill="none" strokeLinecap="round" strokeDasharray={c} initial={false} animate={{ strokeDashoffset: c * (1 - Math.max(0.002, Math.min(1, progress))) }} transition={{ type: "spring", stiffness: 90, damping: 20 }} transform="rotate(-90 73 73)" />
      </svg>
      {children}
    </motion.div>
  );
}

function DialsLook() {
  const media = useData((s) => s.media);
  const claude = useClaudeLine();
  const focus = useFocusText();
  const steps = claude.s ? [claude.s.didRead, claude.s.didEdit, claude.s.didRun, claude.s.phase === "done"].filter(Boolean).length : 0;
  return (
    <div className="dials">
      <Dial id="media" ring={media.accent ?? "#a78bfa"} progress={media.durationMs ? media.positionMs / media.durationMs : 0}>
        {media.art ? <img className="dial__art" src={media.art} alt="" /> : <MODULE_META.media.icon size={22} />}
        <b>{media.active && media.title ? media.title : "Music"}</b>
        <PlayBtn size={26} />
      </Dial>
      <Dial id="claude" ring={claude.s?.phase === "done" ? "#6ee7b7" : "#e08a5f"} progress={steps / 4}>
        <ClaudeMark size={26} spin={claude.s?.phase === "working"} />
        <b>{claude.big}</b>
        <small>{claude.s ? claude.s.project : claude.small}</small>
      </Dial>
      <Dial id="focus" ring="#a78bfa" progress={focus.progress}>
        <small>{focus.small}</small>
        <strong>{focus.big}</strong>
        <FocusBtn size={26} />
      </Dial>
    </div>
  );
}

// ───────────── colours ─────────────

function Tile({ id, from, to, label, big, small, corner, action }: { id: ModuleId; from: string; to: string; label: string; big: string; small: string; corner: ReactNode; action?: ReactNode }) {
  return (
    <motion.div className="ctile" role="button" tabIndex={-1} style={{ background: `linear-gradient(180deg, ${from} 0%, ${to} 100%)`, ["--c" as string]: to }} whileHover={{ y: -4, scale: 1.025 }} whileTap={{ scale: 0.97 }} transition={touch} onClick={() => showModule(id)}>
      <header>
        <span>{label}</span>
        {corner}
      </header>
      <div className="ctile__foot">
        <div>
          <b key={big}>{big}</b>
          <small>{small}</small>
        </div>
        {action}
      </div>
    </motion.div>
  );
}

function ColoursLook() {
  const media = useData((s) => s.media);
  const claude = useClaudeLine();
  const focus = useFocusText();
  const c = media.accent ?? "#7c3aed";
  const done = claude.s?.phase === "done";
  return (
    <div className="ctiles">
      <Tile id="claude" from="#120d0c" to={done ? "#0f766e" : "#b45a34"} label="Claude Code" big={claude.big} small={claude.small} corner={<span className="ctile__ring"><ClaudeMark size={15} color="#fff" spin={claude.s?.phase === "working"} /></span>} />
      <Tile id="media" from="#0d0b14" to={mixHex(c, "#0a0a0f", 0.15)} label="Music" big={media.active && media.title ? media.title : "Nothing yet"} small={media.active ? media.artist : "Play something"} corner={media.art ? <img src={media.art} alt="" style={{ boxShadow: `0 6px 18px ${rgba(c, 0.6)}` }} /> : <span />} action={<PlayBtn />} />
      <Tile id="focus" from="#0d0a18" to="#7c3aed" label="Focus" big={focus.big} small={focus.small} corner={<TimerRing progress={focus.progress} size={30} stroke={4.5} />} action={<FocusBtn />} />
    </div>
  );
}

// ───────────── all apps ─────────────

function AppsLook() {
  const now = useNow(1000);
  const media = useData((s) => s.media);
  const claude = useClaudeLine();
  const focus = useFocusText();
  const unread = useData((s) => s.unread);
  const battery = useData((s) => s.system.battery);
  const today = useData((s) => s.activity.todaySecs);
  const shelf = useList(api.shelfList, useData((s) => s.shelfVersion));
  const clips = useList(api.clipboardList, useData((s) => s.clipVersion));
  const next = useNext(now);
  const cells: [ModuleId, string, string][] = [
    ["claude", claude.big, claude.small],
    ["media", media.active && media.title ? media.title : "Quiet", media.artist || "Music"],
    ["focus", focus.big, focus.small],
    ["inbox", unread ? `${unread} new` : "All read", "Inbox"],
    ["calendar", next ? next.title : "Free", next ? nextWhen(next, now) : "Calendar"],
    ["shelf", `${shelf?.length ?? 0} kept`, "Tray"],
    ["clips", clips?.[0]?.preview ?? "Empty", "Last copied"],
    ["activity", duration(today), battery ? `Battery ${battery.percent}%` : "On screen"],
  ];
  return (
    <div className="apps8">
      {cells.map(([id, big, small], i) => {
        const Icon = MODULE_META[id].icon;
        return (
          <motion.button key={id} className="app8" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} whileHover={{ y: -2, scale: 1.03 }} whileTap={{ scale: 0.96 }} transition={{ ...touch, delay: 0 }} style={{ transitionDelay: `${i * 12}ms` }} onClick={() => showModule(id)}>
            <Icon size={14} />
            <b>{big}</b>
            <small>{small}</small>
          </motion.button>
        );
      })}
    </div>
  );
}

const LOOKS: { id: HomeLook; label: string; view: () => ReactNode }[] = [
  { id: "clock", label: "Clock", view: ClockLook },
  { id: "dials", label: "Dials", view: DialsLook },
  { id: "colours", label: "Colours", view: ColoursLook },
  { id: "apps", label: "All apps", view: AppsLook },
];

// ───────────── the chooser ─────────────

function Chooser() {
  const look = useData((s) => s.settings?.appearance.homeLook ?? "clock");
  const at = LOOKS.findIndex((l) => l.id === look);
  const go = (i: number) => patchSettings((x) => void (x.appearance.homeLook = LOOKS[(i + LOOKS.length) % LOOKS.length].id));
  const done = () => useUi.setState({ choosingLook: false });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape") done();
      else if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  return (
    <div className="chooser">
      <button className="icon-btn" onClick={() => go(at - 1)} title="Previous look">
        <ChevronLeft size={18} />
      </button>
      <div className="chooser__stage">
        {LOOKS.map((l, i) => {
          const off = i - at;
          return (
            <motion.div
              role="button"
              key={l.id}
              className={`look${off === 0 ? " is-on" : ""}`}
              initial={false}
              animate={{ x: off * 214, scale: off === 0 ? 1 : 0.7, opacity: Math.abs(off) > 1 ? 0 : off === 0 ? 1 : 0.42, rotateY: off * -24 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              onClick={() => (off === 0 ? done() : go(i))}
              title={off === 0 ? "Use this look" : l.label}
            >
              <span className="look__page">
                <l.view />
              </span>
            </motion.div>
          );
        })}
      </div>
      <button className="icon-btn" onClick={() => go(at + 1)} title="Next look">
        <ChevronRight size={18} />
      </button>
      <div className="chooser__foot">
        <b>{LOOKS[at].label}</b>
        <button className="bbtn bbtn--white" onClick={done}>
          Use this
        </button>
      </div>
    </div>
  );
}

export function HomeCard() {
  const look = useData((s) => s.settings?.appearance.homeLook ?? "clock");
  const choosing = useUi((s) => s.choosingLook);
  if (choosing) return <Chooser />;
  const View = LOOKS.find((l) => l.id === look)!.view;
  return (
    <div className="home">
      <View />
    </div>
  );
}
