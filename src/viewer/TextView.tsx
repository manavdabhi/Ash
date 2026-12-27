// Text, code, Markdown and web pages: to read and to change.

import { indentWithTab } from "@codemirror/commands";
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import DOMPurify from "dompurify";
import { Braces, Code2, Columns2, Eye, MessageCircleQuestion, Volume2, WrapText } from "lucide-react";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/backend";
import { showModule } from "@/overlay/controller";
import { useUi } from "@/store/ui";
import { decode, encode, type Decoded } from "./kinds";
import { askAbout, Dock, Sep, speak, Tool } from "./parts";
import { bytesOf, dirty, mark, marked as remembered, say, type Doc, type Room } from "./store";

type Look = "code" | "both" | "page";

class TextRoom implements Room {
  state: EditorState;
  saved: string;
  scroll = 0;
  look: Look;
  wrap = new Compartment();
  lang = new Compartment();
  wraps = true;
  size: number;
  save?: () => Promise<Uint8Array>;
  constructor(
    readonly doc: Doc,
    readonly how: Decoded,
    readonly only: boolean,
  ) {
    const m = remembered<{ y: number; look: Look; size: number }>(doc.info);
    this.scroll = m.y ?? 0;
    this.size = m.size ?? 13;
    this.look = m.look ?? (doc.kind === "text" ? "code" : "page");
    this.saved = how.text;
    this.state = EditorState.create({
      doc: how.text,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        theme,
        syntaxHighlighting(colors),
        this.wrap.of(EditorView.lineWrapping),
        this.lang.of([]),
        EditorState.readOnly.of(only),
        EditorView.updateListener.of((u) => {
          this.state = u.state;
          if (!u.docChanged) return;
          dirty(doc.key, true);
          this.told.forEach((f) => f());
        }),
      ],
    });
    if (!only)
      this.save = async () => {
        const text = this.state.doc.toString();
        this.saved = text;
        return encode({ ...how, text });
      };
  }
  told = new Set<() => void>();
}

const theme = EditorView.theme(
  {
    "&": { height: "100%", color: "#e7e3f7", backgroundColor: "transparent" },
    ".cm-scroller": { fontFamily: '"Cascadia Code", Consolas, ui-monospace, monospace', lineHeight: "1.6", paddingBottom: "70px" },
    ".cm-gutters": { backgroundColor: "transparent", color: "rgba(237,233,254,.26)", border: "0" },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "rgba(139,92,246,.09)" },
    ".cm-cursor": { borderLeftColor: "#a78bfa", borderLeftWidth: "2px" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { backgroundColor: "rgba(139,92,246,.38) !important" },
    ".cm-selectionMatch": { backgroundColor: "rgba(167,139,250,.2)" },
    ".cm-searchMatch": { backgroundColor: "rgba(250,204,21,.28)" },
    ".cm-searchMatch-selected": { backgroundColor: "rgba(250,204,21,.6)" },
    ".cm-panels": { backgroundColor: "#191724", color: "#e7e3f7", borderColor: "rgba(167,139,250,.2) !important" },
    ".cm-panels input, .cm-panels button": { backgroundImage: "none", backgroundColor: "rgba(255,255,255,.08)", border: "0", borderRadius: "6px", color: "inherit" },
    ".cm-tooltip": { backgroundColor: "#1a1826", border: "1px solid rgba(167,139,250,.25)", borderRadius: "8px" },
    ".cm-foldPlaceholder": { backgroundColor: "rgba(139,92,246,.3)", border: "0", color: "#fff" },
  },
  { dark: true },
);

const colors = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: "#c4a1ff" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#a5e3b4" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#ffc48a" },
  { tag: [t.comment, t.meta], color: "#7d7896", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#8ec9ff" },
  { tag: [t.typeName, t.className, t.namespace], color: "#8de0e0" },
  { tag: [t.propertyName, t.attributeName], color: "#b9d4ff" },
  { tag: [t.tagName, t.heading], color: "#d3b8ff", fontWeight: "600" },
  { tag: [t.link, t.url], color: "#8ec9ff", textDecoration: "underline" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.invalid, color: "#fca5a5" },
]);

/** The words in an .rtf, without how they look. */
export function rtfWords(rtf: string): string {
  let out = "";
  const stack: boolean[] = [];
  let skip = false;
  let after = 0;
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)|[\r\n]+/gi;
  for (let m = re.exec(rtf); m; m = re.exec(rtf)) {
    const [, word, num, hex, sign, brace, text] = m;
    if (brace === "{") stack.push(skip);
    else if (brace === "}") skip = stack.pop() ?? false;
    else if (sign === "*") skip = true;
    else if (word && /^(fonttbl|colortbl|stylesheet|info|pict|header|footer|themedata|listtable|listoverridetable|generator|datastore|latentstyles)$/.test(word)) skip = true;
    else if (skip) continue;
    else if (word === "par" || word === "line") out += "\n";
    else if (word === "tab") out += "\t";
    else if (word === "u") {
      out += String.fromCharCode((Number(num) + 65536) % 65536);
      after = 1;
    } else if (hex) after ? after-- : (out += new TextDecoder("windows-1252").decode(new Uint8Array([parseInt(hex, 16)])));
    else if (sign && "\\{}~".includes(sign)) out += sign === "~" ? " " : sign;
    else if (text) {
      out += after ? text.slice(after) : text;
      after = 0;
    }
  }
  return out;
}

export async function open(doc: Doc): Promise<Room> {
  if (doc.info.size > 60e6) throw new Error("This text is too long to show here (over 60 MB).");
  const how = decode(await bytesOf(doc.info));
  if (doc.info.ext === "rtf") return new TextRoom(doc, { ...how, text: rtfWords(how.text) }, true);
  return new TextRoom(doc, how, false);
}

export function View({ doc, room }: { doc: Doc; room: TextRoom }) {
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [look, setLook] = useState(room.look);
  const [wraps, setWraps] = useState(room.wraps);
  const [size, setSize] = useState(room.size);
  const [text, setText] = useState(() => room.state.doc.toString());
  const [talking, setTalking] = useState(false);
  const rich = doc.kind !== "text";

  useEffect(() => {
    let t = 0;
    const told = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => setText(room.state.doc.toString()), 180);
    };
    room.told.add(told);
    return () => {
      window.clearTimeout(t);
      room.told.delete(told);
      speak(null);
    };
  }, [room]);

  useEffect(() => {
    if (look === "page") return;
    const v = new EditorView({ state: room.state, parent: host.current! });
    view.current = v;
    requestAnimationFrame(() => (v.scrollDOM.scrollTop = room.scroll));
    const l = LanguageDescription.matchFilename(languages, doc.info.name);
    l?.load().then((s) => v.dispatch({ effects: room.lang.reconfigure(s) })).catch(() => {});
    if (!room.only) v.focus();
    const scrolled = () => (room.scroll = v.scrollDOM.scrollTop);
    v.scrollDOM.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      const s = v.scrollDOM;
      mark(doc.key, { y: room.scroll, look: room.look, size: room.size }, s.scrollHeight > s.clientHeight ? (room.scroll + s.clientHeight) / s.scrollHeight : 1);
      v.destroy();
      view.current = null;
    };
  }, [room, look, doc.key, doc.info.name]);

  const html = useMemo(() => (doc.kind === "markdown" && look !== "code" ? DOMPurify.sanitize(marked.parse(text, { gfm: true, async: false }).replace(/<input([^>]*) disabled=""/g, "<input$1"), { ADD_ATTR: ["checked"] }) : ""), [text, doc.kind, look]);

  const words = useMemo(() => text.match(/[\p{L}\p{N}'’-]+/gu)?.length ?? 0, [text]);

  const clicked = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    const a = el.closest("a");
    if (a) {
      e.preventDefault();
      const url = a.getAttribute("href") ?? "";
      if (url.startsWith("#")) page.current?.querySelector(`[id="${CSS.escape(url.slice(1))}"]`)?.scrollIntoView();
      else if (/^https?:/.test(url)) {
        api
          .siteOpen(url)
          .then((p) => {
            useUi.setState({ tab: { page: p.key } });
            showModule("apps");
          })
          .catch((x) => say(String(x)));
      }
    } else if (el instanceof HTMLInputElement && el.type === "checkbox") {
      // Ticked on the page, ticked in the file.
      const n = [...page.current!.querySelectorAll("input[type=checkbox]")].indexOf(el);
      let i = 0;
      const now = room.state.doc.toString();
      for (const m of now.matchAll(/^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/gm)) {
        if (i++ !== n) continue;
        const at = m.index + m[1].length;
        const tr = room.state.update({ changes: { from: at, to: at + 1, insert: m[2] === " " ? "x" : " " } });
        if (view.current) view.current.dispatch(tr);
        else {
          room.state = tr.state;
          dirty(doc.key);
          room.told.forEach((f) => f());
        }
      }
    }
  };
  const put = (l: Look) => {
    room.look = l;
    setLook(l);
  };
  const tidy = () => {
    try {
      const v = view.current!;
      const now = v.state.doc.toString();
      v.dispatch({ changes: { from: 0, to: now.length, insert: `${JSON.stringify(JSON.parse(now), null, 2)}\n` } });
    } catch (e) {
      say(`This isn't valid JSON: ${(e as Error).message}`, 7000);
    }
  };
  const chosen = () => {
    const s = window.getSelection()?.toString();
    if (s) return s;
    const v = view.current;
    return v && !v.state.selection.main.empty ? v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to) : room.state.doc.toString();
  };
  return (
    <div className={`vroom texty texty--${look}`} style={{ "--size": `${size}px` } as React.CSSProperties}>
      {look !== "page" ? <div className="texty__code no-slide" ref={host} /> : null}
      {look !== "code" ? (
        doc.kind === "web" ? (
          <iframe className="texty__web" sandbox="" srcDoc={text} title={doc.info.name} />
        ) : (
          <div className="texty__page no-slide" ref={page} onClick={clicked} dangerouslySetInnerHTML={{ __html: html }} />
        )
      ) : null}
      <Dock>
        {rich ? (
          <>
            <Tool on={look === "page"} title="Only the page" onClick={() => put("page")}>
              <Eye size={15} />
            </Tool>
            <Tool on={look === "both"} title="Both side by side" onClick={() => put("both")}>
              <Columns2 size={15} />
            </Tool>
            <Tool on={look === "code"} title="Only the text" onClick={() => put("code")}>
              <Code2 size={15} />
            </Tool>
            <Sep />
          </>
        ) : null}
        <Tool title="Smaller letters" onClick={() => setSize((room.size = Math.max(9, size - 1)))}>
          −
        </Tool>
        <Tool title="Larger letters" onClick={() => setSize((room.size = Math.min(30, size + 1)))}>
          +
        </Tool>
        {look !== "page" ? (
          <Tool
            on={wraps}
            title="Long lines go on below"
            onClick={() => {
              room.wraps = !wraps;
              setWraps(!wraps);
              view.current?.dispatch({ effects: room.wrap.reconfigure(room.wraps ? EditorView.lineWrapping : []) });
            }}
          >
            <WrapText size={15} />
          </Tool>
        ) : null}
        {doc.info.ext === "json" && !room.only ? (
          <Tool title="Set it out neatly" onClick={tidy}>
            <Braces size={15} />
          </Tool>
        ) : null}
        <Sep />
        <Tool on={talking} title={talking ? "Stop" : "Read it (or what you selected) aloud"} onClick={() => (setTalking(!talking), speak(talking ? null : chosen(), () => setTalking(false)))}>
          <Volume2 size={15} />
        </Tool>
        <Tool title="Ask about it (or about what you selected)" onClick={() => askAbout(chosen())}>
          <MessageCircleQuestion size={15} />
        </Tool>
        <Sep />
        <span className="vdock__say">
          {room.state.doc.lines.toLocaleString()} lines · {words.toLocaleString()} words
        </span>
      </Dock>
    </div>
  );
}

