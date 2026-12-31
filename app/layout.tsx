import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/manrope";
import "./g1.css";
import "./g2.css";
import "./g3.css";
import "./g4.css";

export const metadata: Metadata = {
  title: "KAGE — Local AI 2D Anime Film Studio",
  description:
    "Turn one story idea into a 2D anime short up to 120 seconds. The local KAGE brain writes the storyboard and renders every shot on this machine, with no API keys and no cloud.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#05050c",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
