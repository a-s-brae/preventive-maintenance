import type { Metadata, Viewport } from "next";
import "@fontsource-variable/ibm-plex-sans";
import "./globals.css";

export const metadata: Metadata = {
  description: "Preventive maintenance scheduling and work logs",
  appleWebApp: { title: "PM System" },
};

/** The browser's own bar on phones: the page colour (--color-page). */
export const viewport: Viewport = { themeColor: "#f1f5f7" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-page text-ink antialiased">{children}</body>
    </html>
  );
}
