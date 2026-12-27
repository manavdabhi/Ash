// The place of a web page on a card. The page itself is a window of its own
// (see services/pages.rs) that Ash lays over this pane, but only once it has
// drawn something: until then the pane says what's going on, and why if
// nothing comes.

import { ExternalLink, RotateCw } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { api } from "@/lib/backend";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { usePane } from "./usePane";

interface PagePaneProps {
  page: string;
  name: string;
  icon: ReactNode;
  color: string;
  hint: string;
  /** Page zoom in the small card and on the whole screen. */
  zoom?: [number, number];
  /** Give the page the keyboard. */
  focus?: boolean;
  outside?: boolean;
}

export function PagePane({ page, name, icon, color, hint, zoom = [0.8, 1], focus = true, outside = true }: PagePaneProps) {
  const full = useUi((s) => s.full);
  const scale = useData((s) => s.settings?.appearance.pillScale ?? 1);
  const state = useData((s) => s.pages[page]);
  const pane = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [long, setLong] = useState(false);
  const error = problem ?? state?.error ?? null;
  const ready = !!state?.ready;

  usePane(
    pane,
    (r) => {
      setProblem(null);
      api.pageShow(page, r, zoom[full ? 1 : 0] * scale, focus).catch((e) => setProblem(String(e)));
    },
    () => api.pageHide().catch(() => {}),
    `${page}:${scale}:${again}`,
  );

  useEffect(() => {
    setLong(false);
    if (ready || error) return;
    const t = window.setTimeout(() => setLong(true), 7000);
    return () => window.clearTimeout(t);
  }, [ready, error, page, again]);

  const retry = async () => {
    await api.pageReload(page).catch(() => {});
    setAgain((n) => n + 1);
  };

  return (
    <div className="pane pane--page no-slide" ref={pane} style={{ "--c": color } as CSSProperties}>
      {icon}
      {error ? (
        <>
          <b>{name} didn’t open</b>
          <span>{error}</span>
          <div>
            <button className="chip" onClick={retry}>
              <RotateCw size={11} /> Try again
            </button>
            {outside ? (
              <button className="chip" onClick={() => api.pageOutside(page)}>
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
