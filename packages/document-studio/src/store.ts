import type { NoticeTone, RuntimeMetadata } from "@bcr/react";
import {
  createDocumentJob,
  documentOcrSettings,
  invalidateDownstream,
  markReadyStages,
  updateStage,
  type DocumentFormat,
  type DocumentJob,
  type DocumentOcrSettings,
  type DocumentStageId,
} from "@bcr/document-core";

export interface DocumentState {
  readonly jobs: ReadonlyArray<DocumentJob>;
  readonly activeJobId: string;
  readonly selectedStageId: DocumentStageId;
  readonly notice: string | null;
  readonly noticeTone: NoticeTone;
  readonly saveError: string | null;
}

const STORAGE_KEY = "bcr.document-studio.v1";
const METADATA_KEY = "document-studio.jobs.v1";

function demoJob(): DocumentJob {
  return markReadyStages(
    createDocumentJob({
      id: "document-demo-atlas",
      name: "the-atlas-of-small-things.epub",
      format: "epub",
      size: 4_800_000,
      sourceTextPreview: "一份等待进入 Reader 的 EPUB 出版物。",
      now: Date.now(),
    }),
  );
}

function isFormat(value: unknown): value is DocumentFormat {
  return (
    value === "txt" ||
    value === "markdown" ||
    value === "html" ||
    value === "docx" ||
    value === "fb2" ||
    value === "epub" ||
    value === "pdf" ||
    value === "cbz" ||
    value === "image" ||
    value === "unknown"
  );
}

function parseJobs(raw: string | null): ReadonlyArray<DocumentJob> {
  if (raw === null) return [demoJob()];
  const parsed = JSON.parse(raw) as { jobs?: unknown };
  if (!Array.isArray(parsed.jobs) || !parsed.jobs.length) throw new Error("文档目录无效");
  const jobs = parsed.jobs.filter((value): value is DocumentJob => {
    if (typeof value !== "object" || value === null) return false;
    const candidate = value as {
      id?: unknown;
      name?: unknown;
      format?: unknown;
      stages?: unknown;
    };
    return (
      typeof candidate.id === "string" &&
      typeof candidate.name === "string" &&
      isFormat(candidate.format) &&
      Array.isArray(candidate.stages) &&
      candidate.stages.length > 0
    );
  });
  if (jobs.length !== parsed.jobs.length) throw new Error("文档记录不完整");
  return jobs;
}

function serializedJobs(jobs: ReadonlyArray<DocumentJob>): ReadonlyArray<DocumentJob> {
  return jobs.map((job) => {
    // Object URLs and File handles are tab-local; never serialize stale URLs.
    const persisted = { ...job };
    delete (persisted as { sourceUrl?: string }).sourceUrl;
    return persisted;
  });
}

function mergeDocumentJobs(existing: DocumentJob, incoming: DocumentJob): DocumentJob {
  const stages = existing.stages.map((stage, index) => {
    const next = incoming.stages[index];
    if (next === undefined) return stage;
    // A durable handoff may only carry a source package and leave later
    // stages idle/blocked. Never downgrade a completed local result while
    // accepting newly materialized upstream artifacts.
    if ((stage.status === "done" || stage.status === "running") && next.status !== "done") {
      return stage;
    }
    return next;
  });
  return {
    ...incoming,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
    ...(incoming.sourceTextPreview === undefined && existing.sourceTextPreview !== undefined
      ? { sourceTextPreview: existing.sourceTextPreview }
      : {}),
    stages,
  };
}

function initialState(jobs: readonly DocumentJob[] = [demoJob()]): DocumentState {
  const active = jobs[0] ?? demoJob();
  return {
    jobs,
    activeJobId: active.id,
    selectedStageId: active.stages[0]?.id ?? "ingest",
    notice: null,
    noticeTone: "info",
    saveError: null,
  };
}

class DocumentStore {
  private state = initialState();
  private readonly listeners = new Set<() => void>();
  private readonly sourceFiles = new Map<string, File>();
  private metadata: RuntimeMetadata | undefined;
  private metadataTail: Promise<void> = Promise.resolve();
  private dirty = false;

  getSnapshot = (): DocumentState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private persist(): void {
    const { jobs } = this.state;
    const metadata = this.metadata;
    this.dirty = true;
    this.metadataTail = this.metadataTail
      .catch(() => undefined)
      .then(async () => {
        if (jobs !== this.state.jobs) return;
        const payload = JSON.stringify({ version: 1, jobs: serializedJobs(jobs) });
        if (metadata) await metadata.set(METADATA_KEY, payload);
        else if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, payload);
        if (jobs === this.state.jobs) {
          this.dirty = false;
          if (this.state.saveError) this.set({ saveError: null });
        }
      });
    void this.metadataTail.catch((error: unknown) => {
      if (jobs === this.state.jobs) this.set({ saveError: String(error), notice: null });
    });
  }

  flush = async () => {
    if (this.state.saveError) this.persist();
    await this.metadataTail;
  };

  hasUnsavedJobs = () => this.dirty;

  private set(partial: Partial<DocumentState>): void {
    const changed = partial.jobs && partial.jobs !== this.state.jobs;
    this.state = { ...this.state, ...partial };
    if (changed) this.persist();
    for (const listener of this.listeners) listener();
  }

  /** Load before mounting the inbox, search publisher or handoff receiver. */
  async connectMetadata(metadata: RuntimeMetadata | undefined): Promise<void> {
    if (metadata && this.metadata === metadata) return;
    const raw = metadata ? await metadata.get(METADATA_KEY) : localStorage.getItem(STORAGE_KEY);
    const jobs = parseJobs(raw ?? null);
    this.metadata = metadata;
    this.state = initialState(jobs);
  }

  addJob(job: DocumentJob, sourceFile?: File): string {
    const existing =
      job.sourceRef?.hash === undefined
        ? this.state.jobs.find((candidate) => candidate.id === job.id)
        : this.state.jobs.find(
            (candidate) =>
              candidate.id === job.id || candidate.sourceRef?.hash === job.sourceRef?.hash,
          );
    const resolved = existing === undefined ? job : mergeDocumentJobs(existing, job);
    if (sourceFile !== undefined) this.sourceFiles.set(resolved.id, sourceFile);
    const jobs = [...this.state.jobs.filter((candidate) => candidate.id !== resolved.id), resolved];
    this.set({
      jobs,
      activeJobId: resolved.id,
      selectedStageId: resolved.stages[0]?.id ?? "ingest",
      notice:
        existing === undefined
          ? `${job.name} 已加入 Document Inbox`
          : `${job.name} 已与现有任务合并（源 Artifact 相同）`,
      noticeTone: "success",
    });
    return resolved.id;
  }

  selectJob(jobId: string): void {
    const job = this.state.jobs.find((candidate) => candidate.id === jobId);
    if (job === undefined) return;
    this.set({
      activeJobId: job.id,
      selectedStageId: job.stages[0]?.id ?? "ingest",
      notice: null,
    });
  }

  selectStage(selectedStageId: DocumentStageId): void {
    this.set({ selectedStageId });
  }

  updateOcrSettings(jobId: string, patch: Partial<DocumentOcrSettings>): void {
    const job = this.state.jobs.find((candidate) => candidate.id === jobId);
    if (job === undefined) return;
    const updated = {
      ...job,
      ocr: documentOcrSettings({ ...job.ocr, ...patch }),
    };
    if (job.format !== "image") {
      this.replaceJob(updated);
      return;
    }
    const invalidated = invalidateDownstream(updated, "ocr");
    this.replaceJob(
      updateStage(invalidated, "ocr", {
        status: "idle",
        progress: 0,
        error: undefined,
        startedAt: undefined,
        completedAt: undefined,
        durationMs: undefined,
        execution: undefined,
        artifact: undefined,
      }),
    );
  }

  replaceJob(job: DocumentJob): void {
    this.set({
      jobs: this.state.jobs.map((candidate) => (candidate.id === job.id ? job : candidate)),
    });
  }

  removeJob(jobId: string): void {
    this.sourceFiles.delete(jobId);
    const jobs = this.state.jobs.filter((candidate) => candidate.id !== jobId);
    const nextJobs = jobs.length > 0 ? jobs : [demoJob()];
    const active = nextJobs.find((job) => job.id === this.state.activeJobId) ?? nextJobs[0]!;
    this.set({
      jobs: nextJobs,
      activeJobId: active.id,
      selectedStageId: active.stages[0]?.id ?? "ingest",
    });
  }

  setNotice(notice: string | null, noticeTone: NoticeTone = "info"): void {
    this.set({ notice, noticeTone });
  }

  sourceFile(jobId: string): File | undefined {
    return this.sourceFiles.get(jobId);
  }

  getJob(jobId: string): DocumentJob | undefined {
    return this.state.jobs.find((job) => job.id === jobId);
  }
}

export const documents = new DocumentStore();

export function activeDocument(state: DocumentState): DocumentJob {
  return state.jobs.find((job) => job.id === state.activeJobId) ?? state.jobs[0]!;
}
