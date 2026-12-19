export type { RuntimeHost, RuntimeMetadata, RuntimeServices, RuntimeSession } from "@bcr/core";
export * from "./ui";
export { ResourceHeader, ResourceSearch, ResourceViews } from "./ResourceControls";
export { ContextMenu, type ContextMenuAction } from "./ContextMenu";
export { Heatmap, type HeatmapProps, type HeatmapAxis, type HeatmapCell } from "./Heatmap";
export { Toast, EmptyState, type Notice, type NoticeTone } from "./Feedback";
export { useMediaQuery } from "./useMediaQuery";
export { useModalViewport } from "./useModalViewport";
export {
  AppToolbar,
  WorkspaceTrigger,
  WorkspaceNavigationProvider,
  ActionMenu,
  useOpenAssistant,
} from "./AppControls";
export { usePublishRunningCount, useRunningApps } from "./application-status";
export { AppUpdateProvider, useUpdateParticipant } from "./AppUpdate";
export { AppUpdateButton, AppUpdateInfo } from "./AppUpdateButton";
export { configureAppUpdates, setAppUpdateState, checkForAppUpdate } from "./appUpdateState";
export {
  captureAppInstallPrompt,
  resetAppInstallPrompt,
  useAppInstallation,
} from "./appInstallation";
export { setAppOfflineState, protectLocalData } from "./offlineState";
export { AppOfflinePanel } from "./AppOfflinePanel";
export { SharedContentInbox } from "./SharedContentInbox";

export { AgentProvider, useAgentHost } from "./AgentProvider";
export { createAgentStorage } from "./agentStorage";
export { createBrowserCredentials, browserSettingsStorage } from "./credentialStorage";
export { useCredential } from "./useCredential";
export { CredentialScopeField } from "./CredentialScopeField";
export { SecretField } from "./SecretField";
export { ConnectionSummary } from "./ConnectionSummary";

export { useAgent, type AgentService } from "./agent";

export {
  ResearchCaptureProvider,
  useResearchCapture,
  type ResearchCapture,
  type ReaderClip,
  type NoteCapture,
  type CaptureReceipt,
  type ResearchCaptureService,
} from "./research-capture";

export {
  NavigationProvider,
  useNavigation,
  useLocationSnapshot,
  useLocationSearch,
  type NavigationService,
  type NavigationSnapshot,
} from "./navigation";

export {
  RuntimeActivity,
  useRuntimeActivity,
  RuntimeProvider,
  useRuntime,
  useOptionalRuntime,
  useRuntimeSession,
} from "./runtime";
export { useSubmitTask, useTask, type TaskState } from "./tasks";
export { useArtifact, useArtifactUsage, type ArtifactUsageState } from "./artifacts";

export { CaptureNoteButton } from "./CaptureNoteButton";
