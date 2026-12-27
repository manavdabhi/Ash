// Which code reads which kind of file. Each is loaded the first time it's needed.

import type { ComponentType } from "react";
import type { Kind } from "./kinds";
import { askPassword } from "./password";
import type { Doc, Room } from "./store";

export interface RoomKind {
  open(doc: Doc): Promise<Room>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  View: ComponentType<{ doc: Doc; room: any }>;
}

const pages = async (): Promise<RoomKind> => {
  const [{ PagesRoom }, { PageView }] = await Promise.all([import("./pages/room"), import("./pages/PageView")]);
  return { open: (doc) => PagesRoom.open(doc, (again) => askPassword(doc.info.name, again)), View: PageView };
};

export const ROOMS: Record<Kind, () => Promise<RoomKind>> = {
  pdf: pages,
  comic: pages,
  epub: () => import("./Epub"),
  sheet: () => import("./sheet/SheetView"),
  text: () => import("./TextView"),
  markdown: () => import("./TextView"),
  web: () => import("./TextView"),
  word: () => import("./Word"),
  slides: () => import("./Slides"),
  image: () => import("./Picture"),
  media: () => import("./Media"),
  archive: () => import("./Archive"),
  font: () => import("./Other"),
  other: () => import("./Other"),
};
