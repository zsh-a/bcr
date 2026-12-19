import { attachTxtSections } from "../content/lazyTxt";
import { validTxtRanges } from "../content/txtIndex";
import {
  BlobReader,
  BlobWriter,
  TextReader,
  TextWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { hashReadableStream, createContentHasher, type ArtifactRef } from "@bcr/core";
import { Effect } from "effect";
import { MemoryStore } from "@bcr/storage-opfs";
import type { ReaderBook, ReaderTocItem } from "@bcr/reader-core";
import {
  DEFAULT_READER_SETTINGS,
  normalizeBookSettings,
  type ReaderSettings,
  type ReaderState,
} from "../state/model";
import {
  persistBook,
  restoredAnnotations,
  restoredBookmarks,
  restoreNavigationHistory,
  restoredSearchSession,
} from "./codec";
import { restoreSectionSnapshots } from "./restore";
import { type PersistedBook } from "./model";
import { normalizeReaderProgress } from "../state/session-contract";
import { parseReaderFile } from "../library/readerImports";
import { sanitizeHtml } from "../adapters/readerMarkup";
import { releaseBookResources } from "../content/readerContent";
import type { ReaderRuntime } from "../runtime/readerRuntimeCore";

const MAX_BYTES = 512 * 1024 * 1024;

/** Binary publications cannot be rebuilt from text snapshots; they travel with their source file. */
const SOURCE_REQUIRED_FORMATS: ReadonlyArray<string> = ["pdf", "epub", "docx", "cbz"];
const MISSING_SOURCE_GUIDANCE = "缺少源文件，无法创建完整备份。请重新导入该书源文件或先移除它";

export function readerBookMissingSource(book: Pick<ReaderBook, "source">): boolean {
  return SOURCE_REQUIRED_FORMATS.includes(book.source.format) && book.source.ref === undefined;
}

export async function preflightReaderBackup(
  runtime: ReaderRuntime,
  books: ReadonlyArray<ReaderBook>,
): Promise<string[]> {
  const missing: string[] = [];
  for (const book of books) {
    const source = book.source.ref;
    if (
      readerBookMissingSource(book) ||
      (source &&
        !(await Effect.runPromise(
          runtime.artifacts.has({
            id: source.id,
            type: "file/publication",
            storage: source.storage,
            format: source.mime,
            hash: source.hash,
          }),
        )))
    )
      missing.push(book.title);
  }
  return missing;
}

/** Independent volumes: each ZIP can be checked/restored without the others. */
export function planReaderBackup(
  books: ReadonlyArray<ReaderBook>,
  limit = MAX_BYTES,
  capacity?: {
    readonly snapshotSize: (book: ReaderBook) => number;
    readonly snapshotLimit: number;
  },
): ReaderBook[][] {
  const groups = new Map<string, ReaderBook[]>();
  for (const book of books) {
    if (readerBookMissingSource(book)) throw new Error(`${book.title} ${MISSING_SOURCE_GUIDANCE}`);
    const key = book.source.ref?.hash ?? book.id;
    groups.set(key, [...(groups.get(key) ?? []), book]);
  }
  const parts: ReaderBook[][] = [];
  let size = 0,
    snapshots = 0;
  for (const group of groups.values()) {
    const book = group[0]!;
    const bytes = book.source.ref?.size ?? book.source.size;
    const snapshot = group.reduce((sum, item) => sum + (capacity?.snapshotSize(item) ?? 0), 0);
    if (bytes > limit)
      throw new Error(
        `${book.title} 超过单卷 ${Math.round(limit / 1024 / 1024)} MiB 源文件上限，请调整选择`,
      );
    if (capacity && snapshot > capacity.snapshotLimit)
      throw new Error(`${book.title} 的同源章节快照超过单卷上限，请减少所选集合`);
    if (
      !parts.length ||
      size + bytes > limit ||
      (capacity && snapshots + snapshot > capacity.snapshotLimit)
    ) {
      parts.push([]);
      size = 0;
      snapshots = 0;
    }
    parts[parts.length - 1]!.push(...group);
    size += bytes;
    snapshots += snapshot;
  }
  return parts;
}

const MANIFEST = "reader.json";
export interface BackupBook {
  readonly book: PersistedBook;
  readonly source?: { readonly path: string; readonly hash: string; readonly size: number };
}
export interface ReaderBackup {
  readonly navigationHistory?: ReaderState["navigationHistory"];
  readonly searchSession?: import("../state/model").ReaderSearchSession;
  readonly format: "bcr-reader-backup";
  readonly version: 1;
  readonly createdAt: number;
  readonly books: ReadonlyArray<BackupBook>;
  readonly progressByBook: ReaderState["progressByBook"];
  readonly bookmarksByBook: ReaderState["bookmarksByBook"];
  readonly annotationsByBook: ReaderState["annotationsByBook"];
  /** Set when settings values from a newer Reader fell back to defaults; never serialized. */
  readonly settingsFallback?: boolean;
  readonly settings: ReaderSettings;
}
export interface PreparedReaderBackup {
  readonly manifest: ReaderBackup;
  readonly sources: ReadonlyMap<string, Blob>;
}
export interface ReaderBackupSourceSink {
  write(
    size: number,
    hash: string,
    extract: (stream: WritableStream<Uint8Array>) => Promise<unknown>,
  ): Promise<Blob>;
}
type Report = (message: string) => void;
function check(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("已取消", "AbortError");
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function safeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length < 512 &&
    !["__proto__", "constructor", "prototype"].includes(value)
  );
}

function backupToc(
  raw: unknown,
  sectionIds: ReadonlySet<string>,
  depth = 0,
): ReadonlyArray<ReaderTocItem> | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || depth > 24 || raw.length > 5000) throw new Error("备份目录格式无效");
  return raw.map((item: unknown) => {
    if (!object(item) || !safeId(item["id"]) || typeof item["label"] !== "string")
      throw new Error("备份目录格式无效");
    const children = backupToc(item["children"], sectionIds, depth + 1);
    return {
      id: item["id"],
      label: item["label"],
      ...(typeof item["sectionId"] === "string" && sectionIds.has(item["sectionId"])
        ? { sectionId: item["sectionId"] }
        : {}),
      ...(typeof item["href"] === "string" ? { href: item["href"] } : {}),
      ...(children === undefined ? {} : { children }),
    };
  });
}

const SETTINGS_ENUMS = {
  theme: ["day", "paper", "night", "sage"],
  layout: ["scroll", "paged"],
  fontFamily: ["sans", "serif", "kai"],
  latinFontFamily: ["sans", "serif", "mono", "literata", "atkinson"],
  contentWidth: ["narrow", "wide"],
  pageAnimation: ["slide", "fade", "paper", "none"],
  txtParagraphStyle: ["indent", "spaced"],
  textAlign: ["start", "justify"],
} as const;
const SETTINGS_RANGES = {
  fontSize: [12, 48],
  lineHeight: [1, 3],
  fontWeight: [350, 500],
  paragraphSpacing: [0.3, 1.2],
  lineLength: [28, 44],
} as const;
const SETTINGS_FLAG_KEYS = ["pageSpread", "tocPinned"] as const;

/**
 * Settings fail open: a backup written by a newer Reader may carry enum values this
 * build does not know. Unknown values fall back to that field's default instead of
 * rejecting the whole backup; fields added by newer versions pass through untouched.
 */
function decodeBackupSettings(raw: unknown): { settings: ReaderSettings; fallback: boolean } {
  const source = object(raw) ? raw : {};
  let fallback = !object(raw);
  const kept: Record<string, unknown> = {};
  for (const [key, allowed] of Object.entries(SETTINGS_ENUMS)) {
    const value = source[key];
    if (value === undefined) continue;
    if ((allowed as ReadonlyArray<unknown>).includes(value)) kept[key] = value;
    else fallback = true;
  }
  for (const [key, range] of Object.entries(SETTINGS_RANGES)) {
    const value = source[key];
    if (value === undefined) continue;
    if (finite(value) && value >= range[0] && value <= range[1]) kept[key] = value;
    else fallback = true;
  }
  for (const key of SETTINGS_FLAG_KEYS) {
    const value = source[key];
    if (value === undefined) continue;
    if (typeof value === "boolean") kept[key] = value;
    else fallback = true;
  }
  const known = new Set<string>([
    ...Object.keys(SETTINGS_ENUMS),
    ...Object.keys(SETTINGS_RANGES),
    ...SETTINGS_FLAG_KEYS,
    "books",
  ]);
  const extra = Object.fromEntries(Object.entries(source).filter(([key]) => !known.has(key)));
  return {
    settings: {
      ...DEFAULT_READER_SETTINGS,
      ...extra,
      ...kept,
      books: normalizeBookSettings(source["books"]),
    } as ReaderSettings,
    fallback,
  };
}

/** Validate before opening parsers or writing artifacts. Only format, version and structure fail closed. */
export function decodeReaderBackup(value: unknown): ReaderBackup {
  const fail = (unsupportedVersion = false): never => {
    throw new Error(
      unsupportedVersion
        ? "备份版本不受支持，请使用当前版本的 Reader 重新导出备份"
        : "备份格式无效，请选择 Reader 导出的 ZIP 备份",
    );
  };
  if (!object(value) || value["format"] !== "bcr-reader-backup") return fail();
  if (value["version"] !== 1) return fail(true);
  if (!finite(value["createdAt"]) || !Array.isArray(value["books"]) || value["books"].length > 5000)
    return fail();
  const ids = new Set<string>();
  const books: BackupBook[] = value["books"].map((entry: unknown) => {
    if (!object(entry) || !object(entry["book"])) return fail();
    const book = entry["book"];
    if (
      !safeId(book["id"]) ||
      ids.has(book["id"]) ||
      typeof book["title"] !== "string" ||
      !finite(book["importedAt"]) ||
      !finite(book["updatedAt"]) ||
      !strings(book["tags"]) ||
      !object(book["source"]) ||
      !Array.isArray(book["sections"]) ||
      book["sections"].length === 0
    )
      return fail();
    ids.add(book["id"]);
    const source = book["source"];
    if (
      typeof source["name"] !== "string" ||
      typeof source["mime"] !== "string" ||
      !finite(source["size"]) ||
      source["size"] < 0 ||
      !["txt", "markdown", "html", "docx", "epub", "pdf", "cbz", "fb2"].includes(
        String(source["format"]),
      )
    )
      return fail();
    const sectionIds = new Set<string>();
    for (const section of book["sections"]) {
      if (
        !object(section) ||
        !safeId(section["id"]) ||
        sectionIds.has(section["id"]) ||
        !finite(section["order"]) ||
        typeof section["label"] !== "string" ||
        typeof section["text"] !== "string" ||
        !["text", "image", "pdf-page"].includes(String(section["kind"])) ||
        (section["html"] !== undefined && typeof section["html"] !== "string")
      )
        return fail();
      sectionIds.add(section["id"]);
    }
    if (
      book["sections"].some((section: { textRange?: unknown }) => section.textRange !== undefined)
    ) {
      if (
        source["format"] !== "txt" ||
        !entry["source"] ||
        !validTxtRanges(book["sections"] as PersistedBook["sections"], source["size"])
      )
        return fail();
    }
    const contentSections = book["sections"] as PersistedBook["sections"];
    if (contentSections.some((section) => section.contentInfo !== undefined)) {
      if (
        !entry["source"] ||
        !contentSections.every((section) => {
          const info = section.contentInfo;
          if (!object(info) || !Number.isSafeInteger(info.textLength) || info.textLength < 0)
            return false;
          if (
            info.imageCount !== undefined &&
            (!Number.isSafeInteger(info.imageCount) || info.imageCount < 0)
          )
            return false;
          if (
            info.readingWeight !== undefined &&
            (!finite(info.readingWeight) || info.readingWeight < 0)
          )
            return false;
          const range = info.storageRange;
          return (
            range === undefined ||
            (object(range) &&
              Number.isSafeInteger(range.start) &&
              Number.isSafeInteger(range.end) &&
              range.start >= 0 &&
              range.end > range.start)
          );
        })
      )
        return fail();
    }
    if (entry["source"] !== undefined) {
      const file = entry["source"];
      if (
        !object(file) ||
        typeof file["hash"] !== "string" ||
        !/^[a-f0-9]{64}$/u.test(file["hash"]) ||
        file["path"] !== `sources/${file["hash"]}` ||
        !finite(file["size"]) ||
        file["size"] < 0
      )
        return fail();
    } else if (SOURCE_REQUIRED_FORMATS.includes(String(source["format"]))) return fail();
    // Keep a narrow, validated projection. Never trust paths/refs/URLs in JSON.
    const persisted = book as unknown as PersistedBook;
    const toc = backupToc(book["toc"], sectionIds);
    return {
      book: {
        id: persisted.id,
        ...(book["preserveSectionSnapshot"] === true ? { preserveSectionSnapshot: true } : {}),
        ...(toc === undefined ? {} : { toc }),
        title: persisted.title,
        shelf: readShelf(book["shelf"]),
        ...(typeof book["favorite"] === "boolean" ? { favorite: book["favorite"] } : {}),
        ...(typeof book["author"] === "string" ? { author: book["author"] } : {}),
        ...(typeof book["language"] === "string" ? { language: book["language"] } : {}),
        source: {
          name: persisted.source.name,
          mime: persisted.source.mime,
          format: persisted.source.format,
          size: persisted.source.size,
        },
        sections: persisted.sections.map((section, order) => ({
          id: section.id,
          order,
          label: section.label,
          kind: section.kind,
          text: section.text,
          ...(section.contentInfo ? { contentInfo: section.contentInfo } : {}),
          ...(section.textRange ? { textRange: section.textRange } : {}),
          ...(typeof section.html === "string" ? { html: sanitizeHtml(section.html).html } : {}),
          ...(finite(section.pageNumber) ? { pageNumber: section.pageNumber } : {}),
          ...(finite(section.pageAspectRatio) && section.pageAspectRatio > 0
            ? { pageAspectRatio: section.pageAspectRatio }
            : {}),
          ...(typeof section.href === "string" ? { href: section.href } : {}),
        })),
        importedAt: persisted.importedAt,
        updatedAt: persisted.updatedAt,
        tags: persisted.tags,
      },
      ...(entry["source"] === undefined
        ? {}
        : { source: entry["source"] as unknown as NonNullable<BackupBook["source"]> }),
    };
  });
  const { settings, fallback: settingsFallback } = decodeBackupSettings(value["settings"]);
  for (const key of ["progressByBook", "bookmarksByBook", "annotationsByBook"])
    if (!object(value[key])) return fail();
  const projected = books.map((entry) => entry.book);
  return {
    format: "bcr-reader-backup",
    version: 1,
    createdAt: value["createdAt"],
    books,
    ...(settingsFallback ? { settingsFallback: true } : {}),
    settings,
    progressByBook: normalizeReaderProgress(projected, value["progressByBook"]),
    bookmarksByBook: restoredBookmarks(projected, value["bookmarksByBook"]),
    annotationsByBook: restoredAnnotations(projected, value["annotationsByBook"]),
    navigationHistory: restoreNavigationHistory(projected, value["navigationHistory"]),
    searchSession: restoredSearchSession(projected, value["searchSession"]),
  };
}

export function readerBackupManifest(
  state: ReaderState,
  books: ReaderBackup["books"],
): ReaderBackup {
  const selectedIds = new Set(state.library.map((book) => book.id));
  const selectedEntries = <T>(value: Readonly<Record<string, T>>) =>
    Object.fromEntries(Object.entries(value).filter(([id]) => selectedIds.has(id)));
  return {
    format: "bcr-reader-backup",
    version: 1,
    createdAt: Date.now(),
    books,
    progressByBook: selectedEntries(state.progressByBook),
    bookmarksByBook: selectedEntries(state.bookmarksByBook),
    annotationsByBook: selectedEntries(state.annotationsByBook),
    settings: { ...state.settings, books: selectedEntries(state.settings.books ?? {}) },
    navigationHistory: restoreNavigationHistory(state.library, state.navigationHistory),
    searchSession: {
      query: state.query,
      searchBookId: state.searchBookId,
      searchOpen: state.searchOpen,
      scope: state.searchScope,
    },
  };
}

/** Manifest and per-book text snapshots dominate a note-heavy library's backup size. */
export function readerBackupSnapshotBytes(
  state: ReaderState,
  books: ReadonlyArray<ReaderBook>,
): number {
  const header = new Blob([JSON.stringify(readerBackupManifest(state, []))]).size;
  const entries = books.reduce(
    (sum, book) =>
      sum +
      new Blob([
        JSON.stringify({
          book: persistBook(book),
          ...(book.source.ref === undefined
            ? {}
            : {
                source: {
                  path: `sources/${book.source.ref.hash}`,
                  hash: book.source.ref.hash,
                  size: book.source.ref.size,
                },
              }),
        }),
      ]).size +
      1,
    0,
  );
  return header + entries;
}

export async function createReaderBackup(
  runtime: ReaderRuntime,
  state: ReaderState,
  report: Report = () => {},
  signal?: AbortSignal,
): Promise<Blob> {
  return (await encodeReaderBackup(runtime, state, report, signal)) as Blob;
}
export async function writeReaderBackup(
  runtime: ReaderRuntime,
  state: ReaderState,
  destination: WritableStream<Uint8Array>,
  report: Report = () => {},
  signal?: AbortSignal,
): Promise<void> {
  await encodeReaderBackup(runtime, state, report, signal, destination);
}
async function encodeReaderBackup(
  runtime: ReaderRuntime,
  state: ReaderState,
  report: Report,
  signal?: AbortSignal,
  destination?: WritableStream<Uint8Array>,
): Promise<unknown> {
  check(signal);
  const missing = await preflightReaderBackup(runtime, state.library);
  check(signal);
  if (missing.length) throw new Error(`${missing.join("、")} ${MISSING_SOURCE_GUIDANCE}`);
  const zip = new ZipWriter(destination ?? new BlobWriter("application/zip"));
  const books: BackupBook[] = [];
  const written = new Set<string>();
  let bytes = 0;
  try {
    for (const book of state.library) {
      check(signal);
      report(`正在备份 ${books.length + 1}/${state.library.length} · ${book.title}`);
      let source: BackupBook["source"];
      if (book.source.ref !== undefined) {
        const ref = book.source.ref;
        if (destination) {
          source = { path: `sources/${ref.hash}`, hash: ref.hash, size: ref.size };
          if (!written.has(source.path)) {
            bytes += ref.size;
            if (bytes > MAX_BYTES) throw new Error("当前备份上限为 512 MiB，请缩小书库后重试");
            const input = await Effect.runPromise(
              runtime.artifacts.getStream({ ...ref, type: "file/publication", format: ref.mime }),
            );
            const hasher = createContentHasher();
            let size = 0;
            const checked = input.pipeThrough(
              new TransformStream<Uint8Array, Uint8Array>({
                transform(chunk, controller) {
                  check(signal);
                  size += chunk.byteLength;
                  if (size > ref.size) throw new Error(`${book.title} 的源文件大小不符`);
                  hasher.update(chunk);
                  report(
                    `正在校验源文件 · ${book.title} · ${Math.floor((size / Math.max(1, ref.size)) * 100)}%`,
                  );
                  controller.enqueue(chunk);
                },
                flush() {
                  if (size !== ref.size || hasher.digest() !== ref.hash)
                    throw new Error(`${book.title} 的源文件校验失败，备份未生成`);
                },
              }),
              signal ? { signal } : {},
            );
            await zip.add(source.path, checked, { level: 0, ...(signal ? { signal } : {}) });
            written.add(source.path);
          }
        } else {
          const blob = await Effect.runPromise(
            runtime.artifacts.getBlob({
              id: ref.id,
              hash: ref.hash,
              storage: ref.storage,
              type: "file/publication",
              format: ref.mime,
            }),
          );
          const hash = await hashReadableStream(blob.stream(), {
            signal,
            onProgress: (bytes) =>
              report(
                `正在校验源文件 · ${book.title} · ${Math.floor((bytes / Math.max(1, blob.size)) * 100)}%`,
              ),
          });
          if (hash !== ref.hash) throw new Error(`${book.title} 的源文件校验失败，备份未生成`);
          source = { path: `sources/${hash}`, hash, size: blob.size };
          if (!written.has(source.path)) {
            bytes += blob.size;
            if (bytes > MAX_BYTES) throw new Error("当前备份上限为 512 MiB，请缩小书库后重试");
            await zip.add(source.path, new BlobReader(blob), {
              level: 0,
              ...(signal ? { signal } : {}),
            });
            written.add(source.path);
          }
        }
      } else if (SOURCE_REQUIRED_FORMATS.includes(book.source.format))
        throw new Error(`${book.title} ${MISSING_SOURCE_GUIDANCE}`);
      books.push({ book: persistBook(book), ...(source === undefined ? {} : { source }) });
    }
    const manifest = readerBackupManifest(state, books);
    const raw = JSON.stringify(manifest);
    if (new Blob([raw]).size > 64 * 1024 * 1024)
      throw new Error("书库文字快照超过 64 MiB 上限，备份未生成");
    await zip.add(MANIFEST, new TextReader(raw), signal ? { signal } : {});
    check(signal);
    const result = await zip.close();
    check(signal);
    return result;
  } catch (reason) {
    if (!destination) await zip.close().catch(() => undefined);
    throw reason;
  }
}

export async function inspectReaderBackup(
  file: Blob,
  report: Report = () => {},
  signal?: AbortSignal,
  sink?: ReaderBackupSourceSink,
): Promise<PreparedReaderBackup> {
  check(signal);
  if (file.size > MAX_BYTES + 64 * 1024 * 1024)
    throw new Error("备份超过大小上限（512 MiB 源文件 + 64 MiB 清单）");
  const zip = new ZipReader(new BlobReader(file));
  try {
    const entries = await zip.getEntries();
    check(signal);
    const files = entries.filter((entry) => !entry.directory);
    if (new Set(files.map((entry) => entry.filename)).size !== files.length)
      throw new Error("备份包含重复文件路径");
    const entry = files.find((item) => item.filename === MANIFEST);
    if (entry === undefined || entry.uncompressedSize > 64 * 1024 * 1024)
      throw new Error("备份清单缺失或过大");
    const manifest = decodeReaderBackup(
      JSON.parse(
        await entry.getData(new TextWriter(), {
          ...(signal ? { signal } : {}),
          checkSignature: true,
        }),
      ),
    );
    const sources = new Map<string, Blob>();
    let size = 0;
    for (const { book, source } of manifest.books) {
      check(signal);
      report(`正在校验 · ${book.title}`);
      if (source === undefined || sources.has(source.path)) continue;
      const data = files.find((item) => item.filename === source.path);
      size += source.size;
      if (data === undefined || data.uncompressedSize !== source.size || size > MAX_BYTES)
        throw new Error(`${book.title} 的源文件缺失或大小异常`);
      let blob: Blob;
      if (sink) {
        blob = await sink.write(source.size, source.hash, (stream) =>
          data.getData(stream, {
            ...(signal ? { signal } : {}),
            checkSignature: true,
            onprogress: (bytes) =>
              report(
                `正在校验 · ${book.title} · ${Math.floor((bytes / Math.max(1, source.size)) * 100)}%`,
              ),
          }),
        );
      } else {
        blob = await data.getData(new BlobWriter(book.source.mime), {
          ...(signal ? { signal } : {}),
          checkSignature: true,
        });
        if (
          blob.size !== source.size ||
          (await hashReadableStream(blob.stream(), {
            signal,
            onProgress: (bytes) =>
              report(
                `正在校验 · ${book.title} · ${Math.floor((bytes / Math.max(1, blob.size)) * 100)}%`,
              ),
          })) !== source.hash
        )
          throw new Error(`${book.title} 的源文件校验失败`);
      }
      sources.set(source.path, blob);
    }
    check(signal);
    return { manifest, sources };
  } finally {
    await zip.close();
  }
}

export interface BackupSkippedBook {
  readonly id: string;
  readonly title: string;
  /** Why restore keeps the local copy: same id, same source file, or a second copy inside the backup. */
  readonly matchedBy: "id" | "source" | "duplicate";
  readonly progress: boolean;
  readonly bookmarks: number;
  readonly annotations: number;
}

/** Resolve publication identity separately from the reading records being merged. */
export function classifyBackupBooks(
  backup: ReaderBackup,
  library: ReadonlyArray<ReaderBook>,
): { fresh: BackupBook[]; skipped: BackupSkippedBook[]; targets: ReadonlyMap<string, ReaderBook> } {
  const ids = new Map(library.map((book) => [book.id, book]));
  const localHashes = new Map(
    library.flatMap((book) =>
      !book.preserveSectionSnapshot && book.source.ref
        ? [[book.source.ref.hash, book] as const]
        : [],
    ),
  );
  const hashes = new Map(localHashes);
  const fresh: BackupBook[] = [];
  const skipped: BackupSkippedBook[] = [];
  const targets = new Map<string, ReaderBook>();
  for (const entry of backup.books) {
    const { book, source } = entry;
    const sourceMatch =
      !book.preserveSectionSnapshot && source !== undefined ? hashes.get(source.hash) : undefined;
    const target = ids.get(book.id) ?? sourceMatch;
    targets.set(book.id, target ?? book);
    const matchedBy = ids.has(book.id)
      ? "id"
      : sourceMatch !== undefined
        ? source !== undefined && localHashes.has(source.hash)
          ? ("source" as const)
          : ("duplicate" as const)
        : undefined;
    if (matchedBy !== undefined) {
      skipped.push({
        id: book.id,
        title: book.title,
        matchedBy,
        progress: backup.progressByBook[book.id] !== undefined,
        bookmarks: backup.bookmarksByBook[book.id]?.length ?? 0,
        annotations: backup.annotationsByBook[book.id]?.length ?? 0,
      });
      continue;
    }
    ids.set(book.id, book);
    if (source !== undefined && !book.preserveSectionSnapshot) hashes.set(source.hash, book);
    fresh.push(entry);
  }
  return { fresh, skipped, targets };
}

export function backupNewBooks(
  backup: PreparedReaderBackup,
  library: ReadonlyArray<ReaderBook>,
): ReadonlyArray<BackupBook> {
  return classifyBackupBooks(backup.manifest, library).fresh;
}

export function backupSkippedBooks(
  backup: ReaderBackup,
  library: ReadonlyArray<ReaderBook>,
): ReadonlyArray<BackupSkippedBook> {
  return classifyBackupBooks(backup, library).skipped;
}

async function durableRestoreSource(
  runtime: ReaderRuntime,
  ref: ArtifactRef,
  blob: Blob,
  hash: string,
  signal?: AbortSignal,
): Promise<Blob> {
  // Avoid replacing an intact file already backing another open publication.
  try {
    const existing = await Effect.runPromise(runtime.artifacts.getBlob(ref));
    if (
      existing.size === blob.size &&
      (await hashReadableStream(existing.stream(), signal ? { signal } : {})) === hash
    )
      return existing;
  } catch {
    check(signal);
  }
  check(signal);
  await Effect.runPromise(runtime.artifacts.putStream(ref, blob.stream()));
  check(signal);
  return Effect.runPromise(runtime.artifacts.getBlob(ref));
}
/** Stage every new publication before publishing a single library change. */
export async function prepareReaderRestore(
  runtime: ReaderRuntime,
  backup: PreparedReaderBackup,
  library: ReadonlyArray<ReaderBook>,
  report: Report = () => {},
  signal?: AbortSignal,
): Promise<ReaderBook[]> {
  const books: ReaderBook[] = [];
  const allocated: ReaderBook[] = [];
  try {
    for (const { book, source } of backupNewBooks(backup, library)) {
      check(signal);
      report(`正在恢复 · ${book.title}`);
      if (source === undefined) {
        books.push(book);
        continue;
      }
      const blob = backup.sources.get(source.path);
      if (blob === undefined) throw new Error(`${book.title} 的源文件不可用`);
      const ref: ArtifactRef = {
        id: `reader/${source.hash}`,
        type: "file/publication",
        hash: source.hash,
        storage: runtime.binary instanceof MemoryStore ? "memory" : "opfs",
        format: book.source.mime,
      };
      const durable = await durableRestoreSource(runtime, ref, blob, source.hash, signal);
      const binary =
        ["pdf", "epub", "docx", "cbz"].includes(book.source.format) ||
        book.sections.some((section) => section.contentInfo);
      const lazyTxt = book.source.format === "txt" && book.sections[0]?.textRange !== undefined;
      const parsed = lazyTxt
        ? {
            ...book,
            sections: attachTxtSections(
              durable,
              book.sections.map((section) => section.textRange!),
            ),
          }
        : binary
          ? await parseReaderFile(
              runtime,
              new File([durable], book.source.name, { type: book.source.mime }),
              book.id,
              signal,
            )
          : book;
      allocated.push(parsed);
      const restored: ReaderBook = {
        ...parsed,
        ...(book.preserveSectionSnapshot
          ? {
              preserveSectionSnapshot: true,
              sections: restoreSectionSnapshots(parsed, book),
              toc: book.toc,
            }
          : {}),
        title: book.title,
        author: book.author,
        shelf: book.shelf,
        favorite: book.favorite,
        language: book.language,
        tags: book.tags,
        importedAt: book.importedAt,
        updatedAt: book.updatedAt,
        source: {
          ...parsed.source,
          ref: {
            id: ref.id,
            hash: source.hash,
            size: blob.size,
            mime: book.source.mime,
            storage: ref.storage === "memory" ? "memory" : "opfs",
          },
        },
      };
      books.push(restored);
    }
    check(signal);
    return books;
  } catch (reason) {
    for (const book of allocated) releaseBookResources(book);
    throw reason;
  }
}

function readShelf(value: unknown) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object") throw new Error("书架信息无效");
  const cover = "cover" in value ? value.cover : undefined;
  if (
    cover !== undefined &&
    (typeof cover !== "string" ||
      cover.length > 240000 ||
      !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/u.test(cover))
  )
    throw new Error("自定义封面无效");
  return { cover, wanted: "wanted" in value && value.wanted === true };
}
