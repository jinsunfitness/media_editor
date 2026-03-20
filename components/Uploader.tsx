"use client";

import { useRef, useState, useCallback } from "react";

export interface UploadSubmitPayload {
  file: File | null;
  url: string;
  mediaType: "image" | "video";
}

interface UploaderProps {
  onSubmit: (payload: UploadSubmitPayload) => void;
  disabled?: boolean;
}

const VIDEO_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);
const ACCEPTED = "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm";

function detectMediaType(file: File): "image" | "video" {
  return VIDEO_TYPES.has(file.type) ? "video" : "image";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Uploader({ onSubmit, disabled }: UploaderProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [url, setUrl] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const applyFile = useCallback((f: File) => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setUrl("");
    setMediaType(detectMediaType(f));
    setPreview(URL.createObjectURL(f));
  }, [preview]);

  function clearFile(e: React.MouseEvent) {
    e.stopPropagation();
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) applyFile(f);
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) applyFile(f);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    if (file) {
      onSubmit({ file, url: "", mediaType });
    } else if (url.trim()) {
      const isVideo = /\.(mp4|mov|webm|avi)(\?.*)?$/i.test(url);
      onSubmit({ file: null, url: url.trim(), mediaType: isVideo ? "video" : mediaType });
    }
  }

  const canSubmit = !disabled && (file !== null || url.trim().length > 0);

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {/* Drop zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !file && fileRef.current?.click()}
        className={[
          "relative flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors",
          dragging
            ? "border-indigo-400 bg-indigo-50"
            : file
              ? "border-slate-200 bg-white"
              : "cursor-pointer border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100",
        ].join(" ")}
      >
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED}
          className="sr-only"
          onChange={onFileChange}
        />

        {file && preview ? (
          <>
            {mediaType === "image" ? (
              <img
                src={preview}
                alt="Preview"
                className="max-h-52 w-full rounded-xl object-cover"
              />
            ) : (
              <video
                src={preview}
                className="max-h-52 w-full rounded-xl object-cover"
                muted
                playsInline
              />
            )}
            <div className="w-full text-left">
              <p className="truncate text-sm font-medium text-slate-700">{file.name}</p>
              <p className="text-xs text-slate-400">{formatBytes(file.size)}</p>
            </div>
            <button
              type="button"
              onClick={clearFile}
              aria-label="Remove file"
              className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/60 text-white hover:bg-slate-900/80"
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22z" />
              </svg>
            </button>
          </>
        ) : (
          <>
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-200">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
                className="h-6 w-6 text-slate-500"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
              </svg>
            </div>
            <div>
              <p className="text-sm font-medium text-slate-700">Drop media here</p>
              <p className="mt-0.5 text-xs text-slate-400">or tap to browse</p>
            </div>
            <p className="text-xs text-slate-400">JPEG · PNG · MP4 · MOV</p>
          </>
        )}
      </div>

      {/* URL input — shown when no file is selected */}
      {!file && (
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Or paste a URL
          </label>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/photo.jpg"
            className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-400"
          />
        </div>
      )}

      {/* Media type toggle — only for URL input */}
      {!file && url.trim() && (
        <div className="flex overflow-hidden rounded-xl border border-slate-200 text-sm">
          {(["image", "video"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setMediaType(t)}
              className={[
                "flex-1 py-2.5 font-medium capitalize transition-colors",
                mediaType === t
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-500 hover:bg-slate-50",
              ].join(" ")}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className="mt-1 rounded-xl bg-indigo-600 py-3.5 text-sm font-semibold text-white transition-all hover:bg-indigo-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
      >
        Edit with AI
      </button>
    </form>
  );
}
