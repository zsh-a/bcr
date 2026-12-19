import { withTextCitation } from "@bcr/core";
import { citationRoute } from "@bcr/research-core";
import { newNote, same, type KnowledgeNote } from "@bcr/knowledge-core/model";
import type { KnowledgeStore } from "@bcr/knowledge-core/store";
import { withKnowledgeHistory } from "@bcr/knowledge-core/stateTransitions";
import type { ReaderClip, CaptureReceipt, NoteCapture } from "@bcr/react";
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
  input: NoteCapture | readonly NoteCapture[],
  targetId?: string,
): Promise<CaptureReceipt> {
  const entries: readonly NoteCapture[] = Array.isArray(input) ? input : [input];
  if (!entries.length) throw new Error("请选择要保存的摘录");
  const title = entries[0]!.title;
  const excerpts = entries.map((capture) => {
    const { title, route, text, source, note = "", citation } = capture;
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
    return excerpt;
  });
  const content = entries
    .map(({ text, summary = text, note = "" }) =>
      [
        summary
          .split("\n")
          .map((line) => "> " + line)
          .join("\n"),
        note.trim(),
      ]
        .filter(Boolean)
        .join("\n\n"),
    )
    .join("\n\n");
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
      saved = {
        ...base,
        body: [base.body, content].filter(Boolean).join("\n\n"),
        citations: [...base.citations, ...excerpts],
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

// Derive links from live knowledge citations. Deleting or undoing a note removes its links too.
export function readerClips(store: KnowledgeStore, navigate: (href: string) => void) {
  let previous: ReturnType<typeof store.getSnapshot>["notes"] | undefined;
  let clips: ReaderClip[] = [];
  function getSnapshot() {
    const { notes } = store.getSnapshot();
    if (notes === previous) return clips;
    previous = notes;
    clips = [];
    for (const note of Object.values(notes)) {
      for (const c of note.citations) {
        if (!c.route.startsWith("/reader?")) continue;
        const params = new URLSearchParams(c.route.slice(8));
        const bookId = params.get("book"),
          sectionId = params.get("section");
        if (!bookId || !sectionId) continue;
        const anchor = c.citation;
        clips.push({
          id: c.id,
          bookId,
          sectionId,
          noteId: note.id,
          title: note.title || "未命名笔记",
          comment: c.note,
          quote: anchor ? anchor.exact.slice(anchor.hit.start, anchor.hit.end) : c.text,
          start: anchor ? anchor.start + anchor.hit.start : undefined,
          savedAt: c.savedAt,
          open: () => navigate("/knowledge?note=" + encodeURIComponent(note.id)),
          reveal: () => navigate(c.route),
        });
      }
    }
    return clips.sort((a, b) => b.savedAt - a.savedAt);
  }
  return { subscribe: store.subscribe, getSnapshot };
}
