"use client";

import { useRouter } from "next/navigation";
import { startTransition } from "react";

import { ErrorState } from "@/components/ui/states";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  // reset() alone renders the same failed server response again, so ask for a new one first.
  const retry = () => startTransition(() => { router.refresh(); reset(); });
  return (
    <div className="wrap max-w-2xl py-12 md:py-20">
      <ErrorState as="h1" title="This page didn’t load" onRetry={retry}>
        Something went wrong on our side. Your list and answers are safe on this device.
      </ErrorState>
    </div>
  );
}
