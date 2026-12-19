import { importSharedNote } from "../notes/actions";
import { Button, Dialog, IconButton, SharedContentInbox } from "@bcr/react";
import { Plus, Search, X } from "lucide-react";
import { type CSSProperties } from "react";
import { KNOWLEDGE_PATH } from "../../shell/host-manifests";
import { NoteSources } from "./NoteSources";
import { NoteEditor } from "../editor/NoteEditor";
import { KnowledgeSyncPanel } from "../sync/KnowledgeSyncPanel";
import { KnowledgeHistory } from "../storage/KnowledgeHistory";
import { ConflictList, resolveKnowledgeConflict } from "../sync/conflicts";
import "../editor/fonts.css";
import "../knowledge.css";
import "./workbench.css";
import { noteSearchHit } from "@bcr/knowledge-core/retrieval";
import { KnowledgeRestorePanel } from "../storage/KnowledgeRestorePanel";
import { setContext, setContextWidth } from "./workbench";
import { KnowledgeBootError, KnowledgeBootShell } from "./KnowledgeBoot";
import { NoteSwitcher } from "./NoteSwitcher";
import { KnowledgeDialog } from "./KnowledgeDialog";
import { TreeMenu } from "./TreeMenu";
import { notePath, pathKey } from "@bcr/knowledge-core/paths";
import { NoteMove } from "./NoteMove";
import "./paths.css";
import "./resource-layout.css";
import "./mobile.css";
import { useKnowledgeWorkbench } from "./useKnowledgeWorkbench";
import { KnowledgeToolbar, KnowledgeSaveStatus } from "./KnowledgeToolbar";
import { KnowledgeSidebar } from "./KnowledgeSidebar";
export function KnowledgeApp() {
  const controller = useKnowledgeWorkbench();
  const {
    services,
    mobile,
    active,
    navigate,
    store,
    state,
    ready,
    setReady,
    error,
    setError,
    message,
    setMessage,
    busy,
    setCollection,
    panel,
    setPanel,
    drawer,
    setDrawer,
    focusMode,
    setFocusMode,
    collectionName,
    setCollectionName,
    addingCollection,
    setAddingCollection,
    confirmDelete,
    setConfirmDelete,
    treeMenu,
    setTreeMenu,
    folderDelete,
    setFolderDelete,
    moveTarget,
    setMoveTarget,
    sessions,
    switcher,
    setSwitcher,
    target,
    setTarget,
    editor,
    input,
    toolbarSlot,
    content,
    scrollPositions,
    notes,
    note,
    workbench,
    sidebar,
    backlinks,
    run,
    select,
    flushEditor,
    removeFolder,
    treeItems,
    create,
    openLink,
    syncing,
    locked,
    paletteActions,
  } = controller;
  if (!ready)
    return error ? (
      <KnowledgeBootError
        error={error}
        onRetry={() => {
          setError("");
          setReady(false);
          void store.retryInitialization().then(
            () => setReady(true),
            (reason) => setError(String(reason)),
          );
        }}
      />
    ) : (
      <KnowledgeBootShell />
    );
  return (
    <div
      className={`knowledge-app ${drawer ? "show-sidebar" : ""}`}
      data-sidebar={sidebar}
      data-context={workbench.state.context}
      data-focus-mode={focusMode ? "on" : undefined}
      style={
        {
          "--w-sidebar-override":
            workbench.state.sidebarWidth === null ? undefined : `${workbench.state.sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <SharedContentInbox
        app="knowledge"
        ready={ready && !busy && !syncing}
        onAccept={async (shared) => {
          await flushEditor();
          await select(await importSharedNote(store, shared), true);
          setMessage("分享内容已保存为笔记");
        }}
      />
      <KnowledgeToolbar controller={controller} />
      <div className="knowledge-layout">
        <NoteSwitcher
          open={switcher !== null}
          notes={notes}
          initialQuery={switcher?.query ?? ""}
          onClose={() => setSwitcher(null)}
          onSelect={async (id) => {
            await select(id, true);
            const hit = noteSearchHit(store.getSnapshot().notes[id]!, switcher?.query ?? "");
            setTarget((old) => ({
              id,
              heading: switcher?.heading ?? "",
              offset: hit.match?.start ?? 0,
              sequence: (old?.sequence ?? 0) + 1,
            }));
          }}
          onCreate={create}
          actions={paletteActions}
        />
        <KnowledgeDialog
          open={addingCollection}
          title="新建集合"
          onClose={() => setAddingCollection(false)}
        >
          <form
            className="knowledge-add-collection"
            onSubmit={(event) => {
              event.preventDefault();
              if (collectionName.trim())
                void run(async () => {
                  const id = crypto.randomUUID();
                  await store.saveCollection(id, collectionName);
                  setCollectionName("");
                  setAddingCollection(false);
                  setCollection(id);
                });
            }}
          >
            <input
              autoFocus
              aria-label="新知识集合名称"
              placeholder="集合名称"
              maxLength={200}
              value={collectionName}
              onChange={(event) => setCollectionName(event.target.value)}
            />
            <Button type="submit" disabled={busy || !collectionName.trim()}>
              创建集合
            </Button>
          </form>
        </KnowledgeDialog>
        {mobile ? (
          <Dialog
            open={drawer && !focusMode}
            onClose={() => setDrawer(false)}
            title="笔记库"
            closeLabel="收起列表"
            placement="sheet"
            className="knowledge-library-sheet"
          >
            <KnowledgeSidebar controller={controller} />
            {treeMenu && (
              <TreeMenu
                x={treeMenu.x}
                y={treeMenu.y}
                items={treeItems(treeMenu.target)}
                onClose={() => setTreeMenu(null)}
              />
            )}
          </Dialog>
        ) : (
          <KnowledgeSidebar controller={controller} />
        )}
        <main className="knowledge-main">
          <NoteMove
            open={moveTarget !== null}
            target={moveTarget}
            store={store}
            flush={flushEditor}
            onClose={() => setMoveTarget(null)}
          />
          <KnowledgeDialog
            open={confirmDelete !== null}
            title="删除笔记"
            onClose={() => setConfirmDelete(null)}
            error={error}
          >
            <p>
              删除「{state.notes[confirmDelete ?? ""]?.title || "未命名笔记"}
              」？可从本机回收站恢复。
            </p>
            <div className="knowledge-dialog-actions">
              <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busy || locked}
                onClick={() =>
                  void run(async () => {
                    const id = confirmDelete;
                    if (!id) return;
                    await flushEditor();
                    await store.deleteNote(id);
                    await navigate({ to: KNOWLEDGE_PATH, search: {} });
                    setConfirmDelete(null);
                  })
                }
              >
                确认删除笔记
              </Button>
            </div>
          </KnowledgeDialog>
          <KnowledgeDialog
            open={folderDelete !== null}
            title="删除目录"
            onClose={() => setFolderDelete(null)}
            error={error}
          >
            <p>
              删除「{folderDelete ?? ""}」？其中的{" "}
              {
                notes.filter((item) =>
                  pathKey(notePath(item)).startsWith(`${pathKey(folderDelete ?? "\u0000")}/`),
                ).length
              }{" "}
              篇笔记将移到库根并改写引用，子目录一并删除。
            </p>
            <div className="knowledge-dialog-actions">
              <Button variant="ghost" onClick={() => setFolderDelete(null)}>
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  const path = folderDelete;
                  setFolderDelete(null);
                  if (path) void removeFolder(path);
                }}
              >
                确认删除目录
              </Button>
            </div>
          </KnowledgeDialog>
          {treeMenu && !mobile && (
            <TreeMenu
              x={treeMenu.x}
              y={treeMenu.y}
              items={treeItems(treeMenu.target)}
              onClose={() => setTreeMenu(null)}
            />
          )}
          {workbench.error && (
            <p role="status" className="knowledge-alert">
              {workbench.error}
            </p>
          )}
          {(message || error) && (
            <div
              role={error ? "alert" : "status"}
              className={`knowledge-notice ${error ? "is-error" : ""}`}
            >
              <span>{error || message}</span>
              <IconButton
                label="关闭提示"
                size="sm"
                onClick={() => {
                  setError("");
                  setMessage("");
                }}
              >
                <X size={15} />
              </IconButton>
            </div>
          )}
          {controller.creating && (
            <div className="knowledge-editor knowledge-new-note">
              <input
                className="knowledge-title"
                value={controller.creating.title}
                onChange={(event) => controller.updateCreation({ title: event.target.value })}
                autoFocus
                aria-label="新笔记标题"
                maxLength={500}
                placeholder="给这个想法一个名字"
                onCompositionStart={() => controller.updateCreation({ composing: true })}
                onCompositionEnd={() => controller.updateCreation({ composing: false })}
              />
            </div>
          )}
          <div
            className="knowledge-content"
            inert={!!controller.creating}
            ref={content}
            onScroll={(event) => {
              if (!active || !note) return;
              scrollPositions.current.set(note.id, event.currentTarget.scrollTop);
              if (scrollPositions.current.size > 100)
                scrollPositions.current.delete(scrollPositions.current.keys().next().value!);
            }}
          >
            <KnowledgeDialog
              open={active && panel === "sync"}
              title="同步设置"
              onClose={() => setPanel(null)}
              error={error}
            >
              <KnowledgeSyncPanel
                state={state}
                store={store}
                token={controller.token}
                auto={controller.auto}
                setAuto={controller.setAuto}
                syncing={syncing}
                onError={setError}
                flush={flushEditor}
                onViewConflicts={() => setPanel("conflicts")}
                onConnected={controller.onConnected}
                onSyncFailure={controller.onSyncFailure}
                onSyncProgress={controller.onSyncProgress}
                onClose={() => setPanel(null)}
              />
            </KnowledgeDialog>
            <KnowledgeDialog
              open={active && panel === "conflicts"}
              title="处理冲突"
              onClose={() => setPanel(null)}
              error={error}
            >
              <ConflictList
                conflicts={state.conflicts}
                busy={busy || syncing}
                onResolve={(conflict, choice, merged) =>
                  void run(async () =>
                    setMessage(await resolveKnowledgeConflict(store, conflict, choice, merged)),
                  )
                }
              />
            </KnowledgeDialog>
            <KnowledgeDialog
              open={active && panel === "restore"}
              title="恢复备份"
              onClose={() => setPanel(null)}
            >
              <KnowledgeRestorePanel
                store={store}
                flush={flushEditor}
                onClose={() => setPanel(null)}
                onRestored={() => {
                  setPanel(null);
                  setMessage("备份已恢复到本机，未修改同步连接");
                }}
              />
            </KnowledgeDialog>
            <KnowledgeDialog
              open={active && panel === "trash"}
              title="回收站"
              onClose={() => setPanel(null)}
              error={error}
            >
              <section className="knowledge-panel knowledge-history">
                <p className="knowledge-history-quiet">
                  仅保存在本机，不随同步或 ZIP 导出。恢复的笔记会参与下次同步。
                </p>
                {!state.trash.length && <p>回收站为空</p>}
                <ul className="knowledge-history-entries">
                  {state.trash.map(({ id, note: deleted, at }) => (
                    <li key={id} className="knowledge-history-entry">
                      <div className="knowledge-history-entry-head">
                        <strong>{deleted.title || "未命名笔记"}</strong>
                        <time>{new Date(at).toLocaleString()}</time>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await flushEditor();
                              await store.restoreDeleted(id);
                              setPanel(null);
                              await select(deleted.id, true);
                            })
                          }
                        >
                          恢复
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm("从本机回收站移除此记录？此操作无法撤销。"))
                              void run(() => store.discardDeleted(id));
                          }}
                        >
                          彻底删除
                        </Button>
                      </div>
                      <p className="knowledge-history-entry-summary">
                        {deleted.body.slice(0, 120)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            </KnowledgeDialog>
            <KnowledgeDialog
              open={active && panel === "history"}
              title="版本历史"
              onClose={() => setPanel(null)}
              error={error}
            >
              <KnowledgeHistory
                key={note?.id ?? "all"}
                state={state}
                note={note ?? null}
                token={controller.token}
                onRestore={(n) =>
                  run(async () => {
                    await editor.current?.flush();
                    await store.restore(n);
                    await select(n.id, true);
                    setMessage("已恢复为当前笔记，旧版本仍保留在历史中");
                  })
                }
                onError={setError}
              />
            </KnowledgeDialog>
            {note ? (
              <>
                {locked && (
                  <div role="alert" className="knowledge-alert">
                    这篇笔记存在同步冲突，双方内容已保留。
                    <Button variant="ghost" size="sm" onClick={() => setPanel("conflicts")}>
                      处理冲突
                    </Button>
                  </div>
                )}
                <NoteEditor
                  key={note.id}
                  note={note}
                  store={store}
                  collections={Object.values(state.collections)}
                  locked={locked}
                  editorRef={editor}
                  sessions={sessions}
                  notes={notes}
                  backlinks={backlinks}
                  onOpenLink={(value) => void run(() => openLink(value))}
                  target={target}
                  focusMode={focusMode}
                  contextOpen={workbench.state.context === "expanded"}
                  onContextOpenChange={(open) => {
                    if (open) setFocusMode(false);
                    workbench.setState((current) =>
                      setContext(current, open ? "expanded" : "hidden"),
                    );
                  }}
                  contextWidth={workbench.state.contextWidth}
                  onContextWidthChange={(width) =>
                    workbench.setState((current) => setContextWidth(current, width))
                  }
                  citations={
                    note.citations.length ? (
                      <NoteSources citations={note.citations} search={services.search} />
                    ) : null
                  }
                  toolbarSlot={toolbarSlot}
                  onSaveStatusChange={controller.setDraftStatus}
                  saveStatus={mobile ? <KnowledgeSaveStatus controller={controller} /> : undefined}
                />
              </>
            ) : (
              <section className="knowledge-empty">
                {notes.length ? (
                  <>
                    <h2>没有打开的笔记。</h2>
                    <p>
                      {mobile
                        ? "从笔记库选择一篇继续，也可以搜索或新建笔记。"
                        : "在左侧列表选择一篇开始，或按 ⌘/Ctrl K 搜索、新建。"}
                    </p>
                    <Button variant="ghost" onClick={() => setSwitcher({ query: "" })}>
                      <Search size={15} />
                      打开命令面板
                    </Button>
                  </>
                ) : (
                  <>
                    <svg
                      className="knowledge-empty-art"
                      aria-hidden="true"
                      viewBox="0 0 112 86"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    >
                      <path d="M14 20L66 9L79 70L27 80Z" fill="var(--color-accent-dim)" />
                      <path d="M29 9L80 13L75 76L24 72Z" fill="var(--color-surface)" />
                      <path
                        d="M36 24L63 26M35 32L69 35M34 40L55 42M33 59Q40 49 42 58T52 56"
                        strokeOpacity=".65"
                      />
                      <path d="M61 54L91 15L98 20L68 59L58 64Z" fill="var(--color-accent-dim)" />
                      <path
                        d="M91 15L94 11Q96 9 99 12L101 14Q103 16 98 20M61 54L68 59M58 64L61 59L63 61Z"
                        fill="currentColor"
                      />
                    </svg>
                    <h2>记下此刻的想法</h2>
                    <p>从空白页开始，或导入已有的 Markdown。笔记自动保存在本机。</p>
                    <div className="knowledge-empty-actions">
                      <Button variant="primary" disabled={busy} onClick={() => void run(create)}>
                        <Plus size={16} />
                        写第一篇笔记
                      </Button>
                      <Button variant="ghost" onClick={() => input.current?.click()}>
                        导入 Markdown
                      </Button>
                    </div>
                  </>
                )}
              </section>
            )}
          </div>
        </main>
      </div>
      {mobile && !note && notes.length > 0 && (
        <footer className="knowledge-mobile-actions" aria-label="笔记快捷操作">
          <KnowledgeSaveStatus controller={controller} />
          <Button variant="ghost" disabled={busy} onClick={() => void run(create)}>
            <Plus size={18} />
            新建笔记
          </Button>
        </footer>
      )}
    </div>
  );
}
