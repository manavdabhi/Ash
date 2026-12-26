// Discord, right in Ash: servers, chats, calls and streams. The page is
// Discord's own web app in a window of its own (see chats.rs) that Ash lays
// exactly over the pane below, once the card has stopped moving. Chats you
// answer from a message (WhatsApp, Instagram…) open here too.

import { ExternalLink, Maximize2, Minimize2, Pin, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/backend";
import { CHATS } from "@/lib/chats";
import { setFull, setPinned } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { AppBadge } from "../ui/AppBadge";

/** Settled once it hasn't moved for this many frames. */
const STILL_FRAMES = 4;

export function ChatCard() {
  const site = useUi((s) => s.chat);
  const full = useUi((s) => s.full);
  const moving = useUi((s) => s.moving);
  const win = useUi((s) => s.win);
  const pinned = useUi((s) => s.pinned);
  const chats = useData((s) => s.chats);
  const scale = useData((s) => s.settings?.appearance.pillScale ?? 1);
  const pane = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const { name, accent } = CHATS[site] ?? CHATS.discord;
  const open = Object.values(chats).filter((c) => c.open);
  const tabs = ["discord", ...open.map((c) => c.site), site].filter((s, i, all) => all.indexOf(s) === i && CHATS[s]);

  useEffect(() => {
    if (moving) return;
    let frame = 0;
    let gone = false;
    let still = 0;
    let last = "";
    const look = () => {
      const b = pane.current?.getBoundingClientRect();
      if (!b) return;
      const at = [b.x, b.y, b.width, b.height].map((v) => v.toFixed(1)).join();
      still = at === last ? still + 1 : 0;
      last = at;
      if (still < STILL_FRAMES) {
        frame = requestAnimationFrame(look);
        return;
      }
      setError(null);
      // Room for its columns in the small card, real size on the whole screen.
      const zoom = (full ? 1 : 0.8) * scale;
      api.chatShow(site, { x: b.x, y: b.y, w: b.width, h: b.height }, zoom, true).catch((e) => !gone && setError(String(e)));
    };
    frame = requestAnimationFrame(look);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      api.chatHide().catch(() => {});
    };
  }, [site, full, moving, win, scale, again]);

  const close = () => {
    api.chatClose(site).catch(() => {});
    if (site !== "discord") useUi.setState({ chat: "discord" });
    else setAgain((n) => n + 1);
  };

  return (
    <div className="chat">
      <header>
        <div className="chat__tabs">
          {tabs.map((s) => {
            const unread = chats[s]?.unread ?? 0;
            return (
              <button key={s} className={`chat__tab${s === site ? " is-on" : ""}`} aria-pressed={s === site} onClick={() => useUi.setState({ chat: s })}>
                <AppBadge name={CHATS[s].name} accent={CHATS[s].accent} size={18} />
                <b>{CHATS[s].name}</b>
                {unread > 0 ? <i>{unread > 99 ? "99+" : unread}</i> : null}
              </button>
            );
          })}
        </div>
        <button className="icon-btn" title="Reload" onClick={() => api.chatReload(site)}>
          <RotateCw size={14} />
        </button>
        <button className="icon-btn" title="Open in your browser" onClick={() => api.chatOutside(site)}>
          <ExternalLink size={14} />
        </button>
        <button className={`icon-btn${pinned ? " is-on" : ""}`} title={pinned ? "Close when I click elsewhere" : "Keep open while I work"} aria-pressed={pinned} onClick={() => setPinned(!pinned)}>
          <Pin size={14} />
        </button>
        <button className="icon-btn" title={full ? "Smaller" : "Full size"} onClick={() => setFull(!full)}>
          {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        {site !== "discord" ? (
          <button className="icon-btn" title={`Close ${name}`} onClick={close}>
            <X size={14} />
          </button>
        ) : null}
      </header>
      <div className="chat__pane no-slide" ref={pane}>
        <AppBadge name={name} accent={accent} size={44} />
        {error ? (
          <>
            <b>{name} didn’t open</b>
            <span>{error}</span>
            <div>
              <button className="chip" onClick={() => setAgain((n) => n + 1)}>
                <RotateCw size={11} /> Try again
              </button>
              <button className="chip" onClick={() => api.chatOutside(site)}>
                <ExternalLink size={11} /> Open in browser
              </button>
            </div>
          </>
        ) : (
          <>
            <b>Opening {name}…</b>
            <span>The first time, sign in here once. Ash can’t see your password or your chats.</span>
          </>
        )}
      </div>
    </div>
  );
}
