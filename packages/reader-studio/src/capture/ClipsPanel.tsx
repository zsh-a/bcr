import { useState } from "react";
import type { ReaderBook } from "@bcr/reader-core";
import type { ReaderClip } from "@bcr/react";
import { ArrowUpRight, Network, List } from "lucide-react";
import { currentTxtChapter } from "../content/txtChapters";

export function ClipsPanel({
  book,
  clips,
  onNavigate,
}: {
  book: ReaderBook;
  clips: readonly ReaderClip[];
  onNavigate: () => void;
}) {
  const [term, setTerm] = useState(""),
    [graph, setGraph] = useState(false);
  const visible = clips.filter((c) =>
    [c.title, c.comment, c.quote].join(" ").toLowerCase().includes(term.trim().toLowerCase()),
  );
  const notes = new Map<string, ReaderClip[]>();
  for (const item of visible) {
    const group = notes.get(item.noteId);
    if (group) group.push(item);
    else notes.set(item.noteId, [item]);
  }
  function visit(action: () => void) {
    onNavigate();
    action();
  }
  return (
    <div className="reader-mobile-sheet-scroll rd-clips">
      {clips.length === 0 ? (
        <p>选中正文，点「摘录」保存到知识库。这里会显示这本书关联的笔记。</p>
      ) : (
        <>
          <input
            type="search"
            aria-label="搜索本书摘录"
            placeholder="搜索摘录、批注或笔记标题"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <div className="rd-note-tools">
            <span>
              {notes.size} 篇笔记 · {visible.length} 条摘录
            </span>
            <button type="button" onClick={() => setGraph(!graph)}>
              {graph ? <List size={15} /> : <Network size={15} />}
              {graph ? "摘录列表" : "关联图"}
            </button>
          </div>
          {graph ? (
            <div className="rd-connections">
              <strong>{book.title}</strong>
              {[...notes].map(([id, items]) => (
                <details key={id} open={notes.size === 1}>
                  <summary>
                    {items[0]!.title} · {items.length}
                  </summary>
                  {items.map((item) => (
                    <button key={item.id} onClick={() => visit(item.reveal)}>
                      {item.quote}
                    </button>
                  ))}
                  <button onClick={() => visit(items[0]!.open)}>打开笔记 ↗</button>
                </details>
              ))}
            </div>
          ) : (
            visible.map((c) => (
              <article key={c.id}>
                <small>
                  {currentTxtChapter(book, c.sectionId)?.label ??
                    book.sections.find((s) => s.id === c.sectionId)?.label}{" "}
                  · {new Date(c.savedAt).toLocaleDateString("zh-CN")}
                </small>
                <button className="rd-quote" title="回到原文" onClick={() => visit(c.reveal)}>
                  {c.quote}
                </button>
                {c.comment && <p>{c.comment}</p>}
                <button className="rd-note-link" onClick={() => visit(c.open)}>
                  <ArrowUpRight size={14} />
                  {c.title}
                </button>
              </article>
            ))
          )}
          {!visible.length && <p>没有匹配的摘录</p>}
        </>
      )}
    </div>
  );
}
