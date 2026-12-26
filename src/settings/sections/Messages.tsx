// Settings → Messages: which apps Ash shows, how much of each, and the extras
// (codes, meetings, calls, away summary, Ashley).

import { useEffect, useState } from "react";
import type { NotifApp } from "@/bindings/NotifApp";
import type { NotifStatus } from "@/bindings/NotifStatus";
import type { NotifyMode } from "@/bindings/NotifyMode";
import { AppBadge } from "@/components/ui/AppBadge";
import { api } from "@/lib/backend";
import { ConfirmButton, Row, Section, Select, Toggle } from "../controls";
import { useSettings } from "../useSettings";

const MODES: { value: NotifyMode; label: string }[] = [
  { value: "full", label: "Sender + message" },
  { value: "sender", label: "Sender only" },
  { value: "important", label: "Codes, meetings & calls" },
  { value: "off", label: "Off" },
];

export function Messages() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const toast = useSettings((st) => st.showToast);
  const n = s.notifications;
  const [apps, setApps] = useState<NotifApp[] | null>(null);
  const [status, setStatus] = useState<NotifStatus | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    api.notificationsApps().then(setApps).catch(() => setApps([]));
    api.notificationsStatus().then(setStatus).catch(() => {});
    const t = window.setInterval(() => api.notificationsStatus().then(setStatus).catch(() => {}), 3000);
    return () => window.clearInterval(t);
  }, []);

  const modeOf = (a: NotifApp): NotifyMode => n.rules.find((r) => r.app === a.key)?.mode ?? a.defaultMode;
  const setMode = (a: NotifApp, mode: NotifyMode) =>
    update((x) => {
      const rules = x.notifications.rules.filter((r) => r.app !== a.key);
      // Only remember choices that differ from the app's default.
      if (mode !== a.defaultMode) rules.push({ app: a.key, name: a.name, mode });
      x.notifications.rules = rules;
    });

  const visibleApps = (apps ?? []).filter((a) => showAll || a.seen || (a.known && ["whatsapp", "discord", "telegram", "teams", "phonelink", "instagram"].includes(a.key)) || n.rules.some((r) => r.app === a.key));
  const hidden = (apps?.length ?? 0) - visibleApps.length;

  return (
    <>
      <Section
        title="Messages from other apps"
        hint="WhatsApp, Discord, Telegram, Teams, Phone Link and the rest show up in Ash's own way. Ash reads Windows' notification centre (read-only): nothing is saved to disk, the inbox is cleared when Ash restarts, and apps you haven't turned on aren't read at all."
      >
        <Row
          label="Show messages"
          hint={
            n.enabled && status && !status.available && status.message ? (
              <span className="s-warn">Can't read Windows notifications right now: {status.message}.</span>
            ) : n.enabled && status?.available ? (
              "Working · new messages appear as Ash banners and in the Inbox card (key 6)."
            ) : undefined
          }
        >
          <Toggle value={n.enabled} onChange={(v) => update((x) => void (x.notifications.enabled = v))} />
        </Row>
      </Section>

      <Section title="Apps" hint="Apps Ash knows are listed first; any other app that posts a notification appears here (off until you turn it on).">
        {apps === null ? (
          <div className="s-hint">Loading…</div>
        ) : (
          <>
            {visibleApps.map((a) => (
              <Row
                key={a.key}
                label={a.name}
                hint={a.seen ? "Posted notifications recently" : a.known ? "Not seen on this PC yet" : undefined}
              >
                <div className="s-app-row">
                  <AppBadge name={a.name} accent={a.accent} size={20} />
                  <Select value={modeOf(a)} options={MODES} onChange={(m) => setMode(a, m)} />
                </div>
              </Row>
            ))}
            {hidden > 0 ? (
              <button className="s-btn s-more" onClick={() => setShowAll(true)}>
                Show {hidden} more
              </button>
            ) : null}
          </>
        )}
      </Section>

      <Section title="Extras">
        <Row label="Sign-in codes" hint="Spots one-time codes (OTP) and offers Copy. The copy stays out of Windows' clipboard history and is wiped after about a minute.">
          <Toggle value={n.codes} onChange={(v) => update((x) => void (x.notifications.codes = v))} />
        </Row>
        <Row label="Meeting heads-up" hint="“Starting now” cards from Teams, Zoom, Outlook and Google Calendar, with a Join button.">
          <Toggle value={n.meetings} onChange={(v) => update((x) => void (x.notifications.meetings = v))} />
        </Row>
        <Row label="Calls" hint="Incoming and missed calls (WhatsApp, Phone Link…), with Call back.">
          <Toggle value={n.calls} onChange={(v) => update((x) => void (x.notifications.calls = v))} />
        </Row>
        <Row label="While you were away" hint="When you're idle, locked or in a fullscreen game or video, Ash collects messages and shows one summary when you're back.">
          <Toggle value={n.awaySummary} onChange={(v) => update((x) => void (x.notifications.awaySummary = v))} />
        </Row>
        <Row label="Let Ashley read recent messages" hint="So you can ask Ashley “what did I miss?”. Only over the local hook on this PC.">
          <Toggle value={n.shareWithAshley} onChange={(v) => update((x) => void (x.notifications.shareWithAshley = v))} />
        </Row>
      </Section>

      <Section
        title="Chats and music inside Ash"
        hint="Discord, YouTube, Spotify and any chat you open with Reply run inside Ash as their own web pages. You sign in there once; the sign-in stays on this PC, apart from your browser. A page that's been out of sight and silent for 15 minutes is closed to free memory."
      >
        <Row label="Sign out everywhere" hint="Closes the pages and deletes their sign-ins and stored files from this PC.">
          <ConfirmButton
            label="Sign out"
            onConfirm={() =>
              api
                .chatForget()
                .then(() => toast("Signed out everywhere"))
                .catch((e) => toast(String(e)))
            }
          />
        </Row>
      </Section>

      <Section
        title="Avoid double pop-ups"
        hint="Windows still shows its own pop-up too. To see only Ash's: Windows Settings → System → Notifications → pick the app → turn off “Show notification banners”. Keep “Show notifications in notification centre” on — that's where Ash reads them."
      >
        <Row label="Windows notification settings">
          <button className="s-btn" onClick={() => api.openNotificationSettings()}>
            Open
          </button>
        </Row>
      </Section>
    </>
  );
}
