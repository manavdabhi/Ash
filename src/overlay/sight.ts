// Can the island be seen right now? Shared by everything that would rather
// not move, or run at all, when it can't.

import { useData } from "@/store/data";
import { useUi, type Mode } from "@/store/ui";

/** Tucked away and not peeking, sliding or saying anything. */
export function isHidden(mode: Mode, peek: boolean, tucked: boolean, sliding: boolean) {
  return tucked && !peek && !sliding && mode === "collapsed";
}

export function outOfSight(): boolean {
  const { mode, peek, slide } = useUi.getState();
  const { visible, settings } = useData.getState();
  return !visible || document.hidden || isHidden(mode, peek, settings?.general.tucked ?? false, !!slide);
}

/** Nobody would notice a glance or a blink: hidden, or the PC is left alone. */
export function unwatched(): boolean {
  return outOfSight() || useData.getState().activity.idle;
}
