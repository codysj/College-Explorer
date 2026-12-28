"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";

/**
 * A word that explains itself when tapped, clicked, or opened from the keyboard. Uses the native
 * popover, which handles Esc, focus, and closing when something else is pressed. Everything is a
 * span so it can sit inside a paragraph or heading.
 */
export function Term({ k, children }: { k: GlossaryKey; children?: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const { term, text } = GLOSSARY[k];

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const place = () => {
      const anchor = button.current!.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = element;
      const left = Math.min(Math.max(12, anchor.left - 12), window.innerWidth - width - 12);
      const below = anchor.bottom + 8;
      element.style.left = `${left}px`;
      element.style.top = `${below + height > window.innerHeight - 8 ? Math.max(8, anchor.top - height - 8) : below}px`;
    };
    const onToggle = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (isOpen) place();
    };
    const follow = () => element.matches(":popover-open") && place();
    element.addEventListener("toggle", onToggle);
    window.addEventListener("scroll", follow, { passive: true, capture: true });
    return () => {
      element.removeEventListener("toggle", onToggle);
      window.removeEventListener("scroll", follow, { capture: true });
    };
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-expanded={open}
        // ponytail: Safari 16 has no popovers, and an iPhone 8 or X can go no further. A plain dialog still explains the word.
        onClick={() => { if (!("popover" in HTMLElement.prototype)) alert(`${term}\n\n${text}`); }}
        className="cursor-help rounded-sm text-left underline decoration-ink-soft decoration-dotted decoration-from-font underline-offset-4 [font:inherit] [letter-spacing:inherit] hover:decoration-pen hover:decoration-solid"
      >
        {children ?? term}
      </button>
      <span
        ref={panel}
        id={id}
        popover="auto"
        role="note"
        className="pop fixed inset-auto m-0 w-72 max-w-[calc(100vw-24px)] rounded-lg border border-rule bg-paper p-4 text-left font-sans text-sm font-normal normal-case tracking-normal text-ink shadow-float"
      >
        <strong className="mb-1 block font-semibold">{term}</strong>
        {text}
      </span>
    </>
  );
}
