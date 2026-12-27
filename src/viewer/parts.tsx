// Pieces that every room of the Viewer uses.

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { showModule } from "@/overlay/controller";
import { useUi } from "@/store/ui";

/** The tools float over what you read, and fade while you do. */
export function Dock({ children, busy = false }: { children: ReactNode; busy?: boolean }) {
  const [rest, setRest] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const room = ref.current!.parentElement!;
    let t = 0;
    const wake = () => {
      setRest(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => setRest(true), 2600);
    };
    wake();
    room.addEventListener("pointermove", wake);
    return () => {
      room.removeEventListener("pointermove", wake);
      window.clearTimeout(t);
    };
  }, []);
  return (
    <div className={`vdock no-slide${rest && !busy ? " is-rest" : ""}`} ref={ref}>
      {children}
    </div>
  );
}

export const Sep = () => <i className="vdock__sep" />;

export function Tool({ on, title, onClick, children, disabled, wide }: { on?: boolean; title: string; onClick: () => void; children: ReactNode; disabled?: boolean; wide?: boolean }) {
  return (
    <button className={`vtool${on ? " is-on" : ""}${wide ? " vtool--wide" : ""}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

/** A button with a small menu above it. */
export function Pop({ label, title, children, on, down }: { label: ReactNode; title: string; children: (close: () => void) => ReactNode; on?: boolean; down?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return (
    <span className="vpop" ref={ref}>
      <button className={`vtool vtool--wide${on || open ? " is-on" : ""}`} title={title} aria-label={title} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label} <ChevronDown size={11} />
      </button>
      {open ? <div className={`vpop__box${down ? " vpop__box--down" : ""}`}>{children(() => setOpen(false))}</div> : null}
    </span>
  );
}

export function Row({ on, onClick, icon, children, hint }: { on?: boolean; onClick: () => void; icon?: ReactNode; children: ReactNode; hint?: string }) {
  return (
    <button className={`vrow${on ? " is-on" : ""}`} onClick={onClick}>
      {icon}
      <span>{children}</span>
      {hint ? <small>{hint}</small> : null}
    </button>
  );
}

/** Take this to Ask (the model on this PC). */
export function askAbout(text: string, how = "Explain this in simple words:") {
  useUi.setState({ askDraft: `${how}\n\n${text.trim().slice(0, 6000)}` });
  showModule("ask");
}

/** Read it aloud with a voice of this PC. Calling it again stops it. */
export function speak(text: string | null, done?: () => void) {
  const s = window.speechSynthesis;
  s.cancel();
  if (!text) return;
  // Long texts in pieces: some voices stop after a while.
  const parts = text.match(/[^.!?\n]{1,220}(?:[.!?\n]+|\s|$)/g) ?? [text];
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    if (i === parts.length - 1) u.onend = () => done?.();
    s.speak(u);
  });
}

/** Keys of a room, before Ash's own. Return true if it was one of yours. */
export function useKeys(f: (e: KeyboardEvent, key: string) => boolean | void) {
  const now = useRef(f);
  now.current = f;
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])");
      // While typing only the ones with Ctrl.
      if (typing && !((e.ctrlKey || e.metaKey) && "sfp".includes(e.key.toLowerCase()))) return;
      if (now.current(e, e.key.toLowerCase())) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener("keydown", down, true);
    return () => window.removeEventListener("keydown", down, true);
  }, []);
}
