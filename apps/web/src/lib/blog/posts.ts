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
  | { type: "ol"; items: string[] }
  | { type: "checklist"; items: string[] }
  | { type: "formula"; text: string }
  | {
      type: "table";
      headers: string[];
      rows: string[][];
      align?: ("left" | "right")[];
    }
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
    slug: "how-to-estimate-house-construction-costs",
    title:
      "How to Estimate House Construction Costs Before Hiring a Contractor",
    excerpt:
      "Learn how to estimate house construction costs step by step: what to include, how to prepare a bill of quantities (BOQ), and how to compare contractor quotations before you hire.",
    category: "Estimation & BOQ",
    date: "2026-12-09",
    readMinutes: 12,
    author: AUTHOR,
    cover: "/demo-dark.jpg",
    featured: true,
    body: [
      p(
        "Building a house is one of the biggest financial commitments most people make. Before construction begins, you need to understand how much the project could cost, where your money will go, and whether a contractor's quotation is reasonable.",
      ),
      p(
        "Unfortunately, estimating construction costs is not as simple as multiplying the size of your house by an average price per square foot. The final budget depends on several factors, including the building design, construction materials, labour, site conditions, finishing specifications, local regulations and project requirements.",
      ),
      p(
        "An estimate that overlooks these details can lead to unexpected expenses, construction delays and disagreements with contractors.",
      ),
      p(
        "The good news is that you do not need to wait until construction begins to understand your potential expenses. By measuring the building area, identifying the required work, estimating material and labour costs, and preparing a detailed bill of quantities (BOQ), you can develop a much more reliable construction budget.",
      ),
      p(
        "In this guide, we will explain how to estimate house construction costs step by step, what expenses to include, how to prepare a BOQ, and how digital estimation tools can make the process more organized.",
      ),
      h2("1. Understand What a House Construction Cost Estimate Includes"),
      p("Before calculating anything, define exactly what you are estimating."),
      p(
        "A house construction cost estimate is an approximate calculation of the expenses required to complete a building project. Depending on the project's scope, it may include:",
      ),
      {
        type: "ul",
        items: [
          "**Site preparation:** Clearing, excavation, levelling and other preliminary work.",
          "**Foundation and structural work:** Footings, foundations, columns, beams, slabs and other structural components.",
          "**Masonry and walls:** Bricks, concrete blocks, partitions and associated work.",
          "**Roofing and waterproofing:** Roof construction, insulation and waterproofing systems.",
          "**Finishing:** Flooring, painting, ceilings, doors, windows and decorative elements.",
          "**Electrical work:** Wiring, distribution boards, switches, lighting and related installations.",
          "**Plumbing:** Water supply, drainage, pipes, fixtures and sanitary installations.",
          "**Labour and equipment:** Workers, specialist trades, machinery, tools and equipment hire.",
          "**Professional and administrative costs:** Design services, engineering, inspections, permits and approvals where applicable.",
        ],
      },
      p(
        "You should also consider contractor overhead, taxes, delivery charges, insurance and contingency allowances where they apply.",
      ),
      p(
        "One important distinction is the difference between the construction budget and the total property investment. Land purchase, financing costs, furniture, appliances and landscaping may need separate budgets if they are outside the construction contract.",
      ),
      p(
        "Write down what is included and excluded before requesting contractor quotations. Otherwise, two estimates may appear different simply because they cover different work.",
      ),
      h2("2. Calculate the Total Construction Area"),
      p(
        "The building area is one of the most important inputs in an early construction estimate.",
      ),
      p(
        "Many preliminary estimates use a cost-per-square-foot or cost-per-square-metre approach. However, the calculation is only meaningful when everyone uses the same measurement definition.",
      ),
      p("Start by identifying the floor area for each level of the house."),
      p("For example:"),
      {
        type: "table",
        headers: ["Building level", "Illustrative area"],
        align: ["left", "right"],
        rows: [
          ["Ground floor", "120 m²"],
          ["First floor", "100 m²"],
          ["Second floor", "80 m²"],
          ["**Total floor area**", "**300 m²**"],
        ],
      },
      p("The total area is:"),
      { type: "formula", text: "120 + 100 + 80 = 300 m²" },
      p(
        "This is a simple example. Actual measurement rules may treat balconies, garages, staircases, covered terraces, basements and other spaces differently.",
      ),
      p(
        "Before using an area figure, confirm whether it represents gross floor area, net usable area, covered area or another measurement standard. These terms are not necessarily interchangeable.",
      ),
      p(
        "Also check the architectural drawings rather than relying only on the plot dimensions. The size of the land does not tell you exactly how much building area will be constructed.",
      ),
      h2("3. Use Cost Per Square Foot or Square Metre for an Initial Estimate"),
      p(
        "One of the easiest ways to develop an early construction budget is to multiply the total construction area by an estimated rate per unit of area.",
      ),
      p("The formula is:"),
      {
        type: "formula",
        text: "Estimated construction cost = Total construction area × Construction rate per unit area",
      },
      p("For example, suppose:"),
      {
        type: "ul",
        items: [
          "Total construction area: 300 m²",
          "Illustrative construction rate: 1,500 currency units per m²",
        ],
      },
      p("The calculation would be:"),
      { type: "formula", text: "300 × 1,500 = 450,000 currency units" },
      p("This gives you an initial estimate of 450,000 currency units."),
      p(
        "The figure is hypothetical and is not a market price or a quotation. Replace it with a rate supported by recent local contractor quotations and the specifications of your project.",
      ),
      h3("Why cost per square metre can be misleading"),
      p(
        "Although this method is convenient, it does not account for every difference between buildings.",
      ),
      p(
        "Two houses with identical floor areas may have very different construction costs because of:",
      ),
      {
        type: "ul",
        items: [
          "Different architectural layouts.",
          "Different foundation and structural requirements.",
          "Different material specifications.",
          "Different numbers of bathrooms and kitchens.",
          "Different window sizes and glazing systems.",
          "Different roof designs.",
          "Different electrical and plumbing requirements.",
          "Different finishing standards.",
        ],
      },
      p(
        "Use the area-based method to establish an initial budget, not as a replacement for a detailed estimate.",
      ),
      h2("4. Identify the Major Factors That Affect Construction Costs"),
      p(
        "A realistic estimate must reflect the characteristics of the actual building.",
      ),
      h3("Location and local market conditions"),
      p(
        "Construction prices vary considerably between countries, cities and even neighbourhoods.",
      ),
      p(
        "Material availability, transportation, labour costs, taxes, import duties and contractor demand can all influence the final price.",
      ),
      p(
        "Building regulations, environmental requirements, permit fees and local measurement conventions also vary. Always use the applicable requirements and current rates for the project's location.",
      ),
      h3("Design complexity"),
      p(
        "A simple rectangular building may require less complicated construction work than a building with irregular shapes, large structural spans, multiple roof levels or extensive architectural features.",
      ),
      p(
        "Complex designs can increase material requirements, labour time, engineering requirements and construction difficulty.",
      ),
      h3("Material quality"),
      p(
        "The specifications selected for concrete, reinforcement, masonry, flooring, roofing, windows, doors, insulation and fixtures can significantly affect the budget.",
      ),
      p(
        "For example, choosing a premium flooring material instead of a basic alternative can change both the material cost and the installation requirements.",
      ),
      h3("Site conditions"),
      p("The condition of the construction site matters."),
      p(
        "Unstable soil, sloping ground, restricted access, groundwater, difficult excavation and nearby structures may require additional preparation or engineering work.",
      ),
      p(
        "A site investigation and professional assessment can help identify these requirements before construction starts.",
      ),
      h3("Labour and project duration"),
      p(
        "Labour costs depend on local wage rates, specialist skills, project complexity, productivity and the expected construction schedule.",
      ),
      p(
        "A project that requires specialist installation or a longer construction period may cost more than a simpler project of the same size.",
      ),
      h2("5. Estimate Construction Materials"),
      p(
        "Materials are a major part of the construction budget. Instead of relying entirely on a general allowance, identify the main construction activities and estimate their material requirements.",
      ),
      p("Depending on the design and construction method, these may include:"),
      {
        type: "table",
        headers: ["Construction activity", "Typical materials"],
        align: ["left", "left"],
        rows: [
          ["Foundation", "Concrete, reinforcement, formwork"],
          ["Structural frame", "Concrete, steel reinforcement, formwork"],
          ["Masonry", "Bricks, blocks, mortar"],
          ["Roofing", "Structural materials, insulation, waterproofing"],
          ["Flooring", "Tiles, stone, timber or other floor finishes"],
          [
            "Plastering",
            "Cement-based products, plaster or finishing compounds",
          ],
          [
            "Electrical work",
            "Cables, conduits, switches and distribution equipment",
          ],
          ["Plumbing", "Pipes, fittings, valves and fixtures"],
          ["Painting", "Primer, paint, preparation materials"],
        ],
      },
      p(
        "The exact quantities should be determined from the relevant drawings, specifications and measurement methods.",
      ),
      p(
        "For example, concrete quantities are generally calculated using volume:",
      ),
      { type: "formula", text: "Concrete volume = Length × Width × Depth" },
      p(
        "If a concrete element is 5 metres long, 2 metres wide and 0.2 metres deep:",
      ),
      { type: "formula", text: "5 × 2 × 0.2 = 2 m³" },
      p("The calculated volume is 2 cubic metres."),
      p(
        "This is only the geometric quantity. The final material order may require adjustments for the specified mix, construction method, wastage, site conditions and professional requirements.",
      ),
      p(
        "Do not apply generic material-per-square-metre assumptions blindly. They can be useful for preliminary budgeting, but they should not replace measurements from project drawings.",
      ),
      h2("6. Calculate Labour and Equipment Costs"),
      p(
        "Material quantities alone do not provide a complete estimate. Every construction activity also requires labour, and some activities require specialist equipment.",
      ),
      p("Break the project into work categories, such as:"),
      {
        type: "ul",
        items: [
          "Excavation and earthworks.",
          "Concrete placement.",
          "Reinforcement installation.",
          "Formwork and shuttering.",
          "Masonry.",
          "Plastering and finishing.",
          "Electrical installation.",
          "Plumbing installation.",
          "Flooring and tiling.",
          "Painting and decoration.",
        ],
      },
      p(
        "For each activity, identify the required workers, expected working time and applicable labour rates.",
      ),
      p("A basic labour calculation is:"),
      {
        type: "formula",
        text: "Labour cost = Number of workers × Working days × Daily labour rate",
      },
      p(
        "For example, if four workers are required for five days at an illustrative rate of 100 currency units per worker per day:",
      ),
      { type: "formula", text: "4 × 5 × 100 = 2,000 currency units" },
      p(
        "This calculation is a simplified example. Actual labour estimates should account for productivity, working hours, specialist trades, supervision, overtime and the way the contractor prices the work.",
      ),
      p(
        "Equipment costs should also be considered. Excavators, cranes, concrete pumps, scaffolding and other equipment may involve rental, transportation, fuel, operation and maintenance costs.",
      ),
      h2("7. Prepare a Bill of Quantities (BOQ)"),
      p(
        "A bill of quantities, commonly called a BOQ, is one of the most useful documents for preparing and reviewing a construction estimate.",
      ),
      p(
        "A BOQ breaks the project into individual work items. Each item has a description, measurement unit, quantity, rate and calculated amount.",
      ),
      p("A basic BOQ contains these columns:"),
      {
        type: "table",
        headers: ["Item", "Description", "Unit", "Quantity", "Rate", "Amount"],
        align: ["left", "left", "left", "right", "right", "right"],
        rows: [
          ["1", "Concrete work", "m³", "20", "150", "3,000"],
          ["2", "Reinforcement steel", "kg", "1,000", "2", "2,000"],
          ["3", "Masonry work", "m²", "100", "25", "2,500"],
          ["4", "Floor finishing", "m²", "80", "30", "2,400"],
          ["5", "Painting", "m²", "200", "8", "1,600"],
          ["", "**Total**", "", "", "", "**11,500**"],
        ],
      },
      p(
        "All rates and amounts in this example are illustrative currency units, not market prices. The quantities are also hypothetical and are not a construction specification.",
      ),
      p("The basic calculation for each BOQ item is:"),
      { type: "formula", text: "Item amount = Quantity × Unit rate" },
      p(
        "The total estimated cost is the sum of the individual item amounts, together with any separately identified allowances and other costs.",
      ),
      h3("Why a BOQ is important"),
      p("A properly prepared BOQ helps you:"),
      {
        type: "ul",
        items: [
          "Understand where the construction budget is being spent.",
          "Compare quotations from multiple contractors.",
          "Identify missing work items.",
          "Review material and labour requirements.",
          "Track changes in quantities and specifications.",
          "Organize procurement and project costs.",
        ],
      },
      p(
        "For a useful comparison, contractors should price the same scope of work, quantities and specifications. Otherwise, the lowest quotation may simply exclude more items.",
      ),
      p(
        "A BOQ should be prepared and reviewed by appropriately qualified construction professionals. Its reliability depends on the quality and completeness of the drawings, specifications and measurements.",
      ),
      h2("8. Include Hidden Costs and a Contingency Allowance"),
      p(
        "One common budgeting mistake is estimating only the visible construction activities.",
      ),
      p(
        "Some expenses are easily overlooked because they do not appear as obvious building materials or labour items.",
      ),
      p("Depending on the project, additional costs may include:"),
      {
        type: "ul",
        items: [
          "Architectural and engineering fees.",
          "Land surveys and soil investigations.",
          "Permits, inspections and approval charges.",
          "Temporary site facilities.",
          "Material transportation and storage.",
          "Utility connections.",
          "Waste removal.",
          "Insurance and applicable taxes.",
          "Contractor overhead and supervision.",
          "External works, landscaping and boundary treatments.",
        ],
      },
      p("You should also maintain a contingency allowance."),
      p(
        "A contingency is a portion of the budget reserved for uncertainty, unexpected site conditions, design changes and other unforeseen expenses.",
      ),
      p(
        "For illustration, suppose the estimated construction subtotal is 450,000 currency units and you choose a 10% contingency allowance.",
      ),
      { type: "formula", text: "Contingency = 450,000 × 10% = 45,000" },
      {
        type: "formula",
        text: "Budget including contingency = 450,000 + 45,000 = 495,000 currency units",
      },
      p(
        "The 10% figure is an example, not a universal recommendation. The appropriate allowance depends on design maturity, project complexity, site risks, market volatility and professional advice.",
      ),
      p(
        "Keep the contingency visible as a separate budget item rather than quietly distributing it across unrelated costs.",
      ),
      h2("9. Compare Contractor Quotations Before Making a Decision"),
      p(
        "Once you have an initial estimate or BOQ, request itemized quotations from multiple qualified contractors.",
      ),
      p("Do not compare quotations using only the final amount."),
      p("Instead, check whether each contractor has included:"),
      {
        type: "ol",
        items: [
          "The same construction drawings and specifications.",
          "The same material grades and quality requirements.",
          "The same labour and installation scope.",
          "Similar equipment and site preparation requirements.",
          "The same exclusions and allowances.",
          "Applicable taxes, overheads and other charges.",
          "A clear payment schedule and construction timeline.",
        ],
      },
      p(
        "Pay particular attention to unusually low quotations. A contractor may have omitted important work, assumed lower material specifications or underestimated quantities.",
      ),
      p(
        "Ask questions before signing a contract. Make sure the agreement explains how variations, material substitutions, delays, additional work and payment approvals will be handled.",
      ),
      p(
        "A detailed estimate makes these conversations much easier because you can discuss individual items instead of debating a single unexplained total.",
      ),
      h2("10. Use Digital Tools to Make Construction Estimation Easier"),
      p(
        "Preparing construction estimates manually can involve a significant amount of measuring, calculating, checking and document preparation.",
      ),
      p(
        "Spreadsheets are useful for basic calculations, but they can become difficult to manage when drawings change or a project contains many work items.",
      ),
      p(
        "Digital construction estimation tools can help organize this process.",
      ),
      p(
        "For example, a drawing-based workflow may allow a construction company to:",
      ),
      {
        type: "ul",
        items: [
          "Upload supported CAD drawings.",
          "Review building geometry and measurements.",
          "Correct drawing information where necessary.",
          "Calculate quantities using defined estimation rules.",
          "Apply company-specific material and labour rates.",
          "Generate a structured bill of quantities.",
          "Prepare professional estimate documents for clients.",
        ],
      },
      p("This is where **Vectroq** can help construction businesses."),
      p(
        "Vectroq is designed to turn supported CAD drawing information into a more organized estimation workflow. Users can upload ASCII DXF drawings, review detected geometry, make corrections where needed and generate BOQ calculations using their configured company rates and estimation rules.",
      ),
      p(
        "The platform also provides an interactive 3D visualization of the project and allows users to generate branded PDF reports and share estimates with clients through time-limited links.",
      ),
      p(
        "For construction companies, this can help reduce repetitive manual work and present estimates in a more consistent, professional format.",
      ),
      p(
        "The important distinction is that software supports the estimation process; it does not replace professional judgment. Drawing geometry, specifications, quantities, rates and exclusions should still be reviewed before an estimate is issued. Vectroq's 3D visualization should be treated as a visual reference, not as an engineering approval or a substitute for structural drawings.",
      ),
      h2("11. Final Checklist Before Hiring a Contractor"),
      p("Before accepting a construction quotation, review the following:"),
      {
        type: "checklist",
        items: [
          "Confirm the total floor area and measurement method.",
          "Check that the latest architectural drawings are being used.",
          "Confirm the structural and other relevant technical specifications.",
          "Review material quantities and quality requirements.",
          "Check labour, equipment and installation costs.",
          "Request a detailed BOQ or itemized quotation.",
          "Identify exclusions, taxes, fees and additional charges.",
          "Confirm the contingency allowance.",
          "Compare quotations using the same project scope.",
          "Review the payment schedule and construction timeline.",
          "Agree on how design changes and additional work will be priced.",
          "Have the relevant documents reviewed by qualified professionals.",
        ],
      },
      p(
        "Taking the time to review these details before construction starts can help prevent avoidable misunderstandings and budget problems later.",
      ),
      h2("Frequently Asked Questions"),
      h3("1. How do I estimate the cost of building a house?"),
      p(
        "Start by calculating the total construction area. Multiply it by a suitable local construction rate to develop an initial budget. Then prepare a more detailed estimate covering materials, labour, equipment, finishing, professional fees, permits, taxes and contingency.",
      ),
      h3(
        "2. Is cost per square foot accurate for estimating construction costs?",
      ),
      p(
        "It is useful for preliminary budgeting and comparing broadly similar projects. However, it does not account for every difference in design, material quality, site conditions or construction specifications. A measured BOQ provides a more detailed basis for estimating and comparing contractor quotations.",
      ),
      h3(
        "3. What is the difference between a BOQ and a construction estimate?",
      ),
      p(
        "A construction estimate is the overall forecast of project expenses. A BOQ is a structured list of individual construction work items, their units, quantities and, when priced, their rates and amounts. A BOQ can form an important part of a detailed construction estimate.",
      ),
      h3(
        "4. How much contingency should I include in a house construction budget?",
      ),
      p(
        "There is no single percentage suitable for every project. The appropriate contingency depends on the completeness of the design, site conditions, project complexity, price volatility and potential changes. Discuss the allowance with your construction professional and keep it separate from the base estimate.",
      ),
      h3("5. Why do contractor quotations differ for the same house?"),
      p(
        "Contractors may use different material specifications, labour assumptions, measurement methods, overheads, profit margins and construction approaches. Some quotations may also exclude work that others include. Comparing itemized quotations against the same drawings and BOQ helps identify these differences.",
      ),
      h3(
        "6. Can I estimate construction materials directly from a floor plan?",
      ),
      p(
        "A floor plan can provide useful geometric information, but it may not contain everything required for accurate material quantities. Structural drawings, sections, elevations, specifications and relevant services drawings may also be necessary. A qualified estimator should review the complete information before finalizing quantities.",
      ),
      h3(
        "7. Can construction estimation software replace a quantity surveyor?",
      ),
      p(
        "No. Estimation software can automate calculations, organize quantities and improve document preparation, but it cannot independently guarantee that drawings, specifications, measurements and assumptions are correct. Qualified professionals remain responsible for reviewing and validating the estimate.",
      ),
      h3("8. When should I prepare a construction cost estimate?"),
      p(
        "Ideally, begin during the planning and design stages, before appointing a contractor. Early estimates help assess affordability and compare design options. Update the estimate as drawings, specifications, supplier prices and project requirements become more detailed.",
      ),
      h2("Conclusion"),
      p(
        "Estimating house construction costs accurately starts with understanding the building, defining the project scope and using reliable measurements.",
      ),
      p(
        "A simple cost-per-square-metre calculation can help establish an initial budget, but a detailed estimate requires much more. Material quantities, labour, equipment, finishing specifications, site conditions, professional fees and contingency all need to be considered.",
      ),
      p(
        "A well-prepared BOQ makes the process more transparent and helps homeowners compare contractor quotations using a consistent basis.",
      ),
      p(
        "For construction businesses, digital estimation tools such as Vectroq can make drawing-based quantity calculations, BOQ preparation and client reporting more organized.",
      ),
      p(
        "Ultimately, the best construction estimate is not simply the one with the lowest total. It is the one built on clear drawings, realistic quantities, transparent rates and a clearly defined scope of work.",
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
