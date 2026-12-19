import {
  ArrowLeft,
  BookOpen,
  CircleAlert,
  Columns2,
  Download,
  Keyboard,
  Search,
  Upload,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ActionMenu, AppOfflinePanel } from "@bcr/react";
import { readerAcceptAttribute, type ReaderBook } from "@bcr/reader-core";
import type { ReaderRestoreDiagnostics, ReaderRuntime } from "../runtime";
import { openSearchHit } from "../search/readerSearchNavigation";
import { getReaderState, reader } from "../state/store";
import { useReader } from "../state/useReader";
import { ReaderSheet } from "./ReaderSheet";
import { useReaderMobile } from "./useReaderMobile";

const ReaderBackupPanel = lazy(() =>
  import("../persistence/ReaderBackupPanel").then((module) => ({
    default: module.ReaderBackupPanel,
  })),
);

export function ReaderRecoveryBanner(props: { recovery: ReaderRestoreDiagnostics }) {
  const { recovery } = props;
  return (
    <section className="reader-recovery-banner" aria-label="书库恢复检查" role="status">
      <div className="reader-recovery-heading">
        <span className="ui-section-label">RECOVERY CHECK</span>
        <strong>
          已恢复 {recovery.restoredBooks}/{recovery.attemptedBooks} 本读物
        </strong>
      </div>
      <span className="reader-recovery-copy">
        {recovery.skippedBooks.length} 个出版物无法从本地 Artifact 重建，原有进度不会被覆盖。
      </span>
      <details className="reader-recovery-details">
        <summary>查看恢复问题</summary>
        <ul>
          {recovery.skippedBooks.map((issue) => (
            <li key={issue.bookId}>
              <strong>{issue.name}</strong>
              <span>{issue.reason}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export interface ImportJob {
  readonly total: number;
  readonly completed: number;
  readonly current: string;
  readonly cancelled: boolean;
  readonly settled: boolean;
  readonly errors: number;
  readonly failedFiles: ReadonlyArray<ImportFailure>;
}

export interface ImportFailure {
  readonly file: File;
  readonly error: string;
}

export function BootScreen(props: { error: string | null }) {
  return (
    <div className="reader-boot">
      <div className="reader-boot-card">
        <div className="reader-logo">
          <BookOpen className="reader-icon" />
        </div>
        <div>
          <strong>READER STUDIO</strong>
          <span>{props.error === null ? "正在打开你的书库…" : props.error}</span>
        </div>
        {props.error !== null && <CircleAlert className="reader-boot-alert" />}
        {props.error !== null && (
          <button type="button" onClick={() => window.location.reload()}>
            重试打开
          </button>
        )}
      </div>
    </div>
  );
}

export function ReaderSearchInput(props: { searchRef: RefObject<HTMLInputElement | null> }) {
  const query = useReader((state) => state.query);
  const searchOpen = useReader((state) => state.searchOpen);
  const searchHits = useReader((state) => state.searchHits);
  const searchActiveIndex = useReader((state) => state.searchActiveIndex);
  const scope = useReader((state) => state.searchScope);
  const onSearch = (value: string) => {
    reader.setSearchOpen(true);
    // The query is kept in the external store so the search panel and header
    // share the same source of truth without prop drilling.
    reader.setSearch(value, getReaderState().searchHits, getReaderState().searchBookId);
  };
  useEffect(() => {
    props.searchRef.current?.focus();
  }, [props.searchRef]);
  return (
    <div className={`reader-search ${searchOpen ? "is-open" : ""}`}>
      <Search className="reader-icon" />
      <input
        ref={props.searchRef}
        value={query}
        onChange={(event) => onSearch(event.target.value)}
        onFocus={() => {
          reader.setSearchOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            reader.moveSearch(1);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            reader.moveSearch(-1);
          } else if (event.key === "Enter") {
            const hit = searchHits[searchActiveIndex];
            if (hit !== undefined) {
              event.preventDefault();
              void openSearchHit(hit);
            }
          }
        }}
        placeholder={scope === "book" ? "搜索当前读物…" : "搜索整个书库…"}
        aria-label="在书库中搜索"
        role="combobox"
        aria-expanded={searchOpen}
        aria-controls={searchOpen ? "reader-search-results" : undefined}
        aria-activedescendant={
          searchOpen && searchActiveIndex >= 0
            ? `reader-search-hit-${searchActiveIndex}`
            : undefined
        }
      />
      {query && (
        <button
          type="button"
          className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg reader-search-clear"
          onClick={() => onSearch("")}
          aria-label="清空搜索"
        >
          <X className="reader-icon" />
        </button>
      )}
      <kbd className="ui-kbd">{/Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘F" : "Ctrl+F"}</kbd>
      <button
        type="button"
        className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg reader-mobile-search-close"
        aria-label="退出搜索"
        onClick={() => reader.setSearchOpen(false)}
      >
        <X className="reader-icon" />
      </button>
    </div>
  );
}

export function ReaderHeader(props: {
  book: ReaderBook;
  controlsHost: HTMLDivElement | null;
  onExit: () => void;
  onImport: (files: ReadonlyArray<File>) => void;
  notice: string | null;
  importJob: ImportJob | null;
  onCancelImport: () => void;
  onRetryFailed: () => void;
  onRecoverHandoff?: (() => void) | undefined;
  onOpenDocument: () => void;
  documentHandoffBusy: boolean;
  onInstall: () => void;
  onShortcuts: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const mobile = useReaderMobile();
  const comic = useReader(
    (state) =>
      state.settings.books?.[props.book.id]?.comic ??
      (props.book.source.format === "cbz" || props.book.rendition?.layout === "pre-paginated"),
  );
  const demo = props.book.tags.includes("DEMO");
  const controls = (
    <>
      {demo && !mobile && (
        <button
          type="button"
          className="ui-btn ui-btn-ghost reader-import-button"
          aria-label="导入读物"
          title="导入读物"
          onClick={() => fileInput.current?.click()}
        >
          <Upload className="reader-icon" />
          <span>导入</span>
        </button>
      )}
      <ActionMenu label="更多阅读操作" className="reader-library-menu" variant="menu">
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            if (getReaderState().searchScope !== "library") reader.setSearchScope("library");
            reader.setSearchOpen(true);
          }}
        >
          <Search className="reader-icon" />
          <span>搜索书库</span>
          {!mobile && (
            <kbd aria-hidden="true">
              {/Mac|iPhone|iPad/u.test(navigator.platform) ? "⌘F" : "Ctrl+F"}
            </kbd>
          )}
        </button>
        {(!demo || mobile) && (
          <button type="button" role="menuitem" onClick={() => fileInput.current?.click()}>
            <Upload className="reader-icon" />
            <span>导入读物</span>
          </button>
        )}
        {!demo && (
          <button
            role="menuitem"
            type="button"
            disabled={props.documentHandoffBusy}
            onClick={props.onOpenDocument}
          >
            <BookOpen className="reader-icon" />
            交给 Document Studio
          </button>
        )}
        {props.book.source.format !== "pdf" && (
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={comic}
            onClick={() => {
              window.dispatchEvent(new Event("bcr-reader-capture-progress"));
              const books = getReaderState().settings.books ?? {};
              reader.setSettings({
                books: { ...books, [props.book.id]: { ...books[props.book.id], comic: !comic } },
              });
            }}
          >
            <Columns2 className="reader-icon" />
            <span>漫画模式</span>
          </button>
        )}
        {!mobile && (
          <button
            type="button"
            role="menuitem"
            aria-label="阅读快捷键帮助"
            title="快捷键 (?)"
            onClick={props.onShortcuts}
          >
            <Keyboard className="reader-icon" />
            <span>快捷键帮助</span>
            <kbd aria-hidden="true">?</kbd>
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          onClick={props.onInstall}
          aria-label="Reader 安装与离线"
          title="安装与离线存储"
        >
          <Download className="reader-icon" />
          <span>安装与离线</span>
        </button>
        <div role="separator" className="ui-menu-separator" />
        <button type="button" role="menuitem" onClick={props.onExit} aria-label="返回工作区主页">
          <ArrowLeft className="reader-icon" />
          <span>返回工作区</span>
        </button>
      </ActionMenu>
      <input
        ref={fileInput}
        hidden
        tabIndex={-1}
        type="file"
        multiple
        accept={readerAcceptAttribute()}
        aria-label="导入阅读文件"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          props.onImport(files);
        }}
      />
    </>
  );
  return (
    <>
      {props.controlsHost && createPortal(controls, props.controlsHost)}
      {props.notice !== null && props.importJob === null && (
        <div className="reader-toast" role="status" aria-live="polite">
          <span>{props.notice}</span>
          {props.onRecoverHandoff !== undefined && (
            <button type="button" onClick={props.onRecoverHandoff}>
              打开 Document
            </button>
          )}
        </div>
      )}
      {props.importJob !== null && (
        <div
          className="reader-import-progress"
          data-complete={
            props.importJob.settled && !props.importJob.cancelled && props.importJob.errors === 0
              ? "true"
              : undefined
          }
          role="status"
          aria-live="polite"
        >
          <div className="reader-import-progress-copy">
            <strong>
              {props.importJob.cancelled
                ? "导入已取消"
                : props.importJob.settled
                  ? props.importJob.errors > 0
                    ? `导入完成 · ${props.importJob.errors} 个失败`
                    : "导入完成"
                  : "正在导入"}
            </strong>
            <span>
              {props.importJob.current || `${props.importJob.completed}/${props.importJob.total}`}
            </span>
          </div>
          <progress
            max={props.importJob.total}
            value={props.importJob.completed}
            aria-label="导入进度"
          />
          {!props.importJob.cancelled && !props.importJob.settled && (
            <button type="button" className="reader-import-cancel" onClick={props.onCancelImport}>
              取消
            </button>
          )}
          {props.importJob.settled && props.importJob.failedFiles.length > 0 && (
            <>
              <div className="reader-import-errors" role="alert">
                {props.importJob.failedFiles.slice(0, 3).map((failure) => (
                  <span key={`${failure.file.name}:${failure.error}`}>
                    {failure.file.name}：{failure.error}
                  </span>
                ))}
              </div>
              <button type="button" className="reader-import-retry" onClick={props.onRetryFailed}>
                {props.importJob.cancelled ? "继续导入" : "重试失败"} (
                {props.importJob.failedFiles.length})
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function ReaderInstallHelp(props: {
  runtime: ReaderRuntime;
  open: boolean;
  installed: boolean;
  canInstall: boolean;
  onInstall: () => void;
  onClose: () => void;
}) {
  const [backupOpen, setBackupOpen] = useState(false);
  const dedicated = location.pathname.startsWith("/pwa/reader/");
  return (
    <ReaderSheet
      open={props.open}
      onClose={props.onClose}
      labelId="reader-install-title"
      className="reader-install-layer"
    >
      <section
        className="reader-install-card"
        aria-labelledby="reader-install-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="reader-install-card-heading">
          <div>
            <span className="ui-section-label">READ ON THE GO</span>
            <strong id="reader-install-title">Reader · 安装与离线</strong>
          </div>
          <button
            type="button"
            className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg"
            onClick={props.onClose}
            aria-label="关闭安装说明"
          >
            <X className="reader-icon" />
          </button>
        </div>
        <p>
          {props.installed
            ? "已安装，可从桌面图标打开书库。"
            : "把书库放到手机桌面，随时继续阅读。"}
        </p>
        {!props.installed && (!dedicated || props.canInstall) && (
          <button
            type="button"
            className="ui-btn ui-btn-lg ui-btn-primary"
            onClick={props.onInstall}
          >
            {dedicated ? "安装 Reader" : "前往 Reader 安装页"}
          </button>
        )}
        {!props.installed && dedicated && (
          <details className="bcr-install-help" open={!props.canInstall}>
            <summary>通过 Chrome 菜单安装</summary>
            <p>在 Android Chrome 菜单选择“添加到主屏幕”或“安装应用”，确认名称为“BCR Reader”。</p>
            <p>未看到安装选项？请用 Chrome 打开此页；已安装时可从桌面图标打开。</p>
          </details>
        )}
        {props.open && (
          <AppOfflinePanel backup={{ label: "备份书库", run: () => setBackupOpen(true) }} />
        )}
        {backupOpen && (
          <Suspense fallback={<p role="status">正在打开备份工具…</p>}>
            <ReaderBackupPanel open runtime={props.runtime} onClose={() => setBackupOpen(false)} />
          </Suspense>
        )}
      </section>
    </ReaderSheet>
  );
}
