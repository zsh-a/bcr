import { ArrowLeft, History, ChevronDown, ChevronUp, X } from "lucide-react";
import {
  createLocator,
  locatorAtPercentage,
  percentageForLocator,
  type ReaderBook,
  type ReaderLocator,
  type ReaderTocItem,
} from "@bcr/reader-core";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { currentTxtChapter } from "../content/txtChapters";
import { READER_PDF_DOCUMENT_EVENT, readerPdfDocument } from "../adapters/readerPdfAdapter";
import { clamp, percent } from "../reading/readerPresentation";
import { reader } from "../state/store";
import { useReader } from "../state/useReader";
import { READER_CAPTURE_PROGRESS_EVENT } from "../workbench/useReaderRuntime";
import { openReaderTocItem, resolveReaderTocTarget } from "./navigation";
import { ReaderSheet } from "../workbench/ReaderSheet";
import { useReaderMobile } from "../workbench/useReaderMobile";
import { ReaderHistoryList, useReaderHistory } from "./ReaderHistoryList";
import { createRenderQueue } from "../reading/renderQueue";
const thumbnailQueue = createRenderQueue(2);

function seekLocatorAtPercentage(book: ReaderBook, value: number): ReaderLocator {
  const locator = locatorAtPercentage(book, clamp(value, 0, 1));
  const section = book.sections.find((item) => item.id === locator.sectionId);
  const imageCount = section?.contentInfo?.imageCount ?? 0;
  if (section?.kind !== "image" && imageCount <= 0) return locator;

  const count = Math.max(1, imageCount);
  return {
    ...locator,
    imageAnchor: {
      index: Math.min(count - 1, Math.floor(locator.progression * count)),
      x: 0.5,
      y: 0,
    },
  };
}

interface ReaderProgressMarker {
  readonly id: string;
  readonly label: string;
  readonly percentage: number;
  readonly item: ReaderTocItem;
}

interface PdfThumbnailCacheEntry {
  readonly image: ImageData;
  readonly cssWidth: number;
  readonly cssHeight: number;
}

const PDF_THUMBNAIL_WIDTH = 60;
const PDF_THUMBNAIL_HEIGHT = 76;

const pdfThumbnailCache = new WeakMap<ReaderBook, Map<string, PdfThumbnailCacheEntry>>();

function pdfThumbnailCacheFor(book: ReaderBook): Map<string, PdfThumbnailCacheEntry> {
  const cached = pdfThumbnailCache.get(book);
  if (cached !== undefined) return cached;
  const next = new Map<string, PdfThumbnailCacheEntry>();
  pdfThumbnailCache.set(book, next);
  return next;
}

function paintPdfThumbnail(canvas: HTMLCanvasElement, entry: PdfThumbnailCacheEntry): void {
  canvas.width = entry.image.width;
  canvas.height = entry.image.height;
  canvas.style.width = `${entry.cssWidth}px`;
  canvas.style.height = `${entry.cssHeight}px`;
  canvas.getContext("2d")?.putImageData(entry.image, 0, 0);
}

function rememberPdfThumbnail(book: ReaderBook, key: string, entry: PdfThumbnailCacheEntry): void {
  const cached = pdfThumbnailCacheFor(book);
  cached.delete(key);
  cached.set(key, entry);
  while (cached.size > 24) cached.delete(cached.keys().next().value!);
}

function progressMarkers(book: ReaderBook): readonly ReaderProgressMarker[] {
  const sections = new Map(book.sections.map((section) => [section.id, section] as const));
  const positions = new Set<string>();
  const markers: ReaderProgressMarker[] = [];
  const visit = (items: NonNullable<ReaderBook["toc"]>) => {
    for (const item of items) {
      const section = sections.get(resolveReaderTocTarget(book, item)?.sectionId ?? "");
      if (section !== undefined && !positions.has(section.id)) {
        positions.add(section.id);
        markers.push({
          id: item.id,
          label: item.label,
          percentage: percentageForLocator(book, createLocator(section)),
          item,
        });
      }
      if (item.children?.length) visit(item.children);
    }
  };
  visit(book.toc ?? []);
  markers.sort((left, right) => left.percentage - right.percentage);
  if (markers.length <= 24) return markers;
  const stride = Math.ceil(markers.length / 24);
  return markers.filter(
    (_marker, index) => index === 0 || index === markers.length - 1 || index % stride === 0,
  );
}

function ReadingMarks({ book }: { book: ReaderBook }) {
  const bookmarks = useReader((s) => s.bookmarksByBook[book.id]);
  const notes = useReader((s) => s.annotationsByBook[book.id]);
  const marks = useMemo(() => {
    // Bound density on long books, preserving both lanes for coincident marks.
    const positions = new Map<string, { left: number; ink: string }>();
    const mark = (locator: ReaderLocator, ink: string) => {
      const left = percentageForLocator(book, locator) * 100;
      positions.set((ink === "bookmark" ? "b" : "n") + Math.round(left * 2), { left, ink });
    };
    for (const entry of bookmarks ?? []) mark(entry.locator, "bookmark");
    for (const entry of notes ?? []) mark(entry.locator, entry.color ?? "mint");
    return Array.from(positions, ([key, { left, ink }]) => (
      <i key={key} data-ink={ink} style={{ left: left + "%" }} />
    ));
  }, [book, bookmarks, notes]);
  if (!marks.length) return null;
  return (
    <span
      className="reader-progress-ink"
      role="img"
      aria-label={`全书标记分布：${bookmarks?.length ?? 0} 个书签，${notes?.length ?? 0} 条笔记`}
    >
      {marks}
    </span>
  );
}

export function ReaderProgressScrubber(props: { book: ReaderBook; detail?: string }) {
  const mobile = useReaderMobile();
  const panelId = useId();
  const titleId = useId();
  const [historyOpen, setHistoryOpen] = useState(false);
  const { back, forward } = useReaderHistory();
  const activeSectionId = useReader((state) => state.activeSectionId);
  const progress = useReader((state) => state.progressByBook[props.book.id]?.percentage ?? 0);
  const [draft, setDraft] = useState(progress);
  const [dragging, setDragging] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const draftRef = useRef(progress);
  const committedRef = useRef(progress);
  const dockRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded || mobile) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !dockRef.current?.contains(event.target))
        setExpanded(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [expanded, mobile]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (dragging) return;
    const next = clamp(progress, 0, 1);
    draftRef.current = next;
    committedRef.current = next;
    setDraft(next);
  }, [dragging, progress]);

  const commit = () => {
    const next = clamp(draftRef.current, 0, 1);
    setDragging(false);
    if (Math.abs(next - committedRef.current) < 0.0005) return;
    committedRef.current = next;
    window.dispatchEvent(new Event(READER_CAPTURE_PROGRESS_EVENT));
    reader.seekLocator(seekLocatorAtPercentage(props.book, next), next, true);
  };

  const chapter = currentTxtChapter(props.book, activeSectionId);
  const section = props.book.sections.find((item) => item.id === activeSectionId);
  const context = chapter?.label ?? section?.label ?? "全书进度";
  const previewLocator = locatorAtPercentage(props.book, clamp(draft, 0, 1));
  const previewSection = props.book.sections.find((item) => item.id === previewLocator.sectionId);
  const previewChapter = currentTxtChapter(props.book, previewSection?.id ?? null);
  const previewContext = previewChapter?.label ?? previewSection?.label ?? context;
  const markers = useMemo(() => progressMarkers(props.book), [props.book]);
  const style = { "--read-progress": `${draft * 100}%` } as CSSProperties;
  const close = () => {
    setExpanded(false);
    if (!mobile) toggleRef.current?.focus({ preventScroll: true });
  };

  const panel = (
    <div className="reader-progress-panel" id={panelId}>
      <ReaderProgressPreview
        book={props.book}
        section={previewSection}
        context={previewContext}
        visible={dragging || (mobile && expanded)}
      />
      {!mobile && (
        <div className="reader-progress-dock-meta">
          <span className="reader-progress-dock-label">阅读进度</span>
          <strong title={dragging ? previewContext : context}>
            {dragging ? previewContext : context}
          </strong>
          <output htmlFor="reader-progress-range">{percent(draft)}</output>
          <button
            type="button"
            className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg"
            aria-label="收起进度调整"
            onClick={close}
          >
            <X className="reader-icon" />
          </button>
        </div>
      )}
      {mobile && (
        <div className="reader-progress-context">
          <p>{dragging ? previewContext : context}</p>
          <output htmlFor="reader-progress-range">{percent(draft)}</output>
        </div>
      )}
      <div className="reader-progress-range">
        <div className="reader-progress-markers">
          {expanded && <ReadingMarks book={props.book} />}
          {markers.map((marker) => (
            <span
              key={marker.id}
              className="reader-progress-marker"
              style={{ left: `${marker.percentage * 100}%` }}
              aria-hidden="true"
            />
          ))}
        </div>
        <input
          id="reader-progress-range"
          type="range"
          min="0"
          max="100"
          step="0.1"
          value={draft * 100}
          aria-label="调整进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(draft * 100)}
          aria-valuetext={`${percent(draft)}，${dragging ? previewContext : context}`}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture?.(event.pointerId);
            window.dispatchEvent(new Event(READER_CAPTURE_PROGRESS_EVENT));
            setExpanded(true);
            setDragging(true);
          }}
          onPointerUp={commit}
          onPointerCancel={() => {
            draftRef.current = committedRef.current;
            setDraft(committedRef.current);
            setDragging(false);
          }}
          onChange={(event) => {
            const next = clamp(Number(event.target.value) / 100, 0, 1);
            draftRef.current = next;
            setDraft(next);
          }}
          onKeyDown={(event) => {
            if (
              ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)
            ) {
              setExpanded(true);
              setDragging(true);
            }
          }}
          onFocus={() => setExpanded(true)}
          onKeyUp={commit}
          onBlur={commit}
        />
      </div>
      {!mobile && markers.length > 0 && (
        <nav className="reader-progress-chapters" aria-label="章节进度跳转">
          {markers.map((marker, index) => (
            <button
              type="button"
              key={marker.id}
              aria-current={
                marker.percentage <= draft &&
                (index === markers.length - 1 || markers[index + 1]!.percentage > draft)
                  ? "location"
                  : undefined
              }
              aria-label={`从进度条前往 ${marker.label}`}
              title={`${marker.label} · 全书 ${percent(marker.percentage)}`}
              onClick={() => {
                window.dispatchEvent(new Event(READER_CAPTURE_PROGRESS_EVENT));
                openReaderTocItem(props.book, marker.item);
                setExpanded(false);
                toggleRef.current?.focus();
              }}
            >
              <span>{String(index + 1).padStart(2, "0")}</span>
              {marker.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );

  return (
    <section
      ref={dockRef}
      onBlurCapture={(event) => {
        if (
          !mobile &&
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setExpanded(false);
      }}
      onKeyDown={(event) => {
        if (!mobile && event.key === "Escape" && expanded) {
          event.preventDefault();
          event.stopPropagation();
          setExpanded(false);
          toggleRef.current?.focus();
        }
      }}
      className={`reader-progress-dock ${dragging ? "is-dragging" : ""} ${expanded ? "is-expanded" : ""}`}
      style={style}
    >
      <button
        type="button"
        ref={toggleRef}
        className="reader-progress-toggle"
        aria-label="调整阅读进度"
        aria-expanded={expanded}
        aria-controls={panelId}
        aria-haspopup={mobile ? "dialog" : undefined}
        onClick={() => {
          setHistoryOpen(false);
          setExpanded((value) => !value);
        }}
      >
        <span className="reader-progress-position">
          <span className="reader-progress-title">{dragging ? previewContext : context}</span>
          {mobile && (
            <span className="reader-progress-summary">
              <output>{percent(draft)}</output>
              {props.detail && <span>{props.detail}</span>}
            </span>
          )}
        </span>
        {!mobile && <output>{percent(draft)}</output>}
        {expanded ? (
          <ChevronDown className="reader-icon" aria-hidden="true" />
        ) : (
          <ChevronUp className="reader-icon" aria-hidden="true" />
        )}
      </button>
      {mobile ? (
        <ReaderSheet
          open={expanded}
          onClose={close}
          labelId={titleId}
          className="reader-mobile-sheet-layer reader-progress-layer"
        >
          <section className="reader-mobile-sheet reader-progress-sheet">
            <header className="reader-progress-heading">
              {historyOpen && (
                <button
                  type="button"
                  className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg"
                  aria-label="返回进度调整"
                  onClick={() => {
                    setHistoryOpen(false);
                    requestAnimationFrame(() =>
                      dockRef.current
                        ?.querySelector<HTMLElement>('[aria-label="查看跳转历史"]')
                        ?.focus(),
                    );
                  }}
                >
                  <ArrowLeft className="reader-icon" />
                </button>
              )}
              <h2 id={titleId}>{historyOpen ? "跳转历史" : "阅读进度"}</h2>
              <button
                type="button"
                className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg"
                aria-label="收起进度调整"
                onClick={close}
              >
                <X className="reader-icon" />
              </button>
            </header>
            {historyOpen ? (
              <div className="reader-progress-history">
                <ReaderHistoryList showForward onNavigate={close} />
              </div>
            ) : (
              <>
                {panel}
                <div className="reader-progress-actions">
                  {back.length > 0 && (
                    <button
                      type="button"
                      className="reader-progress-action"
                      aria-label="返回原处"
                      onClick={() => {
                        close();
                        reader.navigateHistory("back");
                      }}
                    >
                      <ArrowLeft className="reader-icon" />
                      返回跳转前位置
                    </button>
                  )}
                  <button
                    type="button"
                    className="reader-progress-action"
                    aria-label="查看跳转历史"
                    onClick={() => {
                      setHistoryOpen(true);
                      requestAnimationFrame(() =>
                        dockRef.current
                          ?.querySelector<HTMLElement>('[aria-label="返回进度调整"]')
                          ?.focus(),
                      );
                    }}
                  >
                    <History className="reader-icon" />
                    跳转历史<span>{back.length + forward.length || "暂无"}</span>
                  </button>
                </div>
              </>
            )}
          </section>
        </ReaderSheet>
      ) : (
        panel
      )}
    </section>
  );
}

function previewSnippet(section: ReaderBook["sections"][number] | undefined): string {
  if (section === undefined) return "拖动定位";
  const text = section.text.replace(/\s+/gu, " ").trim();
  return text.slice(0, 86) || section.label || "当前位置";
}

function previewLines(section: ReaderBook["sections"][number] | undefined): string[] {
  return (
    previewSnippet(section)
      .match(/.{1,14}/gu)
      ?.slice(0, 4) ?? []
  );
}

function ReaderProgressPreview(props: {
  book: ReaderBook;
  section: ReaderBook["sections"][number] | undefined;
  context: string;
  visible: boolean;
}) {
  const sectionIndex =
    props.section === undefined ? -1 : props.book.sections.indexOf(props.section);
  const pageNumber = props.section?.pageNumber ?? sectionIndex + 1;
  const isPdf = props.book.source.format === "pdf" && pageNumber > 0;
  const snippet = previewSnippet(props.section);
  return (
    <div className="reader-progress-preview" aria-hidden={!props.visible}>
      <div className="reader-progress-preview-media">
        {isPdf ? (
          <PdfProgressThumbnail book={props.book} pageNumber={pageNumber} visible={props.visible} />
        ) : (
          <div className="reader-progress-preview-paper">
            <span>{props.book.source.format.toUpperCase()}</span>
            {previewLines(props.section).map((line, index) => (
              <i key={`${index}:${line}`}>{line}</i>
            ))}
          </div>
        )}
      </div>
      <div className="reader-progress-preview-copy">
        <span>
          {isPdf
            ? `第 ${pageNumber} / ${props.book.sections.length} 页`
            : `${Math.max(1, sectionIndex + 1)} / ${props.book.sections.length}`}
        </span>
        <strong>{props.context}</strong>
        {snippet !== props.context && <p>{snippet}</p>}
      </div>
    </div>
  );
}

export function PdfProgressThumbnail(props: {
  book: ReaderBook;
  pageNumber: number;
  visible: boolean;
  width?: number;
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [documentVersion, setDocumentVersion] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");

  useEffect(() => {
    const handleDocumentReady = () => setDocumentVersion((version) => version + 1);
    window.addEventListener(READER_PDF_DOCUMENT_EVENT, handleDocumentReady);
    return () => window.removeEventListener(READER_PDF_DOCUMENT_EVENT, handleDocumentReady);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || !props.visible) return;
    const document = readerPdfDocument(props.book);
    if (document === undefined) {
      setStatus("fallback");
      return;
    }
    const deviceScale = Math.min(window.devicePixelRatio || 1, 2);
    const cacheKey = `${props.pageNumber}:${deviceScale}:${props.width ?? PDF_THUMBNAIL_WIDTH}:${props.height ?? PDF_THUMBNAIL_HEIGHT}`;
    const cached = pdfThumbnailCacheFor(props.book).get(cacheKey);
    if (cached !== undefined) {
      paintPdfThumbnail(canvas, cached);
      setStatus("ready");
      return;
    }
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | undefined;
    let page: { cleanup: () => void } | undefined;
    setStatus("loading");
    const render = async () => {
      try {
        const loadedPage = await document.getPage(props.pageNumber);
        page = loadedPage;
        if (cancelled) return;
        const baseViewport = loadedPage.getViewport({ scale: 1 });
        const cssScale = Math.min(
          (props.width ?? PDF_THUMBNAIL_WIDTH) / baseViewport.width,
          (props.height ?? PDF_THUMBNAIL_HEIGHT) / baseViewport.height,
        );
        const viewport = loadedPage.getViewport({ scale: cssScale * deviceScale });
        const context = canvas.getContext("2d");
        if (context === null) throw new Error("Canvas 2D 不可用");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.width = `${Math.ceil(viewport.width / deviceScale)}px`;
        canvas.style.height = `${Math.ceil(viewport.height / deviceScale)}px`;
        renderTask = loadedPage.render({ canvas, canvasContext: context, viewport });
        await renderTask.promise;
        if (cancelled) return;
        rememberPdfThumbnail(props.book, cacheKey, {
          image: context.getImageData(0, 0, canvas.width, canvas.height),
          cssWidth: Math.ceil(viewport.width / deviceScale),
          cssHeight: Math.ceil(viewport.height / deviceScale),
        });
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("fallback");
      } finally {
        page?.cleanup();
      }
    };
    const controller = new AbortController();
    const frame = window.requestAnimationFrame(
      () => void thumbnailQueue(controller.signal, render).catch(() => {}),
    );
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      controller.abort();
      renderTask?.cancel();
      page?.cleanup();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [documentVersion, props.book, props.pageNumber, props.visible, props.width, props.height]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={`reader-progress-pdf-thumbnail is-${status}`}
        aria-hidden="true"
      />
      {status !== "ready" && (
        <span className="reader-progress-preview-page-number">{props.pageNumber}</span>
      )}
    </>
  );
}
