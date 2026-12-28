import { isDate, PLAN_LABEL, type ListItem } from "@/lib/workspace";

/** An iCalendar file (RFC 5545) with one all-day event per deadline and a reminder a week before. */
export function deadlinesToIcs(items: ListItem[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const events = items
    .filter((item) => isDate(item.deadline))
    .flatMap((item) => {
      const start = item.deadline as string;
      const next = new Date(Date.parse(`${start}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const title = `${item.name || "College"} application due`;
      return [
        "BEGIN:VEVENT",
        // Stable, so importing the file again updates events in place.
        `UID:${item.school_id}@college-explorer`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${start.replaceAll("-", "")}`,
        `DTEND;VALUE=DATE:${next.replaceAll("-", "")}`,
        `SUMMARY:${escapeText(title)}`,
        ...(item.plan ? [`DESCRIPTION:${escapeText(`${PLAN_LABEL[item.plan]}. Check the date on the college’s own site.`)}`] : []),
        "TRANSP:TRANSPARENT",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeText(`${title} in one week`)}`,
        "TRIGGER:-P7D",
        "END:VALARM",
        "END:VEVENT",
      ];
    });
  return (
    ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//College Explorer//Deadlines//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"]
      .map(fold)
      .join("\r\n") + "\r\n"
  );
}

const escapeText = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** Lines hold at most 75 bytes, and a continuation starts with a space. Never splits a character. */
function fold(line: string) {
  const encoder = new TextEncoder();
  let output = "";
  let used = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (used + size > 75) {
      output += "\r\n ";
      used = 1;
    }
    output += character;
    used += size;
  }
  return output;
}
