import { ArrowUpRight, Ellipsis, Quote } from "lucide-react";
import type { ReaderBook, ReaderProgress } from "@bcr/reader-core";
import { useMemo } from "react";
import { BookCover } from "./BookCover";
import { currentTxtChapter } from "../content/txtChapters";
import { activity } from "../insights/activity";
import { useClips } from "../capture/useClips";
import { percent } from "../reading/readerPresentation";

export function ReadingDesk({
  book,
  progress,
  onOpen,
  onMenu,
  onClose,
}: {
  book: ReaderBook;
  progress: ReaderProgress | undefined;
  onOpen: () => void;
  onMenu: (trigger: HTMLElement) => void;
  onClose: () => void;
}) {
  const id = progress?.locator.sectionId;
  const chapter =
    currentTxtChapter(book, id ?? null)?.label ?? book.sections.find((s) => s.id === id)?.label;
  const days = useMemo(activity, []);
  const clips = useClips();
  const latest = clips[0];
  const activeDays = days.filter((d) => d.count > 0).length;
  const value = progress?.percentage ?? 0;
  return (
    <div className="rd-desk">
      <section aria-label="继续阅读" className="reader-resume-strip">
        <button
          type="button"
          className="reader-resume"
          onClick={onOpen}
          aria-label={"继续阅读 " + book.title + " · " + percent(value)}
        >
          <BookCover book={book} />
          <span>
            <small>
              继续阅读 <ArrowUpRight size={15} />
            </small>
            <strong>{book.title}</strong>
            <span>
              {chapter && chapter !== book.title && (book.source.format !== "txt" || value > 0)
                ? chapter
                : book.author || book.source.format.toUpperCase()}
            </span>
            <span className="rd-progress">
              <progress max={1} value={value} />
              {percent(value)}
            </span>
          </span>
        </button>
        <button
          className="rd-resume-menu"
          aria-label={"读物操作：" + book.title}
          onClick={(e) => onMenu(e.currentTarget)}
        >
          <Ellipsis size={18} />
        </button>
      </section>
      {activeDays > 0 && (
        <aside className="rd-footprint" aria-label="阅读足迹">
          <header>
            <strong>阅读足迹</strong>
            <span>近 12 周 · {activeDays} 天</span>
          </header>
          <div className="rd-days">
            {days.map((d) => (
              <i
                key={d.label}
                data-level={Math.min(4, Math.ceil(Math.sqrt(d.count)))}
                title={d.label + " · " + d.count + " 个活跃分钟"}
              />
            ))}
          </div>
          <footer>
            <span>{days[0]!.label.slice(5)}</span>
            <span>今天</span>
          </footer>
        </aside>
      )}
      {latest && (
        <button
          className="rd-latest"
          type="button"
          onClick={() => {
            onClose();
            latest.open();
          }}
        >
          <Quote size={15} />
          最近摘录<span>{latest.quote}</span>
          <small>{latest.title}</small>
          <ArrowUpRight size={15} />
        </button>
      )}
    </div>
  );
}
