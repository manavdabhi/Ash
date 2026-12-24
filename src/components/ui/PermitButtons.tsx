// Yes or no for whoever is asking. The answer goes back to the terminal or the
// app; if it was already given there, nothing happens.

import { Check } from "lucide-react";
import { useState } from "react";
import type { PermissionChoice } from "@/bindings/PermissionChoice";
import type { Ask } from "@/overlay/asks";
import { putOff } from "@/overlay/controller";

export function PermitButtons({ ask }: { ask: Ask }) {
  const [sent, setSent] = useState<PermissionChoice | null>(null);
  const answer = (c: PermissionChoice) => {
    if (sent) return;
    setSent(c);
    // Let the tick be seen before the card folds away.
    window.setTimeout(() => ask.answer(c).catch(() => setSent(null)), 260);
  };
  const said = (was: string, own: string) => (ask.app ? own : was);
  return (
    <div className={`permit__btns${sent ? " is-sent" : ""}`} onClick={(e) => e.stopPropagation()}>
      <button className="linkbtn" onClick={() => putOff(ask)} title={ask.elsewhere.hint}>
        {ask.elsewhere.label}
      </button>
      {ask.always ? (
        <button className="linkbtn" onClick={() => answer("always")} title={ask.always.hint}>
          {ask.always.label}
        </button>
      ) : null}
      <span className="grow" />
      <button className={`bbtn bbtn--big${sent === "deny" ? " is-picked" : ""}`} onClick={() => answer("deny")} title={ask.no}>
        <span>{sent === "deny" ? said("Denied", ask.no) : ask.no}</span>
      </button>
      <button className={`bbtn bbtn--big bbtn--white${sent && sent !== "deny" ? " is-picked" : ""}`} onClick={() => answer("allow")} title={ask.yes}>
        {sent && sent !== "deny" ? (
          <>
            <Check size={13} strokeWidth={3} /> <span>{said("Allowed", sent === "always" ? (ask.always?.label ?? ask.yes) : ask.yes)}</span>
          </>
        ) : (
          <span>{ask.yes}</span>
        )}
      </button>
    </div>
  );
}
