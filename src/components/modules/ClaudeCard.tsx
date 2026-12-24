// Your AI apps: connect the desktop apps and answer them here. With Claude
// Code connected, its work too: what it's reading, the edit as it happens, the
// command and its output.

import { Check, CircleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { AiApp } from "@/bindings/AiApp";
import type { ClaudeSession } from "@/bindings/ClaudeSession";
import type { DiffLine } from "@/bindings/DiffLine";
import { api } from "@/lib/backend";
import { touch } from "@/lib/springs";
import { APP_NAME, fromApp, fromSession, type Ask } from "@/overlay/asks";
import { patchSettings } from "@/overlay/controller";
import { useData } from "@/store/data";
import { AppIcon } from "../ui/AppIcon";
import { ClaudeMark, Elapsed } from "../ui/ClaudeMark";
import { PermitButtons } from "../ui/PermitButtons";

const EXT: Record<string, string> = { ts: "#3178c6", tsx: "#3178c6", js: "#ca8a04", jsx: "#ca8a04", rs: "#c2703d", py: "#3b82a6", css: "#7c3aed", html: "#c2410c", json: "#64748b", md: "#64748b", java: "#b45309", c: "#2563eb", cpp: "#2563eb", cs: "#15803d", go: "#0891b2" };

const APPS: AiApp[] = ["claude", "chatgpt", "gemini", "antigravity"];

/** The desktop apps and Claude Code: connect, and see who's there. */
function Apps() {
  const on = useData((s) => s.settings?.apps);
  const open = useData((s) => s.apps.open);
  const code = useData((s) => s.claude.connected);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connectCode = () => {
    setBusy(true);
    setError(null);
    api
      .claudeConnect()
      .then((claude) => useData.setState({ claude }))
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="aiapps">
      <div className="aiapps__grid">
        {APPS.map((a) => (
          <div key={a} className={`aiapp${on?.[a] ? " is-on" : ""}`}>
            <AppIcon app={a} />
            <span>
              <b>{APP_NAME[a]}</b>
              <small>{!on?.[a] ? "Desktop app" : open.includes(a) ? "Connected · open" : "Connected"}</small>
            </span>
            <motion.button className={`bbtn${on?.[a] ? "" : " bbtn--white"}`} whileTap={{ scale: 0.93 }} aria-pressed={!!on?.[a]} onClick={() => patchSettings((s) => void (s.apps[a] = !s.apps[a]))}>
              {on?.[a] ? "Disconnect" : "Connect"}
            </motion.button>
          </div>
        ))}
      </div>
      <p className="muted small">When a connected app asks “Allow?”, it pops up here and your answer presses its button. For that, Ash looks in that app’s window for the question and its buttons. Nothing is kept or sent.</p>
      <p className="aiapps__code muted small">
        {code ? (
          "Claude Code is connected too: its work shows up here live."
        ) : (
          <>
            Use Claude Code as well?{" "}
            <button className="linkbtn" disabled={busy} onClick={connectCode} title="Adds Ash's entries to Claude Code's settings file (a backup is kept)">
              {busy ? "Connecting…" : "Connect it too"}
            </button>
          </>
        )}
        {error ? <span className="cconnect__err">{error}</span> : null}
      </p>
    </div>
  );
}

function Step({ label, done, on }: { label: string; done: boolean; on: boolean }) {
  return (
    <div className={`cstep${done ? " is-done" : ""}${on ? " is-on" : ""}`}>
      <span>
        <AnimatePresence initial={false}>
          {done ? (
            <motion.i key="d" initial={{ scale: 0, rotate: -60 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }} transition={{ type: "spring", stiffness: 600, damping: 18 }}>
              <Check size={9} strokeWidth={4} />
            </motion.i>
          ) : null}
        </AnimatePresence>
      </span>
      {label}
    </div>
  );
}

function Diff({ lines, k }: { lines: DiffLine[]; k: string }) {
  let fresh = 0;
  return (
    <div className="diff">
      {lines.map((l, i) => {
        const delay = l.kind === "+" ? 0.05 + 0.07 * fresh++ : 0;
        return (
          <div key={`${k}-${i}-${l.text}`} className={`diff__l diff__l--${l.kind === "+" ? "add" : l.kind === "-" ? "del" : "ctx"}`}>
            <em>{l.no}</em>
            <i>{l.kind}</i>
            <motion.code initial={l.kind === "+" ? { clipPath: "inset(0 100% 0 0)" } : false} animate={{ clipPath: "inset(0 0% 0 0)" }} transition={{ duration: 0.28, delay, ease: "easeOut" }}>
              {l.text || " "}
            </motion.code>
          </div>
        );
      })}
    </div>
  );
}

function Work({ s }: { s: ClaudeSession }) {
  const ext = s.edit?.file.split(".").pop()?.toLowerCase() ?? "";
  const over = s.phase === "done" || s.phase === "failed";
  return (
    <div className="cwork">
      {s.edit ? (
        <>
          <header>
            <span className="cwork__file">
              <i style={{ background: EXT[ext] ?? "#6d28d9" }}>{ext.slice(0, 4).toUpperCase() || "FILE"}</i>
              {s.edit.file}
              {s.step === "edit" && !over ? <u /> : null}
            </span>
            <small title={s.edit.path}>{s.edit.path}</small>
          </header>
          <Diff lines={s.edit.lines.slice(0, s.permission ? 3 : s.run || s.message ? 6 : 11)} k={s.edit.path} />
        </>
      ) : !s.run && !s.message && !s.permission ? (
        <div className="cwork__idle">
          <ClaudeMark size={22} spin={!over} />
          <b>{s.action}…</b>
          {s.prompt ? <span>“{s.prompt}”</span> : null}
        </div>
      ) : null}
      {s.permission ? (
        <motion.div className="cwork__ask" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={touch}>
          <b>{s.permission.title}</b>
          <code className="permit__what">{s.permission.detail}</code>
          <PermitButtons key={s.permission.id} ask={fromSession(s)!} />
        </motion.div>
      ) : (
        <>
          {s.run ? (
            <div className="cwork__run">
              <div>
                <i>$</i> {s.run.command}
              </div>
              {s.run.ok === null ? (
                <div className="muted cwork__spin">
                  <span className="spin" /> Running…
                </div>
              ) : (
                s.run.output.slice(s.message ? -2 : -4).map((l, i) => (
                  <div key={i} className={/fail|error/i.test(l) ? "is-bad" : /pass|ok\b|success/i.test(l) ? "is-good" : "muted"}>
                    {l}
                  </div>
                ))
              )}
            </div>
          ) : null}
          {s.message ? (
            <motion.div className={`cwork__msg${s.edit || s.run ? "" : " is-full"}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              {s.phase === "failed" ? <CircleAlert size={14} /> : <ClaudeMark size={13} />}
              <span>{s.message}</span>
            </motion.div>
          ) : null}
        </>
      )}
    </div>
  );
}

function Question({ ask }: { ask: Ask }) {
  return (
    <motion.div className="cwork__ask is-app" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={touch}>
      <b>{ask.title}</b>
      {ask.detail ? <code className="permit__what">{ask.detail}</code> : null}
      <PermitButtons key={ask.key} ask={ask} />
    </motion.div>
  );
}

export function ClaudeCard() {
  const sessions = useData((d) => d.claude.sessions);
  const question = useData((d) => d.apps.questions[0]);
  const connected = useData((d) => (d.settings ? APPS.filter((a) => d.settings!.apps[a]).length : 0) + (d.claude.connected ? 1 : 0));
  const [picked, setPicked] = useState<string | null>(null);
  const [apps, setApps] = useState(false);
  const s = sessions.find((x) => x.permission) ?? sessions.find((x) => x.id === picked) ?? sessions[0];
  // What needs an answer comes first.
  const ask = !s?.permission && question ? fromApp(question) : null;
  const work = s && !ask && (!apps || s.permission) ? s : null;

  return (
    <div className="claude">
      <aside>
        <div className="claude__face" />
        {work ? (
          <>
            <b className="claude__name" title={work.project}>
              {work.project}
            </b>
            <small>
              Claude Code · <Elapsed session={work} />
            </small>
            <div className="csteps">
              <Step label="Read" done={work.didRead} on={work.step === "read" && work.phase === "working"} />
              <Step label="Edit" done={work.didEdit} on={work.step === "edit" && work.phase === "working"} />
              <Step label="Run" done={work.didRun} on={work.step === "run" && work.phase === "working"} />
              <Step label={work.phase === "failed" ? "Stopped" : "Done"} done={work.phase === "done"} on={false} />
            </div>
          </>
        ) : ask ? (
          <>
            <b className="claude__name">{ask.from}</b>
            <small>Needs you</small>
          </>
        ) : (
          <>
            <b className="claude__name">AI apps</b>
            <small>{connected ? `${connected} connected` : "Not connected"}</small>
          </>
        )}
        {s && !ask && !s.permission ? (
          <button className="linkbtn claude__more" onClick={() => setApps(!apps)}>
            {apps ? "Back to work" : "AI apps"}
          </button>
        ) : null}
      </aside>
      <section>
        {work && sessions.length > 1 ? (
          <div className="csess hscroll">
            {sessions.map((x) => (
              <button key={x.id} className={x === work ? "is-on" : ""} onClick={() => setPicked(x.id)}>
                <i data-phase={x.phase} />
                {x.project}
                {x === work && x.phase !== "working" ? (
                  <X
                    size={11}
                    onClick={(e) => {
                      e.stopPropagation();
                      api.claudeForget(x.id);
                    }}
                  />
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
        {ask ? <Question ask={ask} /> : work ? <Work key={work.id} s={work} /> : <Apps />}
      </section>
    </div>
  );
}
