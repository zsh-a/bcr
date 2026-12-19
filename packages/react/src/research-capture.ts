import { createContext, createElement, useContext, type ReactNode } from "react";
import type { SearchDocument, TextCitation } from "@bcr/core";

export interface ResearchCapture {
  readonly document: SearchDocument;
  readonly citation: TextCitation;
  readonly note: string;
}

/** A source snapshot and its canonical local return address. */
export interface NoteCapture {
  readonly sourceTitle?: string;
  readonly title: string;
  readonly source: string;
  readonly route: string;
  readonly text: string;
  /** Short editable body when the source snapshot includes technical details. */
  readonly summary?: string;
  readonly note?: string;
  readonly citation?: TextCitation;
}

/** Host-owned collections; domain apps contribute a source snapshot only. */
export interface CaptureReceipt {
  title: string;
  open: () => void;
  undo: () => Promise<void>;
}

export interface ReaderClip {
  id: string;
  bookId: string;
  sectionId: string;
  noteId: string;
  title: string;
  quote: string;
  comment: string;
  savedAt: number;
  start?: number | undefined;
  open: () => void;
  reveal: () => void;
}
export interface ResearchCaptureService {
  readonly readerClips: {
    subscribe: (listener: () => void) => () => void;
    getSnapshot: () => readonly ReaderClip[];
  };
  readonly destinations: (
    bookId: string,
  ) => Promise<{ id: string; title: string; lastUsed: number }[]>;
  readonly record: (
    capture: NoteCapture | readonly NoteCapture[],
    targetId?: string,
  ) => Promise<CaptureReceipt>;
  readonly ready: boolean;
  readonly error: string | null;
  readonly collections: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly createNote: (capture: NoteCapture) => Promise<void>;
  readonly save: (
    collection: { readonly id: string; readonly name?: string },
    capture: ResearchCapture,
  ) => Promise<"saved" | "duplicate">;
}

const Context = createContext<ResearchCaptureService | null>(null);
export function ResearchCaptureProvider(props: {
  service: ResearchCaptureService;
  children: ReactNode;
}) {
  return createElement(Context.Provider, { value: props.service }, props.children);
}
export function useResearchCapture(): ResearchCaptureService | null {
  return useContext(Context);
}
