import {
  ArrowCounterClockwise,
  Bank,
  Clock,
  Coins,
  CreditCard,
  EnvelopeSimple,
  Hourglass,
  LinkSimple,
  Lock,
  Package,
  Percent,
  Receipt,
  SealCheck,
  Shield,
  Users,
  type IconComponent,
} from "@/components/ds/icons"

import type { HomeIcon } from "@/lib/public/home"

// The one place a home-page icon key becomes a component.
//
// The copy in lib/public/home.ts names an icon by key ("payout", "refund") so it
// stays data: a test can import the copy without a renderer, and the page can be
// read without knowing Phosphor exists. This module is the resolution, and it is
// imported by server components only, so the icons are drawn on the server and
// no icon code is sent to the browser for this page.
//
// Every icon here is regular weight: none of them carries a status, which is the
// only case the design system allows a filled icon for.

export const HOME_ICONS: Record<HomeIcon, IconComponent> = {
  payments: CreditCard,
  scan: Shield,
  payout: Bank,
  receipt: Receipt,
  commission: Percent,
  people: Users,
  fee: Coins,
  link: LinkSimple,
  hold: Hourglass,
  bank: Bank,
  twoFactor: Lock,
  emailCode: EnvelopeSimple,
  download: Package,
  review: SealCheck,
  refund: ArrowCounterClockwise,
  rateLimit: Clock,
}
