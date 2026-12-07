"use client";

import { useEffect, useState } from "react";
import { Bookmark, Check, Share2 } from "lucide-react";

const KEY = "vq_saved_posts";

function readSaved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const btn =
  "inline-flex items-center gap-2 rounded-full border border-stone-200 px-4 py-2 text-sm font-medium text-stone-700 transition hover:border-brand/40 dark:border-white/15 dark:text-slate-200 dark:hover:border-white/40";

export function ShareSaveButtons({
  slug,
  title,
}: {
  slug: string;
  title: string;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSaved(readSaved().includes(slug));
  }, [slug]);

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* cancelled or unavailable */
    }
  }

  function toggleSave() {
    const list = readSaved();
    const next = list.includes(slug)
      ? list.filter((s) => s !== slug)
      : [...list, slug];
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    setSaved(next.includes(slug));
  }

  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={share} className={btn}>
        {copied ? <Check className="size-4" /> : <Share2 className="size-4" />}
        {copied ? "Link copied" : "Share"}
      </button>
      <button
        type="button"
        onClick={toggleSave}
        aria-pressed={saved}
        className={btn}
      >
        <Bookmark className={`size-4 ${saved ? "fill-current" : ""}`} />
        {saved ? "Saved" : "Save"}
      </button>
    </div>
  );
}
