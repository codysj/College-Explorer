import type { Metadata } from "next";

import { Usage } from "@/components/usage/usage";

export const metadata: Metadata = { title: "Usage", robots: { index: false } };

export default function UsagePage() {
  return (
    <div className="wrap py-8 md:py-12">
      <Usage />
    </div>
  );
}
