import { useEffect, useState } from "react";
import type { ClaudeState } from "@/bindings/ClaudeState";
import { api } from "@/lib/backend";
import { ConfirmButton, Row, Section, Stepper, Toggle } from "../controls";
import { APP_NAME } from "@/overlay/asks";
import { useSettings } from "../useSettings";

const HINT = {
  claude: "Chat, Cowork and Code in the Claude app.",
  chatgpt: "The ChatGPT app, with Codex.",
  gemini: "The Gemini app, or Gemini installed from Chrome or Edge.",
  antigravity: "If its editor asks about a screen reader, choose No.",
};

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
        title="Desktop apps"
        hint="When a connected app asks “Allow?”, the island opens with the question and presses the button you choose. For that Ash looks in that app's window for a yes/no question: the names of its buttons, and the text of the question. It looks at no other app, keeps nothing and sends nothing."
      >
        {(["claude", "chatgpt", "gemini", "antigravity"] as const).map((a) => (
          <Row key={a} label={APP_NAME[a]} hint={HINT[a]}>
            <Toggle value={s.apps[a]} onChange={(v) => update((x) => void (x.apps[a] = v))} />
          </Row>
        ))}
      </Section>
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
