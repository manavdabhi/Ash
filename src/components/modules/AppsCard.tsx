// Any installed app and any website, inside Ash: an app's window is laid on
// this card instead of the desktop, a website comes without a browser around
// it. Each one is a tab.

import { AppWindow, ArrowLeft, ArrowUpRight, Bookmark, ExternalLink, Globe, Plus, RotateCw, Search, ShieldCheck, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { InstalledApp } from "@/bindings/InstalledApp";
import type { OpenWindow } from "@/bindings/OpenWindow";
import type { PageState } from "@/bindings/PageState";
import type { SavedSite } from "@/bindings/SavedSite";
import { api } from "@/lib/backend";
import { isLink } from "@/lib/links";
import { openSite, setFull } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi, type AppTab } from "@/store/ui";
import { AppBadge } from "../ui/AppBadge";
import { CardTools } from "../ui/CardTools";
import { PagePane } from "../ui/PagePane";
import { usePane } from "../ui/usePane";

/** Icons once fetched, for as long as Ash runs. */
const icons = new Map<string, string | null>();
let known: InstalledApp[] | null = null;

function Icon({ src, size }: { src: string | null | undefined; size: number }) {
  return src ? <img src={src} width={size} height={size} alt="" draggable={false} /> : <AppWindow size={size * 0.75} strokeWidth={1.5} />;
}

function SiteIcon({ site, size }: { site: SavedSite; size: number }) {
  return site.icon ? <img src={site.icon} width={size} height={size} alt="" draggable={false} /> : <AppBadge name={site.name} accent={site.color} size={size} />;
}

const go = (tab: AppTab | null) => useUi.setState({ tab });

export function AppsCard() {
  const tab = useUi((s) => s.tab);
  const apps = useData((s) => s.hosted);
  const pages = useData((s) => s.pages);
  const saved = useData((s) => s.library.sites);
  const sites = Object.values(pages).filter((p) => p.kind === "site" && p.site);
  const app = tab && "app" in tab ? (apps.find((t) => t.id === tab.app) ?? null) : null;
  const page = tab && "page" in tab ? (sites.find((p) => p.key === tab.page) ?? null) : null;
  const siteOf = (p: PageState) => saved.find((s) => s.id === p.site!.id) ?? p.site!;

  return (
    <div className="chat">
      <header>
        <div className="chat__tabs apptabs hscroll">
          {apps.map((t) => (
            <div key={`a${t.id}`} className={`apptab${t === app ? " is-on" : ""}`}>
              <button title={t.title} aria-pressed={t === app} onClick={() => go({ app: t.id })}>
                <Icon src={t.icon} size={16} />
                <b>{t.title || t.name}</b>
              </button>
              <button className="apptab__x" title={`Close ${t.name}`} onClick={() => api.hostedClose(t.id)}>
                <X size={11} />
              </button>
            </div>
          ))}
          {sites.map((p) => {
            const s = siteOf(p);
            return (
              <div key={p.key} className={`apptab apptab--site${p === page ? " is-on" : ""}`} style={{ "--c": s.color } as CSSProperties}>
                <button title={p.title || s.name} aria-pressed={p === page} onClick={() => go({ page: p.key })}>
                  <SiteIcon site={s} size={16} />
                  <b>{s.name}</b>
                  {p.unread > 0 ? <i>{p.unread > 99 ? "99+" : p.unread}</i> : null}
                </button>
                <button className="apptab__x" title={`Close ${s.name}`} onClick={() => api.pageClose(p.key)}>
                  <X size={11} />
                </button>
              </div>
            );
          })}
          <button className={`icon-btn${app || page ? "" : " is-on"}`} title="Open an app or a website" onClick={() => go(null)}>
            <Plus size={15} />
          </button>
        </div>
        {app && !app.starting ? (
          <button className="chip" title="Give it back to the desktop, as it was" onClick={() => api.hostedRelease(app.id)}>
            <ArrowUpRight size={12} /> To the desktop
          </button>
        ) : null}
        {page ? <SiteTools page={page} site={siteOf(page)} kept={saved.some((s) => s.id === page.site!.id)} /> : null}
        <CardTools />
        {page?.ready && page.loading ? <i className="chat__line" style={{ "--c": siteOf(page).color } as CSSProperties} /> : null}
      </header>
      {app ? (
        <AppPane key={app.id} id={app.id} />
      ) : page ? (
        <PagePane
          key={page.key}
          page={page.key}
          name={siteOf(page).name}
          icon={<SiteIcon site={siteOf(page)} size={44} />}
          color={siteOf(page).color}
          hint="Need to sign in? Once is enough, and Ash can’t see your password."
        />
      ) : (
        <Chooser />
      )}
    </div>
  );
}

function SiteTools({ page, site, kept }: { page: PageState; site: SavedSite; kept: boolean }) {
  const dark = useData((s) => s.settings?.web.dark ?? true);
  return (
    <>
      {page.popup ? (
        <span className="popup" title={page.popup}>
          <ShieldCheck size={12} /> Stopped a pop-up
          <button onClick={() => (api.pagePopupSeen(page.key), openSite(page.popup!).catch(() => {}))}>Open</button>
          <button title="Leave it" onClick={() => api.pagePopupSeen(page.key)}>
            <X size={11} />
          </button>
        </span>
      ) : null}
      {!kept ? (
        <button className="chip" title="Keep this website in Apps" onClick={() => api.siteKeep(page.key)}>
          <Bookmark size={12} /> Keep
        </button>
      ) : null}
      <button className="icon-btn" title="Back" disabled={!page.back} onClick={() => api.pageBack(page.key)}>
        <ArrowLeft size={14} />
      </button>
      <button className="icon-btn" title="Reload" onClick={() => api.pageReload(page.key)}>
        <RotateCw size={14} />
      </button>
      {dark ? (
        <button className={`icon-btn${site.plain ? "" : " is-on"}`} title={site.plain ? "Give it Ash's looks" : "Show it with its own looks"} aria-pressed={!site.plain} onClick={() => api.sitePlain(page.key, !site.plain)}>
          <Sparkles size={14} />
        </button>
      ) : null}
      <button className="icon-btn" title="Open in your browser" onClick={() => api.pageOutside(page.key)}>
        <ExternalLink size={14} />
      </button>
    </>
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
  const sites = useData((s) => s.library.sites);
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
      go({ app: await api.hostedLaunch(a.id, a.name) });
    } catch (e) {
      setError(String(e));
    }
  };
  const bring = async (w: OpenWindow) => {
    setError(null);
    try {
      go({ app: await api.hostedBring(w.id) });
    } catch (e) {
      setError(String(e));
    }
  };
  /** A link is kept, and opens right away. */
  const site = async (what: string, keep: boolean) => {
    setError(null);
    try {
      if (keep) await api.siteAdd(what);
      await openSite(what);
    } catch (e) {
      setError(String(e));
    }
  };
  const link = isLink(find);
  const web = words && !link ? sites.filter((s) => s.name.toLowerCase().includes(words) || s.url.includes(words)) : sites;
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
          if (link) site(find.trim(), true);
          else if (web[0] && words) site(web[0].id, false);
          else if (shown[0]) launch(shown[0]);
        }}
      >
        {link ? <Globe size={13} /> : <Search size={13} />}
        <input
          value={find}
          autoFocus
          spellCheck={false}
          placeholder="Find an app, or paste a link to a website"
          onChange={(e) => {
            setFind(e.target.value);
            setError(null);
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text").trim();
            if (find || !isLink(text)) return;
            e.preventDefault();
            site(text, true);
          }}
        />
        {error ? <span className="linkbox__say is-err">{error}</span> : null}
      </form>
      <div className="chooseapp__list">
        {link ? (
          <button className="openlink" onClick={() => site(find.trim(), true)}>
            <Globe size={18} />
            <span>
              <b>Open {find.trim().replace(/^https?:\/\/(www\.)?/, "")}</b>
              <small>It’s kept here, too. Press Enter.</small>
            </span>
          </button>
        ) : null}
        {web.length ? (
          <>
            <h4>Websites</h4>
            <div className="apptiles">
              {web.map((s) => (
                <div key={s.id} className="apptile sitetile" style={{ "--c": s.color } as CSSProperties}>
                  <button title={s.url} onClick={() => site(s.id, false)}>
                    <SiteIcon site={s} size={32} />
                    <span>{s.name}</span>
                  </button>
                  <button className="song__x" title={`Remove ${s.name}`} onClick={() => api.siteRemove(s.id)}>
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : null}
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
        {link ? null : (
          <>
            <h4>{words ? (shown.length ? "Apps" : web.length ? "No app by that name" : "Nothing by that name. A link to a website works, too.") : all ? "All apps" : "Looking for your apps…"}</h4>
            <div className="apptiles">{shown.map(tile)}</div>
          </>
        )}
      </div>
    </div>
  );
}
