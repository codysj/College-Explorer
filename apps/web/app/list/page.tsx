import type { Metadata } from "next";

export const metadata: Metadata = { title: "My list" };

export default function ListPage() {
  return (
    <div className="wrap py-8 md:py-12">
      <h1>My list</h1>
    </div>
  );
}
