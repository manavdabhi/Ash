import { describe, expect, it } from "vitest";
import { decode, encode, kindOf, looksLikeText } from "./kinds";

describe("files", () => {
  it("find their room", () => {
    expect(kindOf("pdf")).toBe("pdf");
    expect(kindOf("cbr")).toBe("comic");
    expect(kindOf("", "Dockerfile")).toBe("text");
    expect(kindOf("xyz")).toBe("other");
  });
  it("are written back just as they were", () => {
    const all: number[][] = [[...new TextEncoder().encode("a\r\nü€\r\n")], [0xef, 0xbb, 0xbf, 104, 105], [0xff, 0xfe, 104, 0, 0xac, 0x20], [0xfe, 0xff, 0, 104], [99, 97, 102, 0xe9, 0x80], []];
    for (const b of all) expect([...encode(decode(new Uint8Array(b)))]).toEqual(b);
    expect(decode(new Uint8Array([99, 97, 102, 0xe9])).text).toBe("café");
  });
  it("tell text from the rest", () => {
    expect(looksLikeText(new TextEncoder().encode("hello\n"))).toBe(true);
    expect(looksLikeText(new Uint8Array([77, 90, 0, 3]))).toBe(false);
  });
});
