// Blog content lives here. To publish a post, add an entry to POSTS
// (newest posts sort first automatically by `date`).

export const BLOG_CATEGORIES = [
  "Construction",
  "Estimation & BOQ",
  "CAD & 3D",
  "Business tips",
  "Product updates",
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export type BlogBlock =
  | { type: "p"; text: string }
  | { type: "h2"; id: string; text: string }
  | { type: "ul"; items: string[] }
  | { type: "cta"; title: string; text: string };

export type BlogPost = {
  slug: string;
  title: string;
  excerpt: string;
  category: BlogCategory;
  date: string; // ISO yyyy-mm-dd
  readMinutes: number;
  author: string;
  featured?: boolean;
  /** Image path under public/, e.g. "/demo.jpg". Used in light and dark mode. */
  cover?: string;
  body: BlogBlock[];
};

const h2 = (text: string): BlogBlock => ({
  type: "h2",
  id: slugify(text),
  text,
});
const p = (text: string): BlogBlock => ({ type: "p", text });

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const AUTHOR = "Vectroq Team";

// Add your posts here. While this list is empty the blog pages show an
// "no articles yet" message. Example:
//
// {
//   slug: "my-first-post",
//   title: "My first post",
//   excerpt: "One-line summary shown on cards.",
//   category: "Construction",
//   date: "2026-12-10",
//   readMinutes: 5,
//   author: AUTHOR,
//   cover: "/demo.jpg", // optional, any image under apps/web/public
//   featured: true, // optional, shown large at the top of /blog
//   body: [
//     p("Intro paragraph."),
//     h2("First section"), // appears in the table of contents
//     { type: "ul", items: ["Point one", "Point two"] },
//   ],
// },
export const POSTS: BlogPost[] = [];

export function getAllPosts(posts: BlogPost[] = POSTS): BlogPost[] {
  return [...posts].sort((a, b) => b.date.localeCompare(a.date));
}

export function getPost(
  slug: string,
  posts: BlogPost[] = POSTS,
): BlogPost | undefined {
  return posts.find((x) => x.slug === slug);
}

export function getFeaturedPost(
  posts: BlogPost[] = POSTS,
): BlogPost | undefined {
  const all = getAllPosts(posts);
  return all.find((x) => x.featured) ?? all[0];
}

export function getRelatedPosts(
  post: BlogPost,
  count = 3,
  posts: BlogPost[] = POSTS,
): BlogPost[] {
  const others = getAllPosts(posts).filter((x) => x.slug !== post.slug);
  const same = others.filter((x) => x.category === post.category);
  const rest = others.filter((x) => x.category !== post.category);
  return [...same, ...rest].slice(0, count);
}

export function getHeadings(post: BlogPost): { id: string; text: string }[] {
  return post.body.flatMap((b) =>
    b.type === "h2" ? [{ id: b.id, text: b.text }] : [],
  );
}

export function formatPostDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function filterPosts(
  posts: BlogPost[],
  category: BlogCategory | "All",
  query: string,
): BlogPost[] {
  const q = query.trim().toLowerCase();
  return posts.filter(
    (x) =>
      (category === "All" || x.category === category) &&
      (q === "" ||
        x.title.toLowerCase().includes(q) ||
        x.excerpt.toLowerCase().includes(q)),
  );
}
