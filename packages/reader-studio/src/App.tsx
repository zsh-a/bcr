import { currentTxtChapter } from "./content/txtChapters";
import { useNavigation, SharedContentInbox, protectLocalData } from "@bcr/react";
import { readerUsesPagedText } from "./state/model";
import {
  hasDeferredContent,
  searchReaderContent,
  loadSectionContent,
  subscribeSectionContent,
} from "./content/readerContent";
import { createTextLocator } from "@bcr/reader-core";
import {
  readerResearchDocuments,
  resolveResearchRange,
  resolveReaderCitation,
} from "./researchDocuments";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { SearchDocument } from "@bcr/core";
import {
  consumeDocumentHandoff,
  getDocumentHandoffMarker,
  markDocumentHandoffExpired,
  publishDocumentHandoff,
} from "@bcr/document-core";
import { useLocationSnapshot, useLocationSearch, useOptionalRuntime } from "@bcr/react";
import {
  importReaderDocumentHandoff,
  importReaderExportBundle,
  importReaderFile,
  indexBook,
  prepareReaderDocumentHandoff,
} from "./runtime";
import {
  BootScreen,
  ReaderHeader,
  ReaderInstallHelp,
  ReaderRecoveryBanner,
  type ImportFailure,
  type ImportJob,
} from "./workbench/ReaderChrome";
import { ReaderWorkspace } from "./workbench/ReaderWorkspace";
import { activeBook } from "./state/model";
import { formatBadge, readerImportErrorMessage } from "./reading/readerPresentation";
import { getReaderState, reader } from "./state/store";
import { useReader } from "./state/useReader";
import { useReaderPwaInstall } from "./workbench/useReaderPlatform";
import {
  isAbortError,
  persistReaderSnapshot,
  useDebouncedPersist,
  useReaderBoot,
  useReaderPwaUpdate,
  useReaderSearch,
} from "./workbench/useReaderRuntime";
import "./styles.css";
import "./reading/reading-layout.css";
import "./workbench/reader-tools.css";
import "./reading/reader-surface.css";
import "./navigation/reader-progress.css";
import "./navigation/reader-navigation.css";
import "./library/reader-library.css";
import "./workbench/mobile.css";
import "./navigation/mobile-reading-bar.css";
import "./reading/pdf-reading.css";
import "./editorial.css";
import "./studio.css";
import { useReadingActivity } from "./insights/useReadingActivity";
import { connectReaderBrowserHistory } from "./navigation/browserHistory";
import { ReaderShortcutHelp } from "./workbench/ReaderShortcutHelp";

interface ReaderRouteSearch {
  readonly book?: string;
  readonly section?: string;
  readonly raw: string;
}

function parseReaderRouteSearch(value: string): ReaderRouteSearch {
  const params = new URLSearchParams(value);
  const book = params.get("book");
  const section = params.get("section");
  return {
    raw: value,
    ...(book === null ? {} : { book }),
    ...(section === null ? {} : { section }),
  };
}

export function App(props: { workspaceCollections?: boolean } = {}) {
  const navigation = useNavigation();
  const { runtime, error: runtimeError, recovery } = useReaderBoot();
  const hostServices = useOptionalRuntime();
  const pwaInstall = useReaderPwaInstall();
  const routeSearch = parseReaderRouteSearch(useLocationSearch());
  const status = useReader((state) => state.status);
  const stateError = useReader((state) => state.error);
  const active = useReader((state) => activeBook(state));
  useReadingActivity(active);
  const settings = useReader((state) => state.settings);
  const library = useReader((state) => state.library);
  const searchOpen = useReader((state) => state.searchOpen);
  const sidebarOpen = useReader((state) => state.sidebarOpen);
  const searchRef = useRef<HTMLInputElement>(null);
  const [libraryControlsHost, setLibraryControlsHost] = useState<HTMLDivElement | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const importDismissRef = useRef<number | null>(null);
  const handoffRef = useRef<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [handoffRecovery, setHandoffRecovery] = useState(false);
  const [documentHandoffBusy, setDocumentHandoffBusy] = useState(false);
  const [importJob, setImportJob] = useState<ImportJob | null>(null);
  useReaderPwaUpdate(runtime, documentHandoffBusy || (importJob !== null && !importJob.settled));
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const touchY = useRef<number | null>(null);
  const [mobileChromeVisible, setMobileChromeVisible] = useState(true);
  useEffect(() => setMobileChromeVisible(true), [active?.id, searchOpen, sidebarOpen]);
  const appliedRouteRef = useRef("");
  const citationNavigation = useLocationSnapshot().revision;
  const mobileSidebarInitializedRef = useRef(false);
  useEffect(() => {
    // Embedded Studio navigation is owned by its router; the lightweight
    // Reader and standalone entry use the browser stack directly.
    if (status !== "ready" || hostServices !== null) return;
    return connectReaderBrowserHistory();
  }, [status, hostServices]);

  useEffect(() => {
    document.title = active === undefined ? "BCR Reader" : `${active.title} · BCR Reader`;
  }, [active?.id, active?.title]);

  useEffect(() => {
    if (status !== "ready" || mobileSidebarInitializedRef.current) return;
    mobileSidebarInitializedRef.current = true;
    const url = new URL(location.href);
    if (url.searchParams.get("action") === "library") {
      if (!getReaderState().sidebarOpen) reader.toggleSidebar();
      url.searchParams.delete("action");
      history.replaceState(history.state, "", url);
      return;
    }
    if (window.matchMedia("(max-width: 860px)").matches && getReaderState().sidebarOpen) {
      reader.toggleSidebar();
    }
  }, [status]);

  useEffect(() => {
    if (routeSearch.book === undefined) {
      appliedRouteRef.current = "";
      return;
    }
    if (status !== "ready") return;
    const routeKey = `${routeSearch.raw}|${citationNavigation}`;
    if (appliedRouteRef.current === routeKey) return;
    const book = library.find((candidate) => candidate.id === routeSearch.book);
    if (book === undefined) {
      setNotice("引用的读物不在本地书库中，请先恢复或导入原资料。");
      return;
    }
    const section = book.sections.find((item) => item.id === routeSearch.section);
    if (routeSearch.section && !section) {
      setNotice("引用的章节不存在，请检查原资料是否已更新。");
      return;
    }
    let cancelled = false;
    const sequence = getReaderState().navigationSequence;
    const release = subscribeSectionContent(section, () => {});
    const apply = async () => {
      if (section) await loadSectionContent(section);
      if (cancelled || getReaderState().navigationSequence !== sequence) return;
      appliedRouteRef.current = routeKey;
      reader.openBook(book.id, routeSearch.section);
      const params = new URLSearchParams(routeSearch.raw);
      if (section && params.has("cite")) {
        const resolved = resolveReaderCitation(book.id, section, params);
        if (resolved.status === "exact" || resolved.status === "relocated") {
          reader.seekLocator(createTextLocator(section, resolved.hit.start, resolved.hit.end));
          reader.showCitation({
            bookId: book.id,
            sectionId: section.id,
            snippet: section.text.slice(resolved.hit.start, resolved.hit.end),
            matchStart: resolved.hit.start,
            matchLength: resolved.hit.end - resolved.hit.start,
          });
          setNotice(
            resolved.status === "relocated" ? "来源内容已变化，已根据原文与前后文重新定位。" : null,
          );
        } else
          setNotice(
            resolved.status === "ambiguous"
              ? "原文存在多个匹配位置，无法唯一定位，请对照摘录核对。"
              : "引用正文已变化或缺失，已打开章节，请对照摘录核对。",
          );
      } else if (section && params.has("start")) {
        const range = resolveResearchRange(section.text, params);
        if (range) reader.setLocator(createTextLocator(section, range.start, range.end));
        else setNotice("引用正文已变化或尚未恢复，已打开章节；请对照集合中保存的原文。");
      }
    };
    void apply()
      .catch(() => {
        if (!cancelled) setNotice("引用正文加载失败，请重试打开引用。");
      })
      .finally(release);
    return () => {
      cancelled = true;
      release();
    };
  }, [status, routeSearch.book, routeSearch.section, routeSearch.raw, library, citationNavigation]);

  useEffect(() => {
    const search = hostServices?.search;
    if (search === undefined || runtime === null || status !== "ready") return;
    const records: SearchDocument[] = [];
    for (const book of library) {
      const bookBody = [book.author ?? "", book.language ?? "", ...book.tags]
        .filter(Boolean)
        .join(" ");
      records.push({
        id: `reader:book:${book.id}`,
        source: "reader",
        kind: "reader-book",
        title: book.title,
        subtitle: `${formatBadge(book.source.format)}${book.author === undefined ? "" : ` · ${book.author}`}`,
        ...(bookBody.length === 0 ? {} : { body: bookBody }),
        tags: ["reader", book.source.format, ...book.tags],
        route: `/reader?book=${encodeURIComponent(book.id)}`,
        updatedAt: book.updatedAt,
      });
      if (!hasDeferredContent(book)) records.push(...readerResearchDocuments(book));
    }
    search.replaceSource("reader", records);
    return search.registerQuerySource?.(
      "reader",
      async (query, signal) => {
        const documents: SearchDocument[] = [];
        for (const book of library) {
          if (!hasDeferredContent(book)) continue;
          const hits = await searchReaderContent(book, query, signal);
          for (const hit of hits) {
            const scope = JSON.stringify(["reader", book.id, hit.sectionId]);
            const params = new URLSearchParams({ book: book.id, section: hit.sectionId });
            documents.push({
              id: `reader:section:${book.id}:${hit.sectionId}:${hit.excerptStart}`,
              source: "reader",
              kind: "reader-section",
              title: currentTxtChapter(book, hit.sectionId)?.label ?? hit.label,
              subtitle: book.title,
              body: hit.excerpt,
              route: `/reader?${params}`,
              updatedAt: book.updatedAt,
              citation: { scope, unit: scope, version: hit.version, offset: hit.excerptStart },
            });
            if (documents.length >= 80) return documents;
          }
        }
        return documents;
      },
      (scope) => {
        try {
          const value = JSON.parse(scope);
          return (
            Array.isArray(value) &&
            value[0] === "reader" &&
            library.some((book) => book.id === value[1] && hasDeferredContent(book))
          );
        } catch {
          return false;
        }
      },
    );
  }, [hostServices?.search, runtime, status, library]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        document.querySelector("dialog[open], [popover]:popover-open") !== null
      )
        return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "f") {
        event.preventDefault();
        if (getReaderState().searchScope !== "library") reader.setSearchScope("library");
        reader.setSearchOpen(true);
        window.setTimeout(() => searchRef.current?.focus(), 0);
      }
      if (event.key === "Escape") {
        if (document.fullscreenElement !== null) return;
        if (searchOpen) reader.setSearchOpen(false);
        else if (sidebarOpen) reader.toggleSidebar();
      }
      const editable =
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable='true']");
      if (
        editable ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      const key = event.key.toLocaleLowerCase();
      if (key === "?") {
        event.preventDefault();
        setShortcutHelpOpen(true);
      } else if (key === "b") {
        event.preventDefault();
        window.dispatchEvent(new Event("bcr-reader-capture-progress"));
        reader.toggleBookmark();
      } else if (key === "t" || key === "s") {
        const button = document.querySelector<HTMLButtonElement>(
          key === "t" ? '[aria-label="打开阅读目录"]' : '[aria-label="打开阅读设置"]',
        );
        if (button) {
          event.preventDefault();
          button.click();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen, sidebarOpen]);

  const cancelImport = useCallback(() => {
    importAbortRef.current?.abort();
  }, []);

  const installReader = useCallback(async () => {
    setInstallHelpOpen(true);
  }, []);

  useEffect(
    () => () => {
      importAbortRef.current?.abort();
      if (importDismissRef.current !== null) window.clearTimeout(importDismissRef.current);
    },
    [],
  );

  const importFiles = useCallback(
    async (files: ReadonlyArray<File>) => {
      if (runtime === null || files.length === 0 || importAbortRef.current !== null) return false;
      if (importDismissRef.current !== null) {
        window.clearTimeout(importDismissRef.current);
        importDismissRef.current = null;
      }
      const controller = new AbortController();
      importAbortRef.current = controller;
      setImportJob({
        total: files.length,
        completed: 0,
        current: "",
        cancelled: false,
        settled: false,
        errors: 0,
        failedFiles: [],
      });
      let errors = 0;
      let completed = 0;
      let duplicates = 0;
      const failedFiles: ImportFailure[] = [];
      for (const file of files) {
        if (controller.signal.aborted) break;
        setImportJob((previous) =>
          previous === null ? previous : { ...previous, current: file.name },
        );
        try {
          const isExportBundle =
            /\.json$/iu.test(file.name) ||
            file.type.toLocaleLowerCase().startsWith("application/json");
          const book = isExportBundle
            ? await importReaderExportBundle(runtime, file, controller.signal)
            : await importReaderFile(runtime, file, controller.signal, getReaderState().library);
          if (controller.signal.aborted) break;
          const added = reader.addBook(book);
          await persistReaderSnapshot(runtime, { durableLibrary: true, strict: true });
          void protectLocalData();
          if (added) {
            await indexBook(runtime, book, controller.signal);
            setNotice(
              isExportBundle
                ? `${book.title} 已从 Export Bundle 加入书库`
                : `${book.title} 已加入书库`,
            );
          } else {
            duplicates++;
            setNotice(`${file.name} 已在书库`);
          }
        } catch (reason) {
          if (isAbortError(reason)) break;
          errors += 1;
          const message = readerImportErrorMessage(reason);
          failedFiles.push({ file, error: message });
          setNotice(message);
        } finally {
          if (!controller.signal.aborted) completed += 1;
          setImportJob((previous) =>
            previous === null
              ? previous
              : {
                  ...previous,
                  completed: controller.signal.aborted ? previous.completed : completed,
                  current: "",
                  errors,
                  failedFiles: [...failedFiles],
                },
          );
        }
      }
      const cancelled = controller.signal.aborted;
      if (cancelled) {
        for (const file of files.slice(completed)) {
          if (!failedFiles.some((failure) => failure.file === file)) {
            failedFiles.push({ file, error: "导入已取消" });
          }
        }
      }
      setImportJob((previous) =>
        previous === null
          ? previous
          : {
              ...previous,
              completed,
              current: "",
              cancelled,
              settled: true,
              errors,
              failedFiles: [...failedFiles],
            },
      );
      importAbortRef.current = null;
      const importNotice = cancelled
        ? "导入已取消"
        : errors > 0
          ? `导入完成，${errors} 个文件失败`
          : duplicates > 0
            ? `导入完成 · ${duplicates} 个文件已在书库`
            : "导入完成";
      setNotice(importNotice);
      importDismissRef.current = window.setTimeout(
        () => {
          setNotice((current) => (current === importNotice ? null : current));
          setImportJob(null);
          importDismissRef.current = null;
        },
        cancelled && failedFiles.length > 0
          ? 12_000
          : cancelled
            ? 1800
            : errors > 0
              ? 12_000
              : 2400,
      );
      return !cancelled && errors === 0;
    },
    [runtime],
  );

  const retryFailedImports = useCallback(() => {
    const files = importJob?.failedFiles.map((failure) => failure.file) ?? [];
    if (files.length === 0 || importAbortRef.current !== null) return;
    setImportJob(null);
    setNotice(`正在重试 ${files.length} 个失败文件`);
    void importFiles(files);
  }, [importFiles, importJob]);

  useEffect(() => {
    const containsFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const over = (event: DragEvent) => {
      if (containsFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!containsFiles(event)) return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (!event.dataTransfer?.files.length) return;
      void importFiles([...event.dataTransfer.files]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [importFiles]);

  const handoffDocument = useCallback(() => {
    if (active === undefined || runtime === null || documentHandoffBusy) return;
    const hostArtifacts = hostServices?.artifacts;
    if (hostArtifacts === undefined) {
      setNotice("请从 Studio Shell 打开 Reader，才能把内容交给 Document Studio");
      return;
    }
    setDocumentHandoffBusy(true);
    void prepareReaderDocumentHandoff(runtime, hostArtifacts, active)
      .then(({ file, sourceRef, content, contentRef }) => {
        const handoffId = publishDocumentHandoff({
          jobId: active.id,
          target: "document",
          name: active.source.name,
          format: content.format,
          file,
          size: active.source.size,
          sourceRef,
          contentRef,
          content,
        });
        setNotice(`${active.title} 正在交给 Document Studio；结构化内容与源文件已托管`);
        window.location.assign(`/documents?handoff=${encodeURIComponent(handoffId)}`);
      })
      .catch((reason: unknown) => {
        setNotice(
          `交给 Document Studio 失败：${reason instanceof Error ? reason.message : String(reason)}`,
        );
      })
      .finally(() => setDocumentHandoffBusy(false));
  }, [active, documentHandoffBusy, hostServices?.artifacts, runtime]);

  useEffect(() => {
    if (runtime === null || status !== "ready") return;
    const handoffId = new URLSearchParams(window.location.search).get("document");
    if (handoffId === null || handoffId === handoffRef.current) return;
    handoffRef.current = handoffId;
    const handoff = consumeDocumentHandoff(handoffId, "reader");
    navigation.navigate("/reader", true);
    if (handoff === undefined) {
      const marker = getDocumentHandoffMarker();
      markDocumentHandoffExpired(handoffId, "reader");
      setHandoffRecovery(true);
      setNotice(
        marker?.id !== handoffId || marker.target !== "reader"
          ? "Document handoff 已过期；请从 Document Studio 重新导入源文件"
          : `Document handoff「${marker.name}」已过期；请从 Document Studio 重新导入源文件`,
      );
      return;
    }
    setHandoffRecovery(false);
    void (async () => {
      try {
        const book = await importReaderDocumentHandoff(runtime, handoff, hostServices?.artifacts);
        const added = reader.addBook(book);
        await persistReaderSnapshot(runtime, { durableLibrary: true });
        if (added) {
          await indexBook(runtime, book);
          setNotice(
            handoff.translation !== undefined || handoff.translationRef !== undefined
              ? `${book.title} 已从 Translation Package 加入书库`
              : handoff.content !== undefined || handoff.contentRef !== undefined
                ? `${book.title} 已从 Content Package 加入书库`
                : `${book.title} 已从源 Artifact 加入书库`,
          );
        } else {
          setNotice(`${handoff.name} 已在书库`);
        }
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason);
        setHandoffRecovery(true);
        setNotice(message);
      }
    })();
  }, [hostServices?.artifacts, runtime, status]);

  if (status === "booting" || runtime === null) {
    return <BootScreen error={runtimeError} />;
  }
  if (active === undefined) {
    return <BootScreen error={stateError ?? runtimeError ?? "没有可阅读的内容"} />;
  }
  return (
    <div
      onPointerMove={(e) => {
        if (
          e.pointerType === "mouse" &&
          !mobileChromeVisible &&
          !(
            e.target instanceof Element &&
            e.target.closest(
              ".reader-quiet-heading, .reader-quiet-workspace, .reader-mobile-chrome-reveal",
            )
          ) &&
          (e.clientY < 42 || e.clientY > innerHeight - 42)
        )
          setMobileChromeVisible(true);
      }}
      onTouchStart={(e) => {
        touchY.current =
          e.touches.length === 1 &&
          e.target instanceof Element &&
          e.target.closest(".reader-reading-scroll")
            ? e.touches[0]!.clientY
            : null;
      }}
      onTouchMove={(e) => {
        if (
          touchY.current === null ||
          e.touches.length !== 1 ||
          sidebarOpen ||
          searchOpen ||
          window.getSelection()?.toString()
        )
          return;
        const y = e.touches[0]!.clientY;
        if (Math.abs(touchY.current - y) < 38) return;
        setMobileChromeVisible(y > touchY.current);
        touchY.current = y;
      }}
      onWheel={(e) => {
        if (
          e.deltaY > 12 &&
          e.target instanceof Element &&
          e.target.closest(".reader-reading-scroll") &&
          !sidebarOpen &&
          !searchOpen &&
          !window.getSelection()?.toString()
        )
          setMobileChromeVisible(false);
        if (e.deltaY < -12) setMobileChromeVisible(true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) setMobileChromeVisible(true);
      }}
      data-read-theme={settings.theme}
      className={`reader-studio ${readerUsesPagedText(active, settings) ? "reader-paged-session" : ""} ${mobileChromeVisible ? "mobile-chrome-visible" : "mobile-chrome-hidden"}`}
    >
      <ReaderEffects runtime={runtime} />
      <a className="reader-skip-link" href="#reader-content">
        跳到正文
      </a>
      <ReaderHeader
        controlsHost={libraryControlsHost}
        book={active}
        onExit={() => window.location.assign("/")}
        onImport={(files) => void importFiles(files)}
        notice={notice}
        importJob={importJob}
        onCancelImport={cancelImport}
        onRetryFailed={retryFailedImports}
        onRecoverHandoff={handoffRecovery ? () => window.location.assign("/documents") : undefined}
        onOpenDocument={handoffDocument}
        documentHandoffBusy={documentHandoffBusy}
        onInstall={() => void installReader()}
        onShortcuts={() => setShortcutHelpOpen(true)}
      />
      <SharedContentInbox
        app="reader"
        onCancel={cancelImport}
        ready={runtime !== null && !(importJob && !importJob.settled)}
        onAccept={async (content) => {
          if (!(await importFiles(content.files)))
            throw new Error("部分文件未能导入，请检查文件后重试");
        }}
      />
      <ReaderShortcutHelp open={shortcutHelpOpen} onClose={() => setShortcutHelpOpen(false)} />
      <ReaderInstallHelp
        runtime={runtime}
        open={installHelpOpen}
        installed={pwaInstall.isInstalled}
        canInstall={pwaInstall.canInstall}
        onInstall={() => void pwaInstall.install()}
        onClose={() => setInstallHelpOpen(false)}
      />
      {recovery !== null && recovery.skippedBooks.length > 0 && (
        <ReaderRecoveryBanner recovery={recovery} />
      )}
      <ReaderWorkspace
        onLibraryControlsMount={setLibraryControlsHost}
        searchRef={searchRef}
        workspaceCollections={props.workspaceCollections ?? false}
        runtime={runtime}
        onImport={(files) => void importFiles(files)}
        onNotice={setNotice}
        onToggleMobileChrome={() => {
          setMobileChromeVisible((visible) => !visible);
          requestAnimationFrame(() =>
            document
              .querySelector<HTMLElement>(".reader-reading-scroll")
              ?.focus({ preventScroll: true }),
          );
        }}
      />
    </div>
  );
}

const ReaderEffects = memo(function ReaderEffects(props: {
  runtime: Parameters<typeof useDebouncedPersist>[0];
}) {
  useDebouncedPersist(props.runtime);
  useReaderSearch(props.runtime);
  return null;
});
