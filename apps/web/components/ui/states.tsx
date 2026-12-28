import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Give it the size of what is loading. Wrap a group in <Loading> so it is announced once. */
export const Skeleton = ({ className }: { className?: string }) => (
  <span aria-hidden className={cn("block animate-pulse rounded bg-rule", className)} />
);

export const Loading = ({ label = "Loading…", children, className }: { label?: string; children: ReactNode; className?: string }) => (
  <div role="status" className={className}>
    <span className="sr-only">{label}</span>
    {children}
  </div>
);

type StateProps = { title: string; children?: ReactNode; className?: string; /** Use h1 when it is the whole page. */ as?: "h1" | "h2" | "h3" };

/** Nothing here yet. Say why, and give the next step as `action`. */
export function EmptyState({ title, children, action, className, as: Heading = "h2" }: StateProps & { action?: ReactNode }) {
  return (
    <div className={cn("border-y border-rule py-10", className)}>
      <Heading className="text-xl md:text-xl">{title}</Heading>
      {children && <div className="mt-2 max-w-prose text-ink-soft">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}

/** Something failed. Say what the reader can do about it. */
export function ErrorState({
  title = "That didn’t load", children = "Check your connection and try again.", onRetry, className, as: Heading = "h2",
}: Omit<StateProps, "title"> & { title?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className={cn("border-y border-reach py-8", className)}>
      <Heading className="text-xl md:text-xl">{title}</Heading>
      <div className="mt-1 max-w-prose text-ink-soft">{children}</div>
      {onRetry && <Button className="mt-4" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
