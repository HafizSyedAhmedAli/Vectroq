export function BlogEmpty() {
  return (
    <div className="rounded-2xl border border-dashed border-stone-300 p-12 text-center dark:border-white/15">
      <p className="text-lg font-bold text-brand-black dark:text-white">
        No articles yet
      </p>
      <p className="mt-2 text-sm text-stone-500 dark:text-slate-400">
        New posts will appear here as soon as they are published.
      </p>
    </div>
  );
}
