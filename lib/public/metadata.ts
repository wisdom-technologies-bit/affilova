// Metadata for a public marketing page, in one place.
//
// Three pages need the same six fields and would otherwise drift: a canonical on
// one, an Open Graph title on another, a different card type on a third. The
// canonical is absolute and points at the public host, which is the same host the
// sitemap uses, so a crawler sees one address per page.
//
// It is a function rather than a constant because appUrl reads the environment,
// and a module-scope call would run on import, including in a test that only
// wants to render the page. Next resolves this at build time for a static route.
//
// The image is the app's own opengraph-image.png: no per-page image is invented
// here, and a screenshot of a dashboard would be the wrong picture for a page a
// person has not signed up to see.

import type { Metadata } from "next"

import { appUrl } from "@/lib/identity/app-urls"

export function publicPageMetadata(input: {
  path: string
  title: string
  description: string
  ogDescription: string
}): Metadata {
  const url = appUrl("public", input.path)

  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: url },
    openGraph: {
      title: input.title,
      description: input.ogDescription,
      type: "website",
      url,
      siteName: "Affilova",
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.ogDescription,
    },
    robots: { index: true, follow: true },
  }
}
