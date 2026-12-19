import type { KnowledgeNote } from "@bcr/knowledge-core/model";
import { notePath } from "@bcr/knowledge-core/paths";
import { excerpt } from "../discovery/preview";
/** 悬浮小层的两行内容：解析后的目标 + 正文摘要或原始目标（找不到时整体退化为原文）。 */
export interface LinkTip {
  main: string;
  detail?: string;
}

/**
 * 解析链接目标用于 hover 浮层：命中笔记显示标题（无标题退化为路径），
 * 找不到或解析异常一律回退原文，绝不抛错。
 */
export function linkTip(
  resolve: (target: string) => readonly KnowledgeNote[],
  target: string,
): LinkTip {
  try {
    const hits = resolve(target);
    const hit = hits.length === 1 ? hits[0] : null;
    if (hit) {
      const display = hit.title.trim() || notePath(hit);
      const detail = excerpt(hit.body, 0, 120);
      if (detail) return { main: display, detail };
      return display && display !== target ? { main: display, detail: target } : { main: target };
    }
  } catch {
    /* 解析失败不得抛错 */
  }
  return { main: target };
}

let tipLayer: HTMLElement | null = null;

export function hideTip() {
  tipLayer?.remove();
  tipLayer = null;
  window.removeEventListener("scroll", hideTip, true);
}

export function showTip(anchor: HTMLElement, tip: LinkTip) {
  if (!tipLayer) {
    tipLayer = document.createElement("div");
    tipLayer.className = "knowledge-link-popover";
  }
  tipLayer.replaceChildren();
  const title = document.createElement("div");
  title.className = "knowledge-link-popover-title";
  title.textContent = tip.main;
  tipLayer.append(title);
  if (tip.detail) {
    const detail = document.createElement("div");
    detail.className = "knowledge-link-popover-detail";
    detail.textContent = tip.detail;
    tipLayer.append(detail);
  }
  document.body.append(tipLayer);
  const rect = anchor.getBoundingClientRect();
  const box = tipLayer.getBoundingClientRect();
  const top = rect.bottom + 6;
  tipLayer.style.top = `${
    top + box.height > window.innerHeight - 6 ? Math.max(6, rect.top - box.height - 6) : top
  }px`;
  tipLayer.style.left = `${Math.max(6, Math.min(rect.left, window.innerWidth - box.width - 6))}px`;
  window.addEventListener("scroll", hideTip, true);
}
