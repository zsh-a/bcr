import { currentTxtChapter } from "../content/txtChapters";
import { useSectionContent } from "../content/useSectionContent";
import { memo, useMemo, useLayoutEffect, useEffect, useRef, useState } from "react";
import { searchTextRanges, type ReaderSection } from "@bcr/reader-core";
import { highlightHtml, highlightText, highlightPassage } from "../search/searchHighlight";
import { useReader } from "../state/useReader";

/** Publication content never subscribes to scroll progress. */
export const SectionView = memo(function SectionView(props: {
  section: ReaderSection;
  searchQuery: string;
  active?: boolean;
  virtualized?: boolean;
}) {
  const root = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(props.section.order < 2 || props.active === true);
  const [height, setHeight] = useState(360);
  useEffect(() => {
    const element = root.current;
    if (props.active || props.virtualized || !element || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (!entry.isIntersecting && element.offsetHeight > 0) setHeight(element.offsetHeight);
        setVisible(entry.isIntersecting);
      },
      { root: element.closest(".reader-reading-scroll"), rootMargin: "1600px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [props.active, props.virtualized]);
  const mounted = props.virtualized || visible || props.active;
  const content = useSectionContent(props.section, mounted === true);
  const citation = useReader((state) =>
    state.citation?.sectionId === props.section.id && state.citation.bookId === state.activeBookId
      ? state.citation
      : null,
  );
  const query = citation?.snippet ?? props.searchQuery;
  const heading = useReader((state) => {
    const book = state.library.find((b) => b.id === state.activeBookId);
    return (
      !!book &&
      book.source.format === "txt" &&
      currentTxtChapter(book, props.section.id)?.sectionId === props.section.id
    );
  });
  const currentStart = useReader((state) => {
    if (citation) return citation.matchStart;
    const hit = state.searchHits[state.searchActiveIndex];
    return hit?.bookId === state.activeBookId &&
      hit?.bookId === state.searchBookId &&
      hit.sectionId === props.section.id
      ? hit.matchStart
      : undefined;
  });
  const currentOrdinal = useMemo(
    () =>
      citation || currentStart === undefined
        ? undefined
        : searchTextRanges(props.section.text, query, 10000).findIndex(
            (range) => range.start === currentStart,
          ),
    [props.section.text, query, currentStart, citation],
  );
  useLayoutEffect(() => {
    if ((props.section.textRange || props.section.contentInfo) && content.ready)
      root.current?.dispatchEvent(new Event("bcr-reader-content-ready", { bubbles: true }));
  }, [props.section, content.ready]);
  const html = useMemo(
    () =>
      props.section.html === undefined
        ? undefined
        : highlightHtml(
            props.section.html,
            query,
            currentOrdinal,
            citation ? { text: props.section.text, start: citation.matchStart } : undefined,
          ),
    [props.section.html, props.section.text, query, currentOrdinal, citation],
  );
  const firstHeading = html
    ?.match(/^\s*<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/iu)?.[2]
    ?.replace(/<[^>]+>/gu, "")
    .trim();
  const text = useMemo(
    () =>
      html === undefined
        ? citation
          ? highlightPassage(props.section.text, citation.matchStart, citation.matchLength)
          : highlightText(props.section.text, query, 0, props.section.text.length, currentStart)
        : null,
    [html, props.section.text, query, currentStart, citation],
  );
  return (
    <section
      ref={root}
      style={mounted && content.ready ? undefined : { height }}
      className="reader-section"
      data-reader-section={props.section.id}
      data-reader-section-index={props.section.order}
      data-reader-content-ready={content.ready ? "true" : "false"}
    >
      {mounted && !content.ready && (
        <div className="reader-section-body" role="status" style={{ gridColumn: "1 / -1" }}>
          {content.error ?? "正在加载正文…"}
          {content.error && (
            <button type="button" onClick={content.retry}>
              重试
            </button>
          )}
        </div>
      )}
      {mounted && content.ready && (
        <>
          <div className="reader-section-index">
            {String(props.section.order + 1).padStart(2, "0")}
          </div>
          <div className="reader-section-body">
            {firstHeading !== props.section.label && (
              <div className="reader-section-label">{props.section.label}</div>
            )}
            {props.section.kind === "image" && props.section.imageUrl ? (
              <img
                className="reader-section-image"
                src={props.section.imageUrl}
                alt={props.section.imageAlt ?? props.section.label}
                loading="lazy"
                decoding="async"
              />
            ) : html ? (
              <div
                className="reader-prose"
                data-chapter-heading={heading || undefined}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <p className="reader-prose" data-chapter-heading={heading || undefined}>
                {text}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
});
