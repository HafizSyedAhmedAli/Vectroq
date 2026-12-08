import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { MobileNav } from "@/components/MobileNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { platformBrand as brand } from "@/lib/brand";

const NAV = [
  ["/#product", "Product"],
  ["/#how", "How it works"],
  ["/#demo", "Sample BOQ"],
  ["/blog", "Blog"],
  ["/#pricing", "Pricing"],
] as const;

const logoCls = "h-8 w-auto sm:h-11 dark:brightness-0 dark:invert";

export function BlogHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-100/80 bg-white/80 backdrop-blur-lg dark:border-white/10 dark:bg-[#050b1a]/80">
      <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-3 px-4">
        <Link href="/" aria-label={`${brand.name} home`}>
          <BrandLogo brand={brand} className={logoCls} priority />
        </Link>
        <nav
          aria-label="Main"
          className="hidden items-center gap-8 text-sm font-medium text-stone-600 md:flex dark:text-slate-300"
        >
          {NAV.map(([href, label]) => {
            const active = label === "Blog";
            return (
              <Link
                key={label}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`relative py-1 transition-colors hover:text-brand dark:hover:text-white ${
                  active
                    ? "text-brand after:absolute after:-bottom-1 after:left-0 after:h-0.5 after:w-full after:bg-brand dark:text-white"
                    : ""
                }`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <ThemeToggle />
          <Link
            href="/demo"
            className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-white shadow-lg shadow-brand/25 transition hover:-translate-y-0.5 hover:bg-brand-dark sm:gap-2 sm:px-4 sm:py-2.5"
          >
            <span className="sm:hidden">Live demo</span>
            <span className="hidden sm:inline">Open the live demo</span>
            <ArrowRight className="hidden size-4 min-[400px]:block" />
          </Link>
          <Link
            href="/login"
            className="hidden whitespace-nowrap text-sm font-medium text-stone-600 hover:text-brand sm:inline dark:text-slate-300 dark:hover:text-white"
          >
            Log in
          </Link>
          <MobileNav links={NAV} activeLabel="Blog" />
        </div>
      </div>
    </header>
  );
}

export function BlogFooter() {
  return (
    <footer className="mt-auto border-t border-stone-100 dark:border-white/10">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-4 px-4 py-8">
        <BrandLogo brand={brand} className={logoCls} />
        <span
          aria-hidden
          className="hidden h-10 w-px bg-stone-200 sm:block dark:bg-white/15"
        />
        <nav
          aria-label="Footer"
          className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-stone-600 dark:text-slate-300"
        >
          {[
            ["/#product", "Product"],
            ["/#how", "How it works"],
            ["/#demo", "Sample BOQ"],
            ["/#pricing", "Pricing"],
          ].map(([href, label]) => (
            <Link
              key={label}
              href={href}
              className="hover:text-brand dark:hover:text-white"
            >
              {label}
            </Link>
          ))}
        </nav>
        <p className="ml-auto text-sm font-medium text-brand dark:text-blue-400">
          From floor plan to final quote.
        </p>
      </div>
    </footer>
  );
}
