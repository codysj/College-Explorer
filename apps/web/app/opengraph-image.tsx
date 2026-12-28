import { ImageResponse } from "next/og";

import { brandFont, OG_SIZE, OgBrand } from "@/lib/og";
import { SITE_NAME } from "@/lib/site";

export const alt = `${SITE_NAME}: what would college cost you?`;
export const size = OG_SIZE;
export const contentType = "image/png";

const SUBTITLE = "Your price, where you can get in, and what graduates earn.";

export default async function OpenGraphImage() {
  const data = await brandFont(`${SITE_NAME} What would college cost you? ${SUBTITLE}`);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: "#ffffff", color: "#14161f" }}>
        <OgBrand />
        <div style={{ display: "flex", flexWrap: "wrap", fontSize: 104, fontWeight: 700, letterSpacing: -4, lineHeight: 1.15 }}>
          <span>What would college</span>
          <span style={{ background: "#ffe65c", padding: "0 16px", marginLeft: -16, borderRadius: 14 }}>cost you?</span>
        </div>
        <div style={{ display: "flex", fontSize: 34, color: "#565b6e" }}>{SUBTITLE}</div>
      </div>
    ),
    { ...size, fonts: data ? [{ name: "Bricolage Grotesque", data, weight: 700 }] : undefined },
  );
}
