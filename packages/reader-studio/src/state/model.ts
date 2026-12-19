import type {
  ReaderAnnotation,
  ReaderBook,
  ReaderBookmark,
  ReaderProgress,
  ReaderLocator,
  ReaderSection,
  SearchHit,
} from "@bcr/reader-core";

export type {
  ReaderAnnotation,
  ReaderBook,
  ReaderBookmark,
  ReaderLocator,
  ReaderProgress,
  ReaderSection,
  SearchHit,
} from "@bcr/reader-core";

export type ReaderTheme = "day" | "paper" | "night" | "sage";
export type ReaderLayout = "scroll" | "paged";
export type ReaderPageAnimation = "slide" | "fade" | "paper" | "none";
export type ReaderFontFamily = "sans" | "serif" | "kai";
export type ReaderLatinFontFamily = "sans" | "serif" | "mono" | "literata" | "atkinson";

export interface ReaderSettings {
  readonly textAlign?: "start" | "justify";
  readonly txtParagraphStyle?: "indent" | "spaced";
  readonly pageAnimation?: ReaderPageAnimation;
  readonly pageSpread?: boolean;
  readonly tocPinned?: boolean;
  readonly navigationWidth?: number;
  readonly fontWeight?: number;
  readonly paragraphSpacing?: number;
  readonly lineLength?: number;
  readonly books?: Readonly<
    Record<
      string,
      {
        readonly pdfZoom?: number;
        readonly pdfZoomMode?: "width" | "page" | "custom";
        readonly pdfColor?: "original" | "paper" | "night";
        readonly comic?: boolean;
        readonly direction?: "ltr" | "rtl";
        readonly fit?: "page" | "width";
        readonly spread?: boolean;
      }
    >
  >;
  readonly theme: ReaderTheme;
  readonly layout: ReaderLayout;
  readonly fontSize: number;
  readonly fontFamily: ReaderFontFamily;
  readonly latinFontFamily: ReaderLatinFontFamily;
  readonly lineHeight: number;
  readonly contentWidth: "narrow" | "wide";
}

export function readerUsesPagedText(book: ReaderBook, settings: ReaderSettings): boolean {
  const comic =
    settings.books?.[book.id]?.comic ??
    (book.source.format === "cbz" || book.rendition?.layout === "pre-paginated");
  return settings.layout === "paged" && book.source.format !== "pdf" && !comic;
}

export interface ReaderSearchSession {
  readonly query: string;
  readonly searchBookId: string | null;
  readonly searchOpen: boolean;
  readonly scope?: "book" | "library";
}

export function normalizeBookSettings(raw: unknown): NonNullable<ReaderSettings["books"]> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .slice(0, 5000)
      .flatMap(([id, value]) => {
        if (
          !id ||
          ["__proto__", "constructor", "prototype"].includes(id) ||
          typeof value !== "object" ||
          value === null
        )
          return [];
        const source = value as Record<string, unknown>;
        return [
          [
            id,
            {
              ...(typeof source.pdfZoom === "number" && Number.isFinite(source.pdfZoom)
                ? { pdfZoom: Math.max(0.1, Math.min(4, source.pdfZoom)) }
                : {}),
              ...(["width", "page", "custom"].includes(String(source.pdfZoomMode))
                ? { pdfZoomMode: source.pdfZoomMode as "width" | "page" | "custom" }
                : {}),
              ...(["original", "paper", "night"].includes(String(source.pdfColor))
                ? { pdfColor: source.pdfColor as "original" | "paper" | "night" }
                : {}),
              ...(typeof source.comic === "boolean" ? { comic: source.comic } : {}),
              ...(source.direction === "ltr" || source.direction === "rtl"
                ? { direction: source.direction }
                : {}),
              ...(source.fit === "page" || source.fit === "width" ? { fit: source.fit } : {}),
              ...(typeof source.spread === "boolean" ? { spread: source.spread } : {}),
            },
          ],
        ];
      }),
  );
}

/** One-shot request used to move from a search result into its exact context. */
export interface ReaderSearchReveal {
  readonly id: number;
  readonly bookId: string;
  readonly sectionId: string;
  readonly matchStart: number;
  readonly matchLength: number;
}

export interface ReaderState {
  readonly navigationHistory: {
    readonly back: ReadonlyArray<ReaderHistoryEntry>;
    readonly forward: ReadonlyArray<ReaderHistoryEntry>;
  };
  readonly searchScope: "library" | "book";
  readonly status: "booting" | "ready" | "error";
  readonly error: string | null;
  readonly library: ReadonlyArray<ReaderBook>;
  readonly activeBookId: string | null;
  readonly activeSectionId: string | null;
  /** Monotonic, transient signal for explicit navigation requests. */
  readonly navigationSequence: number;
  /** Monotonic, transient signal for scrubber-driven seeks. */
  readonly seekSequence: number;
  readonly progressByBook: Readonly<Record<string, ReaderProgress>>;
  readonly bookmarksByBook: Readonly<Record<string, ReadonlyArray<ReaderBookmark>>>;
  readonly annotationsByBook: Readonly<Record<string, ReadonlyArray<ReaderAnnotation>>>;
  readonly query: string;
  readonly citation?: Pick<
    SearchHit,
    "bookId" | "sectionId" | "matchStart" | "matchLength" | "snippet"
  > | null;
  readonly searchHits: ReadonlyArray<SearchHit>;
  readonly searchBookId: string | null;
  readonly searchActiveIndex: number;
  readonly searchBusy: boolean;
  readonly searchError: string | null;
  readonly searchRevision: number;
  readonly searchTruncated: boolean;
  readonly searchLimit?: number;
  readonly sourceErrorsByBook: Readonly<Record<string, string>>;
  readonly searchReveal: ReaderSearchReveal | null;
  readonly settings: ReaderSettings;
  readonly sidebarOpen: boolean;
  readonly searchOpen: boolean;
  readonly lastSavedAt: number | null;
  readonly saveError: string | null;
}

export interface ReaderHistoryEntry {
  readonly bookId: string;
  readonly locator: ReaderLocator;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  navigationWidth: 304,
  theme: "paper",
  layout: "scroll",
  pageAnimation: "slide",
  txtParagraphStyle: "indent",
  fontSize: 20,
  fontFamily: "sans",
  latinFontFamily: "sans",
  lineHeight: 1.7,
  fontWeight: 400,
  paragraphSpacing: 0.65,
  lineLength: 34,
  contentWidth: "narrow",
  textAlign: "start",
};

export type ReaderReadingStatus = "unread" | "reading" | "finished";
export function readingStatus(percentage = 0): ReaderReadingStatus {
  return percentage >= 1 ? "finished" : percentage > 0 ? "reading" : "unread";
}

function section(
  id: string,
  order: number,
  label: string,
  text: string,
  html: string,
): ReaderSection {
  return { id, order, label, kind: "text", text, html };
}

export function createDemoBook(): ReaderBook {
  const sections = [
    section(
      "opening",
      0,
      "序章 · 把时间还给阅读",
      "阅读器不应该把内容藏在按钮后面。它只需要在你打开书的那一刻，安静地把上次离开的地方交还给你。",
      `<p>阅读器不应该把内容藏在按钮后面。它只需要在你打开书的那一刻，安静地把上次离开的地方交还给你。</p><p>这是一个离线优先的阅读空间：书籍属于你的设备，进度跟随内容，搜索也不必离开当前上下文。</p>`,
    ),
    section(
      "chapter-one",
      1,
      "第一章 · 轻量的内核",
      "一套真正可扩展的阅读器，先定义出版物、章节和定位，再让格式适配器承担解析差异。",
      `<h2>第一章 · 轻量的内核</h2><p>一套真正可扩展的阅读器，先定义出版物、章节和定位，再让格式适配器承担解析差异。</p><p>TXT、Markdown、HTML、EPUB、PDF 与 CBZ 可以共享同一套书库、搜索、书签和阅读进度。区别留在边界，体验保持一致。</p><blockquote>好的抽象不是增加层数，而是让变化停留在应该变化的地方。</blockquote>`,
    ),
    section(
      "chapter-two",
      2,
      "第二章 · 找到下一页",
      "进度不是一个孤立的百分比，它应该由稳定的 Locator 表达：章节、页码和章节内的相对位置。",
      `<h2>第二章 · 找到下一页</h2><p>进度不是一个孤立的百分比，它应该由稳定的 <code>Locator</code> 表达：章节、页码和章节内的相对位置。</p><p>当窗口宽度、字体大小或排版发生变化时，阅读位置仍然可以回到同一个语义锚点，而不是某个容易漂移的像素。</p>`,
    ),
    section(
      "chapter-three",
      3,
      "第三章 · 让搜索回到内容",
      "搜索结果应该带着章节和上下文出现。点击命中后，阅读器滚动到原文，而不是把你带离阅读。",
      `<h2>第三章 · 让搜索回到内容</h2><p>搜索结果应该带着章节和上下文出现。点击命中后，阅读器滚动到原文，而不是把你带离阅读。</p><p>本地全文索引可以先用 SQLite FTS5，短查询再由内存 fallback 兜底。数据量增长时，解析与索引可以无缝移动到 Worker。</p>`,
    ),
  ];
  return {
    id: "demo-reading-space",
    title: "把时间还给阅读",
    author: "BCR Reader Lab",
    language: "zh-CN",
    source: {
      name: "reading-space.md",
      format: "markdown",
      mime: "text/markdown",
      size: 4096,
    },
    sections,
    importedAt: Date.now(),
    updatedAt: Date.now(),
    tags: ["DEMO", "MARKDOWN"],
  };
}

export function activeBook(state: ReaderState): ReaderBook | undefined {
  return state.library.find((book) => book.id === state.activeBookId);
}

export function activeSection(
  book: ReaderBook | undefined,
  state: ReaderState,
): ReaderSection | undefined {
  if (book === undefined) return undefined;
  return book.sections.find((section) => section.id === state.activeSectionId) ?? book.sections[0];
}
