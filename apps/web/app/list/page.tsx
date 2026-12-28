import type { Metadata } from "next";

import { ListView } from "@/components/list/list-page";

export const metadata: Metadata = { title: "My list" };

export default function ListPage() {
  return (
    <div className="wrap py-8 md:py-12">
      <ListView />
    </div>
  );
}
