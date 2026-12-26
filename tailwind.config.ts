import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        primary:          "#006CB7",
        "primary-dark":   "#0F2D6B",
        "primary-light":  "#F8F9FA",
        accent:           "#F7A800",
        "accent-hover":   "#E09500",
        secondary:        "#E3000B",
        dark:             "#1A1A1A",
        "light-grey":     "#F8F9FA",
        surface:          "#F8F9FA",
        border:           "#E5E5E5",
        "border-strong":  "#CCCCCC",
        "accent-blue":    "#006CB7",
        "deal-green":     "#16A34A",
        "warning-orange": "#FF6B00",
        "text-secondary": "#666666",
        // ── Brand design system ─────────────────────────────────────────────
        "boi-yellow":     "#FFC72C",
        "boi-red":        "#E30613",
        "boi-red-dark":   "#8B0309",
        "boi-sky":        "#7EC4E8",
        "boi-sky-light":  "#A8D8ED",
        "boi-navy":       "#1a2332",
        "boi-saffron":    "#FF9933",
        "boi-green":      "#138808",
      },
      fontFamily: {
        heading: ["var(--font-fredoka)", "var(--font-poppins)", "sans-serif"],
        body:    ["var(--font-inter)",   "var(--font-poppins)", "sans-serif"],
        price:   ["var(--font-inter)",   "var(--font-poppins)", "sans-serif"],
        fredoka: ["var(--font-fredoka)", "sans-serif"],
        inter:   ["var(--font-inter)",   "sans-serif"],
        poppins: ["var(--font-poppins)", "sans-serif"],
      },
      // The one letter-size scale, in rem so the browser's letter size still applies. Each heading size is a fixed phone size
      // below 640 px and grows in a straight line to its desktop size at 1024 px, so nothing jumps at 640 px.
      // Phone -> desktop: 2xl 22 -> 24, 3xl 24 -> 28, 4xl 26 -> 32, 5xl and 6xl 28 -> 36, 7xl (home heading only) 32 -> 44.
      // The middle term is (desktop - phone) / 384 per pixel of viewport above 640 px (40rem).
      // Text sizes are fixed: xs and sm 14, base 16, lg 18, xl 20.
      fontSize: {
        xs:   ["0.875rem", { lineHeight: "1.5" }],
        sm:   ["0.875rem", { lineHeight: "1.5" }],
        base: ["1rem",     { lineHeight: "1.5" }],
        lg:   ["1.125rem", { lineHeight: "1.5" }],
        xl:   ["1.25rem",  { lineHeight: "1.5" }],
        "2xl": ["clamp(1.375rem, calc(1.375rem + (100vw - 40rem) * 0.0052083), 1.5rem)", { lineHeight: "1.2" }],
        "3xl": ["clamp(1.5rem, calc(1.5rem + (100vw - 40rem) * 0.0104167), 1.75rem)", { lineHeight: "1.2" }],
        "4xl": ["clamp(1.625rem, calc(1.625rem + (100vw - 40rem) * 0.015625), 2rem)", { lineHeight: "1.2" }],
        "5xl": ["clamp(1.75rem, calc(1.75rem + (100vw - 40rem) * 0.0208333), 2.25rem)", { lineHeight: "1.2" }],
        "6xl": ["clamp(1.75rem, calc(1.75rem + (100vw - 40rem) * 0.0208333), 2.25rem)", { lineHeight: "1.2" }],
        "7xl": ["clamp(2rem, calc(2rem + (100vw - 40rem) * 0.03125), 2.75rem)", { lineHeight: "1.2" }],
      },
      screens: {
        xs: "375px",
      },
      maxWidth: {
        site: "1280px",
      },
    },
  },
  plugins: [require('@tailwindcss/typography')],
};
export default config;
