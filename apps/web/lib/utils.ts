import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge({
  extend: { classGroups: { "min-h": ["min-h-touch"], "min-w": ["min-w-touch"], shadow: ["shadow-float"] } },
});

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}

/** True for a phrase that gives a score or an income, such as "nursing 1200 sat". It must not reach an address or a log. */
export const isPersonal = (phrase: string) =>
  /\d/.test(phrase) && /\b(sat|act|gpa|scor(e|es|ed)|incomes?|earn(s|ed|ing)?|mak(e|es|ing)|made|salary)\b/i.test(phrase);

/** Explore for a phrase. A personal one goes after the #, which browsers never send, and Explore takes it out from there. */
export const exploreHref = (phrase: string) => `/explore${isPersonal(phrase) ? "#" : "?"}q=${encodeURIComponent(phrase)}`;

/** Save text as a file from the browser. */
export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
