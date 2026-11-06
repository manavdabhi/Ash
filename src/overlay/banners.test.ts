import { describe, expect, it } from "vitest";
import type { Banner } from "@/bindings/Banner";
import { dequeue, enqueue, type Queued } from "./banners";

const b = (key: string, priority: Banner["priority"] = "normal", title = key): Banner => ({
  key,
  kind: "info",
  title,
  subtitle: null,
  image: null,
  accent: null,
  priority,
  durationMs: 4000,
});

describe("banner queue", () => {
  it("is FIFO within a priority", () => {
    let q: Queued[] = [];
    q = enqueue(q, b("a"), 0);
    q = enqueue(q, b("b"), 1);
    expect(q.map((x) => x.banner.key)).toEqual(["a", "b"]);
  });

  it("puts higher priority first", () => {
    let q: Queued[] = [];
    q = enqueue(q, b("a", "low"), 0);
    q = enqueue(q, b("b", "normal"), 1);
    q = enqueue(q, b("c", "alert"), 2);
    expect(q.map((x) => x.banner.key)).toEqual(["c", "b", "a"]);
  });

  it("coalesces by key, keeping the newest content", () => {
    let q: Queued[] = [];
    q = enqueue(q, b("media", "low", "Song 1"), 0);
    q = enqueue(q, b("media", "low", "Song 2"), 1);
    q = enqueue(q, b("media", "low", "Song 3"), 2);
    expect(q).toHaveLength(1);
    expect(q[0].banner.title).toBe("Song 3");
  });

  it("drops stale low-priority banners", () => {
    let q: Queued[] = [];
    q = enqueue(q, b("old", "low"), 0);
    q = enqueue(q, b("important", "high"), 0);
    const [first, rest] = dequeue(q, 60_000);
    expect(first?.key).toBe("important");
    expect(rest).toHaveLength(0);
  });

  it("returns null when empty", () => {
    expect(dequeue([], 0)[0]).toBeNull();
  });
});
