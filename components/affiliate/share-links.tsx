import {
  FacebookLogo,
  TelegramLogo,
  WhatsappLogo,
  XLogo,
  type IconComponent,
} from "@/components/ds/icons"

import { shareUrls } from "@/lib/affiliate/links"

// The four places an affiliate shares a link, as ordinary links.
//
// Each opens in a new tab with rel="noopener noreferrer". Each is a quiet
// control on the brand's own tint, so the row reads as four ways out rather than
// four buttons competing with the primary action. From 1024px the service's name
// is drawn beside its mark; below that the mark is alone and the accessible name
// carries the word, which is the rule for every icon-only control in the product.
//
// The URLs come from shareUrls(), which encodes the title and the link.

const ITEMS: readonly { key: string; label: string; tint: string; Icon: IconComponent }[] = [
  {
    key: "whatsapp",
    label: "WhatsApp",
    tint: "border-tint-green-fg/25 bg-tint-green-bg text-tint-green-fg hover:bg-tint-green-bg/80",
    Icon: WhatsappLogo,
  },
  {
    key: "x",
    label: "X",
    tint: "border-tint-neutral-fg/25 bg-tint-neutral-bg text-tint-neutral-fg hover:bg-tint-neutral-bg/80",
    Icon: XLogo,
  },
  {
    key: "facebook",
    label: "Facebook",
    tint: "border-tint-blue-fg/25 bg-tint-blue-bg text-tint-blue-fg hover:bg-tint-blue-bg/80",
    Icon: FacebookLogo,
  },
  {
    key: "telegram",
    label: "Telegram",
    tint: "border-tint-violet-fg/25 bg-tint-violet-bg text-tint-violet-fg hover:bg-tint-violet-bg/80",
    Icon: TelegramLogo,
  },
]

export function ShareLinks({ url, title }: { url: string; title: string }) {
  const urls = shareUrls({ url, title })
  const hrefs: Readonly<Record<string, string>> = {
    whatsapp: urls.whatsapp,
    x: urls.x,
    facebook: urls.facebook,
    telegram: urls.telegram,
  }

  return (
    <ul className="flex flex-wrap gap-2">
      {ITEMS.map(({ key, label, tint, Icon }) => (
        <li key={key}>
          <a
            href={hrefs[key]}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Share on ${label}`}
            className={`focus-ring inline-flex h-control-md items-center justify-center gap-1.5 rounded-full border px-3 text-small font-medium transition-colors duration-150 ${tint}`}
          >
            <Icon aria-hidden="true" size="sm" className="shrink-0" />
            <span className="hidden lg:inline">{label}</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
