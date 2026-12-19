import { useEffect } from "react";
import { useRuntimeActivity } from "@bcr/react";
import type { ReaderBook } from "@bcr/reader-core";
import { recordReadingMinute } from "./activity";

// Count distinct minutes with an actual reading gesture, never time spent in the background.
export function useReadingActivity(book: ReaderBook | undefined) {
  const active = useRuntimeActivity();
  useEffect(() => {
    if (!active || !book || book.tags.includes("DEMO")) return;
    let previous = -1;
    function record(event: Event) {
      if (
        !event.isTrusted ||
        document.hidden ||
        document.querySelector(".reader-studio dialog[open]")
      )
        return;
      const root = document.querySelector(".reader-studio");
      if (!root?.getClientRects().length) return;
      if (event instanceof KeyboardEvent) {
        if (
          !["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "PageDown", "PageUp", " "].includes(
            event.key,
          ) ||
          event.ctrlKey ||
          event.metaKey
        )
          return;
        if (
          event.target instanceof Element &&
          event.target.closest("input,textarea,select,[contenteditable]")
        )
          return;
      } else if (
        !(event.target instanceof Element) ||
        !event.target.closest(".reader-reading-frame")
      )
        return;
      const minute = Math.floor(Date.now() / 60000);
      if (previous === minute) return;
      previous = minute;
      recordReadingMinute(minute);
    }
    const events = ["pointerdown", "wheel", "keydown"];
    for (const event of events)
      window.addEventListener(event, record, { capture: true, passive: true });
    return () => {
      for (const event of events) window.removeEventListener(event, record, true);
    };
  }, [active, book?.id]);
}
