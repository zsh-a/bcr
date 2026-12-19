import { ProjectInUseError } from "@bcr/runtime-browser/project-lease";
import { currentPwa } from "../pwa/routing";
import { pwaForApp } from "../pwa/apps";
import { syncInstallMetadata } from "../pwa/install";
import type { SearchDocument } from "@bcr/core";
import { NavigationBridge } from "./NavigationBridge";
import {
  AgentProvider,
  Toast,
  useAgentHost,
  useNavigation,
  RuntimeActivity,
  RuntimeProvider,
  useRuntimeSession,
  useUpdateParticipant,
  useRunningApps,
} from "@bcr/react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Suspense, useCallback, useEffect, useLayoutEffect, useState } from "react";
import { CommandPalette } from "../components/CommandPalette";
import { SearchPanel } from "../components/SearchPanel";
import { WorkspaceNavigation } from "../components/WorkspaceNavigation";
import { createRuntimeServices, createShellRuntime } from "../runtime";
import { SearchBridge } from "../search-bridge";
import { appIdFromPath, LAUNCH_PAD_APPS, MANIFESTS } from "./registry";
import { Home } from "./Home";
import { WorkspaceErrorBoundary } from "./WorkspaceErrorBoundary";
import { ResearchCaptureBridge } from "../research/CaptureBridge";
import { PLUGINS } from "./registry";
import { workspaceSearchPlugin } from "../assistant/workspace-search-plugin";
import { PluginHost } from "./PluginHost";
import { AssistantWindow, type AssistantVisibility } from "../assistant/AssistantWindow";
import { ExternalAgentBridge } from "../assistant/ExternalAgentBridge";
import { createAgentHost } from "@bcr/agent";
import { createAgentStorage, createBrowserCredentials, browserSettingsStorage } from "@bcr/react";
import { useStudio } from "../useStudio";
import { studio } from "../store";
import {
  readRecentWorkspaces,
  rememberWorkspace,
  RECENT_WORKSPACES_KEY,
} from "./recent-workspaces";

/**
 * OS 式 Shell 根布局（§12：URL 即状态）：
 * - `/` 启动台，其余路由由 `MANIFESTS` 注册表定义（见 `shell/registry.ts`），
 *   浏览器前进/后退天然可用。
 * - Keep-alive：进入过的 App 常驻挂载，切走仅 display:none——
 *   worker 内任务、视频播放、字幕编辑状态全部保留。
 * - Shell 启动时初始化共享 Runtime（scheduler / worker pool / OPFS），
 *   领域计算会话继承 Host 预算；应用激活状态与计算生命周期独立。
 */
export function Shell() {
  const [agent] = useState(() =>
    createAgentHost({
      storage: createAgentStorage(),
      credentials: createBrowserCredentials(),
      settingsStorage: browserSettingsStorage("localStorage"),
    }),
  );
  useEffect(() => {
    const flush = () => {
      void agent.conversations.flush();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      agent.conversations.dispose();
    };
  }, [agent]);
  return (
    <NavigationBridge>
      <AgentProvider host={agent}>
        <ShellContent />
      </AgentProvider>
    </NavigationBridge>
  );
}

const focusedPwa = currentPwa?.boot === "independent";
function canRunFocused(app: (typeof MANIFESTS)[number]) {
  return app.installation.boot === "independent" || app.installation.boot === "reader";
}
const focusedPlugins = [
  workspaceSearchPlugin,
  ...MANIFESTS.filter((app) =>
    focusedPwa ? app.id === currentPwa?.key : canRunFocused(app),
  ).flatMap((app) => app.plugins ?? []),
];

// A competing writer owns the shared project, not every app in this origin.
async function openShell() {
  if (focusedPwa) return createShellRuntime();
  try {
    return await createRuntimeServices();
  } catch (error) {
    if (!(error instanceof ProjectInUseError)) throw error;
    return createShellRuntime();
  }
}
function ShellContent() {
  const { conversations } = useAgentHost();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const location = useRouterState({ select: (s) => s.location });
  const pathname = location.pathname;
  const active = appIdFromPath(pathname);
  const href = `${pathname}${location.searchStr}${location.hash ? `#${location.hash}` : ""}`;
  const [recent, setRecent] = useState(() => {
    try {
      return readRecentWorkspaces(localStorage.getItem(RECENT_WORKSPACES_KEY), MANIFESTS);
    } catch {
      return [];
    }
  });
  useEffect(() => {
    if (active === "home") return;
    setRecent((items) => rememberWorkspace(items, { appId: active, href, visitedAt: Date.now() }));
  }, [active, href]);
  useEffect(() => {
    try {
      localStorage.setItem(RECENT_WORKSPACES_KEY, JSON.stringify(recent));
    } catch {
      // Recent navigation remains available for this session when storage is unavailable.
    }
  }, [recent]);
  const { services, error } = useRuntimeSession(openShell);
  const independent = !services?.metadata;
  useUpdateParticipant({
    blocked: () =>
      services === null
        ? "工作台尚未就绪，请稍后更新。"
        : conversations.getSnapshot().running
          ? "Agent 正在执行任务，请完成或停止后再更新。"
          : null,
    save: async () => {
      await conversations.flush();
      const snapshot = conversations.getSnapshot();
      if (snapshot.loading || snapshot.storageError)
        throw new Error(snapshot.storageError ?? "会话正在加载，请稍后更新。");
    },
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [externalOpen, setExternalOpen] = useState(false);
  const [externalConnected, setExternalConnected] = useState(false);
  const [assistantVisibility, setAssistantVisibility] = useState<AssistantVisibility>("closed");
  useLayoutEffect(() => {
    syncInstallMetadata(currentPwa ?? (active === "home" ? undefined : pwaForApp(active)));
  }, [active]);
  useLayoutEffect(() => {
    conversations.setOptions({
      workspaceId: active,
      workspaceLabel: MANIFESTS.find((app) => app.id === active)?.title ?? "工作台",
    });
  }, [active, conversations]);
  const openPanel = useCallback((id: string) => {
    if (id === "assistant") setAssistantVisibility("open");
  }, []);
  const [visited, setVisited] = useState<ReadonlyArray<string>>(active === "home" ? [] : [active]);

  useEffect(() => {
    if (active !== "home") {
      setVisited((list) => (list.includes(active) ? list : [...list, active]));
    }
  }, [active]);

  // ⌘K 命令面板；Alt+0 主页 / Alt+数字 切 App（⌘+数字被浏览器标签页占用）
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setAssistantVisibility((value) => (value === "open" ? "minimized" : "open"));
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchOpen((open) => !open);
        return;
      }
      if (event.altKey && event.code === "Digit0") {
        event.preventDefault();
        void navigate({ to: "/" });
        return;
      }
      if (event.altKey && /^Digit[1-9]$/.test(event.code)) {
        // Index the launch pad, not the full registry: what the pad numbers is
        // what the shortcut opens.
        const app = LAUNCH_PAD_APPS[Number(event.code.slice(5)) - 1];
        if (app !== undefined) {
          event.preventDefault();
          void navigate({ to: app.path });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, openPanel]);

  const openSearchDocument = (document: SearchDocument): void => {
    const route = document.route;
    if (route === undefined || route.length === 0) return;
    navigation.navigate(route);
  };

  if (error !== null) return <div role="alert">Runtime 启动失败：{error}</div>;

  if (services === null) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="font-mono text-xs text-faint">
          runtime 初始化中…（scheduler · worker pool · opfs）
        </p>
      </div>
    );
  }

  return (
    <RuntimeProvider services={services}>
      <RuntimeUpdateGuard />
      <FileImportFeedback />
      <ResearchCaptureBridge enabled={!independent}>
        <SearchBridge services={services} />
        <PluginHost plugins={independent ? focusedPlugins : PLUGINS} />
        <WorkspaceNavigation
          active={active}
          recent={recent}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenAgent={() => openPanel("assistant")}
          onOpenExternalAgent={independent ? undefined : () => setExternalOpen(true)}
          externalAgentConnected={externalConnected}
        >
          <div className={active === "home" ? "h-full min-h-0" : "hidden"}>
            <Home active={active === "home"} recent={recent} />
          </div>
          {MANIFESTS.filter((app) => visited.includes(app.id)).map((app) => (
            <div
              key={app.id}
              className={app.id === active ? "relative isolate h-full min-h-0" : "hidden"}
            >
              {independent && !canRunFocused(app) ? (
                <div
                  className="flex h-full flex-col items-center justify-center gap-4"
                  role="alert"
                >
                  <p>此应用需要工作区写入权限。请关闭占用工作区的标签页后重新打开。</p>
                  <button
                    className="ui-btn ui-btn-primary"
                    onClick={() => window.location.reload()}
                  >
                    重新打开
                  </button>
                  <button className="ui-btn" onClick={() => void navigate({ to: "/" })}>
                    返回工作区
                  </button>
                </div>
              ) : (
                <WorkspaceErrorBoundary title={app.title}>
                  <Suspense
                    fallback={
                      <div className="flex h-full items-center justify-center">
                        <p className="font-mono text-xs text-faint">{app.title} 加载中…</p>
                      </div>
                    }
                  >
                    <RuntimeActivity active={app.id === active}>
                      <app.component />
                    </RuntimeActivity>
                  </Suspense>
                </WorkspaceErrorBoundary>
              )}
            </div>
          ))}
        </WorkspaceNavigation>
        {!independent && (
          <ExternalAgentBridge
            open={externalOpen}
            onClose={() => setExternalOpen(false)}
            onConnected={setExternalConnected}
          />
        )}
        <AssistantWindow
          visibility={assistantVisibility}
          onVisibilityChange={setAssistantVisibility}
        />
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onOpenPanel={openPanel} />
        <SearchPanel
          recent={recent}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          onNavigate={openSearchDocument}
        />
      </ResearchCaptureBridge>
    </RuntimeProvider>
  );
}

function RuntimeUpdateGuard() {
  const running = useRunningApps();
  useUpdateParticipant({
    blocked: () =>
      studio.getSnapshot().runningCount > 0 || Object.values(running).some((count) => count > 0)
        ? "仍有任务运行中，请完成后再更新。"
        : null,
    save: async () => {},
  });
  return null;
}

function FileImportFeedback() {
  const error = useStudio((state) => state.importError);
  return (
    <Toast
      notice={error ? { message: error, tone: "error" } : null}
      onDismiss={() => studio.setImportError(null)}
    />
  );
}
