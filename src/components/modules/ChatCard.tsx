// Discord, right in Ash: servers, chats, calls and streams, as Discord's own
// web app. Chats you answer from a message (WhatsApp, Instagram…) open here too.

import { ExternalLink, RotateCw, X } from "lucide-react";
import { api } from "@/lib/backend";
import { CHATS, isChat } from "@/lib/chats";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { AppBadge } from "../ui/AppBadge";
import { CardTools } from "../ui/CardTools";
import { PagePane } from "../ui/PagePane";

export function ChatCard() {
  const site = useUi((s) => s.chat);
  const chats = useData((s) => s.chats);
  const open = Object.values(chats).filter((c) => c.open && isChat(c.site));
  const tabs = ["discord", ...open.map((c) => c.site), site].filter((s, i, all) => all.indexOf(s) === i && CHATS[s]);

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
        <CardTools />
        {site !== "discord" ? (
          <button
            className="icon-btn"
            title={`Close ${CHATS[site]?.name}`}
            onClick={() => {
              api.chatClose(site).catch(() => {});
              useUi.setState({ chat: "discord" });
            }}
          >
            <X size={14} />
          </button>
        ) : null}
      </header>
      <PagePane key={site} site={site} hint="The first time, sign in here once. Ash can’t see your password or your chats." />
    </div>
  );
}
