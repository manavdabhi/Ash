// Everything that waits for your yes or no, in one shape: Claude Code's
// permission prompts and the questions of the AI desktop apps you connected.

import type { AiApp } from "@/bindings/AiApp";
import type { AppQuestion } from "@/bindings/AppQuestion";
import type { ClaudeSession } from "@/bindings/ClaudeSession";
import type { PermissionChoice } from "@/bindings/PermissionChoice";
import { api } from "@/lib/backend";
import { useData } from "@/store/data";

export interface Ask {
  key: string;
  title: string;
  detail: string;
  /** The project or app it comes from. */
  from: string;
  app: AiApp | null;
  /** The app's own words where it has some. */
  yes: string;
  no: string;
  always: { label: string; hint: string } | null;
  /** Answer it there instead. */
  elsewhere: { label: string; hint: string };
  answer: (c: PermissionChoice) => Promise<unknown>;
}

export const APP_NAME: Record<AiApp, string> = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini", antigravity: "Antigravity" };

/** Needs more than one line to be read before answering. */
export const isLong = (a: Ask) => a.app !== null && a.detail.length > 56;

/** Prompts put aside: they're still open in the terminal or the app. */
const later = new Set<string>();

export function fromSession(s: ClaudeSession): Ask | null {
  const p = s.permission;
  return (
    p && {
      key: `code:${p.id}`,
      title: p.title,
      detail: p.detail,
      from: s.project,
      app: null,
      yes: "Allow",
      no: "Deny",
      always: p.always ? { label: "Always allow", hint: `Don't ask again for: ${p.always}` } : null,
      elsewhere: { label: "Answer there", hint: "Answer in Claude Code itself" },
      answer: (c) => api.claudeDecide(p.id, c),
    }
  );
}

export function fromApp(q: AppQuestion): Ask {
  const name = APP_NAME[q.app];
  return {
    key: `app:${q.id}`,
    title: q.title,
    detail: q.detail,
    from: name,
    app: q.app,
    yes: q.yes,
    no: q.no,
    always: q.always ? { label: q.always, hint: `Presses “${q.always}” in ${name}` } : null,
    elsewhere: { label: `Open ${name}`, hint: "Answer in the app itself" },
    answer: (c) => api.appDecide(q.id, c),
  };
}

export function allAsks(): Ask[] {
  const { claude, apps } = useData.getState();
  return [...claude.sessions.map(fromSession), ...apps.questions.map(fromApp)].filter((a) => a !== null);
}

/** The next one to show. */
export function pendingAsk(): Ask | null {
  return allAsks().find((a) => !later.has(a.key)) ?? null;
}

export function putAside(ask: Ask) {
  later.add(ask.key);
  if (ask.app) api.appOpen(Number(ask.key.slice(4))).catch(() => {});
}
