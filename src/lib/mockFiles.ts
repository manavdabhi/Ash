// Demo files and boards for the browser preview.

import type { DefaultState } from "@/bindings/DefaultState";
import type { FileInfo } from "@/bindings/FileInfo";
import type { RecentFile } from "@/bindings/RecentFile";

interface Open {
  info: FileInfo;
  bytes: Uint8Array;
  before?: Uint8Array;
}

export function createMockFiles(emit: (event: string, payload: unknown) => void, log: (line: string) => void) {
  const boards = new Map<string, string>(JSON.parse(localStorage.getItem("mock.boards") ?? "[]"));
  let order: string[] = JSON.parse(localStorage.getItem("mock.order") ?? "[]");
  const keep = () => {
    localStorage.setItem("mock.boards", JSON.stringify([...boards]));
    localStorage.setItem("mock.order", JSON.stringify(order));
  };
  const saved: { name: string; bytes: Uint8Array }[] = [];

  // Files that a test puts there (`__disk`), as if they were on this PC.
  const disk = new Map<string, Uint8Array>();
  const open = new Map<number, Open>();
  const recent = new Map<string, RecentFile>();
  let next = 1;
  let mine: DefaultState = { mine: [], all: [], everywhere: true };
  const split = (path: string) => ({ name: path.split("\\").pop()!, folder: path.split("\\").slice(-2)[0] });
  const info = (path: string, bytes: Uint8Array, loose = false): FileInfo => {
    const known = [...open.values()].find((o) => o.info.path === path);
    if (known) return known.info;
    const { name, folder } = split(path);
    const i: FileInfo = { id: next++, path, name, folder, ext: name.includes(".") ? name.split(".").pop()!.toLowerCase() : "", size: bytes.length, modified: Date.now() - 86_400_000, readOnly: false, loose, undo: false, mark: recent.get(path)?.mark ?? null };
    open.set(i.id, { info: i, bytes });
    if (!loose) recent.set(path, { cover: null, read: 0, mark: null, ...recent.get(path), path, name, folder, at: Date.now() });
    return i;
  };
  const again = (path: string) => {
    const b = disk.get(path);
    if (!b) throw "This file isn't there any more";
    return info(path, b);
  };
  const of = (id: number | string) => {
    const o = open.get(Number(id));
    if (!o) throw "This file isn't open any more";
    return o;
  };
  const write = (o: Open, bytes: Uint8Array) => {
    o.before = o.bytes;
    o.bytes = bytes;
    disk.set(o.info.path, bytes);
    o.info = { ...o.info, size: bytes.length, modified: Date.now(), undo: true };
    return o.info;
  };
  const w = window as never as Record<string, unknown>;
  Object.assign(w, {
    __saved: saved,
    __disk: disk,
    /** Put a file on the disk and (or) open it, as Windows would. */
    __put: async (path: string, url: string) => void disk.set(path, new Uint8Array(await (await fetch(url)).arrayBuffer())),
    __open: (...paths: string[]) => emit("ash://files", paths.map(again)),
    __pick: [] as string[],
  });

  return {
    send: async (cmd: string, bytes: Uint8Array, about: Record<string, string>): Promise<unknown> => {
      log(`${cmd}:${about.name ?? about.id}:${bytes.length}`);
      switch (cmd) {
        case "file_save":
          return write(of(about.id), bytes);
        case "file_temp":
          return info(`C:\\Temp\\${about.name}`, bytes, true);
        case "file_save_as": {
          const path = `C:\\Users\\you\\Documents\\${about.name}`;
          disk.set(path, bytes);
          saved.push({ name: about.name, bytes });
          return info(path, bytes);
        }
      }
      saved.push({ name: about.name ?? about.id, bytes });
      return about.name ?? null;
    },
    call: async (cmd: string, a: Record<string, never>): Promise<{ handled: boolean; value?: unknown }> => {
      const ok = (value?: unknown) => ({ handled: true, value });
      switch (cmd) {
        case "boards_list":
          return ok([...order.filter((o) => boards.has(o)), ...[...boards.keys()].filter((k) => !order.includes(k))].map((k) => boards.get(k)));
        case "board_save":
          boards.set(a.id, a.text);
          keep();
          return ok();
        case "board_delete":
          boards.delete(a.id);
          keep();
          return ok();
        case "boards_order":
          order = a.ids;
          keep();
          return ok();
        case "files_pick":
          return ok((w.__pick as string[]).splice(0).map(again));
        case "files_waiting":
          return ok([]);
        case "files_here":
        case "file_close":
        case "file_reveal":
        case "file_open_with":
        case "file_tray":
        case "files_default_open":
          log(`${cmd}:${a.id ?? a.on ?? ""}`);
          return ok();
        case "files_recent":
          return ok([...recent.values()].sort((x, y) => y.at - x.at));
        case "files_forget":
          if (a.path) recent.delete(a.path);
          else recent.clear();
          return ok();
        case "file_again":
          return ok(again(a.path));
        case "file_read":
          return ok(of(a.id).bytes.slice(a.from, a.from + a.len).buffer);
        case "file_undo": {
          const o = of(a.id);
          write(o, o.before!);
          o.info = { ...o.info, undo: false };
          return ok(o.info);
        }
        case "file_mark": {
          const o = of(a.id);
          const r = recent.get(o.info.path);
          if (a.mark) o.info.mark = a.mark;
          if (r) recent.set(r.path, { ...r, mark: a.mark ?? r.mark, cover: a.cover ?? r.cover, read: a.read || r.read });
          return ok();
        }
        case "file_next": {
          const { path, folder, ext } = of(a.id).info;
          const all = [...disk.keys()].filter((p) => split(p).folder === folder && p.toLowerCase().endsWith(`.${ext}`)).sort(new Intl.Collator("en", { numeric: true }).compare);
          const to = all[all.indexOf(path) + a.step];
          return ok(to ? (a.look ? { ...info(path, disk.get(path)!), id: 0, path: to, ...split(to) } : again(to)) : null);
        }
        case "file_apps":
          return ok([{ name: "Notepad", id: "notepad" }, { name: "Microsoft Edge", id: "edge" }]);
        case "file_stream":
          return ok(URL.createObjectURL(new Blob([of(a.id).bytes as BlobPart])));
        case "file_sheets":
          return ok([{ name: "Sheet1", rows: [["Old", "Table"], ["A", 1], ["B", 2.5]] }]);
        case "file_picture":
        case "file_unpack":
        case "file_unpacked":
          throw "Only on Windows";
        case "files_default":
          if (a.everywhere !== null) mine = { ...mine, everywhere: a.everywhere };
          return ok(mine);
        default:
          return { handled: false };
      }
    },
  };
}
