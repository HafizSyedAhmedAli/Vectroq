"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

export type NavLink = readonly [href: string, label: string];

/** Hamburger menu shown below the `md` breakpoint, where the header nav is hidden. */
export function MobileNav({
  links,
  activeLabel,
}: {
  links: readonly NavLink[];
  activeLabel?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const item =
    "block rounded-lg px-3 py-3 text-base font-medium transition-colors";

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-nav"
        onClick={() => setOpen((o) => !o)}
        className="grid size-9 place-items-center rounded-lg border border-stone-200 text-stone-700 dark:border-white/15 dark:text-slate-200"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open && (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="absolute inset-x-0 top-full border-b border-stone-100 bg-white px-4 py-3 shadow-xl dark:border-white/10 dark:bg-[#050b1a]"
        >
          {links.map(([href, label]) => (
            <Link
              key={label}
              href={href}
              onClick={() => setOpen(false)}
              aria-current={label === activeLabel ? "page" : undefined}
              className={`${item} ${
                label === activeLabel
                  ? "bg-blue-50 text-brand dark:bg-blue-500/10 dark:text-blue-300"
                  : "text-stone-700 hover:bg-stone-50 dark:text-slate-200 dark:hover:bg-white/5"
              }`}
            >
              {label}
            </Link>
          ))}
          <Link
            href="/login"
            onClick={() => setOpen(false)}
            className={`${item} text-stone-700 hover:bg-stone-50 dark:text-slate-200 dark:hover:bg-white/5`}
          >
            Log in
          </Link>
        </nav>
      )}
    </div>
  );
}
