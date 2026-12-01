import { Donut } from "@/components/charts/donut"
import { formatNaira } from "@/lib/catalog/money"
import type { Balance } from "@/lib/affiliate/read-types"
import { cn } from "@/lib/utils"

// The balance card: available against pending, as a ring and as two amounts.
//
// The ring shows, at a glance, how much of the money is already yours and how
// much is still inside the hold. It is never the only place the fact lives: the
// legend beside it writes both names and both exact amounts, and the ring's
// middle shows a compact total (₦21.4k) rather than a full figure, which used to
// be wider than the hole. Pointing at or focusing a legend row puts that part's
// amount in the middle.
//
// When both parts are zero there is nothing to divide, so the card draws the
// quiet track and says "No balance yet" instead of an empty chart. That is the
// honest state of a new account, not an error.

export function BalanceCard({ balance, className }: { balance: Balance; className?: string }) {
  const available = Math.abs(balance.availableKobo)
  const pending = Math.abs(balance.pendingKobo)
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
              label: "Available",
              amountKobo: available,
              arcClass: "stroke-brand-600",
              swatchClass: "bg-brand-600",
            },
            {
              label: "Pending",
              amountKobo: pending,
              arcClass: "stroke-tint-amber-fg",
              swatchClass: "bg-tint-amber-fg",
            },
          ]}
          centreLabel="Total"
          ariaLabel={
            empty
              ? "Balance: no available or pending commission yet."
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
