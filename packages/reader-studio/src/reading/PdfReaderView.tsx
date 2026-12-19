import {
  readerPdfDocument,
  registerReaderPdfDocument,
  unregisterReaderPdfDocument,
} from "../adapters/readerPdfAdapter";
import { useSectionContent } from "../content/useSectionContent";
import { Skeleton } from "@bcr/react";
import { CircleAlert, ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { searchTextRanges, type ReaderBook, type ReaderSection } from "@bcr/reader-core";
import { clamp, readerErrorMessage } from "./readerPresentation";
import { getReaderState, reader } from "../state/store";
import { useReader } from "../state/useReader";
import { createRenderQueue } from "./renderQueue";
import { usePdfViewport, usePdfGestures } from "./usePdfViewport";
import { PdfPageLinks } from "./PdfPageLinks";

export function PdfReaderView(props: {
  book: ReaderBook;
  onImport: (files: ReadonlyArray<File>) => void;
  onReady?: () => void;
}) {
  const activeSectionId = useReader((state) => state.activeSectionId);
  const citation = useReader((state) => state.citation);
  const query = useReader((state) => state.query);
  const hit = useReader((state) => state.searchHits[state.searchActiveIndex]);
  const searchBookId = useReader((state) => state.searchBookId);
  const navigationSequence = useReader((state) => state.navigationSequence);
  const preferences = useReader((state) => state.settings.books?.[props.book.id]);
  const theme = useReader((state) => state.settings.theme);
  const mode = preferences?.pdfZoomMode ?? (preferences?.pdfZoom ? "custom" : "width");
  const color = preferences?.pdfColor ?? (theme === "night" ? "night" : "original");
  const setZoom = (value: number | "width" | "page") => {
    window.dispatchEvent(new Event("bcr-reader-capture-progress"));
    const locator = getReaderState().progressByBook[props.book.id]?.locator;
    const books = getReaderState().settings.books ?? {};
    reader.setSettings({
      books: {
        ...books,
        [props.book.id]: {
          ...books[props.book.id],
          pdfZoomMode: typeof value === "number" ? "custom" : value,
          ...(typeof value === "number" ? { pdfZoom: clamp(value, 0.1, 4) } : {}),
        },
      },
    });
    if (locator) reader.seekLocator(locator);
  };
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroll = rootRef.current?.closest<HTMLElement>(".reader-reading-scroll");
    if (!scroll) return;
    const followHorizontalPan = () => {
      if (toolsRef.current) toolsRef.current.style.translate = `${scroll.scrollLeft}px 0`;
    };
    followHorizontalPan();
    scroll.addEventListener("scroll", followHorizontalPan, { passive: true });
    return () => scroll.removeEventListener("scroll", followHorizontalPan);
  }, [props.book.id]);
  const [pageInput, setPageInput] = useState("");
  const editingPage = useRef(false);
  const currentPage =
    Math.max(
      0,
      props.book.sections.findIndex((section) => section.id === activeSectionId),
    ) + 1;
  useEffect(() => {
    if (!editingPage.current) setPageInput(String(currentPage));
  }, [currentPage]);
  const goPage = (page: number) => {
    const section = props.book.sections[page - 1];
    if (section !== undefined) reader.openBook(props.book.id, section.id);
  };
  const fitted = usePdfViewport(
    rootRef,
    props.book.sections[currentPage - 1]?.pageAspectRatio ?? 1 / Math.SQRT2,
  );
  const zoom =
    mode === "width" ? 1 : mode === "page" ? fitted : clamp(preferences?.pdfZoom ?? 1, 0.1, 4);
  const changeZoom = (next: number) => setZoom(next);
  usePdfGestures(rootRef, props.book, zoom, changeZoom);
  useLayoutEffect(() => {
    rootRef.current?.dispatchEvent(new Event("bcr-reader-content-ready", { bubbles: true }));
  }, [zoom]);
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const renderQueue = useMemo(() => createRenderQueue(), [props.book.id]);
  const sourceUrl = props.book.source.objectUrl;
  const sourceIssue = useReader((state) => state.sourceErrorsByBook[props.book.id]);
  const sourcePending =
    sourceUrl === undefined && props.book.source.ref !== undefined && !sourceIssue;
  useEffect(() => {
    let cancelled = false;
    let opened: PDFDocumentProxy | undefined;
    let loadingTask: { destroy: () => Promise<void> } | undefined;
    setPdfDocument(null);
    setLoading(true);
    setError(null);
    if (sourceUrl === undefined) {
      if (!sourcePending) {
        setError("PDF 源文件缺失或无法读取，请重新导入原 PDF；已有进度、书签和笔记会保留。");
        setLoading(false);
      }
      return () => {
        cancelled = true;
      };
    }
    const load = async () => {
      try {
        const shared = readerPdfDocument(props.book);
        if (shared) {
          setPdfDocument(shared);
          setLoading(false);
          props.onReady?.();
          return;
        }
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.mjs",
          import.meta.url,
        ).toString();
        if (cancelled) return;
        const task = pdfjs.getDocument(sourceUrl);
        loadingTask = task;
        const document = await task.promise;
        opened = document;
        if (cancelled) {
          await document.destroy();
          return;
        }
        registerReaderPdfDocument(props.book, document);
        setPdfDocument(document);
        setLoading(false);
        props.onReady?.();
      } catch (reason) {
        if (cancelled) return;
        setError(readerErrorMessage(reason, "PDF 打开失败"));
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (opened !== undefined) {
        unregisterReaderPdfDocument(props.book, opened);
        void opened.destroy();
      } else if (loadingTask !== undefined) void loadingTask.destroy();
    };
  }, [props.book.id, sourcePending, sourceUrl, loadAttempt]);

  return (
    <div className={`reader-pdf-view reader-pdf-color-${color}`} ref={rootRef}>
      <div ref={toolsRef} className="reader-pdf-tools" aria-label="PDF 页码与缩放">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const value = Number(pageInput);
            if (Number.isInteger(value) && value >= 1 && value <= props.book.sections.length) {
              goPage(value);
              event.currentTarget.querySelector("input")?.blur();
            }
          }}
        >
          <button
            type="button"
            className="reader-pdf-page-step"
            aria-label="PDF 上一页"
            disabled={currentPage <= 1}
            onClick={() => goPage(currentPage - 1)}
          >
            <ChevronLeft className="reader-icon" />
          </button>
          <label>
            <span className="reader-pdf-control-label" aria-hidden="true">
              页码
            </span>
            <span className="ui-sr-only">PDF 页码</span>
            <input
              aria-label="PDF 页码"
              inputMode="numeric"
              type="number"
              min="1"
              max={props.book.sections.length}
              value={pageInput}
              enterKeyHint="go"
              onFocus={() => {
                editingPage.current = true;
              }}
              onChange={(event) => setPageInput(event.target.value)}
              onBlur={() => {
                editingPage.current = false;
                setPageInput(String(currentPage));
              }}
            />
          </label>
          <span>/ {props.book.sections.length}</span>
          <button type="submit" className="ui-sr-only">
            跳转到 PDF 页码
          </button>
          <button
            type="button"
            className="reader-pdf-page-step"
            aria-label="PDF 下一页"
            disabled={currentPage >= props.book.sections.length}
            onClick={() => goPage(currentPage + 1)}
          >
            <ChevronRight className="reader-icon" />
          </button>
        </form>
        <div className="reader-pdf-zoom">
          <span className="reader-pdf-control-label" aria-hidden="true">
            缩放
          </span>
          <button
            type="button"
            className="reader-pdf-zoom-step"
            aria-label="缩小 PDF"
            disabled={zoom <= 0.1}
            onClick={() => changeZoom(zoom - 0.25)}
          >
            <Minus className="reader-icon" />
          </button>
          <select
            aria-label="PDF 缩放"
            value={mode === "custom" ? String(zoom) : mode}
            onChange={(event) => {
              const value = event.target.value;
              setZoom(value === "page" || value === "width" ? value : Number(value));
            }}
          >
            <option value="width">适合宽度</option>
            <option value="page">适合整页</option>
            {mode === "custom" && ![0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].includes(zoom) && (
              <option value={String(zoom)}>{Math.round(zoom * 100)}%</option>
            )}
            {[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((value) => (
              <option key={value} value={String(value)}>
                {value * 100}%
              </option>
            ))}
          </select>
          <button
            type="button"
            className="reader-pdf-zoom-step"
            aria-label="放大 PDF"
            disabled={zoom >= 4}
            onClick={() => changeZoom(zoom + 0.25)}
          >
            <Plus className="reader-icon" />
          </button>
        </div>
      </div>
      {loading && (
        <div className="reader-media-loading" role="status">
          {sourcePending ? "恢复 PDF…" : "打开 PDF…"}
        </div>
      )}
      {error !== null && (
        <div className="reader-media-error" role="alert">
          <CircleAlert className="reader-icon" />
          <span>{error}</span>
          <button
            type="button"
            className="reader-media-retry"
            onClick={() =>
              sourceUrl === undefined
                ? fileInput.current?.click()
                : setLoadAttempt((attempt) => attempt + 1)
            }
          >
            {sourceUrl === undefined ? "重新导入 PDF" : "重试"}
          </button>
        </div>
      )}
      <input
        ref={fileInput}
        className="ui-sr-only"
        type="file"
        accept=".pdf,application/pdf"
        aria-label="恢复 PDF 源文件"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          props.onImport(files);
        }}
      />
      {pdfDocument !== null && (
        <div
          className="reader-pdf-pages"
          aria-label="PDF 连续页面"
          style={{ width: `${zoom * 100}%` }}
        >
          {props.book.sections.map((section) => (
            <PdfPageView
              key={section.id}
              document={pdfDocument}
              book={props.book}
              section={section}
              active={section.id === activeSectionId}
              renderQueue={renderQueue}
              query={query}
              citation={
                citation?.bookId === props.book.id && citation.sectionId === section.id
                  ? citation
                  : null
              }
              navigationSequence={navigationSequence}
              matchStart={
                navigationSequence > 0 &&
                searchBookId === props.book.id &&
                hit?.bookId === props.book.id &&
                hit.sectionId === section.id
                  ? hit.matchStart
                  : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

type PdfPageStatus = "idle" | "loading" | "ready" | "error";

const PdfPageView = memo(function PdfPageView(props: {
  document: PDFDocumentProxy;
  book: ReaderBook;
  section: ReaderSection;
  active: boolean;
  renderQueue: ReturnType<typeof createRenderQueue>;
  query: string;
  citation: { matchStart: number; matchLength: number } | null;
  navigationSequence: number;
  matchStart: number | undefined;
}) {
  const pageNumber = props.section.pageNumber ?? props.section.order + 1;
  const pageShellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [textRevision, setTextRevision] = useState(0);
  const textStrings = useRef<ReadonlyArray<string>>([]);
  const focusedMatch = useRef("");
  const [hasText, setHasText] = useState(true);
  const [hasBitmap, setHasBitmap] = useState(false);
  const [nearViewport, setNearViewport] = useState(props.active || pageNumber <= 2);
  useSectionContent(props.section, nearViewport || props.active);
  const [contentWidth, setContentWidth] = useState(0);
  const [status, setStatus] = useState<PdfPageStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [renderAttempt, setRenderAttempt] = useState(0);

  useEffect(() => {
    const element = pageShellRef.current;
    if (element === null) return;
    const updateWidth = () => {
      const width = element.clientWidth;
      if (width > 0) setContentWidth(width);
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => window.removeEventListener("resize", updateWidth);
    }
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = pageShellRef.current;
    if (element === null) return;
    if (typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const root = element.closest<HTMLElement>(".reader-reading-scroll");
    const observer = new IntersectionObserver(
      (entries) => {
        setNearViewport(entries.some((entry) => entry.isIntersecting));
      },
      { root, rootMargin: "600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    if (!nearViewport || contentWidth <= 0) {
      canvas.width = 0;
      canvas.height = 0;
      setHasBitmap(false);
      setStatus("idle");
      return;
    }
    let cancelled = false;
    const buffer = document.createElement("canvas");
    const controller = new AbortController();
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | undefined;
    let textLayer: { cancel: () => void } | undefined;
    let page: { cleanup: () => void } | undefined;
    setStatus("loading");
    setError(null);
    const render = async () => {
      try {
        const loadedPage = await props.document.getPage(pageNumber);
        page = loadedPage;
        if (cancelled) {
          loadedPage.cleanup();
          return;
        }
        const baseViewport = loadedPage.getViewport({ scale: 1 });
        const targetWidth = Math.max(1, contentWidth - 2);
        // Bound backing pixels even at 400% zoom; CSS/text remain full resolution.
        const deviceScale = Math.min(
          clamp(window.devicePixelRatio || 1, 1, 2),
          Math.sqrt(
            4_000_000 / ((targetWidth * targetWidth * baseViewport.height) / baseViewport.width),
          ),
        );
        const cssScale = targetWidth / baseViewport.width;
        const viewport = loadedPage.getViewport({ scale: cssScale * deviceScale });
        const context = buffer.getContext("2d");
        if (context === null) throw new Error("Canvas 2D 不可用");
        buffer.width = Math.ceil(viewport.width);
        buffer.height = Math.ceil(viewport.height);
        renderTask = loadedPage.render({ canvas: buffer, canvasContext: context, viewport });
        await renderTask.promise;
        if (cancelled) return;
        canvas.width = buffer.width;
        canvas.height = buffer.height;
        canvas.getContext("2d")?.drawImage(buffer, 0, 0);
        buffer.width = buffer.height = 0;
        setHasBitmap(true);
        const container = textRef.current;
        if (container !== null) {
          const { TextLayer } = await import("pdfjs-dist");
          if (cancelled) return;
          container.replaceChildren();
          container.style.setProperty("--total-scale-factor", String(cssScale));
          const layer = new TextLayer({
            textContentSource: await loadedPage.getTextContent(),
            container,
            viewport: loadedPage.getViewport({ scale: cssScale }),
          });
          textLayer = layer;
          if (cancelled) {
            layer.cancel();
            return;
          }
          await layer.render();
          if (cancelled) return;
          textStrings.current = layer.textContentItemsStr;
          setHasText(layer.textContentItemsStr.some((text) => text.trim()));
          setTextRevision((value) => value + 1);
        }
        if (!cancelled) setStatus("ready");
      } catch (reason) {
        if (cancelled) return;
        setStatus("error");
        setError(readerErrorMessage(reason, "页面渲染失败"));
      } finally {
        page?.cleanup();
      }
    };
    void props.renderQueue(controller.signal, render).catch(() => undefined);
    return () => {
      cancelled = true;
      controller.abort();
      renderTask?.cancel();
      textLayer?.cancel();
      textRef.current?.replaceChildren();
      page?.cleanup();
      buffer.width = 0;
      buffer.height = 0;
    };
  }, [contentWidth, nearViewport, pageNumber, props.document, props.renderQueue, renderAttempt]);

  useEffect(() => {
    const container = textRef.current;
    if (container === null || status !== "ready") return;
    const spans = [...container.querySelectorAll<HTMLSpanElement>("span[role='presentation']")];
    const text = textStrings.current.join("");
    const ranges = props.citation
      ? [{ start: props.citation.matchStart, length: props.citation.matchLength }]
      : searchTextRanges(text, props.query, 1000);
    let offset = 0;
    let target: HTMLElement | undefined;
    spans.forEach((span, index) => {
      const value = textStrings.current[index] ?? "";
      span.replaceChildren();
      let cursor = 0;
      ranges.forEach((range) => {
        const from = Math.max(0, range.start - offset);
        const to = Math.min(value.length, range.start + range.length - offset);
        if (from >= to) return;
        span.append(document.createTextNode(value.slice(cursor, from)));
        const mark = document.createElement("mark");
        mark.textContent = value.slice(from, to);
        mark.dataset.readerSearchMatch = "true";
        if (props.citation || range.start === props.matchStart) {
          mark.className = "is-current";
          target ??= mark;
        }
        span.append(mark);
        cursor = to;
      });
      span.append(document.createTextNode(value.slice(cursor)));
      offset += value.length;
    });
    const focusKey = `${props.navigationSequence}:${props.query}:${props.matchStart}`;
    if (
      target !== undefined &&
      props.matchStart !== undefined &&
      focusedMatch.current !== focusKey
    ) {
      focusedMatch.current = focusKey;
      target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    }
  }, [
    props.query,
    props.citation,
    props.matchStart,
    props.section.text,
    props.navigationSequence,
    textRevision,
    status,
  ]);

  return (
    <section
      ref={pageShellRef}
      className={`reader-pdf-page ${props.active ? "is-active" : ""}`}
      data-reader-section={props.section.id}
      data-reader-section-index={props.section.order}
      aria-label={`PDF 第 ${pageNumber} 页`}
    >
      <div className="reader-pdf-page-meta">
        <span>{props.section.label}</span>
        {props.active && (
          <strong>{!hasText && status === "ready" ? "扫描页 · 无法搜索或选字" : "当前页"}</strong>
        )}
      </div>
      <div
        className={`reader-pdf-canvas-shell is-${status} ${hasBitmap ? "has-preview" : ""}`}
        style={{ aspectRatio: props.section.pageAspectRatio ?? 1 / Math.SQRT2 }}
      >
        {status === "idle" && <span className="reader-pdf-placeholder">滚动到此处加载页面</span>}
        {status === "loading" && !hasBitmap && (
          <>
            <Skeleton className="reader-pdf-skeleton" />
            <span className="reader-media-loading">渲染中…</span>
          </>
        )}
        {status === "error" && (
          <div className="reader-media-error" role="alert">
            <CircleAlert className="reader-icon" />
            <span>{error ?? "页面加载失败"}</span>
            <button
              type="button"
              className="reader-media-retry"
              onClick={() => setRenderAttempt((attempt) => attempt + 1)}
            >
              重试本页
            </button>
          </div>
        )}
        <canvas ref={canvasRef} className="reader-pdf-canvas" />
        <div ref={textRef} className="reader-pdf-text-layer" />
        {nearViewport && (status === "ready" || hasBitmap) && (
          <PdfPageLinks document={props.document} book={props.book} pageNumber={pageNumber} />
        )}
      </div>
    </section>
  );
});
