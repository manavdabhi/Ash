// The typewriter's paper: breaks text into lines the way a page would, and
// finds places on it. Pure maths; measuring is passed in, so it can be tested.

export interface Row {
  /** Where the row starts in the text, and where it ends (without the newline). */
  start: number;
  end: number;
}

export type Measure = (s: string) => number;

/** Break at spaces; a word longer than a whole line is cut. */
export function wrap(text: string, width: number, measure: Measure): Row[] {
  const rows: Row[] = [];
  let from = 0;
  for (const line of text.split("\n")) {
    let start = from;
    const stop = from + line.length;
    while (start < stop) {
      const end = fit(text, start, stop, width, measure);
      rows.push({ start, end });
      start = end;
    }
    if (line.length === 0) rows.push({ start: from, end: from });
    from = stop + 1;
  }
  return rows;
}

/** How far a row starting here gets. Spaces at its end may hang over the edge. */
function fit(text: string, start: number, stop: number, width: number, measure: Measure): number {
  if (measure(text.slice(start, stop).trimEnd()) <= width) return stop;
  let lo = start + 1;
  let hi = stop;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(text.slice(start, mid)) <= width) lo = mid;
    else hi = mid - 1;
  }
  let end = lo;
  if (text[end] === " ") {
    while (end < stop && text[end] === " ") end++;
    return end;
  }
  const space = text.lastIndexOf(" ", end - 1);
  if (space >= start) return space + 1;
  // Never between the halves of an emoji.
  const c = text.charCodeAt(end);
  if (end > start + 1 && c >= 0xdc00 && c <= 0xdfff) end--;
  return end;
}

/** The row a caret is on. Where a line wrapped, that's the start of the next one. */
export function rowAt(rows: Row[], index: number): number {
  let i = 0;
  while (i + 1 < rows.length && rows[i + 1].start <= index) i++;
  return i;
}

/** The place in the text nearest to `x` on a row. */
export function indexAt(text: string, row: Row, x: number, measure: Measure): number {
  let best = row.start;
  let dist = Infinity;
  for (let i = row.start; i <= row.end; i++) {
    const c = text.charCodeAt(i);
    if (i > row.start && c >= 0xdc00 && c <= 0xdfff) continue;
    const d = Math.abs(measure(text.slice(row.start, i)) - x);
    if (d > dist) break;
    dist = d;
    best = i;
  }
  return best;
}
