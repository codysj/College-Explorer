import type { Metadata } from "next";
import { Suspense } from "react";

import { Compare } from "@/components/compare/compare";

export const metadata: Metadata = { title: "Compare" };

export default function ComparePage() {
  return (
    <div className="wrap py-8 md:py-12">
      <Suspense fallback={<h1>Compare</h1>}>
        <Compare />
      </Suspense>
    </div>
  );
}
