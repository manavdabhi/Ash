import { describe, expect, it } from "vitest";
import { looksEnglish, translatePrompt } from "./ask";

describe("which way to translate", () => {
  it("knows English", () => {
    expect(looksEnglish("Please send me the file tomorrow morning.")).toBe(true);
    expect(looksEnglish("Good morning")).toBe(true);
    expect(looksEnglish("42")).toBe(true);
  });
  it("knows what isn't", () => {
    expect(looksEnglish("कल सुबह मुझे फ़ाइल भेज देना")).toBe(false);
    expect(looksEnglish("kal subah mujhe file bhej dena")).toBe(false);
    expect(looksEnglish("Bonjour, je voudrais réserver une table")).toBe(false);
  });
  it("says it plainly", () => {
    expect(translatePrompt("See you at the station")).toContain("to Hindi");
    expect(translatePrompt("मैं आ रहा हूँ")).toContain("to English");
  });
});
