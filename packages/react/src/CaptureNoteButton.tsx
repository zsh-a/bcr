import { useState } from "react";
import { Button } from "./ui";
import { type NoteCapture, useResearchCapture } from "./research-capture";

/** Only the full workspace has access to the knowledge store. */
export function CaptureNoteButton({
  capture,
  disabled = false,
}: {
  capture: () => NoteCapture | Promise<NoteCapture>;
  disabled?: boolean;
}) {
  const service = useResearchCapture();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!service) return null;
  async function save() {
    if (!service || busy) return;
    setBusy(true);
    setError("");
    try {
      await service.createNote(await capture());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button type="button" size="sm" disabled={busy || disabled} onClick={() => void save()}>
        {busy ? "正在保存…" : "保存到知识库"}
      </Button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
