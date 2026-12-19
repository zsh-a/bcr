import { useRef, type ReactNode } from "react";
import { IconButton, ResourceViews } from "@bcr/react";
import { X } from "lucide-react";
import type { KnowledgeNote } from "@bcr/knowledge-core/model";
import { type NoteAnalysis } from "@bcr/knowledge-core/markdownAnalysis";
import { NoteRelations } from "../relations/NoteRelations";
import type { Relations } from "../relations";
import type { KnowledgeStore } from "@bcr/knowledge-core/store";
import { useOutlineFollow } from "./useOutlineFollow";

/** One optional context panel with outline, links, and editable properties. */
export function NoteContext({
  note,
  store,
  canLink,
  analysis,
  relations,
  onReveal,
  onOpen,
  className = "",
  view,
  onViewChange,
  properties,
  attachments,
  attachmentCount = 0,
  onClose,
  body,
  mode,
}: {
  note: KnowledgeNote;
  store: KnowledgeStore;
  canLink: boolean;
  analysis: NoteAnalysis;
  relations: Relations;
  onReveal: (offset: number) => void;
  onOpen: (target: string, offset?: number) => void;
  /** Additional styles for a host panel. */
  className?: string;
  view: "outline" | "links" | "properties" | "attachments";
  onViewChange: (view: "outline" | "links" | "properties" | "attachments") => void;
  properties: ReactNode;
  attachments?: ReactNode;
  attachmentCount?: number;
  onClose: () => void;
  body: string;
  mode: "edit" | "source" | "read";
}) {
  const host = useRef<HTMLElement>(null);
  const { headings } = analysis;
  const current = useOutlineFollow(host, headings, body, mode);

  return (
    <aside ref={host} className={`knowledge-context ${className}`.trim()} aria-label="笔记上下文">
      <div className="knowledge-context-top">
        <ResourceViews
          label="笔记信息视图"
          views={[
            { id: "outline", label: "大纲", count: headings.length },
            {
              id: "links",
              label: "链接",
              count: (relations.incoming.get(note.id)?.length ?? 0) + analysis.links.length,
            },
            { id: "properties", label: "属性" },
            { id: "attachments", label: "附件", count: attachmentCount },
          ]}
          value={view}
          onValueChange={onViewChange}
        />
        <IconButton
          label="关闭笔记信息"
          className="knowledge-context-close"
          size="sm"
          onClick={onClose}
        >
          <X size={15} />
        </IconButton>
      </div>
      <div
        className="knowledge-context-panel"
        aria-label={
          view === "outline"
            ? "笔记大纲"
            : view === "links"
              ? "笔记链接"
              : view === "attachments"
                ? "笔记附件"
                : "笔记属性"
        }
      >
        {view === "outline" && (
          <section className="knowledge-context-section">
            {headings.length ? (
              headings.map((heading) => (
                <button
                  type="button"
                  key={heading.from}
                  disabled={body !== note.body}
                  data-depth={heading.depth}
                  title={heading.text}
                  className={current === heading.from ? "is-current" : undefined}
                  aria-current={current === heading.from ? "location" : undefined}
                  onClick={() => onReveal(heading.from)}
                >
                  {heading.text}
                </button>
              ))
            ) : (
              <p className="knowledge-context-empty" title="添加 Markdown 标题，整理文章结构。">
                无大纲标题
              </p>
            )}
          </section>
        )}
        {view === "links" && (
          <NoteRelations
            index={relations}
            note={note}
            links={analysis.links}
            onOpen={onOpen}
            store={store}
            canLink={canLink}
          />
        )}
        {view === "properties" && properties}
        {view === "attachments" && attachments}
      </div>
    </aside>
  );
}
