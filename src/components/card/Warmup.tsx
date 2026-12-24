// The first time a card opens the browser has to compile its code and work out
// its styles, which used to cost the opening a few frames. So it's shown once,
// out of sight, soon after Ash starts.

import { LayoutGroup } from "motion/react";
import { useEffect, useState } from "react";
import { cardSize } from "@/overlay/layout";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { HomeCard } from "../modules/HomeCard";
import { Tabs } from "./Tabs";

export function Warmup() {
  const ready = useData((s) => !!s.settings);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let end: number | undefined;
    const start = window.setTimeout(() => {
      if (useUi.getState().mode === "expanded") return;
      setOn(true);
      end = window.setTimeout(() => setOn(false), 300);
    }, 900);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(end);
    };
  }, [ready]);
  if (!on) return null;
  const { w, h } = cardSize("home", {});
  return (
    <div aria-hidden inert style={{ position: "fixed", left: -4000, top: 0, width: w, height: h, visibility: "hidden", contain: "strict" }}>
      <LayoutGroup id="warmup">
        <Tabs />
        <HomeCard />
      </LayoutGroup>
    </div>
  );
}
