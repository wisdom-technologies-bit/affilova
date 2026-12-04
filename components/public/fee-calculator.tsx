"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"

import { StackedShareBar } from "@/components/charts/stacked-share-bar"
import { Check, Info, WarningCircle } from "@/components/ds/icons-client"
import { Field } from "@/components/ds/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { formatNaira } from "@/lib/catalog/money"
import {
  MAX_SALES,
  deriveCalculator,
  firstProblem,
  type CalculatorInput,
} from "@/lib/pricing/calculator"
import type { PublicPricingRules } from "@/lib/pricing/rules"
import { buildScenarioQuery, parseScenario } from "@/lib/pricing/scenario"

// The fee calculator.
//
// Three promises, and each one is a decision in this file:
//
//   * the page is complete without JavaScript. The first render is the default
//     scenario, computed on the server from the same rules the page prints, so
//     the bar, the table and the sentence are all there before hydration.
//   * nothing moves when a number changes. The results sit in fixed-height
//     boxes, and the amounts are tabular, so typing a digit cannot push the
//     layout around. Cumulative layout shift stays at zero.
//   * a screen reader hears the result once, not once per keystroke. The visible
//     numbers update immediately; the polite live region is debounced by 400ms.
//
// The arithmetic is not here. lib/pricing/fees.ts mirrors the two database
// functions, lib/pricing/calculator.ts reads the fields, and this file only
// draws what they return. That is what lets the whole thing be tested without a
// browser and keeps the client bundle small.
//
// The rules arrive as props rather than being imported, so this file never pulls
// lib/site-config.ts or zod into the browser, and a test can render the
// calculator under different constants.

export interface FeeCalculatorProps {
  rules: PublicPricingRules
  initial: {
    price: string
    commission: string
    sales: string
    withdrawal: string
    hasAffiliate: boolean
  }
}

const LABEL_CLASS = "text-dense font-medium text-foreground"

export function FeeCalculator({ rules, initial }: FeeCalculatorProps) {
  const [input, setInput] = useState<CalculatorInput>(initial)
  const [touched, setTouched] = useState<Record<"price" | "commission" | "sales" | "withdrawal", boolean>>({
    price: false,
    commission: false,
    sales: false,
    withdrawal: false,
  })
  const [announcement, setAnnouncement] = useState(() => deriveCalculator(initial, rules).summary)
  const [copied, setCopied] = useState("")
  const [fallbackLink, setFallbackLink] = useState("")

  const view = useMemo(() => deriveCalculator(input, rules), [input, rules])
  const problem = firstProblem(view)
  const withdrawalProblem = view.withdrawalError

  // A link someone shared opens the scenario they were looking at. The query is
  // read here, after load, rather than on the server: /pricing stays a static
  // page, and a scenario URL is not a different page.
  const applied = useRef(false)

  useEffect(() => {
    if (applied.current) {
      return
    }

    applied.current = true
    const patch = parseScenario(window.location.search, rules)

    if (Object.keys(patch).length === 0) {
      return
    }

    setInput((current) => ({ ...current, ...patch }))
  }, [rules])

  // The live region. It starts at the default sentence, so mounting the page
  // announces nothing; a change to the fields is what speaks.
  useEffect(() => {
    const timer = window.setTimeout(() => setAnnouncement(view.summary), 400)

    return () => window.clearTimeout(timer)
  }, [view.summary])

  const priceHelp = `From ${formatNaira(rules.priceMinKobo)} to ${formatNaira(rules.priceMaxKobo)}.`
  const commissionHelp = `A whole number from ${rules.commissionMinBps / 100} to ${rules.commissionMaxBps / 100}.`
  const salesHelp = `From 1 to ${MAX_SALES}.`

  const withdrawalMinimum = formatNaira(rules.withdrawal.minimumKobo)
  const withdrawalFloor = formatNaira(rules.withdrawal.feeMinKobo)
  const withdrawalCap = formatNaira(rules.withdrawal.feeCapKobo)
  const withdrawalPercent = rules.withdrawal.feeBps / 100

  const withdrawalResult = view.withdrawal !== null && view.withdrawal.ok ? view.withdrawal : null
  const sales = view.sales ?? 0
  const saleTotal = view.totals === null ? 0 : view.totals.vendorKobo + view.totals.affiliateKobo + view.totals.platformKobo

  const parts =
    view.totals === null
      ? []
      : [
          { label: "Your earnings", amountKobo: view.totals.vendorKobo },
          { label: "Affiliate commission", amountKobo: view.totals.affiliateKobo },
          { label: "Affilova fee", amountKobo: view.totals.platformKobo },
        ]

  const barLabel =
    view.totals === null
      ? ""
      : `For ${sales} ${sales === 1 ? "sale" : "sales"} worth ${formatNaira(saleTotal)}: ${formatNaira(view.totals.vendorKobo)} for you, ${formatNaira(view.totals.affiliateKobo)} for affiliates and ${formatNaira(view.totals.platformKobo)} for Affilova.`

  async function copyScenario() {
    const query = buildScenarioQuery(input, rules)
    const url = `${window.location.origin}${window.location.pathname}${query}`

    try {
      await navigator.clipboard.writeText(url)
      setFallbackLink("")
      setCopied("Scenario link copied.")
    } catch {
      setCopied("")
      setFallbackLink(url)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
      {/* The fields */}
      <div className="rounded-2xl border border-border bg-background p-6 shadow-card lg:col-span-5 lg:p-8">
        <h3 className="text-h3 text-foreground">Try your own numbers</h3>

        <div className="mt-6 space-y-6">
          <Field
            id="calculator-price"
            label="Sale price"
            help={priceHelp}
            error={touched.price ? view.priceError ?? undefined : undefined}
          >
            {(field) => (
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dense text-text-subtle"
                >
                  ₦
                </span>
                <Input
                  {...field}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  className="pl-7 tabular"
                  value={input.price}
                  onChange={(event) => setInput((current) => ({ ...current, price: event.target.value }))}
                  onBlur={() => setTouched((current) => ({ ...current, price: true }))}
                />
              </div>
            )}
          </Field>

          <div className="flex items-start justify-between gap-4 rounded-control bg-surface-subtle p-4">
            <div>
              <label htmlFor="calculator-affiliate" className={LABEL_CLASS}>
                Sold through an affiliate
              </label>
              <p id="calculator-affiliate-help" className="mt-1 text-small text-text-muted">
                Switch this off to see what a sale keeps when no affiliate brought it in.
              </p>
            </div>
            <Switch
              id="calculator-affiliate"
              aria-describedby="calculator-affiliate-help"
              checked={input.hasAffiliate}
              onCheckedChange={(checked) =>
                setInput((current) => ({ ...current, hasAffiliate: checked }))
              }
            />
          </div>

          <Field
            id="calculator-commission"
            label="Affiliate commission"
            help={commissionHelp}
            error={touched.commission ? view.commissionError ?? undefined : undefined}
          >
            {(field) => (
              <div className="flex items-center gap-3">
                {/* The slider is a second control for the same value, so it
                    carries its own name and shares the field's description
                    rather than the field's id. */}
                <input
                  type="range"
                  min={rules.commissionMinBps / 100}
                  max={rules.commissionMaxBps / 100}
                  step={1}
                  value={view.commissionPercent ?? rules.commissionMinBps / 100}
                  onChange={(event) =>
                    setInput((current) => ({ ...current, commission: event.target.value }))
                  }
                  aria-label="Affiliate commission, percent"
                  aria-describedby={field["aria-describedby"]}
                  aria-invalid={view.commissionError === null ? undefined : true}
                  className="h-11 w-full flex-1 accent-brand-600"
                />
                <div className="relative w-24 shrink-0">
                  <Input
                    {...field}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    className="pr-7 text-right tabular"
                    value={input.commission}
                    onChange={(event) =>
                      setInput((current) => ({ ...current, commission: event.target.value }))
                    }
                    onBlur={() => setTouched((current) => ({ ...current, commission: true }))}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-dense text-text-subtle"
                  >
                    %
                  </span>
                </div>
              </div>
            )}
          </Field>

          <Field
            id="calculator-sales"
            label="Number of sales"
            help={salesHelp}
            error={touched.sales ? view.salesError ?? undefined : undefined}
          >
            {(field) => (
              <Input
                {...field}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_SALES}
                step={1}
                className="tabular"
                value={input.sales}
                onChange={(event) => setInput((current) => ({ ...current, sales: event.target.value }))}
                onBlur={() => setTouched((current) => ({ ...current, sales: true }))}
              />
            )}
          </Field>
        </div>
      </div>

      {/* The result */}
      <div className="lg:col-span-7">
        <div className="rounded-2xl border border-border bg-background p-6 shadow-card lg:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-h3 text-foreground">The split</h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-tint-amber-bg px-3 py-1 text-caption font-medium text-tint-amber-fg">
              <Info aria-hidden="true" size="sm" />
              Example
            </span>
          </div>

          {/* Reserved height: the bar and its legend cannot change the height of
              this box, whether there are two rows or three. */}
          <div className="mt-6 min-h-[168px]">
            {problem !== null ? (
              <p className="flex items-start gap-2 rounded-control bg-surface-subtle p-4 text-dense text-text-muted">
                <WarningCircle aria-hidden="true" size="sm" className="mt-0.5 shrink-0 text-warning" />
                {problem}
              </p>
            ) : (
              <StackedShareBar parts={parts} ariaLabel={barLabel} />
            )}
          </div>

          <table className="mt-6 w-full border-collapse text-dense">
            <caption className="sr-only">
              One sale split between the vendor, the affiliate and Affilova, and the total across
              the number of sales entered.
            </caption>
            <thead>
              <tr className="border-b border-border text-left text-caption text-text-muted">
                <th scope="col" className="pb-2 font-medium">
                  Paid to
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  One sale
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  All {sales === 0 ? "sales" : sales}
                </th>
              </tr>
            </thead>
            <tbody>
              {view.split === null || view.totals === null ? (
                <tr>
                  <td colSpan={3} className="pt-3 text-text-muted">
                    Enter a price and a commission to see the split.
                  </td>
                </tr>
              ) : (
                <>
                  <tr className="border-b border-border">
                    <th scope="row" className="py-2 text-left font-normal text-foreground">
                      You
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(view.split.vendorNetKobo)}
                    </td>
                    <td className="py-2 text-right tabular font-medium text-foreground">
                      {formatNaira(view.totals.vendorKobo)}
                    </td>
                  </tr>
                  <tr className="border-b border-border">
                    <th scope="row" className="py-2 text-left font-normal text-foreground">
                      Affiliate
                      {input.hasAffiliate ? null : (
                        <span className="block text-caption text-text-muted">No affiliate on this sale</span>
                      )}
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(view.split.affiliateCommissionKobo)}
                    </td>
                    <td className="py-2 text-right tabular font-medium text-foreground">
                      {formatNaira(view.totals.affiliateKobo)}
                    </td>
                  </tr>
                  <tr className="border-b border-border">
                    <th scope="row" className="py-2 text-left font-normal text-foreground">
                      Affilova
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(view.split.platformFeeKobo)}
                    </td>
                    <td className="py-2 text-right tabular font-medium text-foreground">
                      {formatNaira(view.totals.platformKobo)}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-2 text-left font-medium text-foreground">
                      Sale price
                    </th>
                    <td className="py-2 text-right tabular text-foreground">
                      {formatNaira(view.priceKobo ?? 0)}
                    </td>
                    <td className="py-2 text-right tabular font-medium text-foreground">
                      {formatNaira(saleTotal)}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>

          <div className="mt-6 min-h-[72px] rounded-control bg-surface-subtle p-4">
            <p className="text-dense text-foreground">{view.summary}</p>
            <p className="mt-1 text-caption text-text-muted">
              Example, not a forecast.{" "}
              <Link
                href="/earnings-disclaimer"
                className="focus-ring rounded-sm underline underline-offset-2 hover:text-foreground"
              >
                Read the earnings disclaimer
              </Link>
              .
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={copyScenario}
              className="focus-ring inline-flex h-control-md items-center gap-2 rounded-control border border-border-control bg-background px-4 text-dense font-medium text-foreground transition-colors duration-150 hover:bg-surface-muted"
            >
              Copy this scenario
            </button>
            <p role="status" aria-live="polite" className="text-small text-text-muted">
              {copied}
            </p>
          </div>

          {fallbackLink === "" ? null : (
            <div className="mt-3">
              <label htmlFor="calculator-scenario-link" className="text-caption text-text-muted">
                Copy this link
              </label>
              <Input
                id="calculator-scenario-link"
                readOnly
                value={fallbackLink}
                onFocus={(event) => event.target.select()}
                className="mt-1 text-small"
              />
            </div>
          )}

          <p aria-live="polite" className="sr-only">
            {announcement}
          </p>
        </div>

        {/* The withdrawal, as its own block: a different question, with its own
            minimum and its own fee. */}
        <div className="mt-6 rounded-2xl border border-border bg-background p-6 shadow-card lg:p-8">
          <h3 className="text-h3 text-foreground">What a withdrawal costs</h3>
          <p className="mt-2 max-w-prose text-dense text-text-muted">
            A {withdrawalPercent}% transfer fee, at least {withdrawalFloor} and never more than{" "}
            {withdrawalCap}. Withdrawals start at {withdrawalMinimum}.
          </p>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <Field
              id="calculator-withdrawal"
              label="Withdrawal amount"
              help={`From ${withdrawalMinimum}.`}
              error={touched.withdrawal ? withdrawalProblem ?? undefined : undefined}
            >
              {(field) => (
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dense text-text-subtle"
                  >
                    ₦
                  </span>
                  <Input
                    {...field}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    className="pl-7 tabular"
                    value={input.withdrawal}
                    onChange={(event) =>
                      setInput((current) => ({ ...current, withdrawal: event.target.value }))
                    }
                    onBlur={() => setTouched((current) => ({ ...current, withdrawal: true }))}
                  />
                </div>
              )}
            </Field>

            <div className="rounded-control bg-surface-subtle p-4">
              {withdrawalResult === null ? (
                <p className="text-dense text-text-muted">
                  Enter an amount to see the fee and what arrives in your bank account.
                </p>
              ) : (
                <dl className="space-y-2 text-dense">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted">Fee</dt>
                    <dd className="tabular font-medium text-foreground">
                      {formatNaira(withdrawalResult.feeKobo)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-text-muted">Arrives in your bank account</dt>
                    <dd className="tabular font-medium text-foreground">
                      {formatNaira(withdrawalResult.netKobo)}
                    </dd>
                  </div>
                </dl>
              )}
            </div>
          </div>

          <p className="mt-4 flex items-start gap-2 text-caption text-text-muted">
            <Check aria-hidden="true" size="sm" className="mt-0.5 shrink-0 text-success" />
            The fee is the smaller of {withdrawalCap} and {withdrawalPercent}% of the amount, and never
            less than {withdrawalFloor}.
          </p>
        </div>
      </div>
    </div>
  )
}
