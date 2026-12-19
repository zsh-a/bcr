import { useMemo, useSyncExternalStore } from "react";
import { useResearchCapture, type ReaderClip } from "@bcr/react";
const empty: readonly ReaderClip[] = [];
const noClips = () => empty;
const noop = () => () => {};
export function useClips(bookId?: string) {
  const source = useResearchCapture()?.readerClips;
  const clips = useSyncExternalStore(source?.subscribe ?? noop, source?.getSnapshot ?? noClips);
  return useMemo(
    () => (bookId ? clips.filter((c) => c.bookId === bookId) : clips),
    [clips, bookId],
  );
}
