import { useEffect, useState } from "react";
import type { ClaudeState } from "@/bindings/ClaudeState";
import { api } from "@/lib/backend";
import { ConfirmButton, Row, Section, Select, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function Claude() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const toast = useSettings((st) => st.showToast);
  const [state, setState] = useState<ClaudeState | null>(null);
  const c = s.claude;
  useEffect(() => {
    api.snapshot().then((x) => setState(x.claude)).catch(() => {});
  }, []);
  const change = (p: Promise<ClaudeState>, done: string) =>
    p
      .then((x) => {
        setState(x);
        toast(done);
      })
      .catch((e) => toast(String(e)));
  return (
    <>
      <Section
        title="Claude Code"
        hint="Shows what Claude Code reads, edits and runs, live on the island. Claude Code sends this to Ash on this PC only; Ash keeps it in memory and never stores it."
      >
        <Row
          label={state?.connected ? "Connected" : "Not connected"}
          hint={state?.connected ? "Works in every project. Sessions that were already open join after a restart." : "Adds Ash's entries to Claude Code's settings.json (a backup is kept beside it)."}
        >
          {state?.connected ? (
            <ConfirmButton label="Disconnect" onConfirm={() => change(api.claudeDisconnect(), "Disconnected")} />
          ) : (
            <button className="s-btn" onClick={() => change(api.claudeConnect(), "Claude Code connected")}>
              Connect
            </button>
          )}
        </Row>
        <Row label="Ask me on the island" hint="Allow or Deny Claude's permission prompts here. The terminal still asks too; whichever you answer first counts.">
          <Toggle value={c.permissions} onChange={(v) => update((x) => void (x.claude.permissions = v))} />
        </Row>
        <Row label="Tell me when it's done" hint="A card with Claude's closing words, and a cheer.">
          <Toggle value={c.doneBanner} onChange={(v) => update((x) => void (x.claude.doneBanner = v))} />
        </Row>
      </Section>
      <Section title="Ask" hint="The Ask card runs your installed Claude Code with your own login, so it counts towards your Claude plan. Only what you ask is sent, and it can't touch your files.">
        <Row label="Model">
          <Select
            value={c.askModel}
            options={[
              { value: "haiku", label: "Haiku · quickest" },
              { value: "sonnet", label: "Sonnet · balanced" },
              { value: "opus", label: "Opus · deepest" },
            ]}
            onChange={(v) => update((x) => void (x.claude.askModel = v))}
          />
        </Row>
      </Section>
      <Section title="Connection">
        <Row label="Listen for Claude Code" hint="Changes here apply the next time Ash starts.">
          <Toggle value={c.enabled} onChange={(v) => update((x) => void (x.claude.enabled = v))} />
        </Row>
        <Row label="Port" hint="Only needed if another program uses this one.">
          <Stepper value={c.port} min={1024} max={65535} onChange={(v) => update((x) => void (x.claude.port = v))} />
        </Row>
      </Section>
    </>
  );
}
