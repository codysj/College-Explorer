import type { Metadata } from "next";

import { SharedView } from "@/components/list/shared-list";

export const metadata: Metadata = { title: "Shared list", robots: { index: false } };

export default function SharedPage() {
  return (
    <div className="wrap py-8 md:py-12">
      <SharedView />
    </div>
  );
}
