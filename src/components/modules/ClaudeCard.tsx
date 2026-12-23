// Claude Code, live: what it's reading, the edit as it happens, the command
// and its output, and Allow / Deny when it needs you.

import { Check, ChevronRight, CircleAlert, Plug, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { ClaudeSession } from "@/bindings/ClaudeSession";
import type { DiffLine } from "@/bindings/DiffLine";
import { api } from "@/lib/backend";
import { touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { ClaudeMark, Elapsed } from "../ui/ClaudeMark";
import { PermitButtons } from "../ui/PermitButtons";

const EXT: Record<string, string> = { ts: "#3178c6", tsx: "#3178c6", js: "#ca8a04", jsx: "#ca8a04", rs: "#c2703d", py: "#3b82a6", css: "#7c3aed", html: "#c2410c", json: "#64748b", md: "#64748b", java: "#b45309", c: "#2563eb", cpp: "#2563eb", cs: "#15803d", go: "#0891b2" };

function Connect() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="cconnect">
      <h4>Bring Claude Code to the island</h4>
      <p>See what it reads, edits and runs as it happens, and answer “Allow?” from here instead of switching windows.</p>
      <p className="muted small">This adds Ash’s entries to Claude Code’s own settings file (a backup is kept) and works in every project. Disconnect any time in Settings → Claude.</p>
      <div className="cconnect__row">
        <motion.button
          className="bbtn bbtn--big bbtn--white"
          whileTap={{ scale: 0.95 }}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            api
              .claudeConnect()
              .then((claude) => useData.setState({ claude }))
              .catch((e) => setError(String(e)))
              .finally(() => setBusy(false));
          }}
        >
          <Plug size={13} /> {busy ? "Connecting…" : "Connect Claude Code"}
        </motion.button>
        {error ? <span className="cconnect__err">{error}</span> : null}
      </div>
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
          <PermitButtons key={s.permission.id} p={s.permission} />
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

export function ClaudeCard() {
  const { connected, sessions } = useData((d) => d.claude);
  const [picked, setPicked] = useState<string | null>(null);
  const s = sessions.find((x) => x.permission) ?? sessions.find((x) => x.id === picked) ?? sessions[0];

  return (
    <div className="claude">
      <aside>
        <div className="claude__face" />
        {s ? (
          <>
            <b className="claude__name" title={s.project}>
              {s.project}
            </b>
            <small>
              Claude Code · <Elapsed session={s} />
            </small>
            <div className="csteps">
              <Step label="Read" done={s.didRead} on={s.step === "read" && s.phase === "working"} />
              <Step label="Edit" done={s.didEdit} on={s.step === "edit" && s.phase === "working"} />
              <Step label="Run" done={s.didRun} on={s.step === "run" && s.phase === "working"} />
              <Step label={s.phase === "failed" ? "Stopped" : "Done"} done={s.phase === "done"} on={false} />
            </div>
          </>
        ) : (
          <>
            <b className="claude__name">Claude Code</b>
            <small>{connected ? "Connected" : "Not connected"}</small>
          </>
        )}
      </aside>
      <section>
        {sessions.length > 1 ? (
          <div className="csess hscroll">
            {sessions.map((x) => (
              <button key={x.id} className={x === s ? "is-on" : ""} onClick={() => setPicked(x.id)}>
                <i data-phase={x.phase} />
                {x.project}
                {x === s && x.phase !== "working" ? (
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
        {s ? (
          <Work key={s.id} s={s} />
        ) : connected ? (
          <div className="cconnect">
            <h4>Connected</h4>
            <p>
              Start <code>claude</code> in any terminal and its work shows up here. Sessions that were already open join after a restart.
            </p>
            <p className="muted small">
              Want a quick answer instead? The Ask card talks to Claude directly <ChevronRight size={11} />
            </p>
          </div>
        ) : (
          <Connect />
        )}
      </section>
    </div>
  );
}
