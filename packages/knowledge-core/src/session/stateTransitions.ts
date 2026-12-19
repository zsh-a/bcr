import { sameRecord } from "./comparison";
import { mergeContent } from "../sync/merge";
import { contentOf, type KnowledgeState, type KnowledgeContent } from "./model";

export function withKnowledgeHistory(
  state: KnowledgeState,
  next: KnowledgeContent,
  reason: string,
): KnowledgeState {
  const revisions = Object.values(state.notes)
    .filter((note) => !sameRecord(note, next.notes[note.id]))
    .map((note) => ({ id: crypto.randomUUID(), note, at: Date.now(), reason }));
  const deleted = revisions.filter((entry) => !next.notes[entry.note.id]);
  const edited = revisions.filter((entry) => next.notes[entry.note.id]);
  return {
    ...state,
    ...next,
    trash: deleted.length ? [...deleted, ...state.trash] : state.trash,
    history: edited.length ? [...edited, ...state.history].slice(0, 100) : state.history,
  };
}

export function integrateSyncState(
  state: KnowledgeState,
  remote: KnowledgeContent,
  head: string,
  base: KnowledgeContent,
): KnowledgeState {
  const merged = mergeContent(base, contentOf(state), remote);
  return {
    ...withKnowledgeHistory(state, merged.content, "同步前版本"),
    conflicts: merged.conflicts,
    sync: {
      ...state.sync,
      base: remote,
      head,
      pending: null,
      lastSyncedAt: Date.now(),
    },
  };
}
