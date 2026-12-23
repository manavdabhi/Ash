// A small calculator for the Ask bar: "1500 x 12%", "12% of 1500",
// "(4+5)^2 / 3", "2,500.50 - 10%". Returns null for anything that isn't maths.

type Tok = { t: "n"; v: number } | { t: "o"; v: string };

function tokens(src: string): Tok[] | null {
  const s = src
    .toLowerCase()
    .replace(/,(?=\d{2,3}(\D|$))/g, "")
    .replace(/[×✕]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/(\d|%|\))\s*x\s*(?=[\d(.])/g, "$1*")
    .replace(/%\s*of\b/g, "%*")
    .replace(/[=?\s]+$/, "");
  const out: Tok[] = [];
  const re = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|([-+*/^()%]))/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return s.slice(i).trim() ? null : out;
    out.push(m[1] ? { t: "n", v: parseFloat(m[1]) } : { t: "o", v: m[2] });
    i = re.lastIndex;
  }
  return out;
}

export function calculate(src: string): number | null {
  if (src.length > 200) return null;
  const toks = tokens(src);
  // One lone number (or none, or no operator) isn't a calculation.
  if (!toks || !toks.some((t) => t.t === "n") || !toks.some((t, i) => t.t === "o" && (i > 0 || t.v === "("))) return null;
  let i = 0;
  const peek = () => toks[i];
  const op = (v: string) => peek()?.t === "o" && peek().v === v && (i++, true);

  // A trailing % keeps track, so "200 + 10%" means 220 as on a phone.
  type V = { v: number; pct: boolean };
  const atom = (): V => {
    if (op("(")) {
      const v = sum();
      if (!op(")")) throw 0;
      return { v, pct: false };
    }
    const t = toks[i++];
    if (!t || t.t !== "n") throw 0;
    return { v: t.v, pct: false };
  };
  const post = (): V => {
    let a = atom();
    while (op("%")) a = { v: a.v / 100, pct: true };
    return a;
  };
  const unary = (): V => {
    if (op("-")) {
      const a = unary();
      return { v: -a.v, pct: a.pct };
    }
    if (op("+")) return unary();
    const a = post();
    return op("^") ? { v: a.v ** unary().v, pct: false } : a;
  };
  const product = (): V => {
    let a = unary();
    for (;;) {
      if (op("*")) a = { v: a.v * unary().v, pct: false };
      else if (op("/")) a = { v: a.v / unary().v, pct: false };
      else return a;
    }
  };
  function sum(): number {
    let a = product().v;
    for (;;) {
      const plus = op("+");
      if (!plus && !op("-")) return a;
      const b = product();
      const d = b.pct ? a * b.v : b.v;
      a = plus ? a + d : a - d;
    }
  }
  try {
    const v = sum();
    return i === toks.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export function formatNumber(n: number): string {
  const r = Number(n.toPrecision(12));
  return Math.abs(r) >= 1e15 || (r !== 0 && Math.abs(r) < 1e-6) ? String(r) : r.toLocaleString("en-US", { maximumFractionDigits: 8 });
}
