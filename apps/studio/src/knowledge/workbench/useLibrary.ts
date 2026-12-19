import { useState, useMemo } from "react";
import { searchKnowledge } from "@bcr/knowledge-core/retrieval";
import type { KnowledgeNote } from "@bcr/knowledge-core/model";
import type { WorkbenchState } from "./workbench";

export function useLibrary(
  notes: readonly KnowledgeNote[],
  records: Record<string, KnowledgeNote>,
  workbench: WorkbenchState,
) {
  const [summary, setSummary] = useState(false),
    [tag, setTag] = useState(""),
    [collection, setCollection] = useState(""),
    [query, setQuery] = useState(""),
    [view, setView] = useState<"all" | "favorites" | "recent">("all");
  const listed = useMemo(() => {
    if (view === "favorites") {
      const favorites = new Set(workbench.favorites);
      return notes.filter((note) => favorites.has(note.id));
    }
    if (view === "recent")
      return workbench.recent.flatMap((id) => (Object.hasOwn(records, id) ? [records[id]!] : []));
    return notes;
  }, [notes, records, view, workbench.favorites, workbench.recent]);
  const filtered = useMemo(() => {
    const scoped = tag ? listed.filter((item) => item.tags.includes(tag)) : listed;
    // The unfiltered tree needs no retrieval scan, score allocation or sort on saves.
    if (!query.trim() && !collection) return scoped;
    const matches = searchKnowledge(scoped, query, {
      collectionId: collection,
      limit: notes.length,
    }).hits.map(({ note }) => note);
    if (view === "recent" && !query.trim()) {
      const positions = new Map(workbench.recent.map((id, index) => [id, index]));
      matches.sort((a, b) => (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0));
    }
    return matches;
  }, [listed, tag, query, collection, notes.length, view, workbench.recent]);

  function clearFilters() {
    setTag("");
    setSummary(false);
    setQuery("");
    setCollection("");
    setView("all");
  }
  return {
    summary,
    setSummary,
    tag,
    setTag,
    query,
    setQuery,
    collection,
    setCollection,
    view,
    setView,
    filtered,
    listed,
    clearFilters,
  };
}
