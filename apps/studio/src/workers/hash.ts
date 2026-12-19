import { artifactPath, type ArtifactRef } from "@bcr/core";
import type { OperationHandler } from "@bcr/runtime-worker";
import { sizeOf, throwIfAborted, WINDOW, type ArtifactIO } from "@bcr/runtime-worker";
import init, { StreamingBlake3 } from "../../../../crates/kernels/pkg/bcr_kernels.js";

export function createHashHandler(io: ArtifactIO): OperationHandler {
  const binary = io.store;
  return async (task, ctx) => {
    const input = task.inputs[0];
    if (!input) throw new Error("请选择文件");
    await init();
    const total = sizeOf(task);
    const hasher = new StreamingBlake3();
    let offset = 0;
    for (;;) {
      throwIfAborted(ctx);
      const chunk = await binary.readRange(artifactPath(input), offset, WINDOW);
      if (chunk.byteLength === 0) break;
      hasher.update(chunk);
      offset += chunk.byteLength;
      if (total > 0) ctx.progress(Math.min(0.99, offset / total));
    }
    const hex = hasher.finalize_hex();
    const bytes = new TextEncoder().encode(hex);
    const out: ArtifactRef = {
      id: `hash/${hex}`,
      type: "hash/blake3-hex",
      storage: io.storage,
      hash: hex,
    };
    await binary.put(artifactPath(out), bytes);
    ctx.progress(1);
    return [out];
  };
}
