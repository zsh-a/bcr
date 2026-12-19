import { useEffect, useState } from "react";
import { notePath, parentPath } from "@bcr/knowledge-core/paths";
import { revealFolder, setSidebar } from "./workbench";
import type { KnowledgeWorkbench } from "./useKnowledgeWorkbench";

export function useLocateNote(controller: KnowledgeWorkbench) {
  const { note, mobile, workbench, sidebarElement, clearFilters, setFocusMode, setDrawer } =
    controller;
  const [locating, setLocating] = useState(0);
  useEffect(() => {
    if (!locating) return;
    const frame = requestAnimationFrame(() => {
      const row = sidebarElement.current?.querySelector<HTMLElement>(
        '.knowledge-file-note[aria-current="page"]',
      );
      row?.scrollIntoView({ block: "nearest" });
      row?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [locating, sidebarElement]);
  return () => {
    if (!note) return;
    const path = parentPath(notePath(note));
    clearFilters();
    setFocusMode(false);
    workbench.setState((current) => revealFolder(setSidebar(current, "expanded"), path));
    if (mobile) setDrawer(true);
    setLocating((value) => value + 1);
  };
}
