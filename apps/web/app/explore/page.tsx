import type { Metadata } from "next";
import { connection } from "next/server";

import { Explore } from "@/components/explore/explore";
import { getMeta } from "@/lib/api";

export const metadata: Metadata = {
  title: "Explore colleges",
  description: "Search every four-year college in the US by major, place, price, and your chances of getting in.",
  alternates: { canonical: "/explore" },
};

export default async function ExplorePage() {
  // Per request, so a build never needs the API and an outage while building is not baked in.
  await connection();
  const meta = await getMeta(AbortSignal.timeout(4000)).catch(() => null);
  return (
    <div className="wrap py-6 md:py-10">
      <Explore meta={meta} />
    </div>
  );
}
