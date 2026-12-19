import { useRef, useState } from "react";
import { BookOpen, Upload } from "lucide-react";
import { readerAcceptAttribute } from "@bcr/reader-core";
import { useReader } from "../state/useReader";
import "./reader-welcome.css";

const WELCOME_KEY = "bcr-reader-welcome-dismissed";
export function ReaderWelcome({ onImport }: { onImport: (files: readonly File[]) => void }) {
  const hasBooks = useReader((state) =>
    state.library.some((book) => book.id !== "demo-reading-space"),
  );
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(WELCOME_KEY) === "true";
    } catch {
      return false;
    }
  });
  const input = useRef<HTMLInputElement>(null);
  if (hasBooks || dismissed) return null;
  return (
    <section className="reader-welcome" aria-label="开始阅读">
      <svg
        viewBox="0 0 104 72"
        className="reader-welcome-art"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          d="M52 61Q32 50 4 54L10 17Q35 12 52 27Q69 12 94 17L100 54Q72 50 52 61Z"
          fill="var(--read-raised)"
        />
        <path d="M52 61V27M52 58Q32 42 11 49L16 11Q37 9 52 27Q67 9 88 11L93 49Q72 42 52 58" />
        <path
          d="M17 40L28 29L35 35L40 31L47 39M59 32Q70 22 83 22M59 38Q70 28 84 28M59 44Q70 34 85 34"
          strokeOpacity=".66"
        />
        <circle cx="37" cy="24" r="3" fill="currentColor" />
        <path d="M71 16L78 13V34L74 32L71 36Z" fill="var(--read-accent)" />
      </svg>
      <div>
        <h2>从一本书开始</h2>
        <p>支持 EPUB、PDF、TXT 等格式，自动记住阅读位置。</p>
      </div>
      <div className="reader-welcome-actions">
        <button
          type="button"
          className="ui-btn ui-btn-primary"
          onClick={() => input.current?.click()}
        >
          <Upload size={18} />
          导入第一本书
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-ghost"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(WELCOME_KEY, "true");
            } catch {
              /* Dismiss for this session. */
            }
          }}
        >
          <BookOpen size={18} />
          先读示例
        </button>
      </div>
      <input
        ref={input}
        hidden
        type="file"
        multiple
        accept={readerAcceptAttribute()}
        aria-label="导入第一本书的文件"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length) onImport(files);
        }}
      />
    </section>
  );
}
