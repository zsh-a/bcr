import { useState } from "react";
import type { ReaderBook } from "@bcr/reader-core";
import { reader } from "../state/store";
import { BookCover } from "./BookCover";

async function jacket(file: File) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error("请选择 12 MB 以内的 JPG、PNG 或 WebP 图片");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 500;
    const context = canvas.getContext("2d")!;
    const scale = Math.max(canvas.width / image.width, canvas.height / image.height);
    const w = image.width * scale,
      h = image.height * scale;
    context.fillStyle = "#f5f0e6";
    context.fillRect(0, 0, 360, 500);
    context.drawImage(image, (360 - w) / 2, (500 - h) / 2, w, h);
    const result = canvas.toDataURL("image/jpeg", 0.82);
    if (result.length > 240000) throw new Error("封面过大，请选择另一张图片");
    return result;
  } finally {
    image.close();
  }
}

export function CoverPicker({ book }: { book: ReaderBook }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="rd-cover-picker">
      <BookCover book={book} />
      <label>
        更换封面
        <input
          aria-label="更换封面"
          type="file"
          accept="image/png,image/webp,image/jpeg"
          disabled={busy}
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            setBusy(true);
            setError("");
            try {
              reader.updateShelf(book.id, { cover: await jacket(file) });
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : "读取图片失败");
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {book.shelf?.cover && (
        <button
          type="button"
          disabled={busy}
          onClick={() => reader.updateShelf(book.id, { cover: undefined })}
        >
          恢复默认
        </button>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
