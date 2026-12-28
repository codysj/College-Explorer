import { SITE_NAME } from "@/lib/site";

export const OG_SIZE = { width: 1200, height: 630 };

/** The brand font, limited to the letters used. Without a network the default font still works. */
export async function brandFont(text: string) {
  try {
    const url = `https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@96,700&text=${encodeURIComponent(text)}`;
    const css = await (await fetch(url)).text();
    const file = /src: url\((.+?)\) format\('(?:opentype|truetype)'\)/.exec(css)?.[1];
    return file ? await (await fetch(file)).arrayBuffer() : null;
  } catch {
    return null;
  }
}

export const OgBrand = () => (
  <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 38, fontWeight: 700 }}>
    <svg viewBox="0 0 32 32" width="64" height="64">
      <rect width="32" height="32" rx="7" fill="#2438d6" />
      <rect x="9.5" y="13" width="13" height="6" rx="1.4" fill="#ffe65c" />
      <path d="M23.4 8.6C18.9 5.7 10.6 6.3 7.1 11.4c-3.7 5.5-.4 12 6 13.6 6.6 1.7 13.2-1.9 13.5-8.3.3-5.7-5.3-9.3-12.2-8.6" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
    {SITE_NAME}
  </div>
);
