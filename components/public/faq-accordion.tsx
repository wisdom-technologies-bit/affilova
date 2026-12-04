"use client"

import { useId, useState } from "react"

import { CaretDown } from "@/components/ds/icons-client"

import type { FaqItem } from "@/lib/public/faq"

// The FAQ, as a real accordion.
//
// A button per question, a panel per answer, and the relationship written out:
// aria-expanded on the button, aria-controls pointing at the panel, the panel
// labelled by its button. One answer is open at a time, which keeps a page of
// eight questions short; opening another closes the first.
//
// It is a client component because the open state is a fact about the page after
// a click, not about the request. The questions and answers arrive as plain
// strings, so nothing crosses the server boundary except data.
//
// The button is 44px tall at least, the whole row is the target, and the caret
// rotates rather than being swapped, so the shape changes with the state and the
// colour is never the only signal. The rotation is removed under
// prefers-reduced-motion by app/globals.css, and the panel is `hidden` rather
// than animated, so opening one cannot shift anything above it.

export function FaqAccordion({
  items,
  idPrefix,
}: {
  items: readonly FaqItem[]
  /** A stable prefix for the ids, so two accordions on one page cannot collide. */
  idPrefix: string
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const baseId = useId()

  return (
    <ul className="divide-y divide-border border-y border-border">
      {items.map((item, index) => {
        const open = openIndex === index
        const buttonId = `${idPrefix}-${baseId}-q${index}`
        const panelId = `${idPrefix}-${baseId}-a${index}`

        return (
          <li key={item.question}>
            <h3>
              <button
                type="button"
                id={buttonId}
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpenIndex(open ? null : index)}
                className="focus-ring flex min-h-11 w-full items-center justify-between gap-4 py-4 text-left text-body font-medium text-foreground transition-colors duration-150 hover:text-brand-700"
              >
                <span>{item.question}</span>
                <CaretDown
                  aria-hidden="true"
                  size="sm"
                  className={`shrink-0 text-text-muted transition-transform duration-150 ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </button>
            </h3>

            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              hidden={!open}
              className="pb-5 pr-8 text-body text-text-muted"
            >
              {item.answer}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
