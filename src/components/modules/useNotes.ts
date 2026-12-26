// Notes and typed sheets are the same thing: text that saves itself. Shared by
// the Notes card and the typewriter.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Note } from "@/bindings/Note";
import { api } from "@/lib/backend";

export const noteTitle = (t: string, empty = "New note") => t.trim().split("\n")[0].slice(0, 60) || empty;

const SAVE_AFTER = 450;
const blank = (): Note => ({ id: 0, text: "", updatedAt: Date.now() });

export function useNotes(first: (all: Note[]) => Note | null) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  /** The open note; id 0 hasn't been saved yet. */
  const [open, setOpen] = useState<Note | null>(null);
  /** Counts notes opened, so the page knows when it shows another one. */
  const [opened, setOpened] = useState(0);
  const current = useRef<Note | null>(null);
  const timer = useRef<number | undefined>(undefined);
  /** Saves run one after another, so a new note can't be saved twice. */
  const chain = useRef<Promise<void>>(Promise.resolve());

  const show = (n: Note | null) => {
    current.current = n;
    setOpen(n);
    setOpened((c) => c + 1);
  };

  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const n = current.current;
    if (!n) return;
    chain.current = chain.current
      .then(async () => {
        // The same object keeps its identity until another note is opened.
        if (n.id === 0 && !n.text.trim()) return;
        const text = n.text;
        const saved = await api.noteSave(n.id, text);
        n.id = saved.id;
        if (current.current === n) setOpen({ ...n });
        setNotes((all) => [saved, ...(all ?? []).filter((x) => x.id !== saved.id)]);
      })
      .catch(() => {});
  }, []);

  const flush = useCallback(() => {
    if (timer.current !== undefined) save();
  }, [save]);

  useEffect(() => {
    api
      .notesList()
      .then((n) => {
        setNotes(n);
        const f = first(n);
        show(f ? { ...f } : null);
      })
      .catch(() => setNotes([]));
    return flush;
    // Only when the card opens.
  }, []);

  const type = (text: string) => {
    if (!current.current) current.current = blank();
    current.current.text = text;
    setOpen({ ...current.current });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, SAVE_AFTER);
  };

  const pick = (n: Note | null) => {
    flush();
    show(n ? { ...n } : blank());
  };

  const remove = (id: number) => {
    if (current.current?.id === id) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
    const rest = (notes ?? []).filter((x) => x.id !== id);
    if (current.current?.id === id) show(rest[0] ? { ...rest[0] } : null);
    setNotes(rest);
    chain.current = chain.current.then(() => api.noteDelete(id)).catch(() => {});
  };

  return { notes, open, opened, type, pick, remove };
}
