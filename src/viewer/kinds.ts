// Which of the Viewer's rooms a file belongs in.

export type Kind = "pdf" | "comic" | "epub" | "sheet" | "text" | "markdown" | "word" | "slides" | "image" | "media" | "archive" | "font" | "web" | "other";

const BY: Record<Exclude<Kind, "other">, string> = {
  pdf: "pdf",
  comic: "cbz cbr cb7 cbt",
  epub: "epub",
  sheet: "xlsx xlsm xls xlsb ods csv tsv",
  markdown: "md markdown mdx",
  word: "docx docm",
  slides: "pptx pptm ppsx",
  image: "png jpg jpeg jfif gif webp avif bmp svg ico apng heic heif tif tiff jxl psd ai raw cr2 cr3 nef arw dng tga dds",
  media: "mp4 webm mkv mov m4v ogv mp3 m4a aac flac wav ogg oga opus weba",
  archive: "zip rar 7z tar gz tgz bz2 xz jar apk",
  font: "ttf otf woff woff2",
  web: "html htm xhtml",
  text: "txt log json jsonc json5 xml yml yaml toml ini cfg conf env properties js mjs cjs jsx ts tsx css scss less py rb go rs c h cpp hpp cc cs java kt swift php pl lua r sql sh bash ps1 psm1 bat cmd vue svelte dart scala tex bib srt vtt ass ics vcf eml rtf reg gitignore editorconfig dockerfile makefile diff patch csproj sln gradle lock",
};

const KIND = new Map<string, Kind>(Object.entries(BY).flatMap(([k, list]) => list.split(" ").map((e) => [e, k as Kind])));

export const kindOf = (ext: string, name = ""): Kind => KIND.get(ext || name.toLowerCase()) ?? "other";

/** Pictures the page can draw by itself; the others come from Windows. */
export const DRAWS = new Set("png jpg jpeg jfif gif webp avif bmp svg ico apng".split(" "));
export const SOUNDS = new Set("mp3 m4a aac flac wav ogg oga opus weba".split(" "));

export const KIND_NAME: Record<Kind, string> = {
  pdf: "PDF",
  comic: "Comic",
  epub: "Book",
  sheet: "Table",
  text: "Text",
  markdown: "Markdown",
  word: "Document",
  slides: "Slides",
  image: "Picture",
  media: "Media",
  archive: "Archive",
  font: "Font",
  web: "Web page",
  other: "File",
};

/** Is it text after all? (No NUL in the first few thousand bytes, and little that isn't UTF-8.) */
export function looksLikeText(b: Uint8Array): boolean {
  const s = b.subarray(0, 8192);
  if (!s.length) return true;
  if ((s[0] === 0xff && s[1] === 0xfe) || (s[0] === 0xfe && s[1] === 0xff)) return true;
  if (s.includes(0)) return false;
  const text = new TextDecoder("utf-8").decode(s);
  let odd = 0;
  for (const c of text) if (c === "\ufffd" || (c < " " && !"\n\r\t\f\x1b".includes(c))) odd++;
  return odd / text.length < 0.03;
}

export interface Decoded {
  text: string;
  /** How to write it back the same way. */
  coding: "utf-8" | "utf-8-bom" | "utf-16le" | "utf-16be" | "windows-1252";
  crlf: boolean;
}

export function decode(b: Uint8Array): Decoded {
  let coding: Decoded["coding"] = "utf-8";
  let text: string;
  if (b[0] === 0xff && b[1] === 0xfe) coding = "utf-16le";
  else if (b[0] === 0xfe && b[1] === 0xff) coding = "utf-16be";
  else if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) coding = "utf-8-bom";
  if (coding === "utf-8") {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      coding = "windows-1252";
      text = new TextDecoder("windows-1252").decode(b);
    }
  } else text = new TextDecoder(coding === "utf-8-bom" ? "utf-8" : coding).decode(b);
  const crlf = text.includes("\r\n");
  return { text: crlf ? text.replaceAll("\r\n", "\n") : text, coding, crlf };
}

const HIGH = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

export function encode(d: Decoded): Uint8Array {
  const text = d.crlf ? d.text.replaceAll("\n", "\r\n") : d.text;
  if (d.coding === "utf-8") return new TextEncoder().encode(text);
  if (d.coding === "utf-8-bom") return new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(text)]);
  if (d.coding === "windows-1252") {
    const out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      const h = HIGH.indexOf(text[i]);
      if (h >= 0) out[i] = 0x80 + h;
      else if (c < 256) out[i] = c;
      // Something this old way of writing has no letter for.
      else return new TextEncoder().encode(text);
    }
    return out;
  }
  const out = new Uint8Array(text.length * 2 + 2);
  const v = new DataView(out.buffer);
  const little = d.coding === "utf-16le";
  v.setUint16(0, 0xfeff, little);
  for (let i = 0; i < text.length; i++) v.setUint16(i * 2 + 2, text.charCodeAt(i), little);
  return out;
}
