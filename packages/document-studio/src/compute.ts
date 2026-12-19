import { artifactPath, contentHash, type ArtifactRef } from "@bcr/core";
import { createDocumentContentPackage, type DocumentFormat } from "@bcr/document-core";
import type { WorkerContext } from "@bcr/runtime-worker";
import { configString, sizeOf, throwIfAborted, WINDOW, type ArtifactIO } from "@bcr/runtime-worker";

export function createDocumentCompute(io: ArtifactIO) {
  const { store: binary } = io;
  interface ExtractedSection {
    readonly id: string;
    readonly order: number;
    readonly label: string;
    readonly text: string;
  }

  function documentFormat(value: string): DocumentFormat {
    return value === "txt" ||
      value === "markdown" ||
      value === "html" ||
      value === "docx" ||
      value === "fb2" ||
      value === "epub" ||
      value === "pdf" ||
      value === "cbz" ||
      value === "image"
      ? value
      : "unknown";
  }

  function stripMarkup(raw: string): string {
    return raw
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, " ")
      .replace(/<br\s*\/?\s*>/giu, "\n")
      .replace(/<\/(?:p|div|section|article|title|h[1-6])\s*>/giu, "\n\n")
      .replace(/<[^>]+>/gu, " ")
      .replace(/&amp;/gu, "&")
      .replace(/&lt;/gu, "<")
      .replace(/&gt;/gu, ">")
      .replace(/&quot;/gu, '"')
      .replace(/&#39;/gu, "'");
  }

  function extractSections(raw: string, format: string): ReadonlyArray<ExtractedSection> {
    const normalized = (format === "html" || format === "fb2" ? stripMarkup(raw) : raw)
      .replace(/\r\n?/gu, "\n")
      .trim();
    const blocks = normalized
      .split(/\n{2,}/u)
      .map((block) => block.trim())
      .filter(Boolean);
    const sourceBlocks = blocks.length > 0 ? blocks : [normalized || "暂无内容"];
    return sourceBlocks.map((text, order) => {
      const markdownHeading = /^(?:#{1,6})\s+(.+)$/u.exec(text);
      const label =
        markdownHeading?.[1]?.trim() || `${format === "txt" ? "段落" : "Section"} ${order + 1}`;
      return { id: `section-${order + 1}`, order, label, text };
    });
  }

  /** Text/HTML/FB2 extraction: streamed source read → immutable JSON artifact. */
  async function documentExtract(
    task: { inputs: ReadonlyArray<ArtifactRef>; config?: Record<string, unknown> | undefined },
    ctx: WorkerContext,
  ): Promise<ReadonlyArray<ArtifactRef>> {
    const input = task.inputs.find((ref) => ref.port === "source") ?? task.inputs[0];
    if (input === undefined) throw new Error("document.extract requires a source artifact");
    const total = sizeOf(task);
    const decoder = new TextDecoder();
    let raw = "";
    let offset = 0;
    for (;;) {
      throwIfAborted(ctx);
      const chunk = await binary.readRange(artifactPath(input), offset, WINDOW);
      if (chunk.byteLength === 0) break;
      raw += decoder.decode(chunk, { stream: true });
      offset += chunk.byteLength;
      if (total > 0) ctx.progress(Math.min(0.92, offset / total));
    }
    raw += decoder.decode();
    const format = documentFormat(configString(task, "format"));
    const sourceName = configString(task, "sourceName") || input.id;
    const payload = createDocumentContentPackage({
      id: `document-content/${input.hash ?? input.id}`,
      format,
      sourceName,
      sourceRef: input,
      sourceHash: input.hash,
      adapter: "text.extract",
      blocks: extractSections(raw, format).map((section) => ({
        ...section,
        kind: /^(?:#{1,6})\s+/u.test(section.text) ? ("heading" as const) : ("paragraph" as const),
      })),
    });
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const hash = contentHash(bytes);
    const out: ArtifactRef = {
      id: `document/extract/${hash}`,
      type: "document/content-package",
      storage: io.storage,
      format: "json",
      hash,
    };
    await binary.put(artifactPath(out), bytes);
    ctx.progress(1);
    return [out];
  }

  return { documentExtract };
}
