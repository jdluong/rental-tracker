import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { MapsProvider } from "@/components/map";
import { KeepPageInPlace } from "@/components/KeepPageInPlace";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rental Tracker",
  description: "Collect rental listings, track what matters to you, and compare them side by side.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex h-dvh flex-col font-sans">
        <KeepPageInPlace />
        <header className="flex h-12 shrink-0 items-center border-b border-slate-200 px-4">
          <Link href="/" className="font-semibold text-slate-900">
            Rental Tracker
          </Link>
        </header>
        <MapsProvider>
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain">{children}</main>
        </MapsProvider>
      </body>
    </html>
  );
}
