// HTML paragraphs and PDF text layers can insert or omit whitespace.
// Map UTF-16 boundaries across the entire section, never by searching for the quote.
export function projectTextRange(source: string, target: string, start: number, end: number) {
  if (source.replace(/\s/gu, "") !== target.replace(/\s/gu, "")) return;
  const from = source.slice(0, start).replace(/\s/gu, "").length;
  const to = from + source.slice(start, end).replace(/\s/gu, "").length;
  if (to <= from) return;
  let count = 0,
    left = 0;
  for (let i = 0; i < target.length; i++) {
    if (/\s/u.test(target[i]!)) continue;
    if (count === from) left = i;
    if (++count === to) return { start: left, end: i + 1 };
  }
}
