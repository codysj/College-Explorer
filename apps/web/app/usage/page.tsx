import type { Metadata } from "next";

export const metadata: Metadata = { title: "Usage", robots: { index: false } };

export default function UsagePage() {
  return (
    <div className="wrap py-8 md:py-12">
      <h1>Usage</h1>
    </div>
  );
}
