import type { ReaderAnnotation, ReaderBook } from "@bcr/reader-core";
import { loadSectionContent, subscribeSectionContent } from "../content/readerContent";
import { captureReaderSelection } from "../navigation/readerCapture";

// Pin only one section at a time. A stale range prevents the entire batch from being saved.
export async function readAnnotations(
  book: ReaderBook,
  items: readonly ReaderAnnotation[],
  signal: AbortSignal,
) {
  const captures = [];
  for (const item of items) {
    signal.throwIfAborted();
    const section = book.sections.find((s) => s.id === item.locator.sectionId);
    if (!section) throw new Error("找不到摘录所在章节");
    const release = subscribeSectionContent(section, () => {});
    try {
      await loadSectionContent(section);
      signal.throwIfAborted();
      captures.push({ ...captureReaderSelection(book, item.locator), note: item.note });
    } finally {
      release();
    }
  }
  return captures;
}
