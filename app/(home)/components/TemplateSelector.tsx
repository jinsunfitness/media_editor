"use client";

import { useEffect, useState } from "react";

// ── Types ──────────────────────────────────────────────────────────────────────
// Mirror of the Prisma Template model — only fields needed by the UI.

interface Template {
  id: string;
  name: string;
  description: string;
  thumbnailUrl: string;
  category: string;
  style: string;
  tags: string[];
  isPaid: boolean;
  price: number | null;
}

interface TemplateSelectorProps {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

// ── Style pill colours ─────────────────────────────────────────────────────────

const STYLE_COLOURS: Record<string, string> = {
  cinematic: "bg-slate-700 text-slate-100",
  energetic: "bg-orange-500 text-white",
  aesthetic: "bg-pink-400  text-white",
  minimal:   "bg-slate-200 text-slate-700",
  vlog:      "bg-amber-400 text-white",
  hype:      "bg-red-500   text-white",
};

const ALL_CATEGORY = "All";

// ── Component ─────────────────────────────────────────────────────────────────

export default function TemplateSelector({
  selectedId,
  onSelect,
}: TemplateSelectorProps) {
  const [templates, setTemplates]     = useState<Template[]>([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState<string | null>(null);
  const [activeCategory, setCategory] = useState<string>(ALL_CATEGORY);

  // ── Fetch templates once on mount ──────────────────────────────────────────

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch("/api/templates");
        if (!res.ok) throw new Error("Failed to load templates");
        const data = await res.json() as { templates: Template[] };
        if (!cancelled) setTemplates(data.templates);
      } catch (err) {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "Could not load templates");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, []);

  // ── Derived data ───────────────────────────────────────────────────────────

  const categories: string[] = [
    ALL_CATEGORY,
    ...Array.from(new Set(templates.map((t) => t.category))).sort(),
  ];

  const visible =
    activeCategory === ALL_CATEGORY
      ? templates
      : templates.filter((t) => t.category === activeCategory);

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-3">
      {/* Section header */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
          Templates
        </span>
        {selectedId && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-xs text-slate-400 underline underline-offset-2 hover:text-slate-600"
          >
            Clear
          </button>
        )}
      </div>

      {/* Category filter chips */}
      {!loading && !error && categories.length > 1 && (
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-0.5 scrollbar-hide">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={[
                "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                activeCategory === cat
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              ].join(" ")}
            >
              {cat.charAt(0).toUpperCase() + cat.slice(1)}
            </button>
          ))}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-28 w-32 shrink-0 animate-pulse rounded-xl bg-slate-100"
            />
          ))}
        </div>
      )}

      {/* Error */}
      {error && (
        <p className="text-xs text-slate-400">{error}</p>
      )}

      {/* Template cards — horizontal scroll row */}
      {!loading && !error && (
        <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-2 scrollbar-hide">
          {/* "AI Auto" option — always first */}
          <button
            type="button"
            onClick={() => onSelect(null)}
            className={[
              "relative flex h-28 w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border-2 transition-all active:scale-[0.97]",
              selectedId === null
                ? "border-indigo-500 bg-indigo-50"
                : "border-slate-200 bg-slate-50 hover:border-slate-300",
            ].join(" ")}
          >
            <SparkleIcon
              className={selectedId === null ? "text-indigo-500" : "text-slate-400"}
            />
            <span
              className={[
                "text-center text-xs font-medium leading-tight",
                selectedId === null ? "text-indigo-700" : "text-slate-500",
              ].join(" ")}
            >
              AI Auto
            </span>
            {selectedId === null && (
              <span className="absolute right-1.5 top-1.5">
                <CheckBadge />
              </span>
            )}
          </button>

          {/* Template cards */}
          {visible.map((template) => {
            const isSelected = selectedId === template.id;
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => onSelect(template.id)}
                className={[
                  "relative flex h-28 w-24 shrink-0 flex-col overflow-hidden rounded-xl border-2 transition-all active:scale-[0.97]",
                  isSelected
                    ? "border-indigo-500"
                    : "border-transparent hover:border-slate-200",
                ].join(" ")}
              >
                {/* Thumbnail */}
                <div className="relative flex-1 bg-slate-100">
                  <img
                    src={template.thumbnailUrl}
                    alt={template.name}
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      // Fallback to a coloured gradient if thumbnail is missing
                      const el = e.currentTarget;
                      el.style.display = "none";
                      const parent = el.parentElement;
                      if (parent) parent.setAttribute("data-no-img", "true");
                    }}
                  />
                  {/* Style badge */}
                  <span
                    className={[
                      "absolute left-1 top-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold",
                      STYLE_COLOURS[template.style] ?? "bg-slate-600 text-white",
                    ].join(" ")}
                  >
                    {template.style}
                  </span>
                  {/* Paid badge */}
                  {template.isPaid && (
                    <span className="absolute right-1 top-1 rounded-full bg-yellow-400 px-1.5 py-0.5 text-[9px] font-bold text-yellow-900">
                      PRO
                    </span>
                  )}
                  {/* Selected checkmark overlay */}
                  {isSelected && (
                    <span className="absolute right-1 top-1">
                      <CheckBadge />
                    </span>
                  )}
                </div>

                {/* Name */}
                <div className="bg-white px-1.5 py-1">
                  <p className="truncate text-left text-[11px] font-medium leading-tight text-slate-700">
                    {template.name}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected template detail pill */}
      {selectedId && (() => {
        const t = templates.find((x) => x.id === selectedId);
        if (!t) return null;
        return (
          <div className="flex items-start gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2.5">
            <div
              className={[
                "mt-0.5 h-2 w-2 shrink-0 rounded-full",
                "bg-indigo-500",
              ].join(" ")}
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-indigo-800">{t.name}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-indigo-600 line-clamp-2">
                {t.description}
              </p>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────

function SparkleIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 20 20"
      fill="currentColor"
      className={["h-5 w-5", className].join(" ")}
    >
      <path d="M15.98 1.804a1 1 0 0 0-1.96 0l-.24 1.192a1 1 0 0 1-.784.785l-1.192.238a1 1 0 0 0 0 1.962l1.192.238a1 1 0 0 1 .785.785l.238 1.192a1 1 0 0 0 1.962 0l.238-1.192a1 1 0 0 1 .785-.785l1.192-.238a1 1 0 0 0 0-1.962l-1.192-.238a1 1 0 0 1-.785-.785l-.238-1.192ZM6.949 5.684a1 1 0 0 0-1.898 0l-.683 2.051a1 1 0 0 1-.633.633l-2.051.683a1 1 0 0 0 0 1.898l2.051.684a1 1 0 0 1 .633.632l.683 2.051a1 1 0 0 0 1.898 0l.683-2.051a1 1 0 0 1 .633-.633l2.051-.683a1 1 0 0 0 0-1.898l-2.051-.683a1 1 0 0 1-.633-.633L6.95 5.684Z" />
    </svg>
  );
}

function CheckBadge() {
  return (
    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 12 12"
        fill="none"
        className="h-2.5 w-2.5"
      >
        <path
          d="M2 6l2.5 2.5L10 3"
          stroke="white"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
