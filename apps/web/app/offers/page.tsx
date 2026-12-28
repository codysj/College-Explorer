import type { Metadata } from "next";

import { Offers } from "@/components/offers/offers";

export const metadata: Metadata = { title: "Compare offers" };

export default function OffersPage() {
  return (
    <div className="wrap py-8 md:py-12">
      <Offers />
    </div>
  );
}
