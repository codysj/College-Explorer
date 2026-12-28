import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge({
  extend: { classGroups: { "min-h": ["min-h-touch"], "min-w": ["min-w-touch"], shadow: ["shadow-float"] } },
});

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}

/** Save text as a file from the browser. */
export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
