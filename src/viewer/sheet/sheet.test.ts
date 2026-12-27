import { describe, expect, it } from "vitest";
import { Book, readCsv, Sheet, shift, writeCsv } from "./book";
import { show } from "./format";
import { colName, colOf, evaluate, Fault, Unknown, type Value } from "./formula";

const grid: Value[][] = [
  ["Item", "Price", "Count", null],
  ["Pen", 2.5, 4, true],
  ["Book", 12, 2, null],
  ["Bag", 30, 1, null],
];
const calc = (f: string) => evaluate(f, { get: (_, r, c) => grid[r]?.[c] ?? null, rows: () => 4 });

describe("formulas", () => {
  it("reckon", () => {
    const all: [string, Value][] = [
      ["=1+2*3^2", 19], ["=-2^2", 4], ["=(1+2)*3", 9], ["=10%*50", 5], ['="a"&1+1', "a2"], ["=0.1+0.2", 0.3],
      ["=SUM(B2:B4)", 44.5], ["=SUM(B:B)", 44.5], ["=sum($B$2,B3,1)", 15.5], ["=AVERAGE(C2:C4)", 7 / 3], ["=MAX(B2:C4)", 30], ["=COUNT(A1:C4)", 6], ["=COUNTA(A1:D4)", 13],
      ['=IF(B2>2,"dear","cheap")', "dear"], ["=IF(B2>2,1,1/0)", 1], ["=IFERROR(1/0,7)", 7], ["=IFERROR(B2/0,\"-\")&\"x\"", "-x"], ['=SUMIF(A2:A4,"B*",B2:B4)', 42], ['=COUNTIF(B2:B4,">10")', 2],
      ['=VLOOKUP("Book",A2:C4,2,FALSE)', 12], ["=INDEX(A2:C4,3,1)", "Bag"], ['=MATCH("Bag",A2:A4,0)', 3], ["=ROUND(2.345,2)", 2.35], ["=ROUND(-2.5,0)", -3], ["=MOD(-1,3)", 2],
      ['=LEFT("Hello",2)&RIGHT("Hello",1)', "Heo"], ["=AND(TRUE,1>0)", true], ["=SUMPRODUCT(B2:B4,C2:C4)", 64], ["=YEAR(DATE(2026,12,27))", 2026], ["=D4+1", 1], ["=Sheet2!A1&'My one'!B2", "Item2.5"],
    ];
    for (const [f, v] of all) typeof v === "number" ? expect(calc(f), f).toBeCloseTo(v, 9) : expect(calc(f), f).toBe(v);
  });
  it("say what's wrong, or that they don't know", () => {
    expect(() => calc("=1/0")).toThrow(Fault);
    expect(() => calc('="x"*2')).toThrow(Fault);
    for (const f of ["=XLOOKUP(1,A1:A2,B1:B2)", "=MyName*2", "=A1:B2", "=1+", "={1,2}"]) expect(() => calc(f), f).toThrow(Unknown);
  });
  it("move along when copied", () => {
    expect(shift("A1+$B$2+C$3*SUM(D4:E5)", 1, 1)).toBe("B2+$B$2+D$3*SUM(E5:F6)");
    expect(shift('LOG10(A1)&"A1"&\'Q1 A1\'!B2', 1, 0)).toBe('LOG10(A2)&"A1"&\'Q1 A1\'!B3');
    expect([colName(0), colName(25), colName(26), colName(702), colOf("AAA"), colOf("z")]).toEqual(["A", "Z", "AA", "AAA", 702, 25]);
  });
});

describe("numbers", () => {
  it("are shown as the table wants", () => {
    const all: [number, string, string][] = [
      [1234.5, "#,##0.00", "1,234.50"], [0.256, "0.0%", "25.6%"], [-5, "#,##0;(#,##0)", "(5)"], [1234567, '"₹"#,##0', "₹1,234,567"], [12, "[$€-407] #,##0.00", "€ 12.00"], [46383, "d/m/yyyy", "27/12/2026"], [46383.75, "dd mmm yy h:mm AM/PM", "27 Dec 26 6:00 PM"],
      [0.5, "h:mm", "12:00"], [1.5, "[h]:mm", "36:00"], [3, "General", "3"], [0.1 + 0.2, "", "0.3"], [7, "000", "007"], [1.005, "0.00", "1.01"], [5, '0 "pcs"', "5 pcs"], [0, '0;-0;"-"', "-"],
    ];
    for (const [n, f, s] of all) expect(show(n, f), `${n} ${f}`).toBe(s);
  });
});

describe("a table you change", () => {
  const book = () => {
    const b = new Book();
    const s = new Sheet("One");
    s.put(0, 0, { v: 2 });
    s.put(1, 0, { v: 3 });
    s.put(2, 0, { v: 5, f: "A1+A2" });
    s.put(3, 0, { v: 99, f: "STRANGE(A9)" });
    s.put(4, 0, { v: 10, f: "A3*2" });
    b.sheets = [s];
    return b;
  };
  it("works out what depends on it, and only that", () => {
    const b = book();
    b.change(0, [{ r: 0, c: 0, cell: b.understand("10", b.sheets[0].get(0, 0)) }]);
    expect([2, 3, 4].map((r) => b.value(0, r, 0))).toEqual([13, 99, 26]);
    b.change(0, [{ r: 1, c: 0, cell: b.understand("=A3", undefined) }]);
    expect(String(b.value(0, 2, 0))).toBe("#REF!");
    b.undo();
    b.undo();
    expect([2, 4].map((r) => b.value(0, r, 0))).toEqual([5, 10]);
    b.undo(true);
    expect(b.value(0, 4, 0)).toBe(26);
  });
  it("understands what's typed", () => {
    const b = book();
    expect(b.understand("1,250.5", undefined)).toEqual({ v: 1250.5, s: undefined });
    expect(b.understand("12%", undefined)?.v).toBe(0.12);
    expect(b.understand("007", undefined)?.v).toBe("007");
    expect(b.understand("", undefined)).toBeNull();
    b.styles = [{ format: "d/m/yyyy" }];
    expect(b.understand("27/12/2026", { v: 1, s: 0 })?.v).toBe(46383);
  });
  it("writes a CSV back as it was", () => {
    for (const t of ['a,b\n1,"x, y"\n007,"say ""hi"""\n', "a;b;c\n1,5;2;3", '"a","b"\n"1","2"\n', "one\ntwo\n"]) {
      const { book: b, look } = readCsv(t, "t");
      expect(writeCsv(b, look)).toBe(t);
    }
  });
});
