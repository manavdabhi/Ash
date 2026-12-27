import { describe, expect, it } from "vitest";
import type { Video } from "@/bindings/Video";
import { address } from "./players";

const v = (kind: Video["kind"], src: string): Video => ({ id: "x", kind, src, title: "", url: "", color: "" });
const at = (x: Video) => address(x, (p) => `https://asset.localhost/${encodeURIComponent(p)}`, "tauri.localhost");

describe("where videos play", () => {
  it("asks each site for its small player", () => {
    expect(at(v("youtube", "aqz-KE-bpKQ"))).toMatch(/^https:\/\/www\.youtube\.com\/embed\/aqz-KE-bpKQ\?autoplay=1&controls=0/);
    expect(at(v("twitch", "channel=a"))).toBe("https://player.twitch.tv/?channel=a&parent=tauri.localhost&autoplay=true&muted=false");
    expect(at(v("twitch", "clip=B"))).toContain("clips.twitch.tv/embed?clip=B&parent=tauri.localhost");
    expect(at(v("embed", "https://x.test/e"))).toBe("https://x.test/e");
  });
  it("plays files on a page of its own, whatever their names", () => {
    const src = at(v("file", "C:\\Films\\50% & more #1.mkv"))!;
    expect(decodeURIComponent(src.split("#play=")[1])).toBe("https://asset.localhost/C%3A%5CFilms%5C50%25%20%26%20more%20%231.mkv");
  });
  it("leaves the rest to a window", () => expect(at(v("page", "https://x.test/"))).toBeNull());
});
