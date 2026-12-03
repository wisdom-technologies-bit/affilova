"use client"

import type React from "react"

import { Suspense } from "react"
import GlobalLoadingIndicator from "@/components/global-loading-indicator"

function LoadingIndicatorWrapper() {
  return <GlobalLoadingIndicator />
}

// The only thing the root layout adds to every page on the client: the route
// progress bar. There used to be an effect here that looked for a "built with v0"
// badge in the DOM, removed it and logged a line to the console. There is no such
// badge in this app, so the effect ran two queries on every page load, scheduled a
// second attempt 1.5 seconds later, and printed a message to the browser console in
// production. It is gone; app/client-wrapper.test.ts fails the build if a
// a console call comes back to this file.
export default function ClientWrapper({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <LoadingIndicatorWrapper />
      </Suspense>
    </>
  )
}
