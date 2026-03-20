import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Editor",
  description: "Upload media. Get a cinematic edit + caption.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
