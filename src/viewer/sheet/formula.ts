// Works out formulas, as far as people use them every day. What it doesn't
// know throws `Unknown`, and the number the file came with stays.

export type Value = string | number | boolean | null;
export class Unknown extends Error {}
/** #DIV/0! and the like: a value, as in Excel. */
export class Fault extends Error {}

export interface Cells {
  /** `sheet`: null for the formula's own. */
  get(sheet: string | null, r: number, c: number): Value;
  /** How far a whole column goes. */
  rows(sheet: string | null): number;
}

export const colName = (c: number): string => (c >= 26 ? colName(Math.floor(c / 26) - 1) : "") + String.fromCharCode(65 + (c % 26));
export const colOf = (s: string) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export const nameOf = (r: number, c: number) => `${colName(c)}${r + 1}`;

type Area = { sheet: string | null; r1: number; c1: number; r2: number; c2: number };
type Arg = Value | Area;
const isArea = (a: Arg): a is Area => typeof a === "object" && a !== null;

const TOKEN = /\s*(?:("(?:[^"]|"")*")|((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})(?![\w(.])|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][\w.]*)(\()?|(<=|>=|<>|[-+*/^&=<>%(),;]))/y;

type Tok = { k: "str" | "num" | "ref" | "fn" | "name" | "op"; v: string; sheet?: string | null };

function read(s: string): Tok[] {
  const out: Tok[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length) {
    if (!s.slice(TOKEN.lastIndex).trim()) break;
    const m = TOKEN.exec(s);
    if (!m) throw new Unknown(s);
    if (m[1] !== undefined) out.push({ k: "str", v: m[1].slice(1, -1).replaceAll('""', '"') });
    else if (m[3] !== undefined) out.push({ k: "ref", v: m[3].replaceAll("$", ""), sheet: m[2] ? m[2].slice(0, -1).replace(/^'|'$/g, "").replaceAll("''", "'") : null });
    else if (m[4] !== undefined) out.push({ k: "num", v: m[4] });
    else if (m[5] !== undefined) out.push({ k: m[6] ? "fn" : "name", v: m[5].toUpperCase().replace(/^_XLFN\./, "") });
    else out.push({ k: "op", v: m[7] });
  }
  return out;
}

export const num = (v: Value): number => {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === "") return 0;
  const n = Number(v);
  if (Number.isNaN(n)) throw new Fault("#VALUE!");
  return n;
};
const str = (v: Value) => (v === null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : typeof v === "number" ? String(Number(v.toPrecision(15))) : v);
const yes = (v: Value) => (typeof v === "string" ? v.toUpperCase() === "TRUE" : !!v);
const sane = (n: number) => {
  if (!Number.isFinite(n)) throw new Fault("#NUM!");
  return n;
};

function compare(a: Value, b: Value): number {
  if (a === null) a = typeof b === "string" ? "" : 0;
  if (b === null) b = typeof a === "string" ? "" : 0;
  if (typeof a === typeof b) {
    const [x, y] = typeof a === "string" ? [a.toLowerCase(), (b as string).toLowerCase()] : [Number(a), Number(b)];
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const rank = (v: Value) => (typeof v === "number" ? 0 : typeof v === "string" ? 1 : 2);
  return rank(a) - rank(b);
}

/** ">5", "<>x", "app*" as in COUNTIF. */
function meets(want: Value): (v: Value) => boolean {
  if (typeof want !== "string") return (v) => v !== null && compare(v, want) === 0;
  const m = /^(<=|>=|<>|=|<|>)?(.*)$/s.exec(want)!;
  const op = m[1] ?? "=";
  const n = m[2].trim() !== "" && !Number.isNaN(Number(m[2])) ? Number(m[2]) : m[2];
  if (typeof n === "string" && /[*?]/.test(n) && (op === "=" || op === "<>")) {
    const re = new RegExp(`^${n.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "is");
    return (v) => (typeof v === "string" && re.test(v)) === (op === "=");
  }
  return (v) => {
    if (op === "=" && n === "") return v === null || v === "";
    if (op === "<>") return compare(v, n) !== 0;
    if (v === null || typeof v !== typeof n) return false;
    const c = compare(v, n);
    return op === "=" ? c === 0 : op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
  };
}

const DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
export const dateOf = (n: number) => new Date(EPOCH + Math.round(n * DAY));
const serial = (y: number, m: number, d: number) => (Date.UTC(y, m, d) - EPOCH) / DAY;

export function evaluate(formula: string, cells: Cells): Value {
  const toks = read(formula.replace(/^=/, ""));
  let p = 0;
  const peek = (v: string) => toks[p]?.k === "op" && toks[p].v === v;
  const eat = (v: string) => (peek(v) ? (p++, true) : false);
  const need = (v: string) => {
    if (!eat(v)) throw new Unknown(formula);
  };
  // Nothing is worked out in the branch that isn't taken.
  let idle = 0;

  const one = (a: Arg): Value => {
    if (!isArea(a)) return a;
    if (a.r1 !== a.r2 || a.c1 !== a.c2) throw new Unknown("an area where one cell belongs");
    return idle ? 0 : cells.get(a.sheet, a.r1, a.c1);
  };
  const list = (a: Arg): Value[] => {
    if (!isArea(a)) return [a];
    const out: Value[] = [];
    if (idle) return out;
    const last = Math.min(a.r2, cells.rows(a.sheet) - 1);
    for (let r = a.r1; r <= last; r++) for (let c = a.c1; c <= a.c2; c++) out.push(cells.get(a.sheet, r, c));
    return out;
  };
  const numbers = (args: Arg[]) => args.flatMap((a) => (isArea(a) ? list(a).filter((v): v is number => typeof v === "number") : [num(a)]));

  const CALL: Record<string, (a: Arg[]) => Arg> = {
    SUM: (a) => numbers(a).reduce((x, y) => x + y, 0),
    PRODUCT: (a) => numbers(a).reduce((x, y) => x * y, 1),
    AVERAGE: (a) => {
      const n = numbers(a);
      if (!n.length) throw new Fault("#DIV/0!");
      return n.reduce((x, y) => x + y, 0) / n.length;
    },
    MIN: (a) => numbers(a).reduce((x, y) => Math.min(x, y), Infinity) as number,
    MAX: (a) => numbers(a).reduce((x, y) => Math.max(x, y), -Infinity) as number,
    MEDIAN: (a) => {
      const n = numbers(a).sort((x, y) => x - y);
      if (!n.length) throw new Fault("#NUM!");
      return n.length % 2 ? n[(n.length - 1) / 2] : (n[n.length / 2 - 1] + n[n.length / 2]) / 2;
    },
    COUNT: (a) => a.flatMap(list).filter((v) => typeof v === "number").length,
    COUNTA: (a) => a.flatMap(list).filter((v) => v !== null && v !== "").length,
    COUNTBLANK: (a) => a.flatMap(list).filter((v) => v === null || v === "").length,
    COUNTIF: ([a, w]) => list(a).filter(meets(one(w))).length,
    SUMIF: ([a, w, s]) => {
      const [test, sum] = [meets(one(w)), list(s ?? a)];
      return list(a).reduce<number>((n, v, i) => n + (test(v) && typeof sum[i] === "number" ? (sum[i] as number) : 0), 0);
    },
    AVERAGEIF: ([a, w, s]) => {
      const [test, sum] = [meets(one(w)), list(s ?? a)];
      const n = list(a).flatMap((v, i) => (test(v) && typeof sum[i] === "number" ? [sum[i] as number] : []));
      if (!n.length) throw new Fault("#DIV/0!");
      return n.reduce((x, y) => x + y, 0) / n.length;
    },
    SUMPRODUCT: (a) => {
      const all = a.map(list);
      return all[0].reduce<number>((n, _, i) => n + all.reduce((x, l) => x * (typeof l[i] === "number" ? (l[i] as number) : 0), 1), 0);
    },
    AND: (a) => a.flatMap(list).every(yes),
    OR: (a) => a.flatMap(list).some(yes),
    NOT: ([a]) => !yes(one(a)),
    TRUE: () => true,
    FALSE: () => false,
    ROUND: ([a, d]) => rounded(num(one(a)), num(one(d ?? 0)), Math.round),
    ROUNDUP: ([a, d]) => rounded(num(one(a)), num(one(d ?? 0)), Math.ceil),
    ROUNDDOWN: ([a, d]) => rounded(num(one(a)), num(one(d ?? 0)), Math.floor),
    ABS: ([a]) => Math.abs(num(one(a))),
    INT: ([a]) => Math.floor(num(one(a))),
    MOD: ([a, b]) => {
      const [x, y] = [num(one(a)), num(one(b))];
      if (!y) throw new Fault("#DIV/0!");
      return x - y * Math.floor(x / y);
    },
    SQRT: ([a]) => sane(Math.sqrt(num(one(a)))),
    POWER: ([a, b]) => sane(num(one(a)) ** num(one(b))),
    PI: () => Math.PI,
    LEN: ([a]) => str(one(a)).length,
    LEFT: ([a, n]) => str(one(a)).slice(0, num(one(n ?? 1))),
    RIGHT: ([a, n]) => {
      const c = num(one(n ?? 1));
      return c ? str(one(a)).slice(-c) : "";
    },
    MID: ([a, s, n]) => str(one(a)).substr(num(one(s)) - 1, num(one(n))),
    UPPER: ([a]) => str(one(a)).toUpperCase(),
    LOWER: ([a]) => str(one(a)).toLowerCase(),
    TRIM: ([a]) => str(one(a)).trim().replace(/ +/g, " "),
    CONCAT: (a) => a.flatMap(list).map(str).join(""),
    CONCATENATE: (a) => a.map((x) => str(one(x))).join(""),
    TEXTJOIN: ([d, e, ...a]) => a.flatMap(list).map(str).filter((s) => s || !yes(one(e))).join(str(one(d))),
    TODAY: () => {
      const d = new Date();
      return serial(d.getFullYear(), d.getMonth(), d.getDate());
    },
    DATE: ([y, m, d]) => serial(num(one(y)), num(one(m)) - 1, num(one(d))),
    YEAR: ([a]) => dateOf(num(one(a))).getUTCFullYear(),
    MONTH: ([a]) => dateOf(num(one(a))).getUTCMonth() + 1,
    DAY: ([a]) => dateOf(num(one(a))).getUTCDate(),
    ROW: ([a]) => {
      if (!a || !isArea(a)) throw new Unknown("ROW()");
      return a.r1 + 1;
    },
    COLUMN: ([a]) => {
      if (!a || !isArea(a)) throw new Unknown("COLUMN()");
      return a.c1 + 1;
    },
    INDEX: ([a, r, c]) => {
      if (!isArea(a)) throw new Unknown("INDEX");
      let [y, x] = [num(one(r)), c === undefined ? 0 : num(one(c))];
      if (c === undefined && a.r1 === a.r2) [y, x] = [1, y];
      if (c === undefined && a.c1 === a.c2) x = 1;
      if (y < 1 || x < 1 || a.r1 + y - 1 > a.r2 || a.c1 + x - 1 > a.c2) throw y < 1 || x < 1 ? new Unknown("INDEX") : new Fault("#REF!");
      return { sheet: a.sheet, r1: a.r1 + y - 1, r2: a.r1 + y - 1, c1: a.c1 + x - 1, c2: a.c1 + x - 1 };
    },
    MATCH: ([w, a, t]) => match(one(w), list(a), t === undefined ? 1 : num(one(t))) + 1,
    VLOOKUP: ([w, a, c, near]) => {
      if (!isArea(a)) throw new Unknown("VLOOKUP");
      const i = match(one(w), list({ ...a, c2: a.c1 }), near === undefined || yes(one(near)) ? 1 : 0);
      const col = a.c1 + num(one(c)) - 1;
      if (col > a.c2) throw new Fault("#REF!");
      return { sheet: a.sheet, r1: a.r1 + i, r2: a.r1 + i, c1: col, c2: col };
    },
  };
  const rounded = (n: number, d: number, how: (x: number) => number) => {
    const k = 10 ** d;
    return (Math.sign(n) * how(Number((Math.abs(n) * k).toPrecision(15)))) / k;
  };
  const match = (w: Value, l: Value[], t: number) => {
    let i = -1;
    if (t === 0) i = l.findIndex(typeof w === "string" ? meets(`=${w}`) : (v) => v !== null && compare(v, w) === 0);
    else for (let n = 0; n < l.length && l[n] !== null && (t > 0 ? compare(l[n], w) <= 0 : compare(l[n], w) >= 0); n++) i = n;
    if (i < 0) throw new Fault("#N/A");
    return i;
  };

  /** A part that may go wrong without spoiling the rest. */
  const branch = (take: boolean): Arg => {
    if (take) return expr();
    idle++;
    try {
      return expr();
    } finally {
      idle--;
    }
  };
  const skipTo = () => {
    let deep = 0;
    for (; p < toks.length; p++) {
      const t = toks[p];
      if (t.k === "fn" || (t.k === "op" && t.v === "(")) deep++;
      if (t.k === "op" && t.v === ")") {
        if (!deep) return;
        deep--;
      }
      if (!deep && t.k === "op" && (t.v === "," || t.v === ";")) return;
    }
  };
  const comma = () => eat(",") || eat(";");

  function atom(): Arg {
    const t = toks[p++];
    if (!t) throw new Unknown(formula);
    if (t.k === "num") return Number(t.v);
    if (t.k === "str") return t.v;
    if (t.k === "ref") {
      const [a, b] = t.v.split(":");
      const cell = (s: string) => /^([A-Za-z]+)(\d*)$/.exec(s)!;
      const [, ac, ar] = cell(a);
      const [, bc, br] = cell(b ?? a);
      const [r1, r2] = ar ? [Number(ar) - 1, Number(br) - 1] : [0, Infinity];
      const [c1, c2] = [colOf(ac), colOf(bc)];
      return { sheet: t.sheet ?? null, r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) };
    }
    if (t.k === "name") {
      if (t.v === "TRUE" || t.v === "FALSE") return t.v === "TRUE";
      throw new Unknown(t.v);
    }
    if (t.k === "op" && t.v === "(") {
      const v = expr();
      need(")");
      return v;
    }
    if (t.k !== "fn") throw new Unknown(formula);
    if (t.v === "IF") {
      const cond = yes(one(expr()));
      need(",");
      const a = one(branch(cond && !idle));
      const b = comma() ? one(branch(!cond && !idle)) : false;
      need(")");
      return cond ? a : b;
    }
    if (t.v === "IFERROR" || t.v === "IFNA") {
      let v: Value = null;
      let bad = false;
      try {
        v = one(expr());
      } catch (e) {
        if (!(e instanceof Fault)) throw e;
        bad = true;
        skipTo();
      }
      need(",");
      const b = one(branch(bad && !idle));
      need(")");
      return bad ? b : v;
    }
    const f = CALL[t.v];
    if (!f) throw new Unknown(t.v);
    const args: Arg[] = [];
    if (!peek(")")) do args.push(expr());
    while (comma());
    need(")");
    if (idle) return 0;
    const v = f(args);
    if (v === Infinity || v === -Infinity) return 0;
    return v;
  }
  function post(): Arg {
    let v = atom();
    while (eat("%")) v = num(one(v)) / 100;
    return v;
  }
  function sign(): Arg {
    if (eat("-")) return -num(one(sign()));
    if (eat("+")) return sign();
    return post();
  }
  function pow(): Arg {
    let a = sign();
    while (eat("^")) a = idle ? 0 : sane(num(one(a)) ** num(one(sign())));
    return a;
  }
  function mul(): Arg {
    let a = pow();
    for (;;) {
      if (eat("*")) a = num(one(a)) * num(one(pow()));
      else if (eat("/")) {
        const b = num(one(pow()));
        if (!b && !idle) throw new Fault("#DIV/0!");
        a = idle ? 0 : num(one(a)) / b;
      } else return a;
    }
  }
  function add(): Arg {
    let a = mul();
    for (;;) {
      if (eat("+")) a = num(one(a)) + num(one(mul()));
      else if (eat("-")) a = num(one(a)) - num(one(mul()));
      else return a;
    }
  }
  function join(): Arg {
    let a = add();
    while (eat("&")) a = str(one(a)) + str(one(add()));
    return a;
  }
  function expr(): Arg {
    let a = join();
    for (;;) {
      const op = ["=", "<>", "<=", ">=", "<", ">"].find((o) => peek(o));
      if (!op) return a;
      p++;
      const c = compare(one(a), one(join()));
      a = op === "=" ? c === 0 : op === "<>" ? c !== 0 : op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
    }
  }
  const v = one(expr());
  if (p < toks.length) throw new Unknown(formula);
  return typeof v === "number" ? Number(v.toPrecision(15)) : v;
}
