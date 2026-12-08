// Cover art reuses the site's own photos (apps/web/public). Each post gets
// one of the pictures, picked from its slug, with a light and a dark version
// swapped by the theme.
const COVERS = [
  { light: "/login-hero.jpg", dark: "/login-hero-dark.jpg" },
  { light: "/demo.jpg", dark: "/demo-dark.jpg" },
] as const;

export function coverFor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COVERS[h % COVERS.length];
}

export function BlogCover({
  seed,
  cover,
  className = "",
}: {
  seed: string;
  /** The post's own image; when set it is used in both themes. */
  cover?: string;
  className?: string;
}) {
  const { light, dark } = cover
    ? { light: cover, dark: cover }
    : coverFor(seed);
  return (
    <div
      aria-hidden
      className={`relative overflow-hidden bg-blue-50 dark:bg-[#0a1633] ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={light}
        alt=""
        loading="lazy"
        className="absolute inset-0 size-full object-cover dark:hidden"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={dark}
        alt=""
        loading="lazy"
        className="absolute inset-0 hidden size-full object-cover dark:block"
      />
    </div>
  );
}
