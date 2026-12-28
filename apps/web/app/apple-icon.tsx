import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** iOS needs a bitmap. Full bleed, because the system rounds the corners itself. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#2438d6" }}>
        <svg viewBox="0 0 32 32" width="180" height="180">
          <rect x="9.5" y="13" width="13" height="6" rx="1.4" fill="#ffe65c" />
          <path d="M23.4 8.6C18.9 5.7 10.6 6.3 7.1 11.4c-3.7 5.5-.4 12 6 13.6 6.6 1.7 13.2-1.9 13.5-8.3.3-5.7-5.3-9.3-12.2-8.6" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      </div>
    ),
    size,
  );
}
