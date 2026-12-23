// Allow / Deny for one of Claude's permission prompts. The answer goes back to
// the waiting terminal; if it was already answered there, nothing happens.

import { Check } from "lucide-react";
import { useState } from "react";
import type { ClaudePermission } from "@/bindings/ClaudePermission";
import type { PermissionChoice } from "@/bindings/PermissionChoice";
import { api } from "@/lib/backend";
import { putOffPermission } from "@/overlay/controller";

export function PermitButtons({ p }: { p: ClaudePermission }) {
  const [sent, setSent] = useState<PermissionChoice | null>(null);
  const answer = (c: PermissionChoice) => {
    if (sent) return;
    setSent(c);
    // Let the tick be seen before the card folds away.
    window.setTimeout(() => api.claudeDecide(p.id, c).catch(() => setSent(null)), 260);
  };
  return (
    <div className={`permit__btns${sent ? " is-sent" : ""}`} onClick={(e) => e.stopPropagation()}>
      <button className="linkbtn" onClick={() => putOffPermission(p.id)} title="Answer in the terminal instead">
        In terminal
      </button>
      {p.always ? (
        <button className="linkbtn" onClick={() => answer("always")} title={`Don't ask again for: ${p.always}`}>
          Always allow
        </button>
      ) : null}
      <span className="grow" />
      <button className={`bbtn bbtn--big${sent === "deny" ? " is-picked" : ""}`} onClick={() => answer("deny")}>
        {sent === "deny" ? "Denied" : "Deny"}
      </button>
      <button className={`bbtn bbtn--big bbtn--white${sent && sent !== "deny" ? " is-picked" : ""}`} onClick={() => answer("allow")}>
        {sent && sent !== "deny" ? (
          <>
            <Check size={13} strokeWidth={3} /> Allowed
          </>
        ) : (
          "Allow"
        )}
      </button>
    </div>
  );
}
