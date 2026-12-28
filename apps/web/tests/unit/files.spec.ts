import { expect, test } from "@playwright/test";

import { toCsv } from "@/lib/csv";
import { count, day, daysUntil, money, percent, schoolHref, schoolIdFromParam, UNKNOWN } from "@/lib/format";
import { deadlinesToIcs } from "@/lib/ics";
import { newItem } from "@/lib/workspace";

const item = (name: string, deadline: string | null) => ({
  ...newItem({ school_id: 7, name }), deadline, plan: "EA" as const,
});

test("a deadline becomes an all-day event with a week’s warning", () => {
  const ics = deadlinesToIcs([item("Ohio State", "2026-12-31"), item("No date", null)], new Date("2026-09-01T12:00:00Z"));
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  for (const line of [
    "DTSTAMP:20260901T120000Z", "DTSTART;VALUE=DATE:20261231", "DTEND;VALUE=DATE:20270101", "TRIGGER:-P7D",
    "UID:7@college-explorer", "SUMMARY:Ohio State application due",
  ]) expect(ics.split("\r\n")).toContain(line);
  expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  expect(ics.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
});

test("calendar text is escaped and folded at 75 bytes without splitting a character", () => {
  const name = "Universidad de Año Nuevo; Artes, Letras \\ Ciencias y Música de São Sebastião";
  const lines = deadlinesToIcs([item(`${name}\nBEGIN:VEVENT`, "2026-11-01")]).split("\r\n");
  expect(lines.every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
  const unfolded = lines.join("\r\n").replaceAll("\r\n ", "");
  expect(unfolded).toContain("SUMMARY:Universidad de Año Nuevo\\; Artes\\, Letras \\\\ Ciencias y Música de São Sebastião\\nBEGIN:VEVENT application due");
  expect(lines.filter((line) => line === "BEGIN:VEVENT")).toHaveLength(1);
});

test("csv quotes what it must and disarms formulas", () => {
  const csv = toCsv([
    ["School", "Cost", "Notes"],
    ['The "U", main', -5, '=HYPERLINK("http://x")'],
    ["@sum", null, " +1\nline two"],
  ]);
  expect(csv).toBe(
    '\uFEFFSchool,Cost,Notes\r\n"The ""U"", main",-5,"\'=HYPERLINK(""http://x"")"\r\n\'@sum,,"\' +1\nline two"\r\n',
  );
});

test("missing numbers say so, and zero is not missing", () => {
  expect([money(null), count(undefined), percent(null)]).toEqual([UNKNOWN, UNKNOWN, UNKNOWN]);
  expect([money(0), percent(0), percent(0.004), percent(0.0897)]).toEqual(["$0", "0%", "0.4%", "9%"]);
});

test("dates are calendar days in every time zone", () => {
  expect(day("2027-01-05")).toBe("Jan 5, 2027");
  expect(day("nonsense")).toBeNull();
  expect(daysUntil("2026-11-01", new Date(2026, 9, 25, 23, 59))).toBe(7);
});

test("school links read the leading id", () => {
  expect(schoolHref({ school_id: 110662, slug: "ucla" })).toBe("/schools/110662-ucla");
  expect([schoolIdFromParam("110662-ucla"), schoolIdFromParam("110662"), schoolIdFromParam("ucla-1")]).toEqual([110662, 110662, null]);
});
