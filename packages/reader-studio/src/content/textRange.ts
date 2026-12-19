// Align the non-whitespace characters of a rendered fragment with its source.
// HTML paragraph separators and PDF spacing need not be identical.
export function textRangeProjection(source: string, target: string) {
  const original = source.replace(/\s/gu, "");
  const rendered = target.replace(/\s/gu, "");
  const offsets: number[] = [];
  for (let i = 0; i < target.length; i++) if (!/\s/u.test(target[i]!)) offsets.push(i);

  return (start: number, end: number) => {
    const quote = source.slice(start, end).replace(/\s/gu, "");
    if (!quote) return;
    let from = source.slice(0, start).replace(/\s/gu, "").length;
    if (original !== rendered) {
      // Markdown syntax (heading markers, links, etc.) is absent in the DOM.
      // Pair occurrences in order, rejecting missing or ambiguous matches.
      let mapped = -1;
      let a = original.indexOf(quote);
      let b = rendered.indexOf(quote);
      while (a >= 0 && b >= 0) {
        if (a === from) mapped = b;
        a = original.indexOf(quote, a + 1);
        b = rendered.indexOf(quote, b + 1);
      }
      if (a !== b || mapped < 0) return;
      from = mapped;
    }
    return { start: offsets[from]!, end: offsets[from + quote.length - 1]! + 1 };
  };
}
