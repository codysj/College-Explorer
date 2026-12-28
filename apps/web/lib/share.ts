import { isDate, MAX_LIST, newItem, PLANS, STATUSES, type ListItem, type Plan, type Status } from "@/lib/workspace";

/*
 * A shared list lives in the URL fragment, which browsers never send to a server
 * (docs/decisions.md D11). Only what is in SharedSchool goes in: no scores, income, notes, or offers.
 *
 * Format: "1." + base64url(deflate(JSON)). JSON is {t?: title, s: [[id, status, plan, deadline]]},
 * where status and plan are positions in STATUSES and PLANS, and plan is -1 when unset.
 */

export type SharedSchool = Pick<ListItem, "school_id" | "status" | "plan" | "deadline">;
export type SharedList = { title: string; schools: SharedSchool[] };

const VERSION = "1.";
const MAX_TITLE = 80;
/** A full list encodes to well under 2 KB. Anything past these did not come from here. */
const MAX_ENCODED = 8_000;
const MAX_DECODED = 32_000;

export async function encodeShare(list: { title?: string; schools: SharedSchool[] }): Promise<string> {
  const title = (list.title ?? "").trim().slice(0, MAX_TITLE);
  const json = JSON.stringify({
    ...(title ? { t: title } : {}),
    s: list.schools
      .slice(0, MAX_LIST)
      .map(({ school_id, status, plan, deadline }) => [
        school_id, STATUSES.indexOf(status), plan ? PLANS.indexOf(plan) : -1, deadline ?? "",
      ]),
  });
  const bytes = await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw"));
  return VERSION + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Accepts a fragment with or without its "#". Null for anything malformed, oversized, or empty. */
export async function decodeShare(fragment: string): Promise<SharedList | null> {
  const text = fragment.replace(/^#/, "");
  // Chat apps tack on a period, a bracket, or "&fbclid=…". Stop at the first character we never write.
  const code = text.slice(VERSION.length).match(/^[\w-]*/)![0];
  if (!text.startsWith(VERSION) || code.length > MAX_ENCODED) return null;
  try {
    const packed = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = await pipe(Uint8Array.from(packed, (c) => c.charCodeAt(0)), new DecompressionStream("deflate-raw"));
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const { t, s } = data as { t?: unknown; s?: unknown };
    if (!Array.isArray(s) || s.length > MAX_LIST) return null;
    const schools = new Map<number, SharedSchool>();
    for (const row of s) {
      const [id, status, plan, deadline] = row as unknown[];
      if (!Number.isInteger(id) || (id as number) <= 0) return null;
      schools.set(id as number, {
        school_id: id as number,
        status: (STATUSES[status as number] as Status | undefined) ?? "considering",
        plan: (PLANS[plan as number] as Plan | undefined) ?? null,
        deadline: isDate(deadline) ? deadline : null,
      });
    }
    if (!schools.size) return null;
    return { title: typeof t === "string" ? t.slice(0, MAX_TITLE) : "", schools: [...schools.values()] };
  } catch {
    return null;
  }
}

/** Turns a shared school into a list item once its name is known. */
export const itemFromShare = (school: SharedSchool, name: string): ListItem => ({
  ...newItem({ school_id: school.school_id, name }), ...school,
});

/** Runs bytes through a (de)compression stream, stopping early if the output grows too large. */
async function pipe(input: Uint8Array<ArrayBuffer>, transform: CompressionStream | DecompressionStream) {
  const reader = new Blob([input]).stream().pipeThrough(transform).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_DECODED) {
      await reader.cancel();
      throw new RangeError("Shared list is too large");
    }
    chunks.push(value);
  }
  const output = new Uint8Array(size);
  chunks.reduce((offset, chunk) => (output.set(chunk, offset), offset + chunk.length), 0);
  return output;
}
