import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, Copy, Highlighter, X } from "lucide-react";
import {
  useResearchCapture,
  useRuntimeActivity,
  type ResearchCapture,
  type CaptureReceipt,
  type ResearchCaptureService,
} from "@bcr/react";
import type { ReaderBook, ReaderLocator } from "@bcr/reader-core";
import type { ReaderRuntime } from "../runtime";
import { loadReaderSelection } from "./readingPosition";
import { captureReaderSelection } from "../navigation/readerCapture";
import { ReaderSheet } from "../workbench/ReaderSheet";
import { persistReaderSnapshot } from "../persistence/readerPersistenceQueue";
import { inks, useReaderMarks } from "./useReaderMarks";
import { useReadingNavigation } from "../navigation/ReaderNavigation";
import { readAnnotations } from "../capture/readAnnotations";
import { getReaderState, reader } from "../state/store";
import { decodeTextCitation } from "@bcr/core";

const PENDING_CAPTURE_KEY = "bcr-reader-pending-capture";

function selectedText({ citation }: ResearchCapture) {
  return citation.exact.slice(citation.hit.start, citation.hit.end);
}

export function ReaderSelectionCapture(props: {
  workspaceCollections: boolean;
  onAddAnnotation: (locator: ReaderLocator) => void;
  book: ReaderBook;
  runtime: ReaderRuntime;
  onNotice: (message: string) => void;
}) {
  const service = useResearchCapture();
  const active = useRuntimeActivity();
  useReaderMarks(props.book, active);
  const { excerpt, setExcerpt } = useReadingNavigation();
  const [additional, setAdditional] = useState<ResearchCapture[]>([]);
  const [toNote, setToNote] = useState(false);
  const [palette, setPalette] = useState(false);
  const [point, setPoint] = useState<{ left: number; top: number }>();
  const [receipt, setReceipt] = useState<CaptureReceipt | null>(null);
  const [targets, setTargets] =
    useState<Awaited<ReturnType<ResearchCaptureService["destinations"]>>>();
  const [target, setTarget] = useState("");
  const [title, setTitle] = useState("");
  const [noteLocator, setNoteLocator] = useState<ReaderLocator | null>(null);
  const [selection, setSelection] = useState<ResearchCapture | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [capture, setCapture] = useState<ResearchCapture | null>(null);
  const [collectionId, setCollectionId] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const newId = useRef(crypto.randomUUID());
  useEffect(() => {
    if (!active || capture) return;
    let sequence = 0;
    const update = () => {
      const request = ++sequence;
      setPalette(false);
      const live = window.getSelection();
      if (live?.rangeCount && !live.isCollapsed) {
        const box = live.getRangeAt(0).getBoundingClientRect();
        const left = Math.max(174, Math.min(innerWidth - 174, box.left + box.width / 2));
        // A restored or extended selection can begin or end outside the viewport.
        const top = box.top > 127 ? box.top - 63 : box.bottom + 8;
        setPoint({
          left: innerWidth < 360 ? innerWidth / 2 : left,
          top: Math.max(64, Math.min(innerHeight - 122, top)),
        });
      }
      setSelection(null);
      setNoteLocator(null);
      setSelectionError(null);
      void loadReaderSelection(props.book, (locator) => ({
        capture:
          service || props.workspaceCollections
            ? captureReaderSelection(props.book, locator)
            : null,
        locator,
      })).then((result) => {
        if (request !== sequence) return;
        setSelection(result.value?.capture ?? null);
        setNoteLocator(result.value?.locator ?? null);
        setSelectionError(result.error ?? null);
      });
    };
    document.addEventListener("selectionchange", update);
    return () => {
      sequence++;
      document.removeEventListener("selectionchange", update);
    };
  }, [service, active, capture, props.book, props.workspaceCollections]);
  useEffect(() => {
    setSelection(null);
    setNoteLocator(null);
    setCapture(null);
    setReceipt(null);
    setSelectionError(null);
  }, [props.book.id, active]);
  useEffect(() => {
    if (!service || !active) return;
    try {
      const raw = sessionStorage.getItem(PENDING_CAPTURE_KEY);
      if (!raw) return;
      const pending = JSON.parse(raw);
      const citation = decodeTextCitation(pending.citation);
      const route = new URL(pending.document?.route, window.location.origin);
      if (
        !citation ||
        pending.document?.source !== "reader" ||
        pending.document?.kind !== "reader-section" ||
        typeof pending.document?.id !== "string" ||
        typeof pending.document?.title !== "string" ||
        (pending.document?.subtitle !== undefined &&
          typeof pending.document.subtitle !== "string") ||
        route.origin !== window.location.origin ||
        route.pathname !== "/reader" ||
        citation.source.scope !==
          JSON.stringify([
            "reader",
            route.searchParams.get("book"),
            route.searchParams.get("section"),
          ])
      ) {
        sessionStorage.removeItem(PENDING_CAPTURE_KEY);
        props.onNotice("待保存的摘录已失效，请回到正文重新选择。");
        return;
      }
      if (route.searchParams.get("book") !== props.book.id) return;
      setAdditional([]);
      setCapture({ ...pending, citation, note: "" });
      setCollectionId(service.collections[0]?.id ?? "");
      sessionStorage.removeItem(PENDING_CAPTURE_KEY);
    } catch {
      props.onNotice("待保存的摘录无法恢复，请回到正文重新选择。");
      try {
        sessionStorage.removeItem(PENDING_CAPTURE_KEY);
      } catch {
        /* Storage access can itself be unavailable. */
      }
    }
  }, [service, active, props.book.id]);
  useEffect(() => {
    if (!receipt) return;
    const timer = setTimeout(() => setReceipt(null), 9000);
    return () => clearTimeout(timer);
  }, [receipt]);
  useEffect(() => {
    if (!excerpt || !active) return;
    const abort = new AbortController();
    void readAnnotations(props.book, excerpt, abort.signal)
      .then((items) => {
        if (abort.signal.aborted || !items.length) return;
        const [first, ...others] = items;
        setAdditional(others);
        setNote(first!.note);
        setError(null);
        setReceipt(null);
        setToNote(true);
        setCapture(first!);
      })
      .catch((reason) => {
        if (!abort.signal.aborted) props.onNotice(String(reason));
      })
      .finally(() => {
        if (!abort.signal.aborted) setExcerpt(null);
      });
    return () => abort.abort();
  }, [active, excerpt, props.book, setExcerpt]);
  useEffect(() => {
    if (!capture || !service || !toNote) return;
    let stale = false;
    setTargets(undefined);
    void service
      .destinations(props.book.id)
      .then((items) => {
        if (stale) return;
        setTargets(items);
        setTarget(items[0]?.lastUsed ? items[0].id : "");
        const defaultTitle = props.book.title + " · 读书笔记";
        setTitle(
          items.some((item) => item.title === defaultTitle)
            ? props.book.title + " · " + selectedText(capture).slice(0, 18)
            : defaultTitle,
        );
      })
      .catch((reason) => {
        if (!stale) setError(String(reason));
      });
    return () => {
      stale = true;
    };
  }, [capture, toNote, service, props.book.id, props.book.title]);
  if (!active) return null;
  const close = () => {
    if (!saving.current) {
      setCapture(null);
      setNoteLocator(null);
      setSelection(null);
    }
  };
  const save = async () => {
    if (!capture || !service || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!getReaderState().library.some((book) => book.id === props.book.id))
        throw new Error("来源读物已移除，请重新打开后摘录。");
      await persistReaderSnapshot(props.runtime, { durableLibrary: true, strict: true });
      if (toNote) {
        const result = await service.record(
          [capture, ...additional].map((item, i) => ({
            title: target ? item.document.title : title.trim(),
            sourceTitle: item.document.title,
            summary: selectedText(item),
            source: props.book.title,
            route: item.document.route!,
            text: item.citation.exact,
            citation: item.citation,
            note: i === 0 ? note : item.note,
          })),
          target || undefined,
        );
        setReceipt(result);
      } else {
        const result = await service.save(
          collectionId ? { id: collectionId } : { id: newId.current, name: name.trim() },
          { ...capture, note },
        );
        props.onNotice(
          result === "duplicate" ? "此选段已在集合中，已有笔记保留。" : "已加入资料集合",
        );
      }
      setCapture(null);
      setNoteLocator(null);
      setSelection(null);
      window.getSelection()?.removeAllRanges();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  function open(toKnowledge: boolean) {
    if (!selection) return;
    setReceipt(null);
    setAdditional([]);
    setToNote(toKnowledge);
    if (!service) {
      if (saving.current) return;
      saving.current = true;
      void persistReaderSnapshot(props.runtime, { durableLibrary: true, strict: true })
        .then(() => {
          sessionStorage.setItem(PENDING_CAPTURE_KEY, JSON.stringify(selection));
          window.location.assign(
            selection.document.route ?? `/reader?book=${encodeURIComponent(props.book.id)}`,
          );
        })
        .catch((reason: unknown) => {
          saving.current = false;
          props.onNotice(`打开资料集合失败：${String(reason)}`);
        });
      return;
    }
    setCapture(selection);
    setCollectionId(service.collections[0]?.id ?? "");
    setNote("");
    setName("");
    setError(null);
    newId.current = crypto.randomUUID();
  }
  const dismiss = () => {
    setSelection(null);
    setNoteLocator(null);
    window.getSelection()?.removeAllRanges();
  };
  return (
    <>
      {receipt && (
        <div className="reader-receipt" role="status">
          <span>已保存至「{receipt.title}」</span>
          <button onClick={receipt.open}>查看</button>
          <button
            onClick={() => {
              setReceipt(null);
              void receipt.undo().then(
                () => props.onNotice("已撤销摘录"),
                (reason) => props.onNotice(String(reason)),
              );
            }}
          >
            撤销
          </button>
        </div>
      )}
      {selectionError && !capture && (
        <span className="reader-selection-capture" role="status">
          {selectionError}
        </span>
      )}
      {noteLocator && !capture && (
        <div
          className="reader-selection-capture reader-selection-actions"
          role="group"
          aria-label="选段操作"
          style={point ? { ...point, bottom: "auto" } : undefined}
          onPointerDown={(event) => event.preventDefault()}
        >
          {palette ? (
            <>
              {(Object.keys(inks) as Array<keyof typeof inks>).map((ink) => (
                <button
                  key={ink}
                  data-ink={ink}
                  aria-label={inks[ink] + "标记"}
                  onClick={() => {
                    reader.addAnnotation("", noteLocator, ink);
                    dismiss();
                    props.onNotice("已标记，可在目录的笔记中查看");
                  }}
                >
                  <span />
                  {inks[ink]}
                </button>
              ))}
              <button aria-label="返回选段操作" onClick={() => setPalette(false)}>
                <X size={16} />
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setPalette(true)}>
                <Highlighter size={15} />
                标记
              </button>
              <button
                aria-label="写笔记"
                onClick={() => {
                  props.onAddAnnotation(noteLocator);
                  dismiss();
                }}
              >
                批注
              </button>
              {selection && service && (
                <button
                  className="reader-clip"
                  aria-label="摘录到知识库"
                  onClick={() => open(true)}
                >
                  摘录
                </button>
              )}
              <button
                aria-label="复制选段"
                title="复制选段"
                onClick={() =>
                  void (
                    navigator.clipboard?.writeText(noteLocator.textAnchor?.exact ?? "") ??
                    Promise.reject(new Error("Clipboard unavailable"))
                  ).then(
                    () => {
                      dismiss();
                      props.onNotice("已复制选段");
                    },
                    () => props.onNotice("无法访问剪贴板，请使用系统复制"),
                  )
                }
              >
                <Copy size={16} />
              </button>
              {selection && (
                <button aria-label="加入资料集合" title="加入资料集合" onClick={() => open(false)}>
                  <BookmarkPlus size={16} />
                </button>
              )}
            </>
          )}
        </div>
      )}
      <ReaderSheet
        open={Boolean(capture && service)}
        labelId="reader-capture-title"
        onClose={close}
      >
        {capture && service ? (
          <form
            className="reader-mobile-sheet reader-data-sheet reader-capture-sheet"
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                (event.metaKey || event.ctrlKey) &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                const submit =
                  event.currentTarget.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (submit && !submit.disabled) event.currentTarget.requestSubmit(submit);
              }
            }}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div className="reader-annotation-composer-heading">
              <div>
                <strong id="reader-capture-title">保存选段</strong>
              </div>
              <button
                type="button"
                className="ui-btn ui-icon-btn ui-btn-ghost ui-btn-lg"
                aria-label="关闭摘录"
                disabled={busy}
                onClick={close}
              >
                <X className="reader-icon" />
              </button>
            </div>
            <small>
              {[...new Set([capture.document.subtitle, capture.document.title])]
                .filter(Boolean)
                .join(" · ")}
            </small>
            <blockquote>{selectedText(capture)}</blockquote>
            {!!additional.length && (
              <details className="rd-more-quotes">
                <summary>另有 {additional.length} 条摘录及批注</summary>
                {additional.map((item) => (
                  <blockquote key={item.document.id}>
                    {selectedText(item)}
                    {item.note && <p>{item.note}</p>}
                  </blockquote>
                ))}
              </details>
            )}
            {toNote ? (
              <>
                <label>
                  保存到
                  <select
                    aria-label="摘录目标笔记"
                    value={target}
                    disabled={busy || !targets}
                    onChange={(event) => setTarget(event.target.value)}
                  >
                    {targets?.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.lastUsed ? "继续追加 · " : ""}
                        {item.title}
                      </option>
                    ))}
                    <option value="">新建独立笔记</option>
                  </select>
                </label>
                {!target && (
                  <label>
                    笔记标题
                    <input
                      required
                      maxLength={500}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      disabled={busy}
                    />
                  </label>
                )}
              </>
            ) : (
              <>
                <label>
                  资料集合
                  <select
                    aria-label="摘录目标集合"
                    value={collectionId}
                    disabled={busy}
                    onChange={(event) => setCollectionId(event.target.value)}
                  >
                    {service.collections.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                    <option value="">新建资料集合</option>
                  </select>
                </label>
                {!collectionId && (
                  <label>
                    集合名称
                    <input
                      autoFocus
                      maxLength={100}
                      value={name}
                      disabled={busy}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                )}
              </>
            )}
            <label>
              {additional.length ? "第一条摘录的想法" : "添加想法"}
              <textarea
                aria-label="摘录笔记"
                maxLength={2000}
                placeholder="这段话让你想到了什么？（可选）"
                value={note}
                disabled={busy}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            {(error || service.error) && (
              <p className="reader-data-error" role="alert">
                {error ?? service.error}
              </p>
            )}
            <button
              type="submit"
              aria-keyshortcuts="Control+Enter Meta+Enter"
              title="保存 · Ctrl/⌘ + Enter"
              className="ui-btn ui-btn-lg ui-btn-primary"
              disabled={
                busy ||
                (toNote
                  ? !targets || (!target && !title.trim())
                  : !service.ready || (!collectionId && !name.trim()))
              }
            >
              {busy ? "正在保存…" : toNote ? "保存到知识库" : "保存到集合"}
            </button>
          </form>
        ) : null}
      </ReaderSheet>
    </>
  );
}
