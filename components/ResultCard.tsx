"use client";

import { useState } from "react";
import CaptionEditor from "./CaptionEditor";

interface ResultCardProps {
  mediaUrl: string | null;
  caption: string;
  hashtags: string[];
  onCaptionChange: (value: string) => void;
  onRegenerate: () => void;
  regenerating: boolean;
  onReset: () => void;
}

type PostPhase = "idle" | "posting" | "done";
type PostTarget = "feed" | "story";

export default function ResultCard({
  mediaUrl,
  caption,
  hashtags,
  onCaptionChange,
  onRegenerate,
  regenerating,
  onReset,
}: ResultCardProps) {
  const [postPhase, setPostPhase] = useState<PostPhase>("idle");
  const [postTarget, setPostTarget] = useState<PostTarget>("feed");

  const isVideo = mediaUrl ? /\.(mp4|mov|webm)(\?.*)?$/i.test(mediaUrl) : false;
  const normalizedTags = hashtags.map((t) => (t.startsWith("#") ? t : `#${t}`));
  const fullText = [caption.trim(), normalizedTags.join(" ")].filter(Boolean).join("\n\n");

  async function handlePost(target: PostTarget) {
    setPostTarget(target);
    setPostPhase("posting");

    // Stories don't display hashtags — copy caption only
    const textToCopy = target === "story" ? caption.trim() : fullText;

    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      // proceed even if clipboard fails
    }

    // Try native share sheet (available on mobile browsers)
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ text: textToCopy });
        setPostPhase("done");
        return;
      } catch (err) {
        // User cancelled the share — don't proceed to Instagram
        if (err instanceof Error && err.name === "AbortError") {
          setPostPhase("idle");
          return;
        }
        // Other error — fall through to open Instagram
      }
    }

    // Fallback: open Instagram in new tab
    window.open("https://www.instagram.com", "_blank", "noopener,noreferrer");
    setPostPhase("done");
  }

  if (postPhase === "done") {
    const successMessage =
      postTarget === "story"
        ? "Open Instagram and create a Story."
        : "Open Instagram and paste to post.";

    return (
      <div className="flex flex-col gap-4">
        {/* Keep media visible */}
        <MediaPreview mediaUrl={mediaUrl} isVideo={isVideo} />

        {/* Success state */}
        <div className="rounded-2xl bg-green-50 p-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-green-100">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5 text-green-600">
              <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143z" clipRule="evenodd" />
            </svg>
          </div>
          <p className="text-sm font-semibold text-green-800">Caption copied!</p>
          <p className="mt-1 text-sm text-green-700">{successMessage}</p>
        </div>

        <button
          onClick={onReset}
          className="w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-medium text-slate-600 transition-all hover:bg-slate-50 active:scale-[0.98]"
        >
          Process another
        </button>
      </div>
    );
  }

  const posting = postPhase === "posting";

  return (
    <div className="flex flex-col gap-4">
      {/* Media preview */}
      <MediaPreview mediaUrl={mediaUrl} isVideo={isVideo} />

      {/* Caption editor */}
      <CaptionEditor
        caption={caption}
        onChange={onCaptionChange}
        hashtags={hashtags}
        onRegenerate={onRegenerate}
        regenerating={regenerating}
      />

      {/* Post buttons — Feed + Story side by side */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => handlePost("feed")}
          disabled={posting}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-500 via-pink-500 to-orange-400 py-3.5 text-sm font-semibold text-white shadow-sm transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-60"
        >
          {posting && postTarget === "feed" ? (
            <Spinner />
          ) : (
            <InstagramIcon />
          )}
          Post to Feed
        </button>

        <button
          onClick={() => handlePost("story")}
          disabled={posting}
          className="flex items-center justify-center gap-1.5 rounded-xl border-2 border-transparent bg-gradient-to-r from-purple-500 via-pink-500 to-orange-400 p-px shadow-sm transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-60"
          style={{ padding: 0 }}
        >
          <span className="flex h-full w-full items-center justify-center gap-1.5 rounded-[10px] bg-white px-3 py-[13px] text-sm font-semibold text-pink-600">
            {posting && postTarget === "story" ? (
              <Spinner className="text-pink-500" />
            ) : (
              <StoryIcon />
            )}
            Add to Story
          </span>
        </button>
      </div>

      {/* Start over */}
      <button
        onClick={onReset}
        className="text-center text-sm text-slate-400 underline underline-offset-4 hover:text-slate-600"
      >
        Process another
      </button>
    </div>
  );
}

function MediaPreview({ mediaUrl, isVideo }: { mediaUrl: string | null; isVideo: boolean }) {
  if (!mediaUrl) {
    return (
      <div className="flex h-48 items-center justify-center rounded-2xl bg-slate-100">
        <p className="text-sm text-slate-400">Render unavailable</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-slate-100">
      {isVideo ? (
        <video src={mediaUrl} controls playsInline className="w-full" />
      ) : (
        <img src={mediaUrl} alt="Processed media" className="w-full object-cover" />
      )}
    </div>
  );
}

function Spinner({ className = "text-white" }: { className?: string }) {
  return (
    <svg className={`h-4 w-4 animate-spin ${className}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="h-4 w-4"
    >
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z" />
    </svg>
  );
}

function StoryIcon() {
  // Circle with a play/add indicator — represents an Instagram Story ring
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="16" />
      <line x1="8" y1="12" x2="16" y2="12" />
    </svg>
  );
}
