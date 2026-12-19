import { useState } from "react";
import { ArrowUpRight, BookOpen } from "lucide-react";
import { useNavigation } from "@bcr/react";
import { assessExcerpt } from "@bcr/research-core";
import type { KnowledgeNote } from "@bcr/knowledge-core/model";

type Sources = KnowledgeNote["citations"];

function Source({
  item,
  preview,
  search,
}: {
  preview: boolean;
  item: Sources[number];
  search: Parameters<typeof assessExcerpt>[1];
}) {
  const navigation = useNavigation();
  const status = assessExcerpt(item, search);
  const anchor = item.citation;
  const quote = anchor ? anchor.exact.slice(anchor.hit.start, anchor.hit.end) : item.text;
  const title =
    item.source && item.source !== item.title ? item.source + " · " + item.title : item.title;
  return (
    <div className="knowledge-source">
      <details>
        <summary title={title}>
          <BookOpen size={15} />
          <span>
            {title}
            {preview && <small>{quote.slice(0, 120)}</small>}
          </span>
        </summary>
        <blockquote>{quote}</blockquote>
        <small>{status.label}</small>
      </details>
      <a
        href={status.route}
        onClick={(event) => {
          if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
            return;
          event.preventDefault();
          navigation.navigate(status.route);
        }}
      >
        回到原文
        <ArrowUpRight size={14} />
      </a>
    </div>
  );
}

export function NoteSources({
  citations,
  search,
}: {
  citations: Sources;
  search: Parameters<typeof assessExcerpt>[1];
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="knowledge-citations" aria-label="来源与引用">
      <Source
        preview={expanded}
        key={citations.at(-1)!.id}
        item={citations.at(-1)!}
        search={search}
      />
      {citations.length > 1 && (
        <>
          <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "收起来源" : "查看全部来源 · " + citations.length}
          </button>
          {expanded &&
            citations
              .slice(0, -1)
              .reverse()
              .map((item, i) => (
                <Source preview item={item} key={item.id + ":" + i} search={search} />
              ))}
        </>
      )}
    </section>
  );
}
