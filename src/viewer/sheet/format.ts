// Shows a number the way the table wants it.

import { dateOf, type Value } from "./formula";

/** The formats every table may use without spelling them out. */
export const BUILT_IN: Record<number, string> = {
  1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 14: "d/m/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "d/m/yyyy h:mm",
  37: "#,##0;(#,##0)", 38: "#,##0;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 49: "@",
};

const bare = (f: string) => f.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, "");
export const isDate = (f: string) => /[ymdhs]/i.test(bare(f)) && !/general/i.test(f);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = (n: number) => String(n).padStart(2, "0");

function date(n: number, f: string): string {
  const d = dateOf(n);
  const pm = /AM\/PM|A\/P/i.test(f);
  const h = d.getUTCHours();
  const parts = f.match(/"[^"]*"|\\.|\[h+\]|\[[^\]]*\]|AM\/PM|A\/P|y+|m+|d+|h+|s+(?:\.0+)?|./gi) ?? [];
  let time = false;
  return parts
    .map((p, i) => {
      const c = p[0].toLowerCase();
      if (p[0] === '"') return p.slice(1, -1);
      if (p[0] === "\\") return p[1];
      if (/^\[h+\]$/i.test(p)) return (time = true), String(Math.floor(n * 24));
      if (p[0] === "[") return "";
      if (/^A/i.test(p) && pm && p.includes("/")) return h < 12 ? "AM" : "PM";
      if (c === "y") return p.length > 2 ? String(d.getUTCFullYear()) : two(d.getUTCFullYear() % 100);
      if (c === "d") return p.length > 3 ? DAYS[d.getUTCDay()] : p.length === 3 ? DAYS[d.getUTCDay()].slice(0, 3) : p.length === 2 ? two(d.getUTCDate()) : String(d.getUTCDate());
      if (c === "h") {
        time = true;
        const x = pm ? h % 12 || 12 : h;
        return p.length > 1 ? two(x) : String(x);
      }
      if (c === "s") return two(d.getUTCSeconds());
      if (c === "m") {
        // Minutes after hours or before seconds, else months.
        const next = parts.slice(i + 1).find((x) => /^[a-z]/i.test(x));
        if ((time && p.length < 3) || (next && /^s/i.test(next) && p.length < 3)) return (time = false), p.length > 1 ? two(d.getUTCMinutes()) : String(d.getUTCMinutes());
        const m = d.getUTCMonth();
        return p.length > 3 ? MONTHS[m] : p.length === 3 ? MONTHS[m].slice(0, 3) : p.length === 2 ? two(m + 1) : String(m + 1);
      }
      return p === "_" || p === "*" ? "" : p;
    })
    .join("");
}

const plain = (n: number) => {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const a = Math.abs(n);
  return a !== 0 && (a < 1e-6 || a >= 1e15) ? n.toExponential(4).replace(/\.?0+e/, "e") : String(Number(n.toPrecision(10)));
};

export function show(v: Value, format = "General"): string {
  if (v === null) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  if (!format || /^general$/i.test(format) || format === "@") return plain(v);
  const some = format.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  let f = some[0];
  let minus = v < 0 ? "-" : "";
  if (v < 0 && some[1]) [f, minus] = [some[1], ""];
  else if (v === 0 && some[2] !== undefined) f = some[2];
  if (/^general$/i.test(bare(f))) return plain(v);
  if (isDate(f)) return date(v, f);
  const b = bare(f);
  const m = /[#0?](?:[#0?,]*[#0?])?(?:\.[#0?]*)?(?:E[+-]0+)?/i.exec(b);
  // `$` and words around the number.
  const words = (s: string) => s.replace(/\[\$([^\]-]*)[^\]]*\]/g, "$1").replace(/\[[^\]]*\]/g, "").replace(/"([^"]*)"/g, "$1").replace(/\\(.)/g, "$1").replace(/_./g, " ").replace(/\*./g, "");
  if (!m) return minus + words(f).trim();
  let n = Math.abs(v);
  if (b.includes("%")) n *= 100;
  const core = m[0];
  if (/,+$/.test(b.slice(m.index).replace(/[^#0?,.].*$/, "")) && !core.endsWith(",")) n /= 1000 ** (/,+$/.exec(b.slice(m.index).replace(/[^#0?,.].*$/, ""))![0].length || 0);
  const after = /\.([#0?]*)/.exec(core)?.[1] ?? "";
  let s: string;
  if (/E/i.test(core)) s = n.toExponential(after.length).replace(/e([+-])(\d)$/, "E$10$2").replace("e", "E");
  else {
    const must = after.replace(/[^0]/g, "").length;
    // 1.005 is 1.01 to people, whatever the computer thinks.
    s = Number(n.toPrecision(15)).toLocaleString("en-US", { minimumFractionDigits: must, maximumFractionDigits: after.length, useGrouping: core.includes(",") });
    const least = core.split(".")[0].replace(/[^0]/g, "").length;
    if (least > 1) s = s.padStart(least + (s.includes(".") ? s.length - s.indexOf(".") : 0), "0");
    if (!least && s.startsWith("0.")) s = s.slice(1);
  }
  const at = f.indexOf(core.charAt(0), Math.max(0, f.search(/[#0?]/)));
  const end = f.length - 1 - [...f].reverse().findIndex((c) => /[#0?]/.test(c));
  return minus + words(f.slice(0, at)).trimStart() + s + words(f.slice(end + 1)).trimEnd();
}
