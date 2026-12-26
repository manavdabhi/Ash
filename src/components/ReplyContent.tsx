// Answering a message right on the island.

import { X } from "lucide-react";
import { motion } from "motion/react";
import { blurIn } from "@/lib/springs";
import { closeReply, isTallReply } from "@/overlay/controller";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import type { Box } from "./box";
import { ReplyBox } from "./ReplyBox";
import { AppBadge } from "./ui/AppBadge";

export function ReplyContent({ box }: { box: Box }) {
  const item = useUi((s) => s.reply);
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  if (!item) return null;
  const lines = item.lines.slice(isTallReply(item) ? -2 : -1);
  return (
    <motion.div className="in reply" style={box} {...blurIn(reduce, { delay: 0.03, y: 4 })} onClick={(e) => e.stopPropagation()}>
      <header>
        {item.avatar ? <img src={item.avatar} alt="" /> : null}
        <AppBadge name={item.appName} accent={item.accent} size={item.avatar ? 16 : 24} className={item.avatar ? "reply__corner" : ""} />
        <div>
          <b>{item.sender}</b>
          {item.group ? <small>{item.group}</small> : <small>{item.appName}</small>}
        </div>
        <button className="icon-btn" title="Close (Esc)" onClick={closeReply}>
          <X size={14} />
        </button>
      </header>
      <div className="reply__lines">{lines.length ? lines.map((l, i) => <p key={i}>{l}</p>) : <p className="muted">New message</p>}</div>
      <ReplyBox item={item} onDone={closeReply} onCancel={closeReply} />
    </motion.div>
  );
}
