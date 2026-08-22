import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CCPM Flow",
  description:
    "クリティカルチェーン・プロジェクトマネジメントで工程を管理するツール。WBS、PERT図、ガントチャート、かんばん、タイムシート、デイリースクラム、EVM、フィーバーチャートを備えています。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" className={inter.variable} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
