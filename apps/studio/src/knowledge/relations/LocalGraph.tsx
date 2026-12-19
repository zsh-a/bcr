import { useState } from "react";
import type { KnowledgeNote } from "@bcr/knowledge-core/model";
import { neighborhood, type Relations } from "./index";

// Opposite pairs keep small neighborhoods balanced. Each label owns a third of a row.
const orbit = [
  [50, 50],
  [17, 50],
  [83, 50],
  [50, 12],
  [50, 88],
  [17, 26],
  [83, 74],
  [83, 26],
  [17, 74],
  [17, 8],
  [83, 92],
] as const;
export default function LocalGraph({
  index,
  root,
  onOpen,
}: {
  index: Relations;
  root: KnowledgeNote;
  onOpen: (id: string) => void;
}) {
  const [depth, setDepth] = useState(1);
  const [hover, setHover] = useState("");
  const { nodes, edges, truncated } = neighborhood(index, root, depth);
  const active = nodes.find((n) => n.note.id === hover)?.note;
  const positions =
    nodes.length === 2
      ? ([
          [26, 50],
          [74, 50],
        ] as const)
      : orbit;
  const points = new Map(nodes.map(({ note }, i) => [note.id, positions[i]!]));
  return (
    <>
      <div className="kn-depth">
        <span>
          {truncated ? "显示前 " : ""}
          {nodes.length} 篇笔记 · {edges.length} 条引用
        </span>
        {[1, 2].map((n) => (
          <button key={n} type="button" aria-pressed={depth === n} onClick={() => setDepth(n)}>
            {n === 1 ? "一层" : "两层"}
          </button>
        ))}
      </div>
      <div className="kn-graph" data-size={nodes.length} data-explore={!!active}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {edges.map(({ source, target }) => {
            const [x1, y1] = points.get(source.id)!,
              [x2, y2] = points.get(target.id)!;
            return (
              <path
                key={source.id + ":" + target.id}
                data-current={active?.id === source.id || active?.id === target.id}
                d={`M${x1},${y1} Q${(x1 + x2) / 2 + (y2 - y1) * 0.16},${(y1 + y2) / 2 - (x2 - x1) * 0.16} ${x2},${y2}`}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        {nodes.map(({ note, level }, i) => {
          const [x, y] = positions[i]!;
          return (
            <button
              key={note.id}
              type="button"
              title={note.title || "未命名笔记"}
              style={{ left: x + "%", top: y + "%" }}
              data-level={level}
              onFocus={() => setHover(note.id)}
              onBlur={() => setHover("")}
              onPointerEnter={() => setHover(note.id)}
              onPointerLeave={() => setHover("")}
              disabled={!level}
              onClick={() => onOpen(note.id)}
            >
              {note.title || "未命名笔记"}
            </button>
          );
        })}
      </div>
      <div className="kn-graph-caption">
        {active && active !== root ? active.title || "未命名笔记" : root.title || "未命名笔记"}
      </div>
    </>
  );
}
