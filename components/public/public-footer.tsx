import Link from "next/link"

import { Logo } from "@/components/brand/logo"
import { LEGAL } from "@/lib/site-config"

// The footer every public page shares.
//
// It is a server component on purpose: the footer is links and words, and the
// only reason the one it replaces was a client component was habit. As a client
// component it shipped React's event plumbing and a logo import to every page for
// nothing.
//
// The links are the pages that exist. A link is added here when the page it
// points at is built, and tests/public-links.test.ts fails on a target with no
// page behind it, so this list cannot drift into dead ends.
//
// The bottom line carries the registered identity from lib/site-config.ts, which
// is the same line the emails and the legal pages print. It is not typed here.

const PLATFORM_LINKS = [
  { name: "Marketplace", href: "/marketplace" },
  { name: "How it works", href: "/how-it-works" },
  { name: "Pricing", href: "/pricing" },
  { name: "For vendors", href: "/for-vendors" },
  { name: "For affiliates", href: "/for-affiliates" },
  { name: "About", href: "/about" },
  { name: "Contact", href: "/contact" },
] as const

const ACCOUNT_LINKS = [
  { name: "Sign in", href: "/sign-in" },
  { name: "Create an account", href: "/sign-up" },
] as const

const LEGAL_LINKS = [
  { name: "All legal policies", href: "/legal" },
  { name: "Terms of service", href: "/terms-of-service" },
  { name: "Privacy policy", href: "/privacy-policy" },
  { name: "Refund policy", href: "/refund-policy" },
  { name: "Acceptable use", href: "/acceptable-use" },
  { name: "Vendor agreement", href: "/vendor-agreement" },
  { name: "Affiliate agreement", href: "/affiliate-agreement" },
  { name: "Cookie policy", href: "/cookie-policy" },
  { name: "Copyright policy", href: "/copyright" },
  { name: "Earnings disclaimer", href: "/earnings-disclaimer" },
] as const

const LINK_CLASS =
  "focus-ring inline-flex min-h-11 items-center rounded-sm text-dense text-text-muted transition-colors duration-150 hover:text-brand-700"

function Column({ title, links }: { title: string; links: readonly { name: string; href: string }[] }) {
  return (
    <div>
      <h2 className="text-caption font-medium tracking-wide text-text-subtle">{title}</h2>
      <ul className="mt-2 space-y-0.5">
        {links.map((link) => (
          <li key={`${title}-${link.href}-${link.name}`}>
            <Link href={link.href} className={LINK_CLASS}>
              {link.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function PublicFooter() {
  const identity = [LEGAL.entityName, LEGAL.registeredAddress, LEGAL.registrationNumber]
    .filter((part) => part !== "")
    .join(" · ")

  return (
    <footer className="border-t border-border bg-surface-subtle">
      <div className="mx-auto w-full max-w-public px-6 py-12 lg:py-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Link href="/" aria-label="Affilova home" className="focus-ring inline-flex min-h-11 items-center rounded-sm">
              <Logo variant="horizontal" tone="light" className="h-8 w-auto" />
            </Link>
            <p className="mt-3 max-w-xs text-dense text-text-muted">
              A marketplace where vendors sell digital products and affiliates earn the commission the vendor sets.
            </p>
          </div>

          <Column title="Platform" links={PLATFORM_LINKS} />
          <Column title="Account" links={ACCOUNT_LINKS} />
          <Column title="Legal" links={LEGAL_LINKS} />
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-border pt-6 text-small text-text-subtle sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Affilova. All rights reserved.</p>
          {identity === "" ? null : <p>{identity}</p>}
        </div>
      </div>
    </footer>
  )
}
