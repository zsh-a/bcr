import { describe, it, expect } from "vitest";
import { newNote, type KnowledgeNote } from "@bcr/knowledge-core/model";
import { firstMention, markdownFacts, noteWikiLink } from "@bcr/knowledge-core/markdownAnalysis";
import { KnowledgeStore } from "@bcr/knowledge-core/store";
import { searchPalette } from "../src/knowledge/discovery/search";
import { excerpt } from "../src/knowledge/discovery/preview";
import { buildRelations, discover, neighborhood } from "../src/knowledge/relations";

const target = { ...newNote("阅读计划"), tags: ["书单"] };
const source = { ...newNote("回顾"), body: "新建笔记，整理阅读计划。" };
function index(notes: KnowledgeNote[]) {
  return buildRelations(
    notes,
    new Map(notes.map((n) => [n.id, { ...markdownFacts(n.body), body: n.body }])),
  );
}

describe("knowledge discovery", () => {
  it("prefers exact commands to incidental body hits, without creating on a command or tag miss", () => {
    const search = (query: string) =>
      searchPalette([target, source], [{ id: "new", label: "新建笔记", run: () => {} }], query);
    const exact = search("新建笔记");
    expect(exact.results[exact.preferred]?.kind).toBe("action");
    expect(search(">新建").results).toMatchObject([{ kind: "action" }]);
    expect(search("#书").results).toMatchObject([{ kind: "note", note: target }]);
    expect(search("#不存在").results).toEqual([]);
    expect(search(">不存在").results).toEqual([]);
    expect(search("未命中的标题").results).toEqual([{ kind: "create", title: "未命中的标题" }]);
    expect(search("整理").results).toMatchObject([{ offset: source.body.indexOf("整理") }]);
  });
  it("shows text instead of Markdown or part of a stable id", () => {
    const body = "开头 " + noteWikiLink(target) + " 后续";
    expect(excerpt(body, body.indexOf(target.title))).toBe("开头 阅读计划 后续");
    expect(excerpt("## 书目\n\n- [x] **书名**")).toBe("书目\n书名");
  });
  it("uses unique resolved links for both directions and bounds the graph by depth", () => {
    const via = { ...newNote("桥梁"), body: "[[阅读计划]] [[阅读计划|计划]]" };
    const far = { ...newNote("延伸"), body: "[[桥梁]]" };
    const related = { ...newNote("下周书目"), tags: ["书单"] };
    const data = index([source, target, via, far, related]);
    expect(data.incoming.get(target.id)).toHaveLength(1);
    expect(neighborhood(data, target, 1).nodes.map((n) => n.note)).toEqual([target, via]);
    expect(neighborhood(data, target, 2).nodes.map((n) => n.note)).toEqual([target, via, far]);
    expect(discover(data, target).related[0]?.source).toBe(related);
    expect(discover(data, target).mentions).toEqual([
      { source, offset: source.body.indexOf(target.title) },
    ]);
    expect(index([target, via, newNote(target.title)]).incoming.size).toBe(0);
  });
  it("links only confirmed prose and preserves the prior version", async () => {
    const body =
      "# 阅读计划\n\n`阅读计划` [阅读计划](https://example.com) [[另一篇|阅读计划]]\n\n正文阅读计划";
    const note = { ...source, body };
    const offset = firstMention(body, target.title, markdownFacts(body).mentionRanges);
    expect(offset).toBe(body.lastIndexOf(target.title));
    const store = new KnowledgeStore({ get: async () => undefined, set: async () => {} });
    await store.importContent({
      notes: { [target.id]: target, [note.id]: note },
      collections: {},
      folders: [],
    });
    await expect(store.linkMention(note, target, 2)).rejects.toThrow("无法建立链接");
    await store.linkMention(note, target, offset);
    expect(store.getSnapshot().notes[note.id]!.body).toBe(
      body.slice(0, offset) + noteWikiLink(target),
    );
    expect(store.getSnapshot().history.some((h) => h.note.body === body)).toBe(true);
    await expect(store.linkMention(note, target, offset)).rejects.toThrow("已更改");
  });
});
