// Looks into a .zip without reading all of it: a chapter of a comic can be
// hundreds of megabytes, and only the page you're on is needed.

import { inflateSync } from "fflate";

export interface Entry {
  name: string;
  size: number;
}
export interface Pack {
  entries: Entry[];
  read(name: string): Promise<Uint8Array>;
}

type Read = (from: number, len: number) => Promise<Uint8Array>;

export async function openZip(size: number, read: Read): Promise<Pack> {
  const tail = await read(Math.max(0, size - 66_000), Math.min(size, 66_000));
  const v = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let e = tail.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("This archive is damaged or isn't a ZIP.");
  let count = v.getUint16(e + 10, true);
  let len = v.getUint32(e + 12, true);
  let from = v.getUint32(e + 16, true);
  if ((count === 0xffff || from === 0xffffffff) && e >= 20 && v.getUint32(e - 20, true) === 0x07064b50) {
    const at = Number(v.getBigUint64(e - 12, true));
    const z = new DataView((await read(at, 56)).slice().buffer);
    count = Number(z.getBigUint64(32, true));
    len = Number(z.getBigUint64(40, true));
    from = Number(z.getBigUint64(48, true));
  }
  const dir = await read(from, len);
  const d = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const found = new Map<string, { method: number; packed: number; size: number; at: number; locked: boolean }>();
  for (let p = 0, n = 0; n < count && p + 46 <= dir.length && d.getUint32(p, true) === 0x02014b50; n++) {
    const flags = d.getUint16(p + 8, true);
    const [nl, xl, cl] = [28, 30, 32].map((o) => d.getUint16(p + o, true));
    const raw = dir.subarray(p + 46, p + 46 + nl);
    const name = new TextDecoder(flags & 0x800 ? "utf-8" : "windows-1252").decode(raw).replaceAll("\\", "/");
    let [packed, full, at] = [d.getUint32(p + 20, true), d.getUint32(p + 24, true), d.getUint32(p + 42, true)];
    for (let x = p + 46 + nl; x + 4 <= p + 46 + nl + xl; x += 4 + d.getUint16(x + 2, true)) {
      if (d.getUint16(x, true) !== 1) continue;
      let q = x + 4;
      const big = () => ((q += 8), Number(d.getBigUint64(q - 8, true)));
      if (full === 0xffffffff) full = big();
      if (packed === 0xffffffff) packed = big();
      if (at === 0xffffffff) at = big();
    }
    if (!name.endsWith("/")) found.set(name, { method: d.getUint16(p + 10, true), packed, size: full, at, locked: !!(flags & 1) });
    p += 46 + nl + xl + cl;
  }
  return {
    entries: [...found].map(([name, f]) => ({ name, size: f.size })),
    async read(name) {
      const f = found.get(name);
      if (!f) throw new Error(`“${name}” isn't in it.`);
      if (f.locked) throw new Error("This archive has a password.");
      const h = await read(f.at, 30);
      const hv = new DataView(h.buffer, h.byteOffset, h.byteLength);
      const data = await read(f.at + 30 + hv.getUint16(26, true) + hv.getUint16(28, true), f.packed);
      if (f.method === 0) return data;
      if (f.method === 8) return inflateSync(data, { out: new Uint8Array(f.size) });
      throw new Error("It's packed in a way Ash doesn't know.");
    },
  };
}

/** "Chapter 2" before "Chapter 10". */
const collate = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export const byName = (a: string, b: string) => collate.compare(a, b);

const PICTURE = /\.(jpe?g|jfif|png|gif|webp|avif|bmp)$/i;
export const picturesIn = (p: Pack) => p.entries.map((e) => e.name).filter((n) => PICTURE.test(n) && !/(^|\/)(__MACOSX\/|\._|\.)/.test(n)).sort(byName);

export const typeOf = (name: string) => {
  const e = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return e === "svg" ? "image/svg+xml" : `image/${{ jpg: "jpeg", jfif: "jpeg", ico: "x-icon" }[e] ?? e}`;
};
