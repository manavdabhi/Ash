// Any installed app, inside Ash: pick one and its window is laid on this card
// instead of the desktop, without a button in the taskbar. Every app is a tab.

import { AppWindow, ArrowUpRight, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { InstalledApp } from "@/bindings/InstalledApp";
import type { OpenWindow } from "@/bindings/OpenWindow";
import { api } from "@/lib/backend";
import { setFull } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { CardTools } from "../ui/CardTools";
import { usePane } from "../ui/usePane";

/** Icons once fetched, for as long as Ash runs. */
const icons = new Map<string, string | null>();
let known: InstalledApp[] | null = null;

function Icon({ src, size }: { src: string | null | undefined; size: number }) {
  return src ? <img src={src} width={size} height={size} alt="" draggable={false} /> : <AppWindow size={size * 0.75} strokeWidth={1.5} />;
}

export function AppsCard() {
  const at = useUi((s) => s.hosted);
  const tabs = useData((s) => s.hosted);
  const current = tabs.find((t) => t.id === at) ?? null;
  const go = (id: number | null) => useUi.setState({ hosted: id });

  return (
    <div className="chat">
      <header>
        <div className="chat__tabs apptabs hscroll">
          {tabs.map((t) => (
            <div key={t.id} className={`apptab${t.id === at ? " is-on" : ""}`}>
              <button title={t.title} aria-pressed={t.id === at} onClick={() => go(t.id)}>
                <Icon src={t.icon} size={16} />
                <b>{t.title || t.name}</b>
              </button>
              <button className="apptab__x" title={`Close ${t.name}`} onClick={() => api.hostedClose(t.id)}>
                <X size={11} />
              </button>
            </div>
          ))}
          <button className={`icon-btn${current ? "" : " is-on"}`} title="Open an app" onClick={() => go(null)}>
            <Plus size={15} />
          </button>
        </div>
        {current && !current.starting ? (
          <button className="chip" title="Give it back to the desktop, as it was" onClick={() => api.hostedRelease(current.id)}>
            <ArrowUpRight size={12} /> To the desktop
          </button>
        ) : null}
        <CardTools />
      </header>
      {current ? <AppPane key={current.id} id={current.id} /> : <Chooser />}
    </div>
  );
}

function AppPane({ id }: { id: number }) {
  const app = useData((s) => s.hosted.find((a) => a.id === id));
  const full = useUi((s) => s.full);
  const pane = useRef<HTMLDivElement>(null);
  const here = !!app && !app.starting;
  usePane(
    pane,
    (r) => api.hostedShow(id, r, true).catch(() => {}),
    () => api.hostedHide().catch(() => {}),
    id,
    here,
  );
  // It can't get as small as the card: give it the screen.
  useEffect(() => {
    if (app?.tight && !full) setFull(true);
  }, [app?.tight]);
  if (!app) return null;
  return (
    <div className="pane no-slide" ref={pane}>
      <Icon src={app.icon} size={44} />
      <b>{app.starting ? `Starting ${app.name}…` : app.name}</b>
      {app.starting ? <i className="pane__load" /> : null}
      <span>{app.starting ? "Its window comes right here." : ""}</span>
    </div>
  );
}

function Chooser() {
  const recent = useData((s) => s.library.recentApps);
  const tabs = useData((s) => s.hosted);
  const [all, setAll] = useState(known);
  const [windows, setWindows] = useState<OpenWindow[]>([]);
  const [find, setFind] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, redraw] = useState(0);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      const list = await api.appsInstalled();
      known = list;
      if (gone) return;
      setAll(list);
      const need = list.map((a) => a.id).filter((i) => !icons.has(i));
      for (let i = 0; i < need.length && !gone; i += 24) {
        const part = need.slice(i, i + 24);
        const got = await api.appsIcons(part);
        part.forEach((p, n) => icons.set(p, got[n] ?? null));
        if (!gone) redraw((n) => n + 1);
      }
    };
    load().catch((e) => !gone && setError(String(e)));
    return () => {
      gone = true;
    };
  }, []);
  useEffect(() => {
    let gone = false;
    api
      .appsWindows()
      .then((w) => !gone && setWindows(w))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [tabs.length]);

  const words = find.trim().toLowerCase();
  const shown = useMemo(() => {
    const list = all ?? [];
    if (!words) return list;
    // What begins with it first.
    const rank = (n: string) => (n.startsWith(words) ? 0 : n.includes(` ${words}`) ? 1 : 2);
    return list.filter((a) => a.name.toLowerCase().includes(words)).sort((a, b) => rank(a.name.toLowerCase()) - rank(b.name.toLowerCase()));
  }, [all, words]);
  const often = words ? [] : recent.map((id) => (all ?? []).find((a) => a.id === id)).filter((a): a is InstalledApp => !!a).slice(0, 8);

  const launch = async (a: InstalledApp) => {
    setError(null);
    try {
      useUi.setState({ hosted: await api.hostedLaunch(a.id, a.name) });
    } catch (e) {
      setError(String(e));
    }
  };
  const bring = async (w: OpenWindow) => {
    setError(null);
    try {
      useUi.setState({ hosted: await api.hostedBring(w.id) });
    } catch (e) {
      setError(String(e));
    }
  };
  const tile = (a: InstalledApp) => (
    <button key={a.id} className="apptile" title={a.name} onClick={() => launch(a)}>
      <Icon src={icons.get(a.id)} size={32} />
      <span>{a.name}</span>
    </button>
  );

  return (
    <div className="chooseapp">
      <form
        className="linkbox"
        onSubmit={(e) => {
          e.preventDefault();
          if (shown[0]) launch(shown[0]);
        }}
      >
        <Search size={13} />
        <input value={find} autoFocus spellCheck={false} placeholder="Find an app, Enter opens the first" onChange={(e) => setFind(e.target.value)} />
        {error ? <span className="linkbox__say is-err">{error}</span> : null}
      </form>
      <div className="chooseapp__list">
        {often.length ? (
          <>
            <h4>Last used here</h4>
            <div className="apptiles">{often.map(tile)}</div>
          </>
        ) : null}
        {!words && windows.length ? (
          <>
            <h4>Open on your desktop: bring one in</h4>
            <div className="openwins">
              {windows.map((w) => (
                <button key={w.id} title={w.title} onClick={() => bring(w)}>
                  <Icon src={w.icon} size={20} />
                  <span>
                    <b>{w.app}</b>
                    <small>{w.title}</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : null}
        <h4>{words ? (shown.length ? "Found" : "No app by that name") : all ? "All apps" : "Looking for your apps…"}</h4>
        <div className="apptiles">{shown.map(tile)}</div>
      </div>
    </div>
  );
}
