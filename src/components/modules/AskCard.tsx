// Ask: type a question and the model on this PC answers here (through Ollama),
// or your Claude Code if you chose that in Settings. Sums are worked out on the spot, without asking anyone. The four
// buttons work on what you typed, or on the last text you copied.

import { ArrowUp, Check, Copy, Download, FileText, Languages, ListCollapse, RotateCcw, SpellCheck, Square } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AskChunk } from "@/bindings/AskChunk";
import type { AskNeed } from "@/bindings/AskNeed";
import type { AskPull } from "@/bindings/AskPull";
import { translatePrompt } from "@/lib/ask";
import { api, EV, on } from "@/lib/backend";
import { calculate, formatNumber } from "@/lib/calc";
import { touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";

interface Turn {
  q: string;
  /** What was really sent (a button adds its instruction). */
  prompt: string;
  a: string;
  busy: boolean;
  error: string | null;
  need: AskNeed | null;
}

const TASKS = [
  { id: "explain", label: "Explain", icon: FileText, ask: "Explain this simply:" },
  { id: "spell", label: "Check spelling", icon: SpellCheck, ask: "Fix the spelling and grammar. Reply with only the corrected text:" },
  { id: "translate", label: "Translate", icon: Languages, ask: translatePrompt },
  { id: "sum", label: "Summarize", icon: ListCollapse, ask: "Summarize this in a few short lines:" },
];

let seq = 1;
/** Kept while Ash runs, so closing the card doesn't lose the answer. */
let kept: Turn[] = [];
let live = 0;
/** Download of the model, while it runs. */
let pull: AskPull | null = null;
let warmedAt = 0;
const watchers = new Set<() => void>();
const update = (fn: (t: Turn) => Turn) => {
  if (kept.length) kept = [...kept.slice(0, -1), fn(kept[kept.length - 1])];
  watchers.forEach((w) => w());
};
let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  on<AskChunk>(EV.ask, (c) => {
    if (c.id === live) update((t) => ({ ...t, a: t.a + c.text, busy: !c.done, error: c.error ?? t.error, need: c.need ?? t.need }));
  });
  on<AskPull>(EV.model, (p) => {
    pull = p.done ? null : p;
    const last = kept[kept.length - 1];
    if (last?.need !== "model") return watchers.forEach((w) => w());
    if (p.error) update((t) => ({ ...t, error: p.error }));
    else if (p.done) {
      // Now answer what was asked.
      kept = kept.slice(0, -1);
      send(last.q, last.prompt);
    } else watchers.forEach((w) => w());
  });
}

function send(shown: string, prompt: string) {
  live = ++seq;
  // The last few exchanges go along, so "and in French?" works.
  const before = kept
    .filter((t) => t.a && !t.error)
    .slice(-3)
    .map((t) => ({ q: t.prompt, a: t.a }));
  kept = [...kept, { q: shown, prompt, a: "", busy: true, error: null, need: null }].slice(-12);
  watchers.forEach((w) => w());
  api.ask(live, prompt, before).catch((e) => update((t) => ({ ...t, busy: false, error: String(e) })));
}

/** Load the model as you start typing, so the answer comes sooner. */
function warm() {
  if (Date.now() - warmedAt < 5 * 60_000) return;
  warmedAt = Date.now();
  api.askWarm().catch(() => {});
}

/** What went wrong, and a button that fixes it. */
function Trouble({ turn }: { turn: Turn }) {
  const again = () => {
    kept = kept.slice(0, -1);
    send(turn.q, turn.prompt);
  };
  if (turn.need === "model" && pull) {
    return (
      <div className="ask__pull">
        <p>
          Downloading {pull.model}
          <b>{pull.percent === null ? "…" : ` ${pull.percent}%`}</b>
        </p>
        <span className="ask__track">
          <i style={{ transform: `scaleX(${(pull.percent ?? 0) / 100})` }} />
        </span>
        <small>One time only. You can close this card.</small>
      </div>
    );
  }
  return (
    <>
      <p className="is-err">{turn.error}</p>
      <div className="ask__after">
        {turn.need === "model" ? (
          <button className="linkbtn" onClick={() => api.askPull().catch(() => {})}>
            <Download size={11} /> Download it
          </button>
        ) : null}
        {turn.need === "ollama" ? (
          <button className="linkbtn" onClick={() => api.getOllama().catch(() => {})}>
            <Download size={11} /> Get Ollama
          </button>
        ) : null}
        <button className="linkbtn" onClick={again}>
          <RotateCcw size={11} /> Try again
        </button>
      </div>
    </>
  );
}

export function AskCard() {
  const model = useData((s) => (s.settings?.ask.engine === "claude" ? "Claude" : (s.settings?.ask.model ?? "")));
  const [text, setText] = useState("");
  const [, render] = useState(0);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const draft = useUi((s) => s.askDraft);
  const turn = kept[kept.length - 1] ?? null;
  const sum = calculate(text);

  useEffect(() => {
    wire();
    const w = () => render((n) => n + 1);
    watchers.add(w);
    const f = window.setTimeout(() => input.current?.focus(), 120);
    return () => {
      watchers.delete(w);
      window.clearTimeout(f);
    };
  }, []);
  useEffect(() => {
    // Read and clear in one go, so it can't be added twice.
    const typed = useUi.getState().askDraft;
    if (typed === null) return;
    useUi.setState({ askDraft: null });
    setText((t) => t + typed);
    input.current?.focus();
  }, [draft]);

  // The card grows with the answer.
  useLayoutEffect(() => {
    const body = answer.current ? Math.min(150, answer.current.scrollHeight + 14) : 0;
    const h = 218 + (turn ? Math.max(0, body - 10) : 0);
    if (useUi.getState().cardHeights.ask !== h) useUi.setState((s) => ({ cardHeights: { ...s.cardHeights, ask: h } }));
    if (answer.current && turn?.busy) answer.current.scrollTop = answer.current.scrollHeight;
  });

  const copy = (t: string) =>
    api.copyText(t).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  const submit = () => {
    const q = text.trim();
    if (!q || turn?.busy) return;
    if (sum !== null) {
      copy(String(Number(sum.toPrecision(12))));
      return;
    }
    send(q, q);
    setText("");
  };
  const task = async (t: (typeof TASKS)[number]) => {
    if (turn?.busy) return;
    const own = text.trim();
    const body = own || (await api.lastCopied().catch(() => null))?.trim();
    if (!body) {
      setNote("Type something, or copy some text first");
      window.setTimeout(() => setNote(null), 2200);
      return;
    }
    const short = body.replace(/\s+/g, " ").slice(0, 60);
    send(`${t.label}: ${short}${body.length > 60 ? "…" : ""}`, `${typeof t.ask === "string" ? t.ask : t.ask(body)}\n\n${body.slice(0, 16_000)}`);
    setText("");
  };

  return (
    <div className="ask">
      <div className="ask__face" />
      <div className={`ask__bar${turn?.busy ? " is-busy" : ""}`}>
        <input
          ref={input}
          value={text}
          placeholder={note ?? (kept.length ? "Ask a follow-up…" : "Ask anything, or type a sum")}
          maxLength={4000}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value) warm();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") {
              if (text) {
                e.stopPropagation();
                setText("");
              } else input.current?.blur();
            }
          }}
        />
        <AnimatePresence>
          {sum !== null ? (
            <motion.button key="sum" className="ask__sum" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} transition={touch} onClick={submit} title="Copy the result">
              = <b>{formatNumber(sum)}</b> {copied ? <Check size={13} /> : <Copy size={12} />}
            </motion.button>
          ) : null}
        </AnimatePresence>
        <motion.button
          className="round"
          style={{ width: 28, height: 28 }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.85 }}
          transition={touch}
          onClick={() => {
            if (turn?.busy) {
              live = 0;
              api.askStop().catch(() => {});
              update((t) => ({ ...t, busy: false }));
            } else submit();
          }}
          title={turn?.busy ? "Stop" : "Ask"}
        >
          {turn?.busy ? <Square size={11} fill="currentColor" /> : <ArrowUp size={15} strokeWidth={2.6} />}
        </motion.button>
      </div>
      {turn ? (
        <div className="ask__answer" ref={answer}>
          <small>{turn.q}</small>
          {turn.error ? <Trouble turn={turn} /> : turn.a ? <p>{turn.a}</p> : turn.busy ? <p className="dots"><i /><i /><i /></p> : <p className="muted">Stopped.</p>}
          {!turn.busy && turn.a ? (
            <div className="ask__after">
              <button className="linkbtn" onClick={() => copy(turn.a)}>
                {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "Copied" : "Copy"}
              </button>
              <button
                className="linkbtn"
                onClick={() => {
                  kept = [];
                  watchers.forEach((w) => w());
                }}
              >
                <RotateCcw size={11} /> New
              </button>
              <span className="ask__model">{model}</span>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="ask__tasks">
        {TASKS.map((t) => (
          <motion.button key={t.id} className="pillbtn" whileHover={{ y: -2 }} whileTap={{ scale: 0.94 }} transition={touch} onClick={() => task(t)} title={text.trim() ? "Uses what you typed" : "Uses the last text you copied"}>
            <t.icon size={12} /> {t.label}
          </motion.button>
        ))}
      </div>
    </div>
  );
}
