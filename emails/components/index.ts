// The building blocks every template is made of.
//
// A template imports from here, never from the individual files, so the set is
// visible in one place: a frame, a band, a kicker, a headline, a note, a card, a
// product row, a code, a chip, a fact table, a button, a divider and a spacer.
//
// The system is deliberately small. A template's own character comes from which
// blocks it uses and in what order, not from a new block per message: thirteen
// messages that each invented their own furniture is how the last set ended up
// looking machine-made.

export { Chip, type ChipProps } from "@/emails/components/chip"
export { CodeBlock, type CodeBlockProps } from "@/emails/components/code-block"
export { Divider, type DividerKind, type DividerProps } from "@/emails/components/divider"
export { Figure, type FigureProps } from "@/emails/components/figure"
export {
  EmailLayout,
  type EmailCategory,
  type EmailLayoutProps,
} from "@/emails/components/email-layout"
export {
  EMAIL_LOGO_ALT,
  EMAIL_LOGO_HEIGHT,
  EMAIL_LOGO_PATH,
  EMAIL_LOGO_WIDTH,
  HeaderBand,
  type HeaderBandProps,
} from "@/emails/components/header-band"
export { Headline, type HeadlineProps } from "@/emails/components/headline"
export { InfoBox, type InfoBoxProps } from "@/emails/components/info-box"
export { KeyFacts, type KeyFact, type KeyFactsProps } from "@/emails/components/key-facts"
export { Kicker, type KickerProps } from "@/emails/components/kicker"
export { Note, type NotePlacement, type NoteProps } from "@/emails/components/note"
export {
  OrderSummary,
  type OrderSummaryProps,
  type OrderSummaryRow,
} from "@/emails/components/order-summary"
export { Paragraph, type ParagraphProps } from "@/emails/components/paragraph"
export {
  PrimaryButton,
  type ButtonTone,
  type PrimaryButtonProps,
} from "@/emails/components/primary-button"
export { ProductRow, type ProductRowProps } from "@/emails/components/product-row"
export { SecondaryText, type SecondaryTextProps } from "@/emails/components/secondary-text"
export { Spacer, type SpacerProps } from "@/emails/components/spacer"
export { TextLink, type TextLinkProps } from "@/emails/components/text-link"
