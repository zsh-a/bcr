import { Fragment, useState } from "react";
import { MessageSquarePlus, ChevronRight, X } from "lucide-react";
import { percentageForLocator, type ReaderBook, type ReaderAnnotation } from "@bcr/reader-core";
import { useResearchCapture, type ReaderClip } from "@bcr/react";
import { currentTxtChapter } from "../content/txtChapters";
import { reader } from "../state/store";
import { ReaderRecordEditor } from "../library/ReaderRecordEditor";

export function AnnotationPanel({
  book,
  annotations,
  clips,
  onNavigate,
  onAnnotate,
  onCapture,
  onClips,
}: {
  book: ReaderBook;
  annotations: readonly ReaderAnnotation[];
  clips: readonly ReaderClip[];
  onNavigate: () => void;
  onAnnotate: () => void;
  onCapture: (items: ReaderAnnotation[]) => void;
  onClips: () => void;
}) {
  const [term, setTerm] = useState(""),
    [filter, setFilter] = useState("");
  const [choosing, setChoosing] = useState(false),
    [selected, setSelected] = useState(new Set<string>());
  const research = useResearchCapture();
  const group = (a: ReaderAnnotation) =>
    currentTxtChapter(book, a.locator.sectionId)?.label ?? a.label;
  const order = new Map(book.sections.map((s, i) => [s.id, i]));
  const sorted = [...annotations].sort(
    (a, b) =>
      (order.get(a.locator.sectionId) ?? 0) - (order.get(b.locator.sectionId) ?? 0) ||
      (a.locator.textAnchor?.start ?? 0) - (b.locator.textAnchor?.start ?? 0),
  );
  const chosen = sorted.filter((a) => selected.has(a.id));
  const filtered = sorted.filter(
    (a) =>
      (!choosing || a.locator.textAnchor) &&
      (!filter || a.color === filter || group(a) === filter) &&
      [group(a), a.note, a.locator.textAnchor?.exact]
        .join(" ")
        .toLocaleLowerCase()
        .includes(term.trim().toLocaleLowerCase()),
  );
  return (
    <div className="reader-mobile-sheet-scroll">
      {!choosing && (
        <button
          className="ui-btn"
          onClick={() => {
            onNavigate();
            onAnnotate();
          }}
        >
          添加阅读笔记
        </button>
      )}
      {annotations.length > 0 ? (
        <div className="reader-mobile-saved-list rd-annotations">
          <input
            type="search"
            aria-label="搜索本书笔记"
            placeholder="搜索原文和批注"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          {research && annotations.some((a) => a.locator.textAnchor) && (
            <div className="rd-note-tools">
              <button
                type="button"
                onClick={() => {
                  setChoosing(!choosing);
                  setSelected(new Set());
                }}
              >
                {choosing ? "取消多选" : "多选摘录"}
              </button>
              {choosing && (
                <button
                  type="button"
                  disabled={!chosen.length}
                  onClick={() => {
                    onNavigate();
                    onCapture(chosen);
                    setChoosing(false);
                    setSelected(new Set());
                  }}
                >
                  保存到知识库 · {chosen.length}
                </button>
              )}
            </div>
          )}
          <div className="reader-mark-filters">
            <select
              aria-label="筛选标记与笔记"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">全部标记与笔记</option>
              <option value="amber">琥珀色</option>
              <option value="mint">薄荷色</option>
              <option value="rose">蔷薇色</option>
              {Array.from(new Map(annotations.map((a) => [group(a), group(a)])), ([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => exportAnnotations(book, annotations)}>
              导出全部
            </button>
          </div>
          {!filtered.length && <p>没有匹配的标记</p>}
          {filtered.map((annotation, i) => {
            const chapter = group(annotation);
            const captured = clips.some(
              (c) =>
                c.sectionId === annotation.locator.sectionId &&
                c.start === annotation.locator.textAnchor?.start &&
                c.quote === annotation.locator.textAnchor?.exact,
            );
            return (
              <Fragment key={annotation.id}>
                {(i === 0 || group(filtered[i - 1]!) !== chapter) && <h4>{chapter}</h4>}
                <div className="reader-mobile-saved-row" data-ink={annotation.color}>
                  {choosing ? (
                    <label className="rd-select-quote">
                      <input
                        type="checkbox"
                        aria-label={"选择摘录 " + annotation.label}
                        checked={selected.has(annotation.id)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (!next.delete(annotation.id)) next.add(annotation.id);
                          setSelected(next);
                        }}
                      />
                      <span>{annotation.locator.textAnchor?.exact}</span>
                    </label>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="reader-mobile-saved-item"
                        onClick={() => {
                          reader.openAnnotation(book.id, annotation.id);
                          onNavigate();
                        }}
                      >
                        <MessageSquarePlus className="reader-icon" />
                        <span>
                          {captured && <strong className="rd-saved">已摘录到知识库</strong>}
                          {annotation.locator.textAnchor && (
                            <small>{annotation.locator.textAnchor.exact}</small>
                          )}
                          {annotation.note && <small>{annotation.note}</small>}
                        </span>
                        <ChevronRight className="reader-icon" />
                      </button>
                      {research && annotation.locator.textAnchor && (
                        <button
                          className="reader-mark-add"
                          aria-label="摘录到知识库"
                          onClick={() => {
                            onNavigate();
                            onCapture([annotation]);
                          }}
                        >
                          ＋
                        </button>
                      )}
                      <ReaderRecordEditor bookId={book.id} record={annotation} />
                      <button
                        type="button"
                        className="reader-mobile-saved-remove"
                        aria-label={`移除笔记 ${annotation.label}`}
                        onClick={() => reader.removeAnnotation(book.id, annotation.id)}
                      >
                        <X className="reader-icon" />
                      </button>
                    </>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
      ) : clips.length ? (
        <button type="button" className="rd-view-clips" onClick={onClips}>
          查看知识库中的 {clips.length} 条摘录 →
        </button>
      ) : (
        <p className="knowledge-empty-reader">选中正文，即可标记或批注。</p>
      )}
    </div>
  );
}
function exportAnnotations(book: ReaderBook, annotations: readonly ReaderAnnotation[]) {
  const text = [...annotations]
    .sort((a, b) => percentageForLocator(book, a.locator) - percentageForLocator(book, b.locator))
    .map((item) =>
      [
        "## " + item.label,
        item.locator.textAnchor?.exact
          .split("\n")
          .map((line) => "> " + line)
          .join("\n"),
        item.note,
      ]
        .filter(Boolean)
        .join("\n\n"),
    )
    .join("\n\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["# " + book.title + "\n\n" + text], { type: "text/markdown" }),
  );
  a.download = book.title + " · 读书笔记.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
