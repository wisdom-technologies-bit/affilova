import type React from "react"
import type { Metadata } from "next"
import { Inter } from "next/font/google"
import "./globals.css"

import { TOKENS } from "@/lib/design/tokens"
import { appUrl } from "@/lib/identity/app-urls"

import ClientWrapper from "./ClientWrapper"

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
})

// The defaults every route inherits, and the only place the site's own address is
// resolved: `metadataBase` makes every relative URL in a page's metadata absolute,
// and the canonical here is the public host from lib/identity/app-urls.ts, the
// same one the sitemap and the emails use. The address used to be written out by
// hand as affilova.vercel.app in the Open Graph block, which is a second copy of a
// fact that already lives in configuration and was wrong on every other host.
//
// The title and the description are plain statements of what the product is. The
// words "premier" and "competitive" were removed: neither is a fact, and the
// public pages are held to what the code proves.
const SITE = appUrl("public", "/")

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Affilova",
  description:
    "A marketplace for digital products: vendors set the commission, affiliates share a tracked link, and one sale is split three ways.",
  alternates: { canonical: SITE },
  openGraph: {
    title: "Affilova",
    description:
      "A marketplace for digital products. Vendors set the commission, affiliates share a tracked link, and one sale is split three ways.",
    type: "website",
    url: SITE,
    siteName: "Affilova",
  },
  twitter: {
    card: "summary_large_image",
    title: "Affilova",
    description:
      "A marketplace for digital products. Vendors set the commission, affiliates share a tracked link, and one sale is split three ways.",
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        <meta name="theme-color" content={TOKENS.brand500.hex} />
      </head>
      <body className={`${inter.variable} font-sans`}>
        <ClientWrapper>{children}</ClientWrapper>
      </body>
    </html>
  )
}
