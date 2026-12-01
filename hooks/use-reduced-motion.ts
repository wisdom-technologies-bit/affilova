"use client"

import { useEffect, useState } from "react"

// The one place the product asks the browser whether motion is welcome.
//
// CSS already handles the entrance animations: every one of them is declared
// inside `@media (prefers-reduced-motion: no-preference)` in app/globals.css, so
// under a reduced-motion preference the rules are not in the stylesheet and
// nothing runs. JavaScript cannot do that, so the two places that animate in
// script (the feature card's count-up) ask this hook first.
//
// The read is a function as well as a hook because an effect needs the answer
// synchronously on its first run: a state value that starts false would let one
// frame of animation through before the media query had been read.

/** The media query, as a plain boolean, safe to call during render or in an effect. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false
  }

  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

/** The same answer as state, kept up to date while the page is open. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined
    }

    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = (): void => setReduced(query.matches)

    update()
    query.addEventListener("change", update)

    return () => query.removeEventListener("change", update)
  }, [])

  return reduced
}
