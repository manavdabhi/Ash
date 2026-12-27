// Inbox: the latest messages, codes, meetings and calls from other apps,
// grouped by conversation. Kept in memory only (gone when Ash restarts).

import { Copy, CornerUpLeft, ExternalLink, Inbox, KeyRound, PhoneMissed, Phone, Trash2, Video, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NotifItem } from "@/bindings/NotifItem";
import type { NotifStatus } from "@/bindings/NotifStatus";
import { api } from "@/lib/backend";
import { ago } from "@/lib/format";
import { openSite } from "@/overlay/controller";
import { PAD } from "@/overlay/layout";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { ReplyBox } from "../ReplyBox";
import { AppBadge } from "../ui/AppBadge";

function spaced(code: string) {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

function Line({ item }: { item: NotifItem }) {
  switch (item.kind) {
    case "code":
      return (
        <>
          <KeyRound size={11} /> Code <b className="msg__code">{spaced(item.code ?? "")}</b>
        </>
      );
    case "meeting":
      return (
        <>
          <Video size={11} /> {item.lines[item.lines.length - 1] ?? "Meeting"}
        </>
      );
    case "call":
      return (
        <>
          <Phone size={11} /> Called you
        </>
      );
    case "missedCall":
      return (
        <>
          <PhoneMissed size={11} /> {item.count > 1 ? `${item.count} missed calls` : "Missed call"}
        </>
      );
    default:
      if (item.lines.length === 0) return <span className="muted">{item.count > 1 ? `${item.count} messages` : "New message"}</span>;
      return <>{item.lines[item.lines.length - 1]}</>;
  }
}

interface RowProps {
  item: NotifItem;
  now: number;
  answering: boolean;
  onAnswer: (id: number | null) => void;
}

function Row({ item, now, answering, onAnswer }: RowProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await api.notificationCopy(item.id).catch(() => false)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };
  const older = item.lines.slice(0, -1).slice(-2);
  return (
    <motion.div
      layout
      className={`msg${item.unread ? " msg--unread" : ""} msg--${item.kind}`}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={{ type: "spring", stiffness: 480, damping: 36 }}
      onClick={() => (item.kind === "meeting" && item.joinUrl ? api.notificationJoin(item.id) : api.notificationOpen(item.id))}
      title={`Open ${item.appName}`}
    >
      <span className="msg__lead">
        {item.avatar ? <img className="msg__avatar" src={item.avatar} alt="" /> : <AppBadge name={item.appName} accent={item.accent} size={28} />}
        {item.avatar ? <AppBadge name={item.appName} accent={item.accent} size={13} className="msg__corner" /> : null}
      </span>
      <div className="msg__main">
        <div className="msg__top">
          <b className="msg__sender">{item.sender}</b>
          {item.group ? <span className="msg__group">{item.group}</span> : null}
          {item.count > 1 && item.kind === "message" ? <span className="msg__count">{item.count}</span> : null}
          <span className="msg__time">{ago(item.at, now)}</span>
        </div>
        {older.length > 0 ? <div className="msg__older">{older.join(" · ")}</div> : null}
        <div className="msg__text">
          <Line item={item} />
        </div>
        {answering ? <ReplyBox item={item} onDone={() => onAnswer(null)} onCancel={() => onAnswer(null)} /> : null}
      </div>
      <div className="msg__btns" onClick={(e) => e.stopPropagation()}>
        {item.kind === "code" ? (
          <button className={`chip msg__copy${copied ? " is-on" : ""}`} onClick={copy} title="Copy (kept out of clipboard history)">
            <Copy size={11} /> {copied ? "Copied" : "Copy"}
          </button>
        ) : item.kind === "meeting" && item.joinUrl ? (
          <button className="chip" onClick={() => api.notificationJoin(item.id)}>
            <Video size={11} /> Join
          </button>
        ) : item.kind === "missedCall" ? (
          <button className="chip" onClick={() => api.notificationOpen(item.id)}>
            <Phone size={11} /> Call back
          </button>
        ) : item.reply || item.chat ? (
          <button className={`chip${answering ? " is-on" : ""}`} onClick={() => (item.reply ? onAnswer(answering ? null : item.id) : openSite(item.app))}>
            <CornerUpLeft size={11} /> Reply
          </button>
        ) : (
          <button className="icon-btn msg__icon" title={`Open ${item.appName}`} onClick={() => api.notificationOpen(item.id)}>
            <ExternalLink size={13} />
          </button>
        )}
        {item.lines.length > 0 && item.kind === "message" ? (
          <button className="icon-btn msg__icon" title={copied ? "Copied" : "Copy text"} onClick={copy}>
            <Copy size={12} />
          </button>
        ) : null}
        <button className="icon-btn msg__icon" title="Remove" onClick={() => api.notificationRemove(item.id)}>
          <X size={12} />
        </button>
      </div>
    </motion.div>
  );
}

export function InboxCard() {
  const version = useData((s) => s.inboxVersion);
  const enabled = useData((s) => s.settings?.notifications.enabled ?? true);
  const [items, setItems] = useState<NotifItem[] | null>(null);
  const [status, setStatus] = useState<NotifStatus | null>(null);
  const [now, setNow] = useState(Date.now());
  const [answering, setAnswering] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // The card grows with the conversations (up to four rows, then it scrolls).
  useLayoutEffect(() => {
    const list = listRef.current;
    // Measure the rows themselves (scrollHeight never drops below the box).
    const rows = list ? Array.from(list.children) as HTMLElement[] : [];
    const content =
      items && items.length > 0 && rows.length > 0
        ? Math.max(...rows.map((r) => r.offsetTop + r.offsetHeight)) - (list?.offsetTop ?? 0)
        : 120;
    const h = Math.round(Math.min(216, Math.max(130, content + 6))) + PAD * 2;
    if (useUi.getState().cardHeights.inbox !== h) {
      useUi.setState((st) => ({ cardHeights: { ...st.cardHeights, inbox: h } }));
    }
  }, [items, answering]);

  useEffect(() => {
    let alive = true;
    api
      .notificationsList()
      .then((v) => alive && setItems(v))
      .catch(() => alive && setItems([]));
    setNow(Date.now());
    return () => {
      alive = false;
    };
  }, [version]);

  useEffect(() => {
    api.notificationsStatus().then(setStatus).catch(() => {});
    // Looking at the inbox counts as reading it.
    const read = window.setTimeout(() => api.notificationsRead().catch(() => {}), 900);
    const clock = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.clearTimeout(read);
      window.clearInterval(clock);
    };
  }, []);

  if (items === null) return <div className="inbox" />;
  if (items.length === 0) {
    const problem = status && status.enabled && !status.available && status.message;
    return (
      <div className="empty">
        <Inbox size={22} />
        {!enabled ? (
          <span>Messages are off. Turn them on in Settings → Messages.</span>
        ) : problem ? (
          <span>Ash can’t read Windows notifications right now: {status.message}.</span>
        ) : (
          <span>No messages yet. WhatsApp, Discord, Telegram and other chats show up here while Ash is running.</span>
        )}
      </div>
    );
  }
  return (
    <div className="inbox">
      <div className="inbox__list" ref={listRef}>
        <AnimatePresence initial={false}>
          {items.map((it) => (
            <Row key={it.id} item={it} now={now} answering={answering === it.id} onAnswer={setAnswering} />
          ))}
        </AnimatePresence>
      </div>
      <button className="icon-btn inbox__clear" title="Clear inbox" onClick={() => api.notificationsClear()}>
        <Trash2 size={13} />
      </button>
    </div>
  );
}
