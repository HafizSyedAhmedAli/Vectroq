import type { BlogCategory } from "@/lib/blog/posts";

// Cover art is drawn in SVG so posts need no image files. Each category gets
// its own blueprint motif.
const MOTIF: Record<BlogCategory, React.ReactNode> = {
  Construction: (
    <path
      d="M30 130V70l50-30 50 30v60M60 130V95h40v35M20 130h120"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
    />
  ),
  "Estimation & BOQ": (
    <g fill="none" stroke="currentColor" strokeWidth="3">
      <rect x="40" y="25" width="80" height="110" rx="6" />
      <path d="M55 55h50M55 75h50M55 95h30M55 115h40" />
    </g>
  ),
  "CAD & 3D": (
    <g fill="none" stroke="currentColor" strokeWidth="3">
      <path d="M80 25l50 28v54l-50 28-50-28V53z" />
      <path d="M30 53l50 28 50-28M80 81v54" />
    </g>
  ),
  "Business tips": (
    <g fill="none" stroke="currentColor" strokeWidth="3">
      <rect x="30" y="55" width="100" height="70" rx="8" />
      <path d="M60 55V40h40v15M30 90h100" />
    </g>
  ),
  "Product updates": (
    <path
      d="M90 20L45 90h32l-8 50 46-72H83z"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
    />
  ),
};

export function BlogCover({
  category,
  className = "",
}: {
  category: BlogCategory;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={`bg-blueprint relative grid place-items-center overflow-hidden bg-gradient-to-br from-blue-100 via-blue-50 to-white text-brand dark:from-[#0f2557] dark:via-[#0a1633] dark:to-[#050b1a] dark:text-blue-300 ${className}`}
    >
      <svg viewBox="0 0 160 160" className="h-3/4 max-h-52 w-auto opacity-90">
        {MOTIF[category]}
      </svg>
    </div>
  );
}
