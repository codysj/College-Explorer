import type { Metadata } from "next";

export const metadata: Metadata = { title: "Your answers" };

export default function StartPage() {
  return (
    <div className="wrap py-8 md:py-12">
      <h1>Your answers</h1>
    </div>
  );
}
