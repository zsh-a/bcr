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
  const color = ["#36675f", "#9a5439", "#465771", "#7c6947", "#76536a"][
    book.title.charCodeAt(0) % 5
  ];
  return (
    <span aria-hidden="true" ref={ref} className="shelf-cover" style={{ backgroundColor: color }}>
      {book.coverUrl ? (
        <img src={book.coverUrl} loading="lazy" alt="" />
      ) : (
        <>
          <b>{book.title}</b>
          <svg viewBox="0 0 140 70" preserveAspectRatio="none">
            {Array.from({ length: 9 }, (_, i) => (
              <path
                key={i}
                d={`M-8 ${32 + i * 6} Q25 ${-8 + i * 3},65 ${27 + i * 5} T150 ${6 + i * 6}`}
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
