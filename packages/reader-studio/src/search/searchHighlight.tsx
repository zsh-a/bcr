import { projectTextRange } from "../content/textRange";
import { normalizeSearchQuery } from "@bcr/reader-core";
import type { ReactNode } from "react";

interface TextMatchRange {
  readonly start: number;
  readonly end: number;
}

/** Find a search match while keeping offsets in the original text node. */
function textMatchRange(value: string, query: string): TextMatchRange | undefined {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery || value.length === 0) return undefined;

  const directQuery = query.trim().replace(/\s+/gu, " ").toLocaleLowerCase();
  const directIndex = value.toLocaleLowerCase().indexOf(directQuery);
  if (directQuery.length > 0 && directIndex >= 0) {
    return { start: directIndex, end: directIndex + directQuery.length };
  }

  // Search normalizes whitespace and Unicode compatibility forms. Build a
  // compact index with source offsets so highlighting never changes content.
  let compact = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let index = 0; index < value.length;) {
    const codePoint = value.codePointAt(index) ?? 0;
    const next = index + (codePoint > 0xffff ? 2 : 1);
    const character = value.slice(index, next);
    index = next;
    if (/\s/u.test(character)) continue;
    const normalized = character.normalize("NFKC").toLocaleLowerCase();
    for (let unitIndex = 0; unitIndex < normalized.length; unitIndex += 1) {
      compact += normalized[unitIndex] ?? "";
      starts.push(index - character.length);
      ends.push(index);
    }
  }
  const compactIndex = compact.indexOf(normalizedQuery);
  if (compactIndex < 0) return undefined;
  return {
    start: starts[compactIndex] ?? 0,
    end: ends[compactIndex + normalizedQuery.length - 1] ?? value.length,
  };
}

/** Match against the source paragraph, then clip marks to the visible page slice. */
export function highlightText(
  value: string,
  query: string,
  from = 0,
  to = value.length,
  currentStart?: number,
): ReactNode {
  const nodes: ReactNode[] = [];
  const first = Math.max(0, Math.min(value.length, from));
  const last = Math.max(first, Math.min(value.length, to));
  let cursor = 0;
  let emitted = first;
  let key = 0;
  while (cursor < last) {
    const match = textMatchRange(value.slice(cursor), query);
    if (match === undefined) break;
    const start = cursor + match.start;
    const end = Math.max(start + 1, cursor + match.end);
    cursor = end;
    if (end <= first) continue;
    if (start >= last) break;
    const visibleStart = Math.max(first, start);
    const visibleEnd = Math.min(last, end);
    if (visibleStart > emitted) nodes.push(value.slice(emitted, visibleStart));
    nodes.push(
      <mark
        data-reader-search-match="true"
        className={start === currentStart ? "is-current" : undefined}
        key={`match-${key++}`}
      >
        {value.slice(visibleStart, visibleEnd)}
      </mark>,
    );
    emitted = visibleEnd;
  }
  if (emitted < last) nodes.push(value.slice(emitted, last));
  return nodes.length > 0 ? nodes : value.slice(first, last);
}

/** Highlight sanitized HTML without interpolating user input into markup. */
export function highlightHtml(
  value: string,
  query: string,
  currentOrdinal?: number,
  citation?: { text: string; start: number },
): string {
  if (!normalizeSearchQuery(query) || typeof DOMParser === "undefined") return value;
  const document = new DOMParser().parseFromString(`<body>${value}</body>`, "text/html");
  const body = document.body;
  if (body === null) return value;
  const walker = document.createTreeWalker(body, 4);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node !== null) {
    const textNode = node as Text;
    if (textNode.parentElement?.closest("mark, script, style") === null) textNodes.push(textNode);
    node = walker.nextNode();
  }
  // Citation text can cross inline elements, headings and paragraphs. Locate
  // matches in the combined text, then split each range across its DOM nodes.
  const source = textNodes.map((textNode) => textNode.data).join("");
  const ranges: TextMatchRange[] = [];
  if (citation) {
    const span = projectTextRange(
      citation.text,
      source,
      citation.start,
      citation.start + query.length,
    );
    if (!span) return value;
    ranges.push(span);
  } else {
    let cursor = 0;
    while (cursor < source.length) {
      const match = textMatchRange(source.slice(cursor), query);
      if (!match) break;
      const start = cursor + match.start;
      const end = cursor + match.end;
      ranges.push({ start, end });
      cursor = end;
    }
  }
  let offset = 0;
  let rangeIndex = 0;
  for (const textNode of textNodes) {
    const start = offset;
    offset += textNode.length;
    while (ranges[rangeIndex] && ranges[rangeIndex]!.end <= start) rangeIndex++;
    const fragment = document.createDocumentFragment();
    let localCursor = 0;
    for (let i = rangeIndex; ranges[i] && ranges[i]!.start < offset; i++) {
      const range = ranges[i]!;
      const from = Math.max(0, range.start - start);
      const to = Math.min(textNode.length, range.end - start);
      if (from >= to) continue;
      fragment.append(document.createTextNode(textNode.data.slice(localCursor, from)));
      const mark = document.createElement("mark");
      mark.setAttribute("data-reader-search-match", "true");
      if (citation || i === currentOrdinal) mark.className = "is-current";
      if (citation) mark.setAttribute("data-reader-citation", "true");
      mark.textContent = textNode.data.slice(from, to);
      fragment.append(mark);
      localCursor = to;
    }
    if (localCursor) {
      fragment.append(document.createTextNode(textNode.data.slice(localCursor)));
      textNode.parentNode?.replaceChild(fragment, textNode);
    }
  }
  return body.innerHTML;
}

// Clip the exact UTF-16 span to this page. Repeated text elsewhere is not a citation.
export function highlightPassage(
  text: string,
  start: number,
  length: number,
  from = 0,
  to = text.length,
) {
  const a = Math.max(from, start),
    b = Math.min(to, start + length);
  if (a >= b) return text.slice(from, to);
  return (
    <>
      {text.slice(from, a)}
      <mark className="is-current" data-reader-search-match="true" data-reader-citation="true">
        {text.slice(a, b)}
      </mark>
      {text.slice(b, to)}
    </>
  );
}
