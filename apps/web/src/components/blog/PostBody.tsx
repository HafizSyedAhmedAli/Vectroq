import Link from "next/link";
import { ArrowRight, Check, Rocket } from "lucide-react";
import type { BlogBlock } from "@/lib/blog/posts";
import { Inline } from "./Inline";

/** Renders a post's blocks. Shared by the public page and the editor preview. */
export function PostBody({ blocks }: { blocks: BlogBlock[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "h2":
            return (
              <h2
                key={i}
                id={b.id}
                className="mt-10 scroll-mt-24 border-l-4 border-brand pl-3 text-2xl font-extrabold text-brand-black dark:text-white"
              >
                {b.text}
              </h2>
            );
          case "h3":
            return (
              <h3
                key={i}
                className="mt-8 text-xl font-bold text-brand-black dark:text-white"
              >
                {b.text}
              </h3>
            );
          case "table":
            return (
              <div
                key={i}
                className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 dark:border-white/10"
              >
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="bg-stone-50 text-left text-xs font-semibold text-stone-500 dark:bg-white/5 dark:text-slate-400">
                    <tr>
                      {b.headers.map((h) => (
                        <th
                          key={h}
                          className={`px-4 py-3 ${b.align?.[b.headers.indexOf(h)] === "right" ? "text-right" : ""}`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr
                        key={r}
                        className="border-t border-stone-100 text-stone-700 dark:border-white/10 dark:text-slate-200"
                      >
                        {row.map((cell, c) => (
                          <td
                            key={c}
                            className={`px-4 py-3 ${b.align?.[c] === "right" ? "text-right" : ""}`}
                          >
                            <Inline text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "image":
            return (
              <figure key={i} className="my-8">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={b.src}
                  alt={b.alt}
                  loading="lazy"
                  className="w-full rounded-2xl border border-stone-200 dark:border-white/10"
                />
                {b.alt && (
                  <figcaption className="mt-2 text-center text-sm text-stone-500 dark:text-slate-400">
                    {b.alt}
                  </figcaption>
                )}
              </figure>
            );
          case "callout":
            return (
              <div
                key={i}
                className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/60 p-5 dark:border-blue-400/20 dark:bg-blue-500/10"
              >
                <p className="font-bold text-brand-black dark:text-white">
                  {b.title}
                </p>
                <p className="mt-1 text-stone-600 dark:text-slate-300">
                  {b.text}
                </p>
              </div>
            );
          case "ul":
            return (
              <ul
                key={i}
                className="mt-4 list-disc space-y-2 pl-6 text-stone-600 dark:text-slate-300"
              >
                {b.items.map((it) => (
                  <li key={it}>
                    <Inline text={it} />
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol
                key={i}
                className="mt-4 list-decimal space-y-2 pl-6 text-stone-600 dark:text-slate-300"
              >
                {b.items.map((it) => (
                  <li key={it}>
                    <Inline text={it} />
                  </li>
                ))}
              </ol>
            );
          case "checklist":
            return (
              <ul
                key={i}
                className="mt-4 space-y-3 text-stone-600 dark:text-slate-300"
              >
                {b.items.map((it) => (
                  <li key={it} className="flex items-start gap-3">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border border-brand/40 text-brand dark:border-blue-400/40 dark:text-blue-300">
                      <Check className="size-3.5" />
                    </span>
                    <span>
                      <Inline text={it} />
                    </span>
                  </li>
                ))}
              </ul>
            );
          case "formula":
            return (
              <p
                key={i}
                className="mt-5 rounded-xl border border-blue-200 bg-blue-50/60 px-5 py-3 font-semibold text-brand-black dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-white"
              >
                {b.text}
              </p>
            );
          case "cta":
            return (
              <div
                key={i}
                className="mt-12 flex flex-col items-start gap-4 rounded-2xl border border-blue-200 bg-blue-50/60 p-6 sm:flex-row sm:items-center dark:border-blue-400/20 dark:bg-blue-500/10"
              >
                <Rocket className="size-10 shrink-0 text-brand dark:text-blue-300" />
                <div className="flex-1">
                  <p className="text-lg font-bold text-brand-black dark:text-white">
                    {b.title}
                  </p>
                  <p className="text-sm text-stone-600 dark:text-slate-300">
                    {b.text}
                  </p>
                </div>
                <Link
                  href="/demo"
                  className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-brand/25 hover:bg-brand-dark"
                >
                  Start the Demo <ArrowRight className="size-4" />
                </Link>
              </div>
            );
          default:
            return (
              <p
                key={i}
                className="mt-4 text-lg leading-relaxed text-stone-600 dark:text-slate-300"
              >
                <Inline text={b.text} />
              </p>
            );
        }
      })}
    </>
  );
}
