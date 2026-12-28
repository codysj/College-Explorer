export const SITE_NAME = "College Explorer";
/** Where the site is served, for absolute links in metadata and the sitemap. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
export const SITE_DESCRIPTION =
  "See what a college would cost your family, whether you can get in, and what graduates in your major earn. Free, with no account, from US Department of Education data.";
