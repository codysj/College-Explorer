import type { Band } from "@/types/api";

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number) => WORDS[n] ?? String(n);
const Word = (n: number) => word(n).replace(/^./, (c) => c.toUpperCase());

/**
 * One sentence a counselor would say about the list, and the band worth adding to it.
 * `bands` is one entry per college still in play.
 */
export function balanceAdvice(bands: Band[]): { text: string; add: "likely" | "target" | "reach" | null } {
  const count = (band: Band) => bands.filter((other) => other === band).length;
  const [reach, target, likely] = [count("reach"), count("target"), count("likely")];
  const known = reach + target + likely;
  if (!known) return { text: "Published data isn’t enough to place these colleges. Add some you can compare them with.", add: "likely" };
  if (!likely) {
    const text = known === 1
      ? `Your one college is a ${reach ? "reach" : "target"}. Add two or three likely colleges you would be happy to attend.`
      : reach === known
        ? `All ${word(known)} of your colleges are reaches. Add two or three likely colleges you would be happy to attend.`
        : `None of your ${word(known)} is likely. Add two or three likely colleges you would be happy to attend.`;
    return { text, add: "likely" };
  }
  if (reach * 2 > known) {
    return { text: `${Word(reach)} of your ${word(known)} are reaches. Add ${likely < 2 ? "one or two more likely" : "a few target or likely"} colleges you would be happy to attend.`, add: likely < 2 ? "likely" : "target" };
  }
  if (likely === 1) return { text: "You have one likely college. Add one more, so you still have a choice in April.", add: "likely" };
  if (known < 5) return { text: "A good start, with likely colleges to fall back on. A few more would give you real choices.", add: target ? (reach ? null : "reach") : "target" };
  if (!reach) return { text: "Nothing here is a reach. If there is a college you would love, it is fine to try for one.", add: "reach" };
  return { text: "This list is balanced. Check that you would be glad to attend your likely colleges.", add: null };
}
