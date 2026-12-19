import { Upload } from "lucide-react";
import { useRef } from "react";
import { useFileImport } from "./useFileImport";
import { runTask } from "../runtime";
import { useSelection } from "./useSelection";
import { useStudio } from "../useStudio";
import { Badge, Button, EmptyState, formatBytes, useRuntime } from "@bcr/react";

export function WorkspacePanel() {
  const services = useRuntime();
  const { accept } = useFileImport();
  const selection = useSelection();
  const file = useStudio((s) => s.files.find((f) => f.ref.id === selection.file));
  const hashTask = useStudio((s) =>
    s.tasks.find(
      (t) =>
        t.operation === "hash.blake3" && t.status === "completed" && t.inputId === selection.file,
    ),
  );

  const inputRef = useRef<HTMLInputElement>(null);
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    void accept(event.dataTransfer.files[0]);
  };

  if (file === undefined) {
    return (
      <div className="h-full p-3" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <div className="flex h-full flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border-strong">
          <input
            ref={inputRef}
            type="file"
            className="ui-sr-only"
            aria-label="导入工作区文件"
            onChange={(event) => {
              const imported = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void accept(imported);
            }}
          />
          <EmptyState
            icon={<Upload className="size-5" />}
            title="从一个文件开始"
            description="导入或拖入文件，查看内容并运行处理任务。文件会保存在当前设备。"
            action={
              <Button variant="primary" size="lg" onClick={() => inputRef.current?.click()}>
                <Upload className="size-4" />
                导入文件
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-text">{file.name}</div>
          <div className="font-mono text-xs text-faint">
            {formatBytes(file.size)} · {file.ref.type} · opfs
          </div>
        </div>
      </div>
      <div className="overflow-y-auto p-4">
        <p className="mb-2 text-sm text-muted">
          导入时间 · {new Date(file.addedAt).toLocaleString()}
        </p>
        <p className="text-sm text-muted">内容标识 · BLAKE3</p>
        <code className="block break-all py-2 text-sm">{file.ref.hash}</code>
        <details className="mt-4 border-t border-border py-3">
          <summary className="cursor-pointer text-sm text-muted">开发诊断</summary>
          <div className="mt-3 flex items-center gap-3">
            <Button onClick={() => void runTask(services, file.ref, "hash.blake3", file.size)}>
              计算校验值
            </Button>
            {hashTask && <Badge tone="accent">{hashTask.cached ? "cache hit" : "已完成"}</Badge>}
          </div>
          {hashTask && <p className="mt-2 font-mono text-xs">{hashTask.id}</p>}
        </details>
      </div>
    </div>
  );
}
