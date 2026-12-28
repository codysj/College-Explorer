import { ImageResponse } from "next/og";

import { headlineFacts } from "@/components/school/describe";
import { getSchool } from "@/lib/api";
import { schoolIdFromParam, STATE_NAME } from "@/lib/format";
import { brandFont, OG_SIZE, OgBrand } from "@/lib/og";
import { SITE_NAME } from "@/lib/site";

export const alt = "A college’s average price, admit rate, and graduation rate";
export const size = OG_SIZE;
export const contentType = "image/png";
export const revalidate = 86400;

/** What a link to this college looks like in a message: its name and three facts. */
export default async function SchoolImage({ params }: { params: Promise<{ id: string }> }) {
  const id = schoolIdFromParam((await params).id);
  const school = id === null ? null : await getSchool(id).catch(() => null);
  if (!school) return new Response("Not found", { status: 404 });

  const place = `${school.city}, ${STATE_NAME[school.state]}`;
  const facts = headlineFacts(school);
  const text = [SITE_NAME, school.name, place, ...facts.flatMap(({ value, label }) => [value, label])].join(" ");
  const data = await brandFont(text);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#ffffff", color: "#14161f" }}>
        <OgBrand />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: school.name.length > 40 ? 58 : school.name.length > 24 ? 70 : 82, fontWeight: 700, letterSpacing: -2.5, lineHeight: 1.05 }}>{school.name}</div>
          <div style={{ display: "flex", marginTop: 14, fontSize: 32, color: "#565b6e" }}>{place}</div>
        </div>
        <div style={{ display: "flex", gap: 40, borderTop: "3px solid #14161f", paddingTop: 26 }}>
          {facts.map(({ value, label }, index) => (
            <div key={label} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", flex: 1 }}>
              <div style={{ display: "flex", fontSize: 58, fontWeight: 700, letterSpacing: -2, lineHeight: 1.15, ...(index === 0 ? { background: "#ffe65c", padding: "0 12px", marginLeft: -12, borderRadius: 8 } : {}) }}>{value}</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 25, lineHeight: 1.25, color: "#565b6e" }}>{label}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size, fonts: data ? [{ name: "Bricolage Grotesque", data, weight: 700 }] : undefined, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
