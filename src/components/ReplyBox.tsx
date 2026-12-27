// One line to answer a message, used on the island and in the inbox. The app
// that showed the notification sends it; if it won't, its chat opens in Ash.

import { Check, CornerUpLeft, LoaderCircle, SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { NotifItem } from "@/bindings/NotifItem";
import { api } from "@/lib/backend";
import { openSite } from "@/overlay/controller";
import { react } from "@/personality/director";

type State = "typing" | "sending" | "sent";

export function ReplyBox({ item, onDone, onCancel }: { item: NotifItem; onDone: () => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<State>("typing");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const focus = () => input.current?.focus({ preventScroll: true });
    focus();
    // The window itself gets the keyboard a moment later.
    window.addEventListener("focus", focus);
    return () => {
      alive.current = false;
      window.removeEventListener("focus", focus);
    };
  }, []);

  const send = async () => {
    const t = text.trim();
    if (!t || state !== "typing") return;
    setState("sending");
    setError(null);
    try {
      await api.notificationReply(item.id, t);
      if (!alive.current) return;
      setState("sent");
      react("gulp");
      window.setTimeout(() => alive.current && onDone(), 850);
    } catch (e) {
      if (!alive.current) return;
      setState("typing");
      setError(String(e));
      input.current?.focus();
    }
  };
  const key = (e: KeyboardEvent) => {
    // Digits and arrows would switch cards.
    e.stopPropagation();
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="replybox no-slide" onClick={(e) => e.stopPropagation()}>
      <div className={`replybox__field is-${state}`}>
        <CornerUpLeft size={13} />
        <input ref={input} value={text} maxLength={2000} readOnly={state !== "typing"} placeholder={`Reply to ${item.sender}…`} aria-label={`Reply to ${item.sender}`} onChange={(e) => setText(e.target.value)} onKeyDown={key} />
        <button className="replybox__send" title="Send (Enter)" disabled={!text.trim() || state !== "typing"} onClick={send}>
          {state === "sent" ? <Check size={15} strokeWidth={2.6} /> : state === "sending" ? <LoaderCircle className="replybox__spin" size={14} /> : <SendHorizontal size={14} />}
        </button>
      </div>
      {error ? (
        <div className="replybox__error" role="alert">
          <span>{error}.</span>
          {item.chat ? <button onClick={() => openSite(item.app)}>Open {item.appName} in Ash</button> : <button onClick={() => api.notificationOpen(item.id)}>Open {item.appName}</button>}
        </div>
      ) : null}
    </div>
  );
}
