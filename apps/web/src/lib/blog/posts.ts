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

export const POSTS: BlogPost[] = [
  {
    slug: "from-dxf-to-a-reliable-construction-estimate",
    title: "From DXF to a Reliable Construction Estimate",
    excerpt:
      "Learn how to turn your DXF floor plans into accurate, itemized BOQs with Vectroq — faster, easier and more reliable.",
    category: "Construction",
    date: "2026-12-04",
    readMinutes: 8,
    author: AUTHOR,
    featured: true,
    body: [
      p(
        "In the construction industry, accuracy and speed are everything. A well-prepared Bill of Quantities (BOQ) helps you estimate costs, plan resources, and win more projects. With Vectroq, you can go from a simple DXF file to a detailed, itemized BOQ in just a few clicks.",
      ),
      h2("Step 1: Upload Your DXF Plan"),
      p(
        "Start by uploading your house plan in AutoCAD .dxf format. Our parser reads the drawing and extracts room layouts, dimensions, and quantities with high precision. Units are read from the file, and you confirm them when the drawing doesn't say.",
      ),
      h2("Step 2: Review and Adjust"),
      p(
        "Check the extracted plan in our 3D viewer and verify the measurements. Make any necessary adjustments to ensure complete accuracy before generating the BOQ.",
      ),
      h2("Step 3: Get Your BOQ and Share"),
      p(
        "Download your priced BOQ as a PDF or share a client link with a 3D model and cost summary. Keep your clients informed and move your projects forward with confidence.",
      ),
      {
        type: "cta",
        title: "Ready to try it yourself?",
        text: "Upload a DXF plan and see the power of Vectroq in action.",
      },
    ],
  },
  {
    slug: "what-is-a-bill-of-quantities",
    title: "What is a Bill of Quantities (BOQ)? A contractor's guide",
    excerpt:
      "Understand what a BOQ is, why it matters, and how it helps you price projects better.",
    category: "Estimation & BOQ",
    date: "2026-11-28",
    readMinutes: 7,
    author: AUTHOR,
    body: [
      p(
        "A Bill of Quantities lists the materials, labour and other items needed to build a project, with a quantity and a price for each. It is the common language between contractors, clients and suppliers.",
      ),
      h2("What a BOQ contains"),
      {
        type: "ul",
        items: [
          "A description of each work item, such as brick masonry or plaster",
          "The unit of measure and the quantity",
          "A rate per unit and the resulting amount",
          "Taxes, allowances and the project total",
        ],
      },
      h2("Why it matters"),
      p(
        "A clear BOQ makes bids comparable, keeps scope disagreements short and gives you a baseline to track cost against while the work is on site.",
      ),
      h2("How to build one faster"),
      p(
        "Most of the time goes into measuring. Reading quantities straight from the drawing, then pricing them from an approved rate schedule, removes the slowest and most error-prone steps.",
      ),
    ],
  },
  {
    slug: "how-accurate-floor-plans-improve-construction-costing",
    title: "How accurate floor plans improve construction costing",
    excerpt:
      "Discover how precise plans reduce errors and keep your estimates on track.",
    category: "Construction",
    date: "2026-11-24",
    readMinutes: 6,
    author: AUTHOR,
    body: [
      p(
        "Every estimate is only as good as the drawing it is measured from. Small plan errors compound into large cost gaps once walls, finishes and openings are multiplied out.",
      ),
      h2("Where errors come from"),
      p(
        "Mixed units, missing layers, rooms that are not closed and outdated revisions are the most common sources of wrong quantities.",
      ),
      h2("Keep one source of truth"),
      p(
        "Estimate from the latest approved drawing, record which revision you used, and re-run the numbers when the plan changes instead of patching totals by hand.",
      ),
    ],
  },
  {
    slug: "dxf-vs-dwg-what-contractors-need-to-know",
    title: "DXF vs DWG: what contractors need to know",
    excerpt:
      "Learn the key differences and why it matters for your workflow.",
    category: "CAD & 3D",
    date: "2026-11-20",
    readMinutes: 5,
    author: AUTHOR,
    body: [
      p(
        "DWG is the native AutoCAD format. DXF is an open exchange format that most CAD tools can read and write, which makes it the safer choice for sharing drawings between tools.",
      ),
      h2("Which one should you send"),
      p(
        "If the drawing will be read by software other than AutoCAD, export a DXF. Keep the DWG as your editable master.",
      ),
      h2("Export tips"),
      {
        type: "ul",
        items: [
          "Set the drawing units before exporting",
          "Keep walls, doors and windows on clearly named layers",
          "Close room outlines so areas can be calculated",
        ],
      },
    ],
  },
  {
    slug: "hidden-costs-every-house-estimate-should-include",
    title: "The hidden costs every house estimate should include",
    excerpt:
      "Avoid surprises by planning for the costs often missed in estimates.",
    category: "Business tips",
    date: "2026-11-17",
    readMinutes: 6,
    author: AUTHOR,
    body: [
      p(
        "The headline items are easy to price. The costs that hurt are the ones nobody wrote down: wastage, site logistics, approvals and the time between phases.",
      ),
      h2("Costs that are easy to miss"),
      {
        type: "ul",
        items: [
          "Material wastage and cutting loss",
          "Transport, storage and handling on site",
          "Permits, inspections and utility connections",
          "A contingency for price movement",
        ],
      },
      h2("Make them visible"),
      p(
        "Put each of these on its own line in the BOQ so the client can see them and you are not absorbing them silently.",
      ),
    ],
  },
  {
    slug: "turning-a-2d-house-plan-into-an-interactive-3d-model",
    title: "Turning a 2D house plan into an interactive 3D model",
    excerpt: "See how 2D plans become immersive 3D models with Vectroq.",
    category: "CAD & 3D",
    date: "2026-11-13",
    readMinutes: 7,
    author: AUTHOR,
    body: [
      p(
        "A flat plan is hard for most clients to read. A 3D model lets them walk around the building and understand the design before anything is built.",
      ),
      h2("From lines to a model"),
      p(
        "Walls, doors and windows detected in the drawing are extruded to height and placed on the plan, so the model matches the numbers in the BOQ.",
      ),
      h2("Share it with the client"),
      p(
        "A single client page can carry the 3D view, the cost summary and the PDF, so approvals happen in one place.",
      ),
    ],
  },
  {
    slug: "how-to-build-a-consistent-construction-rate-library",
    title: "How to build a consistent construction rate library",
    excerpt:
      "Create a reliable rate library for more accurate and consistent estimates.",
    category: "Estimation & BOQ",
    date: "2026-11-10",
    readMinutes: 5,
    author: AUTHOR,
    body: [
      p(
        "Estimates drift when every job is priced from a different set of rates. A single approved rate schedule keeps pricing consistent across projects and people.",
      ),
      h2("Start with your real costs"),
      p(
        "Collect recent supplier quotes and labour rates, record the date and source of each, and group them by trade.",
      ),
      h2("Review on a schedule"),
      p(
        "Material prices move. Review and re-approve the schedule on a regular cycle and keep the old version so past estimates can be explained.",
      ),
    ],
  },
  {
    slug: "5-ways-to-reduce-construction-costs-without-compromising-quality",
    title: "5 ways to reduce construction costs without compromising quality",
    excerpt: "Smart strategies to build efficiently and stay within budget.",
    category: "Construction",
    date: "2026-11-07",
    readMinutes: 6,
    author: AUTHOR,
    body: [
      p(
        "Cutting cost does not have to mean cutting quality. Most savings come from planning, not from cheaper materials.",
      ),
      h2("Five places to look"),
      {
        type: "ul",
        items: [
          "Finalise the design before ordering materials",
          "Standardise sizes to reduce cutting waste",
          "Buy in bulk where storage allows",
          "Sequence trades to avoid rework",
          "Compare supplier quotes for every major item",
        ],
      },
      h2("Measure the result"),
      p(
        "Compare final cost against the original BOQ line by line so you learn where the estimate was off.",
      ),
    ],
  },
  {
    slug: "introducing-vectroq-smarter-faster-better",
    title: "Introducing Vectroq – smarter, faster, better",
    excerpt:
      "Explore the features that make construction estimation easier.",
    category: "Product updates",
    date: "2026-11-05",
    readMinutes: 4,
    author: AUTHOR,
    body: [
      p(
        "Vectroq turns a DXF house plan into a priced Bill of Quantities and an interactive 3D model, so quotations take minutes instead of days.",
      ),
      h2("What you can do today"),
      {
        type: "ul",
        items: [
          "Upload a DXF plan and confirm its units",
          "Review rooms, walls, doors and windows in one table",
          "Price quantities from your approved rate schedule",
          "Share a 3D view, cost summary and PDF with your client",
        ],
      },
    ],
  },
  {
    slug: "top-10-tips-for-accurate-construction-estimates",
    title: "Top 10 tips for accurate construction estimates",
    excerpt: "Expert tips to improve the accuracy of your estimates.",
    category: "Estimation & BOQ",
    date: "2026-11-02",
    readMinutes: 6,
    author: AUTHOR,
    body: [
      p(
        "Accurate estimates are a habit, not a talent. These practices catch most of the mistakes before a client sees them.",
      ),
      h2("Before you measure"),
      {
        type: "ul",
        items: [
          "Confirm the drawing revision and units",
          "Walk through the scope with the client",
          "Check that every room outline is closed",
        ],
      },
      h2("While you price"),
      {
        type: "ul",
        items: [
          "Use one approved rate schedule",
          "Add wastage and contingency explicitly",
          "Keep taxes and totals on separate lines",
        ],
      },
      h2("Before you send"),
      {
        type: "ul",
        items: [
          "Sanity-check the cost per square foot",
          "Have a second person review the totals",
          "Record assumptions in the BOQ notes",
        ],
      },
    ],
  },
];

export function getAllPosts(): BlogPost[] {
  return [...POSTS].sort((a, b) => b.date.localeCompare(a.date));
}

export function getPost(slug: string): BlogPost | undefined {
  return POSTS.find((x) => x.slug === slug);
}

export function getFeaturedPost(): BlogPost {
  const all = getAllPosts();
  return all.find((x) => x.featured) ?? all[0];
}

export function getRelatedPosts(post: BlogPost, count = 3): BlogPost[] {
  const others = getAllPosts().filter((x) => x.slug !== post.slug);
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
