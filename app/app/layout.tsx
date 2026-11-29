import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display face for the landing page: a geometric grotesk close in feel to
// Monad's custom type. The dashboard keeps Geist.
const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const DESCRIPTION =
  "Paper trade with your agent. Point any MCP-capable agent at real True Markets prices with $100,000 of fake USD, watch the equity curve, then go live under hard guardrails.";

export const metadata: Metadata = {
  metadataBase: new URL("https://kivyr.vercel.app"),
  title: {
    default: "Kivyr — Paper trade with your agent",
    template: "%s · Kivyr",
  },
  description: DESCRIPTION,
  applicationName: "Kivyr",
  openGraph: {
    title: "Kivyr — Paper trade with your agent",
    description: DESCRIPTION,
    url: "/",
    siteName: "Kivyr",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Kivyr — Paper trade with your agent",
    description: DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
