/** Public address of the site, used for canonical links, the sitemap and robots.txt. */
export const SITE_URL = (
  process.env.APP_URL || "https://www.vectroq.com"
).replace(/\/$/, "");
