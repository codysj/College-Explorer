import type { Config } from "tailwindcss";

// Colors, type sizes, and radii replace Tailwind's defaults on purpose: a class outside the
// design system (docs/design.md) should produce nothing rather than something off-brand.
// Colors are plain variables, so opacity modifiers such as `bg-pen/10` do not work: use the tints.
const tokens = [
  "paper", "wash", "ink", "ink-soft", "rule", "line", "pen", "pen-tint", "on-pen", "marker", "on-marker",
  "likely", "likely-tint", "target", "target-tint", "reach", "reach-tint",
];

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  darkMode: ["selector", '[data-theme="dark"]'],
  // Hover styles only where there is a pointer that hovers; taps would leave them stuck on.
  future: { hoverOnlyWhenSupported: true },
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      ...Object.fromEntries(tokens.map((name) => [name, `var(--${name})`])),
    },
    fontFamily: {
      display: ["var(--font-display)", "system-ui", "sans-serif"],
      sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
    },
    fontSize: {
      xs: ["0.8125rem", "1.125rem"],
      sm: ["0.875rem", "1.25rem"],
      base: ["1rem", "1.5rem"],
      lg: ["1.125rem", "1.65rem"],
      xl: ["1.375rem", "1.75rem"],
      "2xl": ["1.75rem", "2.05rem"],
      "3xl": ["2.125rem", "2.35rem"],
      "4xl": ["2.75rem", "2.9rem"],
      "5xl": ["3.5rem", "3.6rem"],
    },
    borderRadius: { none: "0", sm: "3px", DEFAULT: "6px", lg: "10px", full: "9999px" },
    boxShadow: { none: "none", float: "0 1px 2px rgb(20 22 31 / 0.08), 0 12px 32px rgb(20 22 31 / 0.16)" },
    extend: {
      minHeight: { touch: "44px" },
      minWidth: { touch: "44px" },
      transitionTimingFunction: { out: "cubic-bezier(0.23, 1, 0.32, 1)" },
      transitionDuration: { DEFAULT: "160ms" },
    },
  },
  plugins: [],
};

export default config;
