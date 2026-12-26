// The place of a web page on a card. The page itself is a window of its own
// (see chats.rs) that Ash lays over this pane, but only once it has drawn
// something: until then the pane says what's going on, and why if nothing comes.

import { ExternalLink, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/backend";
import { CHATS } from "@/lib/chats";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { AppBadge } from "./AppBadge";
import { usePane } from "./usePane";

interface PagePaneProps {
  site: string;
  hint: string;
  /** Page zoom in the small card and on the whole screen. */
  zoom?: [number, number];
  /** Give the page the keyboard. */
  focus?: boolean;
  outside?: boolean;
}

export function PagePane({ site, hint, zoom = [0.8, 1], focus = true, outside = true }: PagePaneProps) {
  const full = useUi((s) => s.full);
  const scale = useData((s) => s.settings?.appearance.pillScale ?? 1);
  const state = useData((s) => s.chats[site]);
  const pane = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [long, setLong] = useState(false);
  const { name, accent } = CHATS[site] ?? CHATS.discord;
  const error = problem ?? state?.error ?? null;
  const ready = !!state?.ready;

  usePane(
    pane,
    (r) => {
      setProblem(null);
      api.chatShow(site, r, zoom[full ? 1 : 0] * scale, focus).catch((e) => setProblem(String(e)));
    },
    () => api.chatHide().catch(() => {}),
    `${site}:${scale}:${again}`,
  );

  useEffect(() => {
    setLong(false);
    if (ready || error) return;
    const t = window.setTimeout(() => setLong(true), 7000);
    return () => window.clearTimeout(t);
  }, [ready, error, site, again]);

  const retry = async () => {
    await api.chatReload(site).catch(() => {});
    setAgain((n) => n + 1);
  };

  return (
    <div className="pane no-slide" ref={pane}>
      <AppBadge name={name} accent={accent} size={44} />
      {error ? (
        <>
          <b>{name} didn’t open</b>
          <span>{error}</span>
          <div>
            <button className="chip" onClick={retry}>
              <RotateCw size={11} /> Try again
            </button>
            {outside ? (
              <button className="chip" onClick={() => api.chatOutside(site)}>
                <ExternalLink size={11} /> Open in browser
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <b>Opening {name}…</b>
          <i className="pane__load" />
          <span>{long ? "Still loading. The first time takes longest: the whole page has to come over your connection." : hint}</span>
        </>
      )}
    </div>
  );
}
