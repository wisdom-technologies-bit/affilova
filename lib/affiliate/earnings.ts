// What one sale pays an affiliate, from the two stored facts the marketplace
// already reads: the product's price in kobo and its commission in basis points.
//
// This is the only arithmetic the marketplace does, and it is one function so
// the card and its test cannot disagree. It never looks at a coupon, a
// compare-at price, a quantity or a currency: the price is what the product
// stores, the commission is the vendor's percentage, and a sale at full price is
// the price times the percentage.
//
// The rounding rule: down, to the whole kobo. A commission is paid in whole
// kobo, and rounding up would let a card promise a figure the product does not
// pay. Rounding down can understate by at most one kobo, which is the only
// direction that cannot mislead.
//
// The words are here too, so the sentence a person reads is the sentence the
// test checks: "You earn ₦1,700 on each sale at full price". Nothing else on the
// screen is derived, and no other figure is invented.

import { formatNaira } from "@/lib/catalog/money"

const BASIS_POINTS = 10_000

/**
 * The commission on one sale at full price, in whole kobo, rounded down.
 *
 * Returns 0 for a price or a commission that cannot pay anything: a zero, a
 * negative, or a value that is not a finite number. A caller that gets 0 shows
 * no sentence rather than "You earn ₦0".
 */
export function earningsPerSaleKobo(priceKobo: number, commissionBps: number): number {
  if (!Number.isFinite(priceKobo) || !Number.isFinite(commissionBps)) {
    return 0
  }

  if (priceKobo <= 0 || commissionBps <= 0) {
    return 0
  }

  // Both operands are integers and a real price is far below
  // Number.MAX_SAFE_INTEGER / 10,000, so the product is exact and the floor is
  // the only rounding that happens.
  return Math.floor((priceKobo * commissionBps) / BASIS_POINTS)
}

/**
 * The sentence the card shows, or null when the product pays nothing on a sale.
 *
 * "at full price" is in the sentence on purpose: a coupon or a sale would change
 * the figure, and the product does not know about either, so the words say which
 * case this is rather than implying a guarantee.
 */
export function earningsPerSaleSentence(
  priceKobo: number,
  commissionBps: number,
): string | null {
  const kobo = earningsPerSaleKobo(priceKobo, commissionBps)

  if (kobo === 0) {
    return null
  }

  return `You earn ${formatNaira(kobo)} on each sale at full price`
}
