import { useRuntime } from "@bcr/react";
import { useCallback } from "react";
import { importFile } from "../runtime";
import { studio } from "../store";
import { useSelection } from "./useSelection";

export function useFileImport() {
  const services = useRuntime();
  const { select } = useSelection();
  const accept = useCallback(
    async (file?: File) => {
      if (!file) return;
      try {
        const ref = await importFile(services, file);
        studio.setImportError(null);
        select({ file: ref.id });
      } catch (error) {
        studio.setImportError(`无法确认已保存「${file.name}」，请重试。
${String(error)}`);
      }
    },
    [services, select],
  );
  const pick = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.onchange = () => void accept(input.files?.[0]);
    input.click();
  }, [accept]);
  return { accept, pick };
}
