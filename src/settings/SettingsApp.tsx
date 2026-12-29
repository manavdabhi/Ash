// The settings window: custom title bar, sidebar, and auto-saving sections.

import { Activity as ActivityIcon, AlarmClock, Bell, Clipboard as ClipIcon, Database, Globe, Info, MessageCircle, MessageCircleQuestion, Minus, Palette, Settings2, Smile, Sparkles, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactElement } from "react";
import { isTauri } from "@/lib/backend";
import { Ask } from "./sections/Ask";
import { Claude } from "./sections/Claude";
import { About, Data } from "./sections/Data";
import { Messages } from "./sections/Messages";
import { Appearance, General } from "./sections/General";
import { Personality } from "./sections/Personality";
import { Reminders } from "./sections/Reminders";
import { Activity, Clipboard, System } from "./sections/Tracking";
import { Web } from "./sections/Web";
import { useSettings } from "./useSettings";
import { Welcome } from "./Welcome";

const PAGES: { id: string; label: string; icon: typeof Info; view: () => ReactElement }[] = [
  { id: "general", label: "General", icon: Settings2, view: General },
  { id: "appearance", label: "Appearance", icon: Palette, view: Appearance },
  { id: "personality", label: "Personality", icon: Smile, view: Personality },
  { id: "web", label: "Web & accounts", icon: Globe, view: Web },
  { id: "reminders", label: "Reminders", icon: AlarmClock, view: Reminders },
  { id: "ask", label: "Ask", icon: MessageCircleQuestion, view: Ask },
  { id: "claude", label: "AI apps", icon: Sparkles, view: Claude },
  { id: "messages", label: "Messages", icon: MessageCircle, view: Messages },
  { id: "activity", label: "Activity", icon: ActivityIcon, view: Activity },
  { id: "clipboard", label: "Clipboard", icon: ClipIcon, view: Clipboard },
  { id: "system", label: "System", icon: Bell, view: System },
  { id: "data", label: "Data", icon: Database, view: Data },
  { id: "about", label: "Ashley & About", icon: Info, view: About },
];

async function windowAction(action: "close" | "minimize") {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const w = getCurrentWindow();
  if (action === "close") await w.close();
  else await w.minimize();
}

export function SettingsApp() {
  const settings = useSettings((s) => s.settings);
  const error = useSettings((s) => s.error);
  const toast = useSettings((s) => s.toast);
  const saving = useSettings((s) => s.saving);
  const [page, setPage] = useState(PAGES[0].id);
  const [welcome, setWelcome] = useState(location.hash === "#welcome");

  useEffect(() => {
    useSettings.getState().load();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".s-hotkey.is-recording")) windowAction("close");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const current = PAGES.find((p) => p.id === page)!;
  const View = current.view;

  return (
    <div className="s-app" data-accent={settings && settings.appearance.accent !== "#8b5cf6" || undefined}
      style={{ ...{ "--chosen-accent": settings?.appearance.accent }, color: "var(--ash-text)" }}>
      <header className="s-titlebar" data-tauri-drag-region>
        <div className="s-titlebar__brand" data-tauri-drag-region>
          <span className="s-logo">
            <i />
            <i />
          </span>
          {welcome ? "Welcome" : "Ash Settings"}
        </div>
        <div className="s-titlebar__status" data-tauri-drag-region>
          {welcome || error || !settings ? "" : saving ? "Saving…" : "Saved"}
        </div>
        <button className="s-winbtn" aria-label="Minimise" onClick={() => windowAction("minimize")}>
          <Minus size={14} />
        </button>
        <button className="s-winbtn s-winbtn--close" aria-label="Close" onClick={() => windowAction("close")}>
          <X size={14} />
        </button>
      </header>
      {welcome ? (
        <Welcome onSettings={() => setWelcome(false)} onDone={() => windowAction("close")} />
      ) : (
      <div className="s-body">
        <nav className="s-nav">
          {PAGES.map((p) => (
            <button key={p.id} className={page === p.id ? "is-on" : ""} onClick={() => setPage(p.id)}>
              {page === p.id && <motion.span layoutId="s-nav-active" className="s-nav__active" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
              <p.icon size={15} />
              <span>{p.label}</span>
            </button>
          ))}
        </nav>
        <main className="s-main">
          {error ? <div className="s-error">{error}</div> : null}
          <motion.div key={page} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 600, damping: 42 }}>
            <h2>{current.label}</h2>
            {settings ? <View /> : <div className="s-hint">Loading…</div>}
          </motion.div>
        </main>
      </div>
      )}
      <AnimatePresence>
        {toast && (
          <motion.div
            className="s-toast"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ type: "spring", stiffness: 500, damping: 34 }}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
