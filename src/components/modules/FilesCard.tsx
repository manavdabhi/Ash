// The Viewer: any file, on Ash's own card. Comics and PDFs, documents, tables,
// text and code, slides, pictures, films, archives; most of them can be
// changed and saved here too.

import { AppWindow, Archive, BookOpen, Clapperboard, ExternalLink, File, FileCode2, FileText, FolderOpen, Globe, Image, Inbox, Library, Lock, MoreHorizontal, Presentation, RotateCcw, Save, SaveAll, Settings2, Sheet, Type, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DefaultState } from "@/bindings/DefaultState";
import type { OtherApp } from "@/bindings/OtherApp";
import type { RecentFile } from "@/bindings/RecentFile";
import { api } from "@/lib/backend";
import { useUi } from "@/store/ui";
import { KIND_NAME, kindOf, type Kind } from "@/viewer/kinds";
import { usePassword } from "@/viewer/password";
import { Pop, Row, useKeys } from "@/viewer/parts";
import { ROOMS, type RoomKind } from "@/viewer/rooms";
import { again, change, docOf, lately, pick, reload, save, say, shut, undoSave, useFiles, type Doc } from "@/viewer/store";
import { CardTools } from "../ui/CardTools";

const ICON: Record<Kind, LucideIcon> = { pdf: FileText, comic: BookOpen, epub: BookOpen, sheet: Sheet, text: FileCode2, markdown: FileText, word: FileText, slides: Presentation, image: Image, media: Clapperboard, archive: Archive, font: Type, web: Globe, other: File };
const TONE: Record<Kind, string> = { pdf: "#c084fc", comic: "#f0abfc", epub: "#a78bfa", sheet: "#86efac", text: "#93c5fd", markdown: "#93c5fd", word: "#7dd3fc", slides: "#fdba74", image: "#f9a8d4", media: "#fcd34d", archive: "#d4d4d8", font: "#ddd6fe", web: "#67e8f9", other: "#a1a1aa" };

export function FilesCard() {
  const docs = useFiles((s) => s.docs);
  const at = useFiles((s) => s.at);
  const says = useFiles((s) => s.says);
  const over = useUi((s) => s.over);
  const doc = docs.find((d) => d.key === at);
  useEffect(() => {
    if (!doc) lately();
  }, [doc]);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The open one is always in sight.
    const on = tabs.current?.querySelector<HTMLElement>(".is-on");
    if (!on || !tabs.current) return;
    const [a, b] = [on.getBoundingClientRect(), tabs.current.getBoundingClientRect()];
    if (a.left < b.left) tabs.current.scrollLeft -= b.left - a.left + 20;
    else if (a.right > b.right) tabs.current.scrollLeft += a.right - b.right + 20;
  }, [at, docs.length, doc?.room, doc?.dirty]);
  useEffect(() => {
    api.filesHere(true).catch(() => {});
    return () => {
      api.filesHere(false).catch(() => {});
      useUi.setState({ over: false });
    };
  }, []);
  useKeys((e, k) => {
    if (!e.ctrlKey && !e.metaKey) return false;
    if (k === "o") return pick(), true;
    if (k === "w" && doc) return shut(doc.key), true;
    if (k === "s" && doc) return doc.room?.save ? save(doc.key, e.shiftKey ? "as" : "over") : say("This kind of file can only be looked at here."), true;
    if (k === "tab" && docs.length) {
      const all = [0, ...docs.map((d) => d.key)];
      useFiles.setState({ at: all[(all.indexOf(at) + (e.shiftKey ? -1 : 1) + all.length) % all.length] });
      return true;
    }
    return false;
  });
  return (
    <div className="chat viewer">
      <header>
        <button className={`icon-btn${doc ? "" : " is-on"}`} title="What you opened lately" onClick={() => useFiles.setState({ at: 0 })}>
          <Library size={15} />
        </button>
        <div className="chat__tabs hscroll" ref={tabs} onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY || e.deltaX)}>
          {docs.map((d) => {
            const Icon = ICON[d.kind];
            return (
              <span key={d.key} className={`chat__tab${d.key === at ? " is-on" : ""}`} onAuxClick={(e) => e.button === 1 && shut(d.key)}>
                <button title={d.info.path} onClick={() => useFiles.setState({ at: d.key })}>
                  <Icon size={13} color={TONE[d.kind]} />
                  <b>{d.info.name}</b>
                  {d.dirty ? <i className="viewer__dot" title="Not saved yet" /> : null}
                </button>
                <button className="viewer__x" title="Close (Ctrl W)" onClick={() => shut(d.key)}>
                  <X size={11} />
                </button>
              </span>
            );
          })}
        </div>
        {says ? <span className="viewer__says">{says}</span> : null}
        <button className="chip" title="Open a file (Ctrl O)" onClick={pick}>
          <FolderOpen size={12} /> Open
        </button>
        {doc ? <DocTools doc={doc} /> : null}
        <CardTools />
      </header>
      {doc ? <Place key={doc.key} doc={doc} /> : <Shelf />}
      {over ? (
        <div className="vask vask--drop">
          <FolderOpen size={34} strokeWidth={1.4} />
          <b>Let go to open it here</b>
        </div>
      ) : null}
      <Asks />
    </div>
  );
}

function DocTools({ doc }: { doc: Doc }) {
  const [apps, setApps] = useState<OtherApp[] | null>(null);
  const { room, info } = doc;
  const sorry = (e: unknown) => say(String(e));
  return (
    <>
      {room?.save ? (
        <button className={`chip${doc.dirty ? " chip--go" : ""}`} title="Save (Ctrl S)" disabled={!doc.dirty} onClick={() => save(doc.key)}>
          <Save size={12} /> Save
        </button>
      ) : null}
      <Pop down title="More" label={<MoreHorizontal size={15} />}>
        {(close) => {
          const then = (f: () => unknown) => () => (close(), f());
          if (apps)
            return (
              <>
                {apps.length ? null : <p>No other app on this PC opens it.</p>}
                {apps.map((a) => (
                  <Row key={a.id} icon={<AppWindow size={14} />} onClick={then(() => (setApps(null), api.fileOpenWith(info.id, a.id).catch(sorry)))}>
                    {a.name}
                  </Row>
                ))}
              </>
            );
          return (
            <>
              {room?.save ? (
                <Row icon={<SaveAll size={14} />} hint="Ctrl ⇧ S" onClick={then(() => save(doc.key, "as"))}>
                  Save as…
                </Row>
              ) : null}
              {info.undo ? (
                <Row icon={<RotateCcw size={14} />} onClick={then(() => undoSave(doc.key))}>
                  Back to before I saved
                </Row>
              ) : null}
              {room?.exports?.map((x) => (
                <Row
                  key={x.label}
                  icon={<Save size={14} />}
                  onClick={then(async () => {
                    say("Working on it…", 90_000);
                    try {
                      const name = await x.run();
                      say(name ? `Saved: ${name}` : null);
                    } catch (e) {
                      say(String(e));
                    }
                  })}
                >
                  {x.label}
                </Row>
              ))}
              <Row icon={<Inbox size={14} />} hint="for your phone" onClick={then(() => api.fileTray(info.id).then(() => say("It's on your Tray")).catch(sorry))}>
                Put it on the Tray
              </Row>
              <Row icon={<FolderOpen size={14} />} onClick={then(() => api.fileReveal(info.id).catch(sorry))}>
                Show in its folder
              </Row>
              <Row icon={<ExternalLink size={14} />} onClick={() => api.fileApps(info.id).then(setApps).catch(sorry)}>
                Open in another app…
              </Row>
              <hr />
              <p>
                {KIND_NAME[doc.kind]} · {weigh(info.size)} · {new Date(info.modified).toLocaleDateString(undefined, { dateStyle: "medium" })}
              </p>
            </>
          );
        }}
      </Pop>
    </>
  );
}

const weigh = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / (1 << 30)).toFixed(2)} GB`);

/** Opens the file with the code for its kind, and shows it. */
function Place({ doc }: { doc: Doc }) {
  const [kind, setKind] = useState<RoomKind | null>(null);
  useEffect(() => {
    let gone = false;
    ROOMS[doc.kind]()
      .then(async (k) => {
        if (gone) return;
        setKind(k);
        if (docOf(doc.key)?.room) return;
        const room = await k.open(docOf(doc.key)!);
        if (gone || !docOf(doc.key)) return room.close?.();
        change(doc.key, { room, error: null });
      })
      .catch((e) => {
        if (!gone) change(doc.key, { error: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      gone = true;
    };
    // `room` null again: it was reloaded.
  }, [doc.key, doc.kind, !doc.room && !doc.error]);
  if (doc.error)
    return (
      <div className="pane">
        <b>“{doc.info.name}” can't be shown</b>
        <span>{doc.error}</span>
        <div>
          <button className="chip" onClick={() => reload(doc.key)}>
            Try again
          </button>
          <button className="chip" onClick={() => api.fileOpenWith(doc.info.id, null).catch((e) => say(String(e)))}>
            Open in another app
          </button>
        </div>
      </div>
    );
  if (!kind || !doc.room)
    return (
      <div className="pane">
        <div className="pane__load" />
        <span>{doc.info.name}</span>
      </div>
    );
  return <kind.View doc={doc} room={doc.room} />;
}

/** What you opened lately, like covers on a shelf. */
function Shelf() {
  const recent = useFiles((s) => s.recent);
  const [state, setState] = useState<DefaultState | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const look = () => api.filesDefault().then(setState).catch(() => {});
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);
  const shown = recent.filter((r) => `${r.name} ${r.folder}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="shelfroom">
      {recent.length ? (
        <>
          <div className="shelfroom__top">
            <b>Lately</b>
            {recent.length > 8 ? (
              <label className="linkbox">
                <input placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
            ) : null}
            <button className="linkbtn" title="Ash forgets this list and the old versions it kept. Your files stay." onClick={() => api.filesForget(null).then(lately)}>
              Forget them
            </button>
          </div>
          <div className="shelfroom__list">
            {shown.map((r) => (
              <Cover key={r.path} file={r} />
            ))}
          </div>
        </>
      ) : (
        <button className="shelfroom__empty" onClick={pick}>
          <FolderOpen size={30} strokeWidth={1.4} />
          <b>Open anything</b>
          <span>Comics and PDFs, Word, Excel and CSV, text and code, slides, pictures, films, music, archives… Choose a file, or drop one here.</span>
        </button>
      )}
      {state ? <Default state={state} set={setState} /> : null}
    </div>
  );
}

function Cover({ file }: { file: RecentFile }) {
  const kind = kindOf(file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "", file.name);
  const Icon = ICON[kind];
  return (
    <div className="cover">
      <button onClick={() => again(file.path)} title={file.path}>
        <span className="cover__face" style={{ "--c": TONE[kind] } as React.CSSProperties}>
          {file.cover ? <img src={file.cover} alt="" /> : <Icon size={30} strokeWidth={1.4} />}
          <em>{file.name.includes(".") ? file.name.split(".").pop() : "file"}</em>
          {file.read > 0.01 ? <i style={{ transform: `scaleX(${file.read})` }} /> : null}
        </span>
        <b>{file.name.replace(/\.[^.]*$/, "")}</b>
        <small>{file.folder}</small>
      </button>
      <button className="cover__x" title="Forget it (the file stays)" onClick={() => api.filesForget(file.path).then(lately)}>
        <X size={11} />
      </button>
    </div>
  );
}

function Default({ state, set }: { state: DefaultState; set: (s: DefaultState) => void }) {
  const n = state.mine.length;
  return (
    <div className="shelfroom__default">
      <Settings2 size={15} />
      <span>
        <b>{n ? `Ash opens ${n} kinds of files on this PC` : "Make Ash what this PC opens files with"}</b>
        <small>{n ? state.mine.map((m) => `.${m}`).join("  ") : "Windows lets only you choose this: its settings open at Ash, pick the kinds you want there."}</small>
      </span>
      {n ? (
        <label title="Off: files you open in an app outside Ash go to the app they used to go to">
          <input type="checkbox" className="switch" checked={state.everywhere} onChange={(e) => api.filesDefault(e.target.checked).then(set)} />
          Also from apps outside Ash
        </label>
      ) : null}
      <button className="chip" onClick={() => api.filesDefaultOpen().catch((e) => say(String(e)))}>
        {n ? "Change" : "Choose in Windows"}
      </button>
    </div>
  );
}

/** Questions on the card: a password, what to do with changes. */
function Asks() {
  const ask = useFiles((s) => s.ask);
  const pass = usePassword((s) => s.ask);
  const [p, setP] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setP(""), [pass]);
  if (pass)
    return (
      <div className="vask" ref={box}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            pass.answer(p);
          }}
        >
          <Lock size={20} />
          <b>{pass.again ? "That wasn't it" : `“${pass.name}” has a password`}</b>
          <input type="password" autoFocus value={p} onChange={(e) => setP(e.target.value)} />
          <div>
            <button type="button" className="chip" onClick={() => pass.answer(null)}>
              Leave it
            </button>
            <button className="chip chip--go">Open</button>
          </div>
        </form>
      </div>
    );
  const doc = ask && docOf(ask.key);
  if (!ask || !doc) return null;
  const off = () => useFiles.setState({ ask: null });
  return (
    <div className="vask">
      <form onSubmit={(e) => e.preventDefault()}>
        <b>{ask.what === "close" ? `Save the changes in “${doc.info.name}”?` : `Something else changed “${doc.info.name}” meanwhile`}</b>
        <div>
          <button type="button" className="chip" onClick={off}>
            {ask.what === "close" ? "Go on with it" : "Cancel"}
          </button>
          {ask.what === "close" ? (
            <button type="button" className="chip" onClick={() => shut(doc.key, true)}>
              Don't save
            </button>
          ) : (
            <button type="button" className="chip" onClick={() => save(doc.key, "as")}>
              Save as another file
            </button>
          )}
          <button type="button" autoFocus className="chip chip--go" onClick={() => (ask.what === "close" ? save(doc.key).then((ok) => ok && shut(doc.key, true)) : save(doc.key, "anyway"))}>
            {ask.what === "close" ? "Save" : "Save over it"}
          </button>
        </div>
      </form>
    </div>
  );
}
