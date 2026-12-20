import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "@/components/ui/toast";
import { appUrl } from "@/lib/config";
import "./globals.css";

// next/font downloads these at build time and serves them from this app's own domain.
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  axes: ["opsz", "wdth"],
  variable: "--font-bricolage",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: {
    default: "INSIGHT MEMORY — Anniversary INSIGHT HIMA IF 2026",
    template: "%s · INSIGHT MEMORY",
  },
  description: "Kamera bersama Anniversary INSIGHT HIMA IF 2026. Every moment, every perspective.",
  applicationName: "INSIGHT MEMORY",
  // Link previews (WhatsApp, Instagram, X): the image itself is app/opengraph-image.jpg.
  openGraph: {
    type: "website",
    locale: "id_ID",
    siteName: "INSIGHT MEMORY",
    title: "INSIGHT MEMORY — Anniversary INSIGHT HIMA IF 2026",
    description: "Scan, jepret depan + belakang, dan lihat kenangan bersama di satu album.",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: "#210d35",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${bricolage.variable} ${jakarta.variable} antialiased`}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
