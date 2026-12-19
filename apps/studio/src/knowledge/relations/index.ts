import type { KnowledgeNote } from "@bcr/knowledge-core/model";
import {
  createNoteResolver,
  firstMention,
  type MarkdownFacts,
  type NoteLink,
} from "@bcr/knowledge-core/markdownAnalysis";
import { plainPreview } from "../discovery/preview";

export type IndexedBody = Pick<MarkdownFacts, "analysis" | "mentionRanges"> & { body: string };
interface Edge {
  source: KnowledgeNote;
  target: KnowledgeNote;
  link: NoteLink;
}
type Adjacency = Map<string, Edge[]>;
function add(map: Adjacency, key: string, edge: Edge) {
  const group = map.get(key);
  if (group) group.push(edge);
  else map.set(key, [edge]);
}

export function buildRelations(
  notes: readonly KnowledgeNote[],
  cache: ReadonlyMap<string, IndexedBody>,
) {
  const incoming: Adjacency = new Map(),
    outgoing: Adjacency = new Map();
  const prose = new Map<string, IndexedBody["mentionRanges"]>();
  const resolve = createNoteResolver(notes);
  for (const source of notes) {
    const entry = cache.get(source.id);
    if (!entry || entry.body !== source.body) continue;
    prose.set(source.id, entry.mentionRanges);
    const seen = new Set<string>();
    for (const link of entry.analysis.links) {
      const hits = resolve(link.target, source.id),
        target = hits[0];
      if (hits.length !== 1 || !target || target.id === source.id || seen.has(target.id)) continue;
      seen.add(target.id);
      const edge = { source, target, link };
      add(incoming, target.id, edge);
      add(outgoing, source.id, edge);
    }
  }
  return { incoming, outgoing, resolve, prose, notes };
}
export type Relations = ReturnType<typeof buildRelations>;

const words = new Intl.Segmenter("zh", { granularity: "word" });
const terms = new WeakMap<KnowledgeNote, Set<string>>();
function keywords(note: KnowledgeNote) {
  const saved = terms.get(note);
  if (saved) return saved;
  const tokens = new Set<string>();
  for (const { segment, isWordLike } of words.segment(
    (note.title + " " + plainPreview(note.body.slice(0, 500))).toLowerCase(),
  )) {
    if (
      isWordLike &&
      segment.length > 1 &&
      !["我们", "这个", "可以", "一个", "the", "and", "for"].includes(segment)
    )
      tokens.add(segment);
  }
  terms.set(note, tokens);
  return tokens;
}

export function discover(index: Relations, note: KnowledgeNote) {
  const incoming = new Set(index.incoming.get(note.id)?.map((e) => e.source.id));
  const outgoing = new Set(index.outgoing.get(note.id)?.map((e) => e.target.id));
  const mentions: { source: KnowledgeNote; offset: number }[] = [];
  const related: { source: KnowledgeNote; score: number; reason: string }[] = [];
  const tags = new Set(note.tags);
  const tokens = keywords(note);
  for (const source of index.notes) {
    if (source.id === note.id || incoming.has(source.id)) continue;
    const ranges = index.prose.get(source.id);
    const offset = ranges ? firstMention(source.body, note.title, ranges) : -1;
    if (offset >= 0) {
      mentions.push({ source, offset });
      continue;
    }
    if (outgoing.has(source.id)) continue;
    const common = source.tags.filter((t) => tags.has(t));
    const shared = index.outgoing.get(source.id)?.filter((e) => outgoing.has(e.target.id)) ?? [];
    const matches: string[] = [];
    if (tokens.size) {
      const other = keywords(source);
      for (const token of tokens) if (other.has(token)) matches.push(token);
    }
    const score = common.length * 6 + shared.length * 4 + Math.min(3, matches.length);
    if (score < 2) continue;
    const reason = common.length
      ? common.map((t) => "#" + t).join(" · ")
      : shared.length
        ? "共同引用 · " + (shared[0]!.target.title || "未命名笔记")
        : "共同词 · " + matches.slice(0, 3).join("、");
    related.push({ source, score, reason });
  }
  related.sort((a, b) => b.score - a.score || b.source.updatedAt - a.source.updatedAt);
  return { mentions, related: related.slice(0, 5) };
}

export function neighborhood(index: Relations, root: KnowledgeNote, depth: number) {
  const nodes = [{ note: root, level: 0 }];
  const ids = new Set([root.id]);
  let truncated = false;
  for (const { note, level } of nodes) {
    if (level === depth) break;
    const neighbors = [
      ...(index.incoming.get(note.id) ?? []).map((e) => e.source),
      ...(index.outgoing.get(note.id) ?? []).map((e) => e.target),
    ];
    for (const next of neighbors) {
      if (ids.has(next.id)) continue;
      if (nodes.length >= 11) {
        truncated = true;
        break;
      }
      ids.add(next.id);
      nodes.push({ note: next, level: level + 1 });
    }
  }
  const edges = nodes.flatMap(({ note }) =>
    (index.outgoing.get(note.id) ?? []).filter((e) => ids.has(e.target.id)),
  );
  return { nodes, edges, truncated };
}
