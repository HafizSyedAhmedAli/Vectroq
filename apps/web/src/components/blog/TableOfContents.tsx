"use client";

import { useEffect, useRef, useState } from "react";
import { List } from "lucide-react";

type Heading = { id: string; text: string };

// A heading counts as "reached" once it scrolls above this line (below the
// sticky header).
const OFFSET = 120;

export function TableOfContents({ headings }: { headings: Heading[] }) {
  const [active, setActive] = useState(headings[0]?.id ?? "");
  const list = useRef<HTMLOListElement>(null);

  // The sidebar scrolls on its own on long posts; keep the active item in view
  // there without moving the page itself.
  useEffect(() => {
    const aside = list.current?.closest("aside");
    const link = list.current?.querySelector<HTMLElement>("[aria-current]");
    if (!aside || !link) return;
    const a = aside.getBoundingClientRect();
    const l = link.getBoundingClientRect();
    if (l.top < a.top) aside.scrollTop -= a.top - l.top + 8;
    else if (l.bottom > a.bottom) aside.scrollTop += l.bottom - a.bottom + 8;
  }, [active]);

  useEffect(() => {
    let frame = 0;
    function update() {
      frame = 0;
      let current = headings[0]?.id ?? "";
      for (const h of headings) {
        const el = document.getElementById(h.id);
        if (el && el.getBoundingClientRect().top <= OFFSET) current = h.id;
      }
      // At the very bottom the last section may never reach the line.
      const atBottom =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 4;
      if (atBottom && headings.length)
        current = headings[headings.length - 1].id;
      setActive(current);
    }
    function onScroll() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [headings]);

  return (
    <nav
      aria-label="Table of contents"
      className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/5"
    >
      <p className="flex items-center gap-2 font-bold text-brand-black dark:text-white">
        <List className="size-5 text-brand" /> Table of Contents
      </p>
      <ol
        ref={list}
        className="mt-4 space-y-1 border-l-2 border-stone-200 pl-4 text-sm dark:border-white/10"
      >
        {headings.map((h) => {
          const on = h.id === active;
          return (
            <li
              key={h.id}
              className={`-ml-[18px] border-l-2 py-1 pl-4 transition-colors ${
                on ? "border-brand dark:border-blue-400" : "border-transparent"
              }`}
            >
              <a
                href={`#${h.id}`}
                aria-current={on ? "location" : undefined}
                onClick={() => setActive(h.id)}
                className={`block transition-colors ${
                  on
                    ? "font-semibold text-brand dark:text-blue-300"
                    : "text-stone-600 hover:text-brand dark:text-slate-300 dark:hover:text-white"
                }`}
              >
                {h.text}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
