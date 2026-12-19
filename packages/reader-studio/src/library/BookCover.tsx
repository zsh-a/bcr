import type { ReaderBook } from "@bcr/reader-core";
import { useEffect, useRef, useState } from "react";
import { PdfProgressThumbnail } from "../navigation/ReaderProgressScrubber";
import { formatBadge } from "../reading/readerPresentation";

export function BookCover({ book }: { book: ReaderBook }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const pdf = book.source.format === "pdf";
  useEffect(() => {
    if (!pdf || !ref.current) return;
    const observer = new IntersectionObserver(([item]) => setVisible(!!item?.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [pdf]);
  const colors = ["#305b51", "#9a5439", "#425672", "#706044", "#73536a", "#365e73", "#713e38"];
  const seed = Array.from(book.title).reduce(
    (sum, char) => (sum * 31 + char.codePointAt(0)!) >>> 0,
    0,
  );
  const color = colors[seed % colors.length];
  return (
    <span aria-hidden="true" ref={ref} className="shelf-cover" style={{ backgroundColor: color }}>
      {book.coverUrl ? (
        <img src={book.coverUrl} loading="lazy" alt="" />
      ) : (
        <>
          <b>{book.title}</b>
          <svg viewBox="0 0 140 70" preserveAspectRatio="none">
            {seed % 3 === 0 && <circle cx="92" cy="29" r="19" fill="currentColor" opacity=".55" />}
            {Array.from({ length: 9 }, (_, i) => (
              <path
                key={i}
                d={
                  seed % 3 === 1
                    ? `M10 80 A${55 + i * 5} ${55 + i * 5} 0 0 1 155 ${35 - i * 5}`
                    : `M-8 ${32 + i * 6} Q25 ${-8 + i * 3},65 ${27 + i * 5} T150 ${6 + i * 6}`
                }
                fill="none"
                stroke="currentColor"
                strokeWidth=".8"
              />
            ))}
          </svg>
          <small>{formatBadge(book.source.format)}</small>
          {pdf && visible && (
            <PdfProgressThumbnail visible book={book} pageNumber={1} width={156} height={210} />
          )}
        </>
      )}
    </span>
  );
}
