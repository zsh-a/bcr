import { decodeGraph, encodeGraph } from "@bcr/graph";
import { useUpdateParticipant, type RuntimeServices } from "@bcr/react";
import { Effect } from "effect";
import { useLayoutEffect, useMemo, useState } from "react";
import { studio, type AppState } from "./store";

const DRAFT = "bcr.media.pending";
function snapshot({ source, cues, engineUsed, settings, graph }: AppState) {
  return {
    source: source && { ref: source.ref, name: source.name, size: source.size },
    cues,
    engineUsed,
    settings,
    graph: encodeGraph(graph),
  };
}

export async function restoreProject(services: RuntimeServices) {
  const raw = localStorage.getItem(DRAFT) ?? (await services.metadata?.get("project"));
  if (!raw) return;
  const project = JSON.parse(raw) as ReturnType<typeof snapshot>;
  const graph = decodeGraph(project.graph);
  if (!graph) throw new Error("无法读取字幕处理流程");
  studio.setSettings(project.settings);
  studio.setGraph(graph);
  if (project.source) {
    const blob = await Effect.runPromise(services.artifacts.getBlob(project.source.ref));
    studio.setSource({ ...project.source, objectUrl: URL.createObjectURL(blob) });
    studio.setCues(project.cues, project.engineUsed);
  } else studio.setSource(null);
}

interface Status {
  pending: boolean;
  error?: string;
}

// Only the Media lease holder writes this draft. Acknowledging an older save
// must not clear edits made while SQLite was exporting its snapshot.
function projectWriter(services: RuntimeServices, report: (state: Status) => void) {
  let pending = localStorage.getItem(DRAFT);
  let timer: number | undefined;
  let writing: Promise<void> | undefined;
  let protectedDraft = pending !== null;
  async function drain() {
    if (!services.metadata) throw new Error("本地数据库不可用，请先导出字幕。");
    while (pending !== null) {
      const raw = pending;
      await services.metadata.set("project", raw);
      if (pending === raw) {
        localStorage.removeItem(DRAFT);
        pending = null;
        studio.markSaved();
        report({ pending: false });
      }
    }
  }
  function flush() {
    window.clearTimeout(timer);
    if (pending === null) return Promise.resolve();
    return (writing ??= drain()
      .catch((error: unknown) => {
        report({ pending: true, error: String(error) });
        throw error;
      })
      .finally(() => {
        writing = undefined;
      }));
  }
  const retry = () => {
    void flush().catch(() => {
      /* surfaced by report */
    });
  };
  function attach() {
    let previous = studio.getSnapshot();
    if (pending !== null) retry();
    const unsubscribe = studio.subscribe(() => {
      const state = studio.getSnapshot();
      if (
        state.source === previous.source &&
        state.settings === previous.settings &&
        state.graph === previous.graph &&
        state.cues === previous.cues
      )
        return;
      previous = state;
      pending = JSON.stringify(snapshot(state));
      report({ pending: true });
      try {
        localStorage.setItem(DRAFT, pending);
        protectedDraft = true;
      } catch {
        protectedDraft = false;
        retry();
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(retry, 400);
    });
    function unload(e: BeforeUnloadEvent) {
      if (pending !== null && !protectedDraft) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    const background = () => {
      if (document.hidden) retry();
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("visibilitychange", background);
    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("visibilitychange", background);
      retry();
    };
  }
  return { attach, flush, retry };
}

export function useProjectSave(services: RuntimeServices) {
  const [status, report] = useState<Status>({ pending: false });
  const writer = useMemo(() => projectWriter(services, report), [services]);
  useLayoutEffect(writer.attach, [writer]);
  useUpdateParticipant({
    blocked: () => (studio.getSnapshot().running ? "字幕正在生成" : null),
    save: writer.flush,
  });
  return { ...status, retry: writer.retry };
}
