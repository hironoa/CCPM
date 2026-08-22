import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    // lib/ にもクラス名の文字列がある（lib/taskStatus.ts のステータス色など）。
    // ここに含めないと静的走査から漏れ、そのクラスのCSSが生成されず色が当たらない。
    // 実際にこの行が無い状態では bg-orange-100 の規則が生成されず、
    // 「保留/待ち」バッジの背景が消えることを確認している。
    "./lib/**/*.{js,ts,jsx,tsx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./standalone/**/*.{js,ts,jsx,tsx,html}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--font-inter, ui-sans-serif)",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Hiragino Sans",
          "Hiragino Kaku Gothic ProN",
          "Yu Gothic UI",
          "Yu Gothic",
          "Meiryo",
          "Noto Sans JP",
          "sans-serif",
          "Apple Color Emoji",
          "Segoe UI Emoji",
        ],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "Liberation Mono",
          "Hiragino Sans",
          "Yu Gothic UI",
          "Meiryo",
          "Noto Sans JP",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};
export default config;
