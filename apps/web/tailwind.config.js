/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#211A2B",
        persimmon: "#F07855",
        "persimmon-text": "#B4462A",
        ivory: "#F7F2E9",
        surface: "#FFFDF8",
        line: "#E5DCCD",
        muted: "#5E5566",
        sand: "#EFE7DA",
        "promise-tint": "#FBE7DE",
        "promise-border": "#F3C7B6",
        "broken-tint": "#FBE3DA",
        "good-bg": "#DCEFE4",
        "good-text": "#2F7A55",
      },
      fontFamily: {
        sans: ['"DM Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"DM Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      borderRadius: {
        card: "16px",
        hero: "20px",
        input: "14px",
      },
      boxShadow: {
        card: "0 1px 0 rgba(33,26,43,0.03), 0 8px 24px -16px rgba(33,26,43,0.15)",
      },
    },
  },
  plugins: [],
};
