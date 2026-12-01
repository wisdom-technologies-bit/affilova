import { Donut } from "@/components/charts/donut"
import { formatNaira } from "@/lib/catalog/money"
import { VENDOR_METRICS } from "@/lib/merchant/definitions"
import { cn } from "@/lib/utils"

// The merchant's balance: what is already theirs against what is still inside the
// hold, as a ring and as two amounts.
//
// It is the same ring the affiliate dashboard uses, from the same component, so
// the two screens cannot drift. The legend writes both names and both exact
// amounts, and the middle shows a compact total that fits the hole; pointing at
// or focusing a legend row puts that part's amount in the middle.
//
// The words are the merchant's own metric names ("Available balance", "Pending
// balance") rather than the shorter affiliate ones, because a vendor reading this
// page has just met those two words in the definitions list.
//
// When both parts are zero there is nothing to divide, so the card draws the
// quiet track and says "No balance yet" rather than an empty chart. That is the
// honest state of a new account, not an error.

export function VendorBalanceCard({
  availableKobo,
  pendingKobo,
  className,
}: {
  availableKobo: number
  pendingKobo: number
  className?: string
}) {
  const available = Math.abs(availableKobo)
  const pending = Math.abs(pendingKobo)
  const total = available + pending
  const empty = total === 0

  return (
    <div
      className={cn(
        "flex flex-col rounded-2xl border border-border bg-background p-4 shadow-card",
        className,
      )}
    >
      <p className="text-small font-medium text-text-muted">Balance</p>

      <div className="mt-auto pt-3">
        <Donut
          parts={[
            {
              label: VENDOR_METRICS.available.label,
              amountKobo: available,
              arcClass: "stroke-brand-600",
              swatchClass: "bg-brand-600",
            },
            {
              label: VENDOR_METRICS.pending.label,
              amountKobo: pending,
              arcClass: "stroke-tint-amber-fg",
              swatchClass: "bg-tint-amber-fg",
            },
          ]}
          centreLabel="Total"
          ariaLabel={
            empty
              ? "Balance: nothing available and nothing pending yet."
              : `Balance: ${formatNaira(available)} available and ${formatNaira(
                  pending,
                )} pending. The ring shows the split.`
          }
        />
      </div>

      {empty ? <p className="mt-3 text-caption text-text-subtle">No balance yet</p> : null}
    </div>
  )
}
