import { describe, expect, it } from "vitest";
import { isLink } from "./links";

describe("what counts as a link", () => {
  it("takes links as people copy or type them", () => {
    for (const t of ["https://example.com/a?b=1#c", "example.com", " mail.example.co.uk/x ", "http://x.test:8080/", "spotify:track:4uLU6hMCjMI75M1A2tKUQC"]) expect(isLink(t), t).toBe(true);
  });
  it("leaves names alone", () => {
    for (const t of ["", "Notepad", "Google Chrome", "vlc 3.0", "C:\\x.mp4", "v1.2"]) expect(isLink(t), t).toBe(false);
  });
});
