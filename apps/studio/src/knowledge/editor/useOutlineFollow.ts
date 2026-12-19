import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { EditorView } from "@codemirror/view";
import type { NoteHeading } from "@bcr/knowledge-core/markdownAnalysis";

type Mode = "edit" | "source" | "read";
function headingPositions(
  scope: Element,
  headings: readonly NoteHeading[],
  body: string,
  mode: Mode,
) {
  const seen: { from: number; top: number }[] = [];
  const editor = scope.querySelector<HTMLElement>(".cm-editor");
  const view = editor && editor.getClientRects().length ? EditorView.findFromDOM(editor) : null;
  if (mode !== "read" && view) {
    // Deferred outline analysis must never address offsets from an older document.
    if (view.state.doc.toString() !== body) return seen;
    for (const heading of headings)
      seen.push({
        from: heading.from,
        top: view.documentTop + view.lineBlockAt(heading.from).top,
      });
  } else {
    for (const node of scope.querySelectorAll('[id^="note-heading-"]')) {
      if (!node.getClientRects().length) continue;
      const from = Number(node.id.slice("note-heading-".length));
      if (Number.isFinite(from)) seen.push({ from, top: node.getBoundingClientRect().top });
    }
  }
  return seen;
}

// The editor scrolls inside CodeMirror; reading scrolls the document including its title.
// Preserve the visible heading and its offset, or the scroll fraction in unstructured notes.
export function useViewPosition(
  host: RefObject<HTMLElement | null>,
  headings: readonly NoteHeading[],
  body: string,
  mode: Mode,
) {
  const saved = useRef<{
    progress: number;
    anchor: { from: number; top: number } | undefined;
  } | null>(null);
  const scroller = () =>
    mode === "read"
      ? host.current?.closest<HTMLElement>(".knowledge-content")
      : host.current?.querySelector<HTMLElement>(".cm-scroller");
  const positions = () =>
    host.current ? headingPositions(host.current, headings, body, mode) : [];
  useLayoutEffect(() => {
    const position = saved.current;
    saved.current = null;
    const element = scroller();
    if (!position || !element) return;
    const restore = () => {
      const { progress, anchor } = position;
      const target = anchor && positions().find((item) => item.from === anchor.from);
      if (target && anchor) element.scrollTop += target.top - anchor.top;
      else element.scrollTop = progress * (element.scrollHeight - element.clientHeight);
    };
    restore();
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  return () => {
    const element = scroller();
    if (!element) return;
    const progress = element.scrollTop / Math.max(1, element.scrollHeight - element.clientHeight);
    const top = element.getBoundingClientRect().top;
    const anchor =
      progress > 0 && progress < 1
        ? positions().find((item) => item.top >= top && item.top < top + element.clientHeight)
        : undefined;
    saved.current = { progress, anchor };
  };
}

/** Source positions remain stable when presentation hides prefixes or headings share text. */
export function useOutlineFollow(
  host: RefObject<HTMLElement | null>,
  headings: readonly NoteHeading[],
  body: string,
  mode: Mode,
) {
  const [current, setCurrent] = useState<number | null>(null);
  useEffect(() => {
    const scope = host.current?.closest(".knowledge-document");
    if (!scope || !headings.length) {
      setCurrent(null);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const seen = headingPositions(scope, headings, body, mode);
      const limit = window.innerHeight * 0.3;
      const above = seen.filter((item) => item.top <= limit);
      const active = above.length
        ? above.reduce((best, item) => (item.top >= best.top ? item : best))
        : seen.reduce<(typeof seen)[number] | null>(
            (best, item) => (!best || item.top < best.top ? item : best),
            null,
          );
      setCurrent(active?.from ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(scope);
    const content = scope.querySelector(".cm-content");
    if (content) resize.observe(content);
    schedule();
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    document.addEventListener("selectionchange", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      document.removeEventListener("scroll", schedule, true);
      document.removeEventListener("selectionchange", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [host, headings, body, mode]);
  return current;
}
