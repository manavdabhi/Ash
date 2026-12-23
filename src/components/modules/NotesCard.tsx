// Notes: jot something down; it saves itself.

import { NotebookPen, Plus, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { Note } from "@/bindings/Note";
import { api } from "@/lib/backend";
import { ago } from "@/lib/format";
import { touch } from "@/lib/springs";

const title = (t: string) => t.trim().split("\n")[0].slice(0, 60) || "New note";

export function NotesCard() {
  const [notes, setNotes] = useState<Note[] | null>(null);
  /** The open note; id 0 hasn't been saved yet. */
  const [open, setOpen] = useState<Note | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ timer: number; save: () => void } | null>(null);

  useEffect(() => {
    api
      .notesList()
      .then((n) => {
        setNotes(n);
        setOpen(n[0] ?? null);
      })
      .catch(() => setNotes([]));
    return () => flush();
  }, []);

  const flush = () => {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    pending.current.save();
    pending.current = null;
  };

  const save = (n: Note, text: string) => {
    if (n.id === 0 && !text.trim()) return;
    api
      .noteSave(n.id, text)
      .then((saved) => {
        // A brand-new note now has its real id.
        setOpen((o) => (o && o.id === n.id ? { ...saved, text: o.text } : o));
        setNotes((all) => [saved, ...(all ?? []).filter((x) => x.id !== saved.id)]);
      })
      .catch(() => {});
  };

  const type = (text: string) => {
    const n = open ?? { id: 0, text: "", updatedAt: Date.now() };
    setOpen({ ...n, text });
    if (pending.current) window.clearTimeout(pending.current.timer);
    const run = () => {
      pending.current = null;
      save(n, text);
    };
    pending.current = { timer: window.setTimeout(run, 450), save: () => save(n, text) };
  };

  const pick = (n: Note | null) => {
    flush();
    setOpen(n);
    area.current?.focus();
  };

  if (!notes) return null;
  return (
    <div className="notes">
      <aside>
        <button className="pillbtn" onClick={() => pick({ id: 0, text: "", updatedAt: Date.now() })}>
          <Plus size={12} /> New note
        </button>
        <div className="notes__list">
          <AnimatePresence initial={false}>
            {notes.map((n) => (
              <motion.button key={n.id} layout className={open?.id === n.id ? "is-on" : ""} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={touch} onClick={() => pick(n)}>
                <b>{title(open?.id === n.id ? open.text : n.text)}</b>
                <small>{ago(n.updatedAt)}</small>
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
      </aside>
      <section>
        <textarea
          ref={area}
          value={open?.text ?? ""}
          placeholder="Write something…"
          spellCheck={false}
          maxLength={20000}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              area.current?.blur();
            }
          }}
        />
        {open && open.id !== 0 ? (
          <button
            className="icon-btn notes__del"
            title="Delete note"
            onClick={() => {
              if (pending.current) window.clearTimeout(pending.current.timer);
              pending.current = null;
              const id = open.id;
              api.noteDelete(id).catch(() => {});
              const rest = notes.filter((x) => x.id !== id);
              setNotes(rest);
              setOpen(rest[0] ?? null);
            }}
          >
            <Trash2 size={13} />
          </button>
        ) : null}
        {!open && notes.length === 0 ? <NotebookPen className="notes__hint" size={22} /> : null}
      </section>
    </div>
  );
}
