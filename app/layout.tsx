import type React from "react"
import type { Metadata } from "next"
import { Inter } from "next/font/google"
import "./globals.css"

import { appUrl } from "@/lib/identity/app-urls"
import { TOKENS } from "@/lib/design/tokens"

import ClientWrapper from "./ClientWrapper"

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
})

// The default metadata for anything that does not set its own.
//
// `metadataBase` comes from the site URL helper, so a relative Open Graph image
// resolves against the host the deployment is configured for instead of a domain
// typed into this file. What used to be here was a preview address on a hosting
// provider, which pointed search engines at the wrong host.
//
// There is no `alternates` block here on purpose: a root layout's value is
// inherited by every page that does not declare its own, which would tell search
// engines that /sign-in, /pricing and the dashboards are all the home page. Each
// public page declares its own from the same helper (lib/public/metadata.ts), and
// the pages outside that set are not indexed.
const SITE_NAME = "Affilova"
const TITLE = "Affilova: a marketplace for digital products"
const DESCRIPTION =
  "Vendors list a digital product and set the commission. Affiliates share a tracked link and earn it when the sale is paid."

export const metadata: Metadata = {
  metadataBase: new URL(appUrl("public", "/")),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    url: appUrl("public", "/"),
    siteName: SITE_NAME,
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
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
