"use client";

import { useStorageFailed } from "@/lib/workspace";

export function StorageWarning({ className }: { className?: string }) {
  if (!useStorageFailed()) return null;
  return (
    <div role="alert" className={className}>
      <p className="rounded bg-reach-tint px-4 py-3 font-semibold print:hidden">
        This browser isn’t saving your list. Export it before you close.
      </p>
    </div>
  );
}
