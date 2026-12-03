import Link from "next/link"

import { Logo } from "@/components/brand/logo"
import { PUBLIC_NAV_LINKS } from "./public-header"

import { LEGAL, legalIdentityLine } from "@/lib/site-config"

// The footer every public page shares.
//
// It is a server component, and that is the point: the previous footer was a
// client component that held no state, so every public page hydrated a tree of
// links for no reason. Nothing here needs a browser.
//
// The columns are the same three questions the header answers, plus the legal
// documents, which are the pages a person looks for at the bottom of a site.
// Every target resolves to a page that exists, which tests/public-links.test.ts
// checks against the route list rather than trusting this file.
//
// The identity line is built from lib/site-config.ts, so the registered name and
// number on the footer are the ones the receipts and the emails print.
//
// Column headings are sentence case, like every other heading in the product.

const ACCOUNT_LINKS = [
  { label: "Sign in", href: "/sign-in" },
  { label: "Create an account", href: "/sign-up" },
] as const

const LEGAL_LINKS = [
  { label: "All legal policies", href: "/legal" },
  { label: "Terms of service", href: "/terms-of-service" },
  { label: "Privacy policy", href: "/privacy-policy" },
  { label: "Refund policy", href: "/refund-policy" },
  { label: "Acceptable use policy", href: "/acceptable-use" },
  { label: "Vendor agreement", href: "/vendor-agreement" },
  { label: "Affiliate agreement", href: "/affiliate-agreement" },
  { label: "Cookie policy", href: "/cookie-policy" },
  { label: "Copyright policy", href: "/copyright" },
  { label: "Earnings disclaimer", href: "/earnings-disclaimer" },
] as const

const LINK_CLASS =
  "focus-ring flex min-h-9 items-center rounded-sm text-dense text-text-muted transition-colors duration-150 hover:text-brand-700"

export function PublicFooter() {
  const identityLine = legalIdentityLine()

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto w-full max-w-public px-6 py-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2 lg:col-span-1">
            <Link href="/" aria-label="Affilova home" className="focus-ring inline-flex min-h-11 items-center rounded-sm">
              <Logo variant="horizontal" tone="light" className="h-8 w-auto" />
            </Link>
            <p className="mt-4 max-w-[34ch] text-small text-text-muted">
              A marketplace where vendors sell digital products and affiliates earn the commission on the
              sales they refer.
            </p>
          </div>

          <nav aria-label="Platform" className="min-w-0">
            <h2 className="text-dense font-medium text-foreground">Platform</h2>
            <ul className="mt-3 space-y-0.5">
              {PUBLIC_NAV_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={LINK_CLASS}>
                    {link.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/about" className={LINK_CLASS}>
                  About
                </Link>
              </li>
              <li>
                <Link href="/contact" className={LINK_CLASS}>
                  Contact
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Account" className="min-w-0">
            <h2 className="text-dense font-medium text-foreground">Account</h2>
            <ul className="mt-3 space-y-0.5">
              {ACCOUNT_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={LINK_CLASS}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Legal" className="min-w-0">
            <h2 className="text-dense font-medium text-foreground">Legal</h2>
            <ul className="mt-3 space-y-0.5">
              {LEGAL_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={LINK_CLASS}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-border pt-6 text-small text-text-subtle sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Affilova</p>
          {identityLine === "" ? null : <p>{identityLine}</p>}
          {LEGAL.supportEmail === "" ? null : (
            <p>
              <a href={`mailto:${LEGAL.supportEmail}`} className="focus-ring rounded-sm underline underline-offset-2 hover:text-brand-700">
                {LEGAL.supportEmail}
              </a>
            </p>
          )}
        </div>
      </div>
    </footer>
  )
}
