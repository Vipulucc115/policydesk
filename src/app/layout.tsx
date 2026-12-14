import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Cyber Policy Admin — Corgi work trial", description: "Track 1 · Policy administration" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="text-zinc-900 antialiased">{children}</body>
    </html>
  );
}
