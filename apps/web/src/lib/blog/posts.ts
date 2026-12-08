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
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "callout"; title: string; text: string }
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
const h3 = (text: string): BlogBlock => ({ type: "h3", text });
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

export const POSTS: BlogPost[] = [
  {
    slug: "house-construction-cost-estimator-pakistan",
    title:
      "How to Estimate House Construction Costs in Pakistan Before Hiring a Contractor (2026 Guide)",
    excerpt:
      "Learn how to estimate house construction costs in Pakistan, calculate material and labour requirements, understand BOQs, and plan your construction budget accurately.",
    category: "Estimation & BOQ",
    date: "2026-12-08",
    readMinutes: 12,
    author: AUTHOR,
    cover: "/demo.jpg",
    featured: true,
    body: [
      p(
        "Building a house is one of the biggest financial investments most people make in their lifetime. Whether you are planning a 5-marla house in Lahore, a 10-marla home in Islamabad, or a residential property in Karachi, understanding construction costs before hiring a contractor can save you from unexpected expenses, budget overruns, and unnecessary disputes."
      ),
      p(
        "One of the biggest mistakes homeowners make is relying entirely on a contractor's estimated price per square foot without understanding what that figure actually includes."
      ),
      p(
        "A reliable construction estimate should account for covered area, structural design, construction materials, labour costs, finishing specifications, and local market rates. In this guide, we explain how to estimate house construction costs in Pakistan, calculate material requirements, understand a Bill of Quantities (BOQ), and use digital estimation tools to make informed decisions."
      ),

      h2("1. Understand the Difference Between Grey Structure and Complete Construction"),
      p(
        "Before calculating your house construction budget, you need to understand the two major stages of residential construction."
      ),
      h3("Grey Structure Construction"),
      p(
        "Grey structure refers to the basic structural framework of a building. It generally includes:"
      ),
      {
        type: "ul",
        items: [
          "Excavation and foundation work",
          "Concrete and reinforced cement concrete (RCC)",
          "Steel reinforcement",
          "Brickwork and masonry",
          "Roof slabs",
          "Internal and external plaster",
          "Basic plumbing and electrical conduits, depending on the contract",
        ],
      },
      p(
        "The grey structure establishes the foundation and framework of your house. Its cost depends heavily on structural design, soil conditions, material specifications, and labour rates."
      ),
      h3("Complete House Construction"),
      p(
        "Complete construction includes the grey structure along with finishing and installation work, such as:"
      ),
      {
        type: "ul",
        items: [
          "Floor and wall tiles",
          "Marble and flooring",
          "Paint and decorative finishes",
          "Doors and windows",
          "Electrical fittings",
          "Sanitary fixtures",
          "Kitchen cabinets and woodwork",
          "False ceilings and interior finishes",
        ],
      },
      p(
        "The finishing stage can significantly increase the overall construction budget, particularly when premium materials and customized designs are involved."
      ),
      p(
        "Always ask contractors to specify whether their quotation covers grey structure only or complete construction. Two quotations with the same per-square-foot rate may cover completely different scopes of work."
      ),

      h2("2. Calculate Your Total Covered Area"),
      p(
        "The covered area is one of the most important factors in estimating house construction costs. Many homeowners calculate their budget using the total plot size, but construction estimates are generally based on the covered area of the building."
      ),
      p(
        "For example, a 5-marla plot does not necessarily mean that the house has 1,125 square feet of construction. If it has two floors, the combined covered area of both floors must be considered."
      ),
      {
        type: "table",
        headers: ["Construction detail", "Area"],
        rows: [
          ["Ground floor covered area", "1,000 sq. ft."],
          ["First floor covered area", "900 sq. ft."],
          ["Total covered area", "1,900 sq. ft."],
        ],
      },
      p(
        "Your estimated construction cost should be calculated using the combined covered area, not just the ground-floor footprint."
      ),
      h3("Basic Construction Cost Formula"),
      p(
        "Estimated Construction Cost = Total Covered Area × Construction Rate per Square Foot"
      ),
      p(
        "For example, if a hypothetical contractor quotes Rs. 3,000 per square foot for a particular grey-structure scope:"
      ),
      {
        type: "callout",
        title: "Example calculation",
        text: "1,900 × Rs. 3,000 = Rs. 5,700,000 (Rs. 57 lakh). This is an illustrative calculation, not a verified current market quotation.",
      },
      p(
        "This gives you an initial budget for the specified scope. The actual amount depends on construction drawings, specifications, quantities, and approved rates."
      ),

      h2("3. Understand the Factors That Affect House Construction Costs in Pakistan"),
      p(
        "Construction costs are not fixed across Pakistan. The same house design can have different estimated costs depending on its location, materials, design complexity, and finishing requirements."
      ),
      h3("Location and City"),
      p(
        "Material availability, transportation, labour rates, and local market conditions can influence construction costs. A project in Karachi may have different material and labour rates compared with a similar project in Lahore, Islamabad, Hyderabad, or Nawabshah."
      ),
      p(
        "Always use rates relevant to your construction location rather than relying on a nationwide average."
      ),
      h3("Construction Materials"),
      p(
        "Materials are among the largest components of a residential construction budget. Common materials include:"
      ),
      {
        type: "ul",
        items: [
          "Cement",
          "Steel reinforcement (Saria)",
          "Bricks",
          "Sand",
          "Crush",
          "Blocks",
          "Tiles and marble",
          "Paint",
          "Electrical and plumbing materials",
        ],
      },
      p(
        "Changes in material prices can affect the overall budget, particularly for projects that take several months to complete."
      ),
      h3("Labour Costs"),
      p(
        "Labour requirements vary according to the construction stage and complexity of the design. Typical construction trades include masonry, plastering, shuttering, steel fixing, plumbing, electrical installation, tile fixing, and painting."
      ),
      p(
        "Make sure your estimate clearly separates material costs from labour costs. This makes it easier to compare contractors and identify missing items."
      ),
      h3("Design Complexity and Finishing Quality"),
      p(
        "A straightforward rectangular house is generally easier to estimate than a building with complex architectural features. Large structural spans, cantilevered sections, customized staircases, basements, and decorative elevations can affect material quantities and labour requirements."
      ),
      p(
        "Similarly, selecting imported tiles, customized kitchen cabinets, premium sanitary fittings, and specialized lighting can increase the finishing budget considerably."
      ),

      h2("4. Why Estimating Construction Costs Per Square Foot Is Not Enough"),
      p(
        "Cost per square foot is useful for preparing an initial budget, but it does not provide a complete picture of your construction expenses."
      ),
      p(
        "Consider two houses with the same covered area of 1,900 square feet. One may have a simple architectural design with standard materials, while the other may include larger structural spans, additional bathrooms, premium finishes, and more complicated architectural details."
      ),
      p(
        "Even though both houses have the same covered area, their material requirements and construction costs can be significantly different."
      ),
      p(
        "This is why professional construction estimation involves calculating actual quantities rather than relying exclusively on average rates."
      ),
      {
        type: "ul",
        items: [
          "Total wall lengths and wall heights",
          "Wall thicknesses",
          "Number and dimensions of doors and windows",
          "Room areas",
          "Flooring quantities",
          "Plastering quantities",
          "Material requirements",
          "Labour costs",
          "Applicable taxes and project-specific expenses",
        ],
      },
      p(
        "The more accurately these quantities are calculated, the more reliable your construction budget becomes."
      ),

      h2("5. What Is a Bill of Quantities (BOQ), and Why Do You Need One?"),
      p(
        "A Bill of Quantities (BOQ) is a structured document that lists the construction work, materials, quantities, units, and estimated costs required for a building project."
      ),
      p(
        "Instead of receiving a single estimated amount from a contractor, a BOQ provides a breakdown of where your construction budget will be spent."
      ),
      {
        type: "table",
        headers: ["Construction item", "Unit", "Quantity", "Unit rate", "Total"],
        rows: [
          ["Brickwork", "CFT", "2,500", "Rs. 100", "Rs. 250,000"],
          ["Cement", "Bags", "400", "Rs. 1,500", "Rs. 600,000"],
          ["Sand", "CFT", "1,500", "Rs. 100", "Rs. 150,000"],
          ["Steel", "KG", "3,000", "Rs. 250", "Rs. 750,000"],
        ],
      },
      p(
        "Note: These figures are hypothetical examples for demonstrating BOQ calculations, not verified current market prices or a complete house estimate."
      ),
      h3("Benefits of a Detailed BOQ"),
      p("A properly prepared BOQ offers several advantages:"),
      {
        type: "ul",
        items: [
          "Better budget planning: Understand the estimated financial requirements of different construction activities.",
          "Contractor comparison: Compare quotations based on quantities, specifications, and rates instead of final totals alone.",
          "Material planning: Plan material purchases according to project requirements.",
          "Cost control: Identify unexpected increases in quantities or rates during construction.",
          "Transparency: Give contractors and property owners a clearer understanding of the estimated work.",
        ],
      },
      p(
        "For homeowners planning a major construction project, a detailed BOQ is much more useful than a single per-square-foot quotation."
      ),

      h2("6. How to Calculate Construction Material Requirements"),
      p(
        "Material estimation is an important part of preparing an accurate construction budget. Traditionally, contractors and estimators calculate material requirements by reviewing architectural drawings and manually measuring different construction elements."
      ),
      h3("Wall Volume"),
      p(
        "Wall Volume = Wall Length × Wall Height × Wall Thickness"
      ),
      h3("Flooring Quantity"),
      p(
        "Flooring Quantity = Room Length × Room Width"
      ),
      p(
        "For plastering, the surface area of the relevant walls must be calculated while accounting for openings such as doors and windows."
      ),
      p(
        "Material quantities are then determined using appropriate engineering specifications, construction methods, and project assumptions."
      ),
      p(
        "However, manual calculations can become time-consuming when a building contains multiple rooms, different wall thicknesses, numerous openings, and several construction elements. This is where digital construction estimation tools can help streamline the process."
      ),

      h2("7. Use Digital Tools to Make Construction Estimation More Efficient"),
      p(
        "Technology is changing how construction companies prepare estimates and manage residential projects. Instead of relying entirely on handwritten calculations and disconnected spreadsheets, construction professionals can use digital tools to organize project information, calculate quantities, manage rates, and prepare professional estimates."
      ),
      h3("Automated Drawing Analysis"),
      p(
        "Digital tools can process supported CAD drawings and extract information such as rooms, walls, doors, and windows. This reduces the need to manually measure every element, although drawings should still be reviewed and corrected before calculations are finalized."
      ),
      h3("Automated BOQ Generation"),
      p(
        "Once the drawing information is reviewed, an estimation system can calculate construction quantities using predefined engineering rules and material rates. This makes it easier to prepare structured BOQs and revise estimates when project requirements change."
      ),
      h3("Company-Specific Material Rates"),
      p(
        "Different construction companies may purchase materials from different suppliers or operate in different cities. A useful estimation system should allow businesses to maintain their own material and labour rates instead of relying exclusively on generic market averages."
      ),
      h3("3D Visualization"),
      p(
        "A 3D representation of a house can help contractors and clients understand the building layout before construction begins. It can make it easier to communicate room arrangements, door positions, window placements, and overall spatial design."
      ),
      p(
        "However, a 3D model should not automatically be treated as a verified engineering drawing or structural approval."
      ),

      h2("8. How Vectroq Helps Construction Companies Prepare BOQs"),
      p(
        "For construction companies and contractors looking to modernize their estimation workflow, Vectroq provides a digital platform that connects floor plans with construction estimation."
      ),
      p(
        "Instead of managing drawings, calculations, rates, and client quotations through separate processes, Vectroq brings these activities together in one workspace."
      ),
      h3("Step 1: Upload Your House Plan"),
      p(
        "Upload an ASCII DXF drawing exported from AutoCAD. Vectroq analyzes the drawing to identify rooms, walls, doors, and windows."
      ),
      h3("Step 2: Review the Detected Geometry"),
      p(
        "Check the extracted information, correct room names, adjust areas, and edit wall dimensions where necessary. This review step is important because the quality of the drawing directly affects the accuracy of the extracted quantities."
      ),
      h3("Step 3: Calculate the BOQ"),
      p(
        "Vectroq uses the reviewed drawing geometry, approved material rates, labour assumptions, and company-specific business rules to calculate a structured Bill of Quantities."
      ),
      h3("Step 4: Explore the 3D Model"),
      p(
        "View the house in an interactive 3D environment, switch between 2D and 3D views, and explore the layout using Walk mode."
      ),
      h3("Step 5: Generate a Professional PDF"),
      p(
        "Generate a branded BOQ PDF containing construction items, quantities, estimated costs, assumptions, exclusions, and project totals."
      ),
      h3("Step 6: Share the Estimate With Your Client"),
      p(
        "Create a time-limited client link through which customers can view the 3D model, review the cost summary, and download the BOQ without creating an account."
      ),
      p(
        "Vectroq also allows construction companies to customize their branding, manage team members, maintain rate schedules, and receive project enquiries through public or embedded forms."
      ),
      p(
        "You can explore these capabilities through the Vectroq live demo: https://vectroq.com/demo"
      ),

      h2("9. Common Mistakes to Avoid When Estimating House Construction Costs"),
      p(
        "Even experienced contractors can encounter budgeting problems when estimates are prepared without sufficient project information. Here are some common mistakes homeowners should avoid."
      ),
      h3("1. Using Plot Size Instead of Covered Area"),
      p(
        "The plot size and actual covered area are not the same. Always calculate the combined covered area of all floors."
      ),
      h3("2. Relying on Outdated Material Rates"),
      p(
        "Cement, steel, bricks, and other materials can change in price. Use recently verified supplier quotations and update your estimate when necessary."
      ),
      h3("3. Ignoring Labour Costs"),
      p(
        "Some estimates focus heavily on materials but fail to account for all labour activities. Keep labour and material costs clearly separated."
      ),
      h3("4. Not Preparing a Detailed BOQ"),
      p(
        "A single lump-sum quotation makes it difficult to identify missing work, compare contractors, or track cost changes."
      ),
      h3("5. Ignoring Finishing Expenses"),
      p(
        "Homeowners sometimes focus on completing the grey structure without preparing a realistic finishing budget."
      ),
      h3("6. Forgetting Additional Expenses"),
      p(
        "Depending on the project, additional costs may include boundary walls, gates, water tanks, boring, pumps, utility connections, design fees, approval fees, and site-related expenses."
      ),
      h3("7. Not Keeping a Contingency Budget"),
      p(
        "Unexpected changes can occur during construction. Keep a separate contingency allowance appropriate to the project's design, risk, and scope rather than spending the entire budget on the initial estimate."
      ),

      h2("10. Final Checklist Before Hiring a Construction Contractor"),
      p(
        "Before finalizing a contractor, make sure you have reviewed the following:"
      ),
      {
        type: "ul",
        items: [
          "Confirmed the total covered area.",
          "Reviewed the architectural and structural drawings.",
          "Clearly defined the grey-structure or complete-construction scope.",
          "Prepared or reviewed a detailed BOQ.",
          "Checked current material prices in the relevant city.",
          "Separated labour and material costs.",
          "Confirmed material brands and quality specifications.",
          "Identified exclusions and additional expenses.",
          "Discussed the payment schedule and construction timeline.",
          "Reserved an appropriate contingency budget.",
        ],
      },
      p(
        "A contractor's reputation is important, but a transparent and well-documented estimate is equally important when protecting your construction investment."
      ),

      h2("Conclusion"),
      p(
        "Estimating house construction costs accurately requires more than multiplying covered area by an average construction rate. A reliable estimate should consider the actual building drawings, construction quantities, material specifications, labour requirements, local market rates, and project-specific assumptions."
      ),
      p(
        "For homeowners, understanding these details makes it easier to plan a realistic budget and evaluate contractor quotations."
      ),
      p(
        "For contractors and construction companies, digital estimation tools can simplify drawing analysis, BOQ preparation, pricing, and client communication."
      ),
      p(
        "As construction projects become more complex, adopting structured estimation workflows can help businesses improve transparency, organize their operations, and deliver more professional client experiences."
      ),
      p(
        "If you are a construction professional looking to simplify your estimation workflow, explore Vectroq: https://vectroq.com/ and see how you can turn a house floor plan into a structured Bill of Quantities, an interactive 3D model, and a professional client-ready estimate."
      ),

      h2("Frequently Asked Questions (FAQs)"),
      h3("1. How can I estimate house construction costs in Pakistan?"),
      p(
        "Start by calculating the total covered area, identifying the construction scope, and obtaining current material and labour rates for your city. For a more detailed estimate, prepare a Bill of Quantities based on the actual building drawings."
      ),
      h3("2. What is a house construction cost estimator?"),
      p(
        "A house construction cost estimator is a tool or process used to calculate the expected expenses of building a house. It considers factors such as covered area, material quantities, labour rates, finishing specifications, and construction location."
      ),
      h3("3. What is the difference between a BOQ and a construction estimate?"),
      p(
        "A construction estimate represents the expected overall cost of a project. A BOQ provides a structured breakdown of construction items, quantities, units, and rates used to arrive at that estimate."
      ),
      h3("4. Can construction software calculate material quantities from AutoCAD drawings?"),
      p(
        "Some construction estimation platforms can extract building geometry from supported CAD formats and use that information to calculate quantities. The extracted geometry should always be reviewed before finalizing the estimate."
      ),
      h3("5. Why do construction costs vary between Pakistani cities?"),
      p(
        "Costs vary because of differences in material availability, transportation, labour rates, supplier pricing, and local construction requirements."
      ),
      h3("6. Can a 3D house model help with construction planning?"),
      p(
        "A 3D model can help homeowners and contractors understand the building layout, room arrangements, and spatial relationships. However, it does not replace structural engineering drawings or professional construction supervision."
      ),
      h3("7. What is the best way to compare contractor quotations?"),
      p(
        "Compare quotations using the same drawings, construction specifications, BOQ quantities, material brands, labour scope, exclusions, and payment terms. Comparing only the final quoted amount can be misleading."
      ),
    ],
  },
];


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
