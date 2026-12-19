import type { ReaderBook } from "@bcr/reader-core";
import { useEffect, useRef, useState } from "react";
import { PdfProgressThumbnail } from "../navigation/ReaderProgressScrubber";

export function BookCover({ book }: { book: ReaderBook }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const cover = book.shelf?.cover ?? book.coverUrl;
  const pdf = !cover && book.source.format === "pdf";
  useEffect(() => {
    if (!pdf || !ref.current) return;
    const observer = new IntersectionObserver(([item]) => setVisible(!!item?.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [pdf]);
  const colors = [
    "#21473f",
    "#a14332",
    "#293f61",
    "#594139",
    "#56384b",
    "#23536a",
    "#803e49",
    "#3d5040",
  ];
  const seed = Array.from(book.title).reduce(
    (sum, char) => (sum * 31 + char.codePointAt(0)!) >>> 0,
    0,
  );
  const color = colors[seed % colors.length];
  return (
    <span
      aria-hidden="true"
      ref={ref}
      className="shelf-cover"
      data-long={book.title.length > 10 || undefined}
      style={{ backgroundColor: color }}
    >
      {cover ? (
        <img src={cover} loading="lazy" alt="" />
      ) : (
        <>
          <b>{book.title}</b>
          <svg viewBox="0 0 160 134" preserveAspectRatio="xMidYMax slice" fill="none">
            <circle cx={seed % 2 ? 112 : 47} cy="43" r="25" fill="#f6c579" opacity=".93" />
            {(seed >>> 8) % 3 === 0 ? (
              <g>
                <path d="M0 97L65 30L160 90V134H0Z" fill="#101f22" opacity=".8" />
                <path d="M0 116L124 52L160 94V134H0Z" fill="#f6d8a8" opacity=".65" />
                <path d="M0 80L160 128V134H0Z" fill="#172126" />
              </g>
            ) : (
              Array.from({ length: 18 }, (_, i) => (
                <path
                  key={i}
                  d={
                    (seed >>> 8) % 3 === 1
                      ? `M-24 ${52 + i * 5} Q36 ${96 + i * 6} 82 ${59 + i * 4} T192 ${39 + i * 6}`
                      : `M${i * 8 - 118} 151 A76 92 0 0 1 ${i * 8 + 34} 151`
                  }
                  stroke="#fae6c5"
                  strokeWidth="1.2"
                  opacity={0.96 - i * 0.027}
                />
              ))
            )}
          </svg>
          {book.author && <small>{book.author}</small>}
          {pdf && visible && (
            <PdfProgressThumbnail visible book={book} pageNumber={1} width={156} height={210} />
          )}
        </>
      )}
    </span>
  );
}
