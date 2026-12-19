import { withTextCitation } from "@bcr/core";
import { citationRoute } from "@bcr/research-core";
import { newNote, same, type KnowledgeNote } from "@bcr/knowledge-core/model";
import type { KnowledgeStore } from "@bcr/knowledge-core/store";
import { withKnowledgeHistory } from "@bcr/knowledge-core/stateTransitions";
import type { CaptureReceipt, NoteCapture } from "@bcr/react";
import { draftStorageKey } from "../knowledge/editor/draft";

export async function destinations(store: KnowledgeStore, bookId: string) {
  await store.flush();
  const notes = Object.values(store.getSnapshot().notes);
  const counts = new Map<string, number>();
  for (const { title } of notes) counts.set(title, (counts.get(title) ?? 0) + 1);
  return notes
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ id, title, citations, path, body }) => ({
      id,
      title:
        (title || "未命名笔记") +
        (path
          ? " · " + path
          : (counts.get(title) ?? 0) > 1
            ? " · " + (body.trim().slice(0, 20) || id.slice(0, 8))
            : ""),
      lastUsed: citations.reduce((time, c) => {
        if (c.savedAt <= time || !c.route.startsWith("/reader?")) return time;
        return new URLSearchParams(c.route.slice(8)).get("book") === bookId ? c.savedAt : time;
      }, 0),
    }))
    .sort((a, b) => b.lastUsed - a.lastUsed);
}

export async function recordCapture(
  store: KnowledgeStore,
  navigate: (href: string) => void,
  capture: NoteCapture,
  targetId?: string,
): Promise<CaptureReceipt> {
  const { title, route, text, summary = text, source, note = "", citation } = capture;
  const local = citationRoute(route);
  if (!local) throw new Error("来源链接无效");
  const excerpt = {
    id: crypto.randomUUID(),
    documentId: local,
    title: capture.sourceTitle ?? title,
    source,
    text,
    note,
    route: citation ? withTextCitation(local, citation) : local,
    savedAt: Date.now(),
    ...(citation ? { citation, owner: local.split("?")[0]!.slice(1) } : {}),
  };
  const entry = newNote(title.slice(0, 500));
  const id = targetId ?? entry.id;
  function guard() {
    store.assertNoteWritable(id);
    if (localStorage.getItem(draftStorageKey(id)))
      throw new Error("目标笔记有未保存的草稿，请先处理草稿");
  }
  let before: KnowledgeNote | undefined;
  let saved: KnowledgeNote | undefined;
  // Choose the base inside the queue so consecutive excerpts cannot overwrite one another.
  try {
    await store.update((state) => {
      guard();
      before = state.notes[id];
      if (targetId && !before) throw new Error("笔记已移除，请重新选择");
      const base = before ?? entry;
      const quote = summary
        .split("\n")
        .map((line) => "> " + line)
        .join("\n");
      saved = {
        ...base,
        body: [base.body, quote, note.trim()].filter(Boolean).join("\n\n"),
        citations: [...base.citations, excerpt],
        updatedAt: Date.now(),
      };
      return withKnowledgeHistory(
        state,
        { ...state, notes: { ...state.notes, [id]: saved } },
        "摘录前版本",
      );
    });
  } catch (error) {
    // A failed acknowledgement can follow a successful write. Reload before allowing retry.
    if (!saved) throw error;
    await store.flush();
    if (!same(store.getSnapshot().notes[id], saved)) throw error;
  }
  return {
    title: saved!.title || "未命名笔记",
    open: () => navigate("/knowledge?note=" + id),
    undo: () =>
      store.update((state) => {
        guard();
        if (!same(state.notes[id], saved))
          throw new Error("笔记已变化，无法撤销，请打开笔记核对。");
        const notes = { ...state.notes };
        if (before) notes[id] = { ...before, updatedAt: Date.now() };
        else delete notes[id];
        return withKnowledgeHistory(state, { ...state, notes }, "撤销摘录");
      }),
  };
}
