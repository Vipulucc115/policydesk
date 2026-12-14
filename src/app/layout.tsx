import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "PolicyDesk — cyber insurance for startups", description: "Quote, bind and service cyber liability policies" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="text-zinc-900 antialiased">{children}</body>
    </html>
  );
}
