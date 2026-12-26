// Notes: jot something down; it saves itself.

import { NotebookPen, Plus, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef } from "react";
import type { Note } from "@/bindings/Note";
import { ago } from "@/lib/format";
import { touch } from "@/lib/springs";
import { noteTitle, useNotes } from "./useNotes";

export function NotesCard() {
  const { notes, open, type, pick: choose, remove } = useNotes((all) => all[0] ?? null);
  const area = useRef<HTMLTextAreaElement>(null);
  const pick = (n: Note | null) => {
    choose(n);
    area.current?.focus();
  };

  if (!notes) return null;
  return (
    <div className="notes">
      <aside>
        <button className="pillbtn" onClick={() => pick(null)}>
          <Plus size={12} /> New note
        </button>
        <div className="notes__list">
          <AnimatePresence initial={false}>
            {notes.map((n) => (
              <motion.button key={n.id} layout className={open?.id === n.id ? "is-on" : ""} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={touch} onClick={() => pick(n)}>
                <b>{noteTitle(open?.id === n.id ? open.text : n.text)}</b>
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
            onClick={() => remove(open.id)}
          >
            <Trash2 size={13} />
          </button>
        ) : null}
        {!open && notes.length === 0 ? <NotebookPen className="notes__hint" size={22} /> : null}
      </section>
    </div>
  );
}
