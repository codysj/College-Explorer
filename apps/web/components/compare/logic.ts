import { money } from "@/lib/format";

/** "Ohio State University-Main Campus" reads as "Ohio State University" in a narrow column. */
export const shortName = (name: string) => name.replace(/[-\s]+Main Campus$/i, "");

/**
 * Which columns to call best. Only when the leader beats the next different value by at least `gap`,
 * so a rounding difference is never a win. Unpublished values neither win nor lose.
 */
export function best(values: (number | null | undefined)[], gap: number, lower = false): boolean[] {
  const sorted = values.filter((v): v is number => v != null).sort((a, b) => (lower ? a - b : b - a));
  const top = sorted[0];
  const next = sorted.find((v) => v !== top);
  const material = next !== undefined && Math.abs(top - next) >= gap;
  return values.map((v) => material && v === top);
}

export type Contender = {
  name: string;
  cost: number | null;
  graduation: number | null;
  /** Median pay for all graduates. */
  earnings: number | null;
  major: { label: string; offered: boolean; earnings?: number | null } | null;
};

const roughly = (dollars: number) => {
  const step = dollars >= 2000 ? 1000 : 500;
  return money(Math.round(dollars / step) * step);
};

/** The leader and runner-up on one measure, or null when the difference is too small to say. */
function leader(schools: Contender[], value: (s: Contender) => number | null | undefined, gap: number, lower = false) {
  const known = schools.filter((s) => value(s) != null).sort((a, b) => (value(a)! - value(b)!) * (lower ? 1 : -1));
  if (known.length < 2) return null;
  const difference = Math.abs(value(known[0])! - value(known[1])!);
  return difference >= gap ? { school: known[0], next: known[1], difference } : null;
}

/** At most two sentences of real tradeoff, plus any school that lacks the major. */
export function tradeoffs(schools: Contender[]): string[] {
  const out: string[] = [];
  const major = schools.find((s) => s.major)?.major?.label;
  const majorName = major?.toLowerCase();

  const two = schools.length === 2;
  const cheap = leader(schools, (s) => s.cost, 1000, true);
  const byMajor = major ? leader(schools, (s) => (s.major?.offered ? s.major.earnings : null), 3000) : null;
  const paid = byMajor ?? leader(schools, (s) => s.earnings, 3000);
  const inMajor = byMajor ? `${majorName} ` : "";

  if (cheap) {
    const than = two ? shortName(cheap.next.name) : "the next cheapest";
    const costs = `${shortName(cheap.school.name)} costs about ${roughly(cheap.difference)} less a year than ${than}`;
    // One sentence whenever it can carry both facts, so no name is said twice.
    if (paid?.school === cheap.school) out.push(`${costs}, and its ${inMajor}graduates earn ${two ? "more" : "the most"}.`);
    else if (paid && two) out.push(`${costs}, whose ${inMajor}graduates earn more.`);
    else out.push(`${costs}.`);
  }
  if (paid && paid.school !== cheap?.school && !(cheap && two)) {
    out.push(`${shortName(paid.school.name)} graduates earn more${byMajor ? ` in ${majorName}` : ""}.`);
  }

  if (!cheap || !paid) {
    const finish = leader(schools, (s) => s.graduation, 0.05);
    if (finish) out.push(`More students finish their degree at ${shortName(finish.school.name)}.`);
  }
  for (const s of schools) if (s.major && !s.major.offered) out.push(`${shortName(s.name)} reports no ${majorName} degree.`);
  return out;
}
