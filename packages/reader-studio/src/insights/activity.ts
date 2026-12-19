import { useEffect } from "react";
import { useRuntimeActivity } from "@bcr/react";
import type { ReaderBook } from "@bcr/reader-core";
const key = "bcr.reader.activity";
const date = new Intl.DateTimeFormat("sv-SE");

function readDays(): Record<string, number> {
  try {
    const days = JSON.parse(localStorage.getItem(key) ?? "{}");
    return Object.fromEntries(
      Object.entries(days).filter(([, v]) => Number.isSafeInteger(v) && Number(v) > 0),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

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
      const days = readDays();
      const today = date.format(new Date());
      // Store last minute alongside counts to deduplicate rapid book switches.
      if (days.last === minute) return;
      previous = minute;
      days.last = minute;
      days[today] = (days[today] ?? 0) + 1;
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 91);
      const min = date.format(cutoff);
      for (const d of Object.keys(days)) if (d < min) delete days[d];
      try {
        localStorage.setItem(key, JSON.stringify(days));
      } catch {
        /* Optional local statistics. */
      }
    }
    const events = ["pointerdown", "wheel", "keydown"];
    for (const event of events)
      window.addEventListener(event, record, { capture: true, passive: true });
    return () => {
      for (const event of events) window.removeEventListener(event, record, true);
    };
  }, [active, book?.id]);
}

export function activity() {
  const counts = readDays(),
    today = new Date();
  return Array.from({ length: 84 }, (_, i) => {
    const day = new Date(today);
    day.setDate(today.getDate() - 83 + i);
    const label = date.format(day);
    return { label, count: counts[label] ?? 0 };
  });
}
