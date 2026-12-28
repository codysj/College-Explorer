import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

const VARIANTS = {
  /** The one thing to do in a view. */
  primary: "bg-pen text-on-pen hover:underline decoration-1 underline-offset-4",
  secondary: "border border-line bg-paper text-ink hover:border-ink",
  quiet: "text-ink hover:bg-wash",
  danger: "border border-line bg-paper text-reach hover:border-reach",
};

const SIZES = {
  md: "min-h-touch px-4 text-base",
  // Drawn at 36px, but the target still reaches 44px.
  sm: "min-h-[36px] px-3 text-sm after:absolute after:inset-x-0 after:-inset-y-1",
};

type Look = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES };

const look = ({ variant = "secondary", size = "md" }: Look, className?: string) =>
  cn(
    "relative inline-flex select-none items-center justify-center gap-2 rounded font-semibold leading-tight",
    "transition-[transform,border-color,background-color] ease-out active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-50",
    VARIANTS[variant], SIZES[size], className,
  );

export function Button({
  variant, size, busy, className, children, disabled, ...props
}: ComponentProps<"button"> & Look & { /** Shows a spinner and blocks a second press. */ busy?: boolean }) {
  return (
    <button type="button" className={look({ variant, size }, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function LinkButton({ variant, size, className, ...props }: ComponentProps<typeof Link> & Look) {
  return <Link className={look({ variant, size }, className)} {...props} />;
}

export function IconButton({ label, className, children, ...props }: ComponentProps<"button"> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded text-ink-soft hover:bg-wash hover:text-ink",
        "transition-transform ease-out active:scale-95 disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
