// What the Ask card's buttons say to the model. Small local models need plain,
// one-step instructions, so Ash picks the language itself.

const COMMON = new Set("the a an is are was were be to of and in on for with you i me my your it this that please have has do did not can will what how when where why hello hi thanks yes no from at we they he she".split(" "));

/** Mostly Latin letters with enough everyday English words. */
export function looksEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return true;
  const latin = letters.filter((c) => /[A-Za-z]/.test(c)).length;
  if (latin / letters.length < 0.8) return false;
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  // A word or two says little: take it as English.
  if (words.length < 3) return true;
  return words.filter((w) => COMMON.has(w)).length / words.length >= 0.15;
}

export function translatePrompt(text: string): string {
  const to = looksEnglish(text) ? "Hindi" : "English";
  return `Translate this text to ${to}. Reply with only the ${to} translation:`;
}
