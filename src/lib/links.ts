/** Does this look like a link, rather than the name of something? */
export function isLink(text: string): boolean {
  const t = text.trim();
  if (/\s/.test(t) || t.length > 4096) return false;
  return /^https?:\/\/\S+\.\S+$/i.test(t) || /^spotify:\w+:\w+$/.test(t) || /^([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(t);
}
