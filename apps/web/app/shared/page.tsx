import type { Metadata } from "next";

export const metadata: Metadata = { title: "Shared list", robots: { index: false } };

export default function SharedPage() {
  return (
    <div className="wrap py-8 md:py-12">
      <h1>Shared list</h1>
    </div>
  );
}
