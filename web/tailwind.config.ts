import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Outfit"', "sans-serif"],
        sans: ['"Inter"', "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"]
      },
      colors: {
        ayoah: {
          gold: "#D4AF37",
          goldBright: "#F0DC82",
          goldHover: "#E5C558",
          goldDeep: "#9A7B1C",
          slate: "#2C333B",
          header: "#3B444F",
          canvas: "#1D2228",
          surfaceLight: "#F1F1F1"
        }
      }
    }
  },
  plugins: []
} satisfies Config;
