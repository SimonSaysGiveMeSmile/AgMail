import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "@/components/liquid-glass/liquid-glass.css";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { downloadUrl, extensionVersion } from "@/components/links";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_URL = "https://www.agmail.app";
const TITLE = "AgMail - Your Inbox, Distilled | AI-Powered Email Management";
const DESCRIPTION =
  "AgMail turns your Gmail or Outlook inbox into a daily brief, a to-do list and reply drafts. Read selected messages in desktop Chrome without a personal API key.";

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "AgMail",
      url: `${SITE_URL}/`,
      description: DESCRIPTION,
      publisher: { "@type": "Organization", name: "Hireal Inc." },
    },
    {
      "@type": "SoftwareApplication",
      name: "AgMail",
      url: `${SITE_URL}/`,
      description: DESCRIPTION,
      image: `${SITE_URL}/og.png`,
      applicationCategory: "BusinessApplication",
      downloadUrl: `${SITE_URL}${downloadUrl}`,
      softwareVersion: extensionVersion,
      installUrl: `${SITE_URL}/#docs`,
      operatingSystem: "Google Chrome",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      author: { "@type": "Organization", name: "Hireal Inc." },
    },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  title: TITLE,
  description: DESCRIPTION,
  keywords: ["email management", "AI assistant", "Chrome extension", "productivity", "automation", "Gmail", "Outlook"],
  authors: [{ name: "Hireal Inc." }],
  icons: {
    icon: [
      { url: "/icons/icon16.png", sizes: "16x16", type: "image/png" },
      { url: "/icons/icon32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: [
      { url: "/icons/icon48.png", sizes: "48x48", type: "image/png" },
    ],
  },
  openGraph: {
    title: "AgMail - AI-Powered Email Management",
    description: DESCRIPTION,
    url: `${SITE_URL}/`,
    siteName: "AgMail",
    type: "website",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "AgMail — Supercharge Your Inbox" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "AgMail - AI-Powered Email Management",
    description: DESCRIPTION,
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
