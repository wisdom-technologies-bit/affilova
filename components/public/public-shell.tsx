import type { ReactNode } from "react"

import { PublicFooter } from "./public-footer"
import { PublicHeader } from "./public-header"

// The frame the three new public pages sit in.
//
// Header, one main landmark, the shared public footer. The header and the footer
// are server components, so a public page hydrates only the menu button and the
// one or two islands its own body needs. The skip link is the first thing in the
// tab order and is visible only when it has focus, so a keyboard user can jump
// the five header links on every page without seeing it otherwise.
//
// main carries tabIndex={-1} because a skip link has to move focus, not just the
// scroll position: without it the browser scrolls and leaves focus where it was,
// and the next Tab goes back into the header.

export function PublicShell({ currentPath, children }: { currentPath: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <a
        href="#main"
        className="focus-ring sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-background focus:px-4 focus:py-3 focus:text-dense focus:font-medium focus:text-foreground"
      >
        Skip to main content
      </a>

      <PublicHeader currentPath={currentPath} />

      <main id="main" tabIndex={-1} className="focus:outline-none">
        {children}
      </main>

      <PublicFooter />
    </div>
  )
}
