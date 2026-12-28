"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** Jump links. They stay under the header from 768px up and show which question is on screen. */
export function SectionNav({ sections }: { sections: { id: string; label: string }[] }) {
  const [current, setCurrent] = useState<string | null>(null);
  const strip = useRef<HTMLElement>(null);

  useEffect(() => {
    const visible = new Set<string>();
    // A section is current while it crosses a line a third of the way down the window.
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(({ target, isIntersecting }) => (isIntersecting ? visible.add(target.id) : visible.delete(target.id)));
        setCurrent(sections.find(({ id }) => visible.has(id))?.id ?? null);
      },
      { rootMargin: "-33% 0px -66% 0px" },
    );
    sections.forEach(({ id }) => { const element = document.getElementById(id); if (element) observer.observe(element); });
    return () => observer.disconnect();
  }, [sections]);

  return (
    <nav ref={strip} aria-label="On this page" className="border-t border-rule bg-paper md:sticky md:top-16 md:z-20 print:hidden">
      <div className="wrap overflow-x-auto [scrollbar-width:none]">
        <ul className="-mx-3 flex">
          {sections.map(({ id, label }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={current === id ? "location" : undefined}
                className={cn(
                  "flex min-h-touch items-center whitespace-nowrap border-b-[3px] border-t-[3px] border-transparent px-3 text-sm font-semibold",
                  current === id ? "border-b-pen text-pen" : "text-ink-soft hover:border-b-line hover:text-ink",
                )}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
