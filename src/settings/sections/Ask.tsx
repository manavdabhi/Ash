import { useCallback, useEffect, useState } from "react";
import type { AskPull } from "@/bindings/AskPull";
import type { AskStatus } from "@/bindings/AskStatus";
import { api, EV, on } from "@/lib/backend";
import { Row, Section, Select } from "../controls";
import { useSettings } from "../useSettings";

const full = (m: string) => (m.includes(":") ? m : `${m}:latest`);

export function Ask() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const toast = useSettings((st) => st.showToast);
  const [status, setStatus] = useState<AskStatus | null>(null);
  const [pull, setPull] = useState<AskPull | null>(null);
  const [name, setName] = useState(s.ask.model);
  const local = s.ask.engine === "local";
  const look = useCallback(() => {
    api.askStatus().then(setStatus).catch(() => {});
  }, []);
  useEffect(() => {
    look();
    return on<AskPull>(EV.model, (p) => {
      setPull(p.done ? null : p);
      if (!p.done) return;
      if (p.error) toast(p.error);
      look();
    });
  }, [look, toast]);
  // Someone may have installed or started Ollama meanwhile.
  useEffect(() => {
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [look]);

  const has = !!status?.models.includes(full(s.ask.model));
  const save = (m: string) => {
    const model = m.trim();
    if (!model) return setName(s.ask.model);
    setName(model);
    if (model !== s.ask.model) update((x) => void (x.ask.model = model));
  };
  const state = !status
    ? "Looking…"
    : !status.installed
      ? "Ollama isn't installed"
      : !status.running
        ? "Ollama is asleep"
        : has
          ? "Ready"
          : `${s.ask.model} isn't downloaded`;

  return (
    <>
      <Section title="Who answers" hint="With the local model, what you ask never leaves this PC and works without internet.">
        <Row label="Answer with">
          <Select
            value={s.ask.engine}
            options={[
              { value: "local", label: "A model on this PC (Ollama)" },
              { value: "claude", label: "Claude Code (your plan)" },
            ]}
            onChange={(v) => update((x) => void (x.ask.engine = v))}
          />
        </Row>
      </Section>
      {local ? (
        <Section title="Local model">
          <Row label={state} hint={status && status.installed && !status.running ? "Ash starts it by itself when you ask something." : status && !status.installed ? "Free, from ollama.com. Install it, then come back here." : undefined}>
            {status && !status.installed ? (
              <button className="s-btn" onClick={() => api.getOllama().catch(() => {})}>
                Get Ollama
              </button>
            ) : pull ? (
              <span className="s-hint">Downloading {pull.percent === null ? "…" : `${pull.percent}%`}</span>
            ) : status?.running && !has ? (
              <button className="s-btn" onClick={() => api.askPull().catch((e) => toast(String(e)))}>
                Download it
              </button>
            ) : null}
          </Row>
          <Row label="Model" hint="As in “ollama run …”. Small ones like llama3.2:3b are quick; bigger ones are smarter but need more memory.">
            <input
              className="s-input"
              list="ollama-models"
              value={name}
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => save(name)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <datalist id="ollama-models">
              {status?.models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Row>
        </Section>
      ) : (
        <Section title="Claude Code" hint="Runs your installed Claude Code with your own login, so it counts towards your Claude plan. Only what you ask is sent, and it can't touch your files.">
          <Row label="Model">
            <Select
              value={s.claude.askModel}
              options={[
                { value: "haiku", label: "Haiku · quickest" },
                { value: "sonnet", label: "Sonnet · balanced" },
                { value: "opus", label: "Opus · deepest" },
              ]}
              onChange={(v) => update((x) => void (x.claude.askModel = v))}
            />
          </Row>
        </Section>
      )}
    </>
  );
}
