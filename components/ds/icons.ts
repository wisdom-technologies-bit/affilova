// The icon set, and the three rules that keep it quiet.
//
// Phosphor, imported by name. Phosphor ships two entries: `@phosphor-icons/react`
// is the client entry (its icons read an IconContext, which is a client-only API)
// and `@phosphor-icons/react/dist/ssr` is the same artwork as plain SVG with no
// context. This module imports from the SSR entry, so a server component can
// render an icon without a client boundary and a client component gets byte for
// byte the same markup. Nothing here uses IconContext: every prop is passed
// explicitly, which is what makes one module work on both sides.
//
// Every icon is imported from its own Phosphor module (`dist/ssr/House`), never
// from the package barrel, which re-exports about 1500 icons. There is no
// `import * as` and no lookup by string: components/ds/icons.test.ts fails the
// build on a wildcard import of Phosphor, on a barrel import of the icon package,
// and on a remaining lucide-react import anywhere in the source.
//
// This module is the whole set, so importing anything from it ships the whole
// set: the measured cost is in docs/icons.md. A client component on a public
// page must not import from here; it builds the one or two icons it needs with
// `createIcon` from ./icon-base.ts, which is what components/ds/icons-client.ts
// does. Dashboards, which are behind a sign-in and use most of the set anyway,
// keep importing from here.
//
// The rules:
//
//  1. Three sizes, and only three: 16, 20 and 24. A size is a token (`sm`, `md`,
//     `lg`), never a class, so the same icon cannot be 14px on one screen and
//     18px on the next.
//  2. Weight follows size and meaning. Regular by default, bold at 16px so a
//     small icon still reads, and fill only for a status icon (success, warning,
//     danger, info), where the heavier shape is the second signal after the word
//     and before the colour.
//  3. An icon is never the only carrier of meaning. Decorative icons are
//     `aria-hidden` by default. A status icon always sits beside its word. An
//     icon-only button carries an `aria-label` on the button, not on the svg.
//
// The file is a `.ts`, not a `.tsx`: it is a module of re-exports and one small
// factory, so it holds no JSX and needs no JSX pragma. That is also what lets a
// server component import it without dragging a client component graph along.
//
// Usage:
//
//   <Check />                          // 16px, bold, decorative
//   <Storefront size="lg" />           // 24px, regular
//   <WarningCircle tone="danger" />    // 16px, fill: it carries a status
//   <Copy label="Copy" />              // exposed as an image with that name

import { ArchiveIcon } from "@phosphor-icons/react/dist/ssr/Archive"
import { ArrowClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowClockwise"
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise"
import { ArrowDownIcon } from "@phosphor-icons/react/dist/ssr/ArrowDown"
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/ssr/ArrowLeft"
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight"
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/ssr/ArrowSquareOut"
import { ArrowUpIcon } from "@phosphor-icons/react/dist/ssr/ArrowUp"
import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowsLeftRight"
import { BankIcon } from "@phosphor-icons/react/dist/ssr/Bank"
import { BellIcon } from "@phosphor-icons/react/dist/ssr/Bell"
import { BookOpenIcon } from "@phosphor-icons/react/dist/ssr/BookOpen"
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown"
import { CaretLeftIcon } from "@phosphor-icons/react/dist/ssr/CaretLeft"
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight"
import { CaretUpDownIcon } from "@phosphor-icons/react/dist/ssr/CaretUpDown"
import { CaretUpIcon } from "@phosphor-icons/react/dist/ssr/CaretUp"
import { ChartLineIcon } from "@phosphor-icons/react/dist/ssr/ChartLine"
import { CurrencyNgnIcon } from "@phosphor-icons/react/dist/ssr/CurrencyNgn"
import { ChatCircleIcon } from "@phosphor-icons/react/dist/ssr/ChatCircle"
import { CheckCircleIcon } from "@phosphor-icons/react/dist/ssr/CheckCircle"
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check"
import { CircleDashedIcon } from "@phosphor-icons/react/dist/ssr/CircleDashed"
import { CircleIcon } from "@phosphor-icons/react/dist/ssr/Circle"
import { CircleNotchIcon } from "@phosphor-icons/react/dist/ssr/CircleNotch"
import { ClockIcon } from "@phosphor-icons/react/dist/ssr/Clock"
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr/DownloadSimple"
import { FileImageIcon } from "@phosphor-icons/react/dist/ssr/FileImage"
import { FlagIcon } from "@phosphor-icons/react/dist/ssr/Flag"
import { FilePdfIcon } from "@phosphor-icons/react/dist/ssr/FilePdf"
import { FileTextIcon } from "@phosphor-icons/react/dist/ssr/FileText"
import { CoinsIcon } from "@phosphor-icons/react/dist/ssr/Coins"
import { CopyIcon } from "@phosphor-icons/react/dist/ssr/Copy"
import { CreditCardIcon } from "@phosphor-icons/react/dist/ssr/CreditCard"
import { CursorClickIcon } from "@phosphor-icons/react/dist/ssr/CursorClick"
import { DotIcon } from "@phosphor-icons/react/dist/ssr/Dot"
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/ssr/DotsSixVertical"
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree"
import { EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/ssr/EnvelopeSimple"
import { EyeIcon } from "@phosphor-icons/react/dist/ssr/Eye"
import { EyeSlashIcon } from "@phosphor-icons/react/dist/ssr/EyeSlash"
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/ssr/FacebookLogo"
import { GearSixIcon } from "@phosphor-icons/react/dist/ssr/GearSix"
import { GlobeIcon } from "@phosphor-icons/react/dist/ssr/Globe"
import { HeartIcon } from "@phosphor-icons/react/dist/ssr/Heart"
import { HourglassIcon } from "@phosphor-icons/react/dist/ssr/Hourglass"
import { HouseIcon } from "@phosphor-icons/react/dist/ssr/House"
import { InfoIcon } from "@phosphor-icons/react/dist/ssr/Info"
import { LightningIcon } from "@phosphor-icons/react/dist/ssr/Lightning"
import { LinkSimpleIcon } from "@phosphor-icons/react/dist/ssr/LinkSimple"
import { ListIcon } from "@phosphor-icons/react/dist/ssr/List"
import { LockIcon } from "@phosphor-icons/react/dist/ssr/Lock"
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass"
import { MedalIcon } from "@phosphor-icons/react/dist/ssr/Medal"
import { MegaphoneIcon } from "@phosphor-icons/react/dist/ssr/Megaphone"
import { PackageIcon } from "@phosphor-icons/react/dist/ssr/Package"
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/ssr/PaperPlaneTilt"
import { PauseCircleIcon } from "@phosphor-icons/react/dist/ssr/PauseCircle"
import { PencilLineIcon } from "@phosphor-icons/react/dist/ssr/PencilLine"
import { PercentIcon } from "@phosphor-icons/react/dist/ssr/Percent"
import { PlusIcon } from "@phosphor-icons/react/dist/ssr/Plus"
import { ProhibitIcon } from "@phosphor-icons/react/dist/ssr/Prohibit"
import { ProhibitInsetIcon } from "@phosphor-icons/react/dist/ssr/ProhibitInset"
import { QrCodeIcon } from "@phosphor-icons/react/dist/ssr/QrCode"
import { ReceiptIcon } from "@phosphor-icons/react/dist/ssr/Receipt"
import { SealCheckIcon } from "@phosphor-icons/react/dist/ssr/SealCheck"
import { ShareNetworkIcon } from "@phosphor-icons/react/dist/ssr/ShareNetwork"
import { ShieldIcon } from "@phosphor-icons/react/dist/ssr/Shield"
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/ssr/UploadSimple"
import { ShieldWarningIcon } from "@phosphor-icons/react/dist/ssr/ShieldWarning"
import { ShoppingBagIcon } from "@phosphor-icons/react/dist/ssr/ShoppingBag"
import { SidebarSimpleIcon } from "@phosphor-icons/react/dist/ssr/SidebarSimple"
import { SignOutIcon } from "@phosphor-icons/react/dist/ssr/SignOut"
import { SquaresFourIcon } from "@phosphor-icons/react/dist/ssr/SquaresFour"
import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr/Storefront"
import { TargetIcon } from "@phosphor-icons/react/dist/ssr/Target"
import { TelegramLogoIcon } from "@phosphor-icons/react/dist/ssr/TelegramLogo"
import { TrashIcon } from "@phosphor-icons/react/dist/ssr/Trash"
import { TrendUpIcon } from "@phosphor-icons/react/dist/ssr/TrendUp"
import { UserIcon } from "@phosphor-icons/react/dist/ssr/User"
import { UserPlusIcon } from "@phosphor-icons/react/dist/ssr/UserPlus"
import { UsersIcon } from "@phosphor-icons/react/dist/ssr/Users"
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr/WarningCircle"
import { WhatsappLogoIcon } from "@phosphor-icons/react/dist/ssr/WhatsappLogo"
import { WarningIcon } from "@phosphor-icons/react/dist/ssr/Warning"
import { XCircleIcon } from "@phosphor-icons/react/dist/ssr/XCircle"
import { XIcon } from "@phosphor-icons/react/dist/ssr/X"
import { XLogoIcon } from "@phosphor-icons/react/dist/ssr/XLogo"

import { createIcon } from "./icon-base"

// The factory lives in ./icon-base.ts so a client island can build one icon
// without importing this module: importing anything from here puts all
// seventy-five in that island's chunk. Everything below is the set itself.
export { createIcon, ICON_SIZE } from "./icon-base"
export type { IconComponent, IconProps, IconSize } from "./icon-base"

// Navigation and structure.
export const Archive = /* @__PURE__ */ createIcon(ArchiveIcon)
export const ArrowClockwise = /* @__PURE__ */ createIcon(ArrowClockwiseIcon)
export const ArrowCounterClockwise = /* @__PURE__ */ createIcon(ArrowCounterClockwiseIcon)
export const ArrowDown = /* @__PURE__ */ createIcon(ArrowDownIcon)
export const ArrowLeft = /* @__PURE__ */ createIcon(ArrowLeftIcon)
export const ArrowRight = /* @__PURE__ */ createIcon(ArrowRightIcon)
export const ArrowSquareOut = /* @__PURE__ */ createIcon(ArrowSquareOutIcon)
export const ArrowUp = /* @__PURE__ */ createIcon(ArrowUpIcon)
export const ArrowsLeftRight = /* @__PURE__ */ createIcon(ArrowsLeftRightIcon)
export const BookOpen = /* @__PURE__ */ createIcon(BookOpenIcon)
export const CaretDown = /* @__PURE__ */ createIcon(CaretDownIcon)
export const CaretLeft = /* @__PURE__ */ createIcon(CaretLeftIcon)
export const CaretRight = /* @__PURE__ */ createIcon(CaretRightIcon)
export const CaretUp = /* @__PURE__ */ createIcon(CaretUpIcon)
export const CaretUpDown = /* @__PURE__ */ createIcon(CaretUpDownIcon)
export const ChartLine = /* @__PURE__ */ createIcon(ChartLineIcon)
export const CurrencyNgn = /* @__PURE__ */ createIcon(CurrencyNgnIcon)
export const Coins = /* @__PURE__ */ createIcon(CoinsIcon)
export const DotsSixVertical = /* @__PURE__ */ createIcon(DotsSixVerticalIcon)
export const DotsThree = /* @__PURE__ */ createIcon(DotsThreeIcon)
export const GearSix = /* @__PURE__ */ createIcon(GearSixIcon)
export const House = /* @__PURE__ */ createIcon(HouseIcon)
export const List = /* @__PURE__ */ createIcon(ListIcon)
export const MagnifyingGlass = /* @__PURE__ */ createIcon(MagnifyingGlassIcon)
export const Percent = /* @__PURE__ */ createIcon(PercentIcon)
export const Receipt = /* @__PURE__ */ createIcon(ReceiptIcon)
export const ShoppingBag = /* @__PURE__ */ createIcon(ShoppingBagIcon)
export const SidebarSimple = /* @__PURE__ */ createIcon(SidebarSimpleIcon)

// Actions.
export const Check = /* @__PURE__ */ createIcon(CheckIcon)
export const Copy = /* @__PURE__ */ createIcon(CopyIcon)
export const CursorClick = /* @__PURE__ */ createIcon(CursorClickIcon)
export const Eye = /* @__PURE__ */ createIcon(EyeIcon)
export const EyeSlash = /* @__PURE__ */ createIcon(EyeSlashIcon)
export const LinkSimple = /* @__PURE__ */ createIcon(LinkSimpleIcon)
export const PaperPlaneTilt = /* @__PURE__ */ createIcon(PaperPlaneTiltIcon)
export const PencilLine = /* @__PURE__ */ createIcon(PencilLineIcon)
export const Plus = /* @__PURE__ */ createIcon(PlusIcon)
export const QrCode = /* @__PURE__ */ createIcon(QrCodeIcon)
export const ShareNetwork = /* @__PURE__ */ createIcon(ShareNetworkIcon)
export const SignOut = /* @__PURE__ */ createIcon(SignOutIcon)
export const SquaresFour = /* @__PURE__ */ createIcon(SquaresFourIcon)
export const DownloadSimple = /* @__PURE__ */ createIcon(DownloadSimpleIcon)
export const Trash = /* @__PURE__ */ createIcon(TrashIcon)
export const UploadSimple = /* @__PURE__ */ createIcon(UploadSimpleIcon)
export const User = /* @__PURE__ */ createIcon(UserIcon)
export const X = /* @__PURE__ */ createIcon(XIcon)
export const XCircle = /* @__PURE__ */ createIcon(XCircleIcon)

// Objects and places.
export const Bank = /* @__PURE__ */ createIcon(BankIcon)
export const Bell = /* @__PURE__ */ createIcon(BellIcon)
export const ChatCircle = /* @__PURE__ */ createIcon(ChatCircleIcon)
export const CreditCard = /* @__PURE__ */ createIcon(CreditCardIcon)
export const EnvelopeSimple = /* @__PURE__ */ createIcon(EnvelopeSimpleIcon)
// The three file marks a dispute's evidence can carry. They name the type of a
// file in a list, beside its name and its size, and are never the only thing
// that says what a file is.
export const FilePdf = /* @__PURE__ */ createIcon(FilePdfIcon)
export const FileImage = /* @__PURE__ */ createIcon(FileImageIcon)
export const Flag = /* @__PURE__ */ createIcon(FlagIcon)
export const FileText = /* @__PURE__ */ createIcon(FileTextIcon)
export const Globe = /* @__PURE__ */ createIcon(GlobeIcon)
export const Heart = /* @__PURE__ */ createIcon(HeartIcon)
export const Hourglass = /* @__PURE__ */ createIcon(HourglassIcon)
export const Lock = /* @__PURE__ */ createIcon(LockIcon)
export const Medal = /* @__PURE__ */ createIcon(MedalIcon)
export const Megaphone = /* @__PURE__ */ createIcon(MegaphoneIcon)
export const Package = /* @__PURE__ */ createIcon(PackageIcon)
export const SealCheck = /* @__PURE__ */ createIcon(SealCheckIcon)
export const Shield = /* @__PURE__ */ createIcon(ShieldIcon)
export const ShieldWarning = /* @__PURE__ */ createIcon(ShieldWarningIcon)
export const Storefront = /* @__PURE__ */ createIcon(StorefrontIcon)
export const Target = /* @__PURE__ */ createIcon(TargetIcon)
export const TrendUp = /* @__PURE__ */ createIcon(TrendUpIcon)
export const UserPlus = /* @__PURE__ */ createIcon(UserPlusIcon)
export const Users = /* @__PURE__ */ createIcon(UsersIcon)
export const Lightning = /* @__PURE__ */ createIcon(LightningIcon)

// Status. These are the only icons that may be filled, and they are always
// drawn next to the word they stand for.
export const CheckCircle = /* @__PURE__ */ createIcon(CheckCircleIcon)
export const Circle = /* @__PURE__ */ createIcon(CircleIcon)
export const CircleDashed = /* @__PURE__ */ createIcon(CircleDashedIcon)
export const Clock = /* @__PURE__ */ createIcon(ClockIcon)
export const Dot = /* @__PURE__ */ createIcon(DotIcon)
export const Info = /* @__PURE__ */ createIcon(InfoIcon)
export const PauseCircle = /* @__PURE__ */ createIcon(PauseCircleIcon)
export const Prohibit = /* @__PURE__ */ createIcon(ProhibitIcon)
export const ProhibitInset = /* @__PURE__ */ createIcon(ProhibitInsetIcon)
export const Warning = /* @__PURE__ */ createIcon(WarningIcon)
export const WarningCircle = /* @__PURE__ */ createIcon(WarningCircleIcon)

// The one icon that means "working": it spins, and the motion is removed under
// prefers-reduced-motion by the class the button gives it.
export const CircleNotch = /* @__PURE__ */ createIcon(CircleNotchIcon)

// The four brand marks a link is shared with. They are the service's own glyph,
// so they are only ever used beside the service's name: as the mark in a share
// button whose accessible name is the word "Share on WhatsApp", or next to the
// visible word where there is room for it. A brand mark is never a status, never
// filled for a tone, and never the only thing that says where a link goes.
export const FacebookLogo = /* @__PURE__ */ createIcon(FacebookLogoIcon)
export const TelegramLogo = /* @__PURE__ */ createIcon(TelegramLogoIcon)
export const WhatsappLogo = /* @__PURE__ */ createIcon(WhatsappLogoIcon)
export const XLogo = /* @__PURE__ */ createIcon(XLogoIcon)
