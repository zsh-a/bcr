import { useEffect } from "react";
import type { ReaderBook, ReaderLocator } from "@bcr/reader-core";
import { useReader } from "../state/useReader";
import { markRanges } from "./readingPosition";
import { sectionContentReady } from "../content/readerContent";

export const inks = { amber: "琥珀", mint: "薄荷", rose: "蔷薇" };

export function useReaderMarks(book: ReaderBook, active: boolean) {
  const records = useReader((s) => s.annotationsByBook[book.id]);
  useEffect(() => {
    if (!active || !records?.length || !CSS.highlights) return;
    const root = document.getElementById("reader-content");
    if (!root) return;
    const sections = new Map(book.sections.map((s) => [s.id, s]));
    type Anchor = NonNullable<ReaderLocator["textAnchor"]>;
    const bySection = new Map<string, Map<Anchor, keyof typeof inks>>();
    for (const { locator, color } of records) {
      if (!locator.textAnchor) continue;
      const marks = bySection.get(locator.sectionId) ?? new Map<Anchor, keyof typeof inks>();
      marks.set(locator.textAnchor, color ?? "mint");
      bySection.set(locator.sectionId, marks);
    }
    const render = () => {
      const groups = { amber: new Highlight(), mint: new Highlight(), rose: new Highlight() };
      for (const el of root.querySelectorAll<HTMLElement>(
        ".reader-prose, .reader-pdf-text-layer",
      )) {
        const section = sections.get(
          el.closest<HTMLElement>("[data-reader-section]")?.dataset.readerSection ?? "",
        );
        if (!section || !sectionContentReady(section)) continue;
        const marks = bySection.get(section.id);
        if (!marks) continue;
        for (const { range, anchor } of markRanges(el, section, [...marks.keys()]))
          groups[marks.get(anchor)!].add(range);
      }
      for (const [ink, group] of Object.entries(groups)) CSS.highlights.set("reader-" + ink, group);
    };
    let frame = 0;
    const observer = new MutationObserver((events) => {
      if (
        !events.some(
          (e) =>
            e.target instanceof Element &&
            (e.target.closest("[data-reader-section]") ||
              [...e.addedNodes, ...e.removedNodes].some(
                (node) =>
                  node instanceof Element &&
                  (node.matches("[data-reader-section]") ||
                    node.querySelector("[data-reader-section]")),
              )),
        )
      )
        return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    });
    observer.observe(root, { subtree: true, childList: true });
    render();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const ink of Object.keys(inks)) CSS.highlights.delete("reader-" + ink);
    };
  }, [active, records, book]);
}
