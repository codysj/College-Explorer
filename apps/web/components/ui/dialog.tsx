"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { IconButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * A sheet from the bottom on phones and a centered panel above that. Esc and the backdrop close it.
 * Focus starts on the element marked `data-autofocus`, or else on Close.
 */
export function Dialog({
  open, onClose, title, children, footer, className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Buttons that stay in view while the content scrolls. */
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog?.open) {
      dialog?.showModal();
      // The browser would pick the Close button, and React drops the autofocus attribute it looks for.
      dialog?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      // The backdrop is the dialog element itself. Checking the press too means selecting text and
      // letting go outside does not close it.
      onPointerDown={(event) => { pressedBackdrop.current = event.target === event.currentTarget; }}
      onClick={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget) event.currentTarget.close();
      }}
      className={cn(
        "sheet mx-auto mb-0 mt-auto w-full max-w-none overflow-hidden rounded-t-lg bg-paper text-ink shadow-float",
        "sm:m-auto sm:max-w-lg sm:rounded-lg sm:border sm:border-rule", className,
      )}
    >
      <div className="flex max-h-[88dvh] flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-rule py-2 pl-5 pr-2">
          <h2 id={titleId} className="text-lg">{title}</h2>
          <IconButton label="Close" onClick={() => ref.current?.close()}><X aria-hidden className="size-5" /></IconButton>
        </header>
        <div className="overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-3 border-t border-rule px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}
