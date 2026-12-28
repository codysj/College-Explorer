import type { Metadata } from "next";
import { connection } from "next/server";

import { Quiz } from "@/components/start/quiz";
import { getMeta } from "@/lib/api";

export const metadata: Metadata = {
  title: "Your answers",
  description: "Answer a few questions and see every four-year college ranked for you. No account needed.",
  alternates: { canonical: "/start" },
};

export default async function StartPage() {
  await connection();
  const meta = await getMeta(AbortSignal.timeout(4000)).catch(() => null);
  return (
    <div className="wrap py-6 md:py-12">
      <Quiz meta={meta} />
    </div>
  );
}
