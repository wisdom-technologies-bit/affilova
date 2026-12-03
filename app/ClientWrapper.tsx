"use client"

import type React from "react"

import { Suspense } from "react"

import GlobalLoadingIndicator from "@/components/global-loading-indicator"

// The one client boundary the root layout needs.
//
// It exists because GlobalLoadingIndicator reads the route with useSearchParams,
// which needs a Suspense boundary above it. The wrapper does nothing else: an
// earlier version also ran an effect that removed a "built with v0" badge and
// logged to the console on every page in production. The badge cannot appear
// (globals.css hides anything matching the v0 attribute selectors) and the log
// was noise, so the effect is gone and the component is only a Suspense frame.

export default function ClientWrapper({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <GlobalLoadingIndicator />
      </Suspense>
    </>
  )
}
