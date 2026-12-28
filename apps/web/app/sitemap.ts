import type { MetadataRoute } from "next";

import { getSchoolIndex } from "@/lib/api";
import { schoolHref } from "@/lib/format";
import { SITE_URL } from "@/lib/site";

// Built per request from the cached index, so building the app never needs the API.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const schools = await getSchoolIndex().catch(() => []);
  return ["/", "/explore", "/start", "/offers", "/methodology", "/privacy", ...schools.map(schoolHref)].map((path) => ({
    url: SITE_URL + path,
  }));
}
