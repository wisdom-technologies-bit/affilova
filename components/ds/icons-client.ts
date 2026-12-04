// The icons a public page's client islands need, and nothing else.
//
// A public page ships a handful of client components: the phone menu, the FAQ,
// the calculator, and the global loading indicator the root layout renders. Each
// of them needs one or two marks. Importing those from components/ds/icons.ts
// put all seventy-five icons in a chunk every public page loaded, because a
// barrel is one module and a bundler cannot split it per caller.
//
// So the islands import from here. Each icon is built from its own Phosphor
// module with the same factory the full set uses, so the sizes, the weights and
// the accessible naming are identical; the difference is only how much arrives
// with it.
//
// Add an icon here when a public client component needs one, and add it from its
// own `@phosphor-icons/react/dist/ssr/<Name>` module. components/ds/icons.test.ts
// checks that.

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown"
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check"
import { CircleNotchIcon } from "@phosphor-icons/react/dist/ssr/CircleNotch"
import { InfoIcon } from "@phosphor-icons/react/dist/ssr/Info"
import { ListIcon } from "@phosphor-icons/react/dist/ssr/List"
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass"
import { SignOutIcon } from "@phosphor-icons/react/dist/ssr/SignOut"
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr/WarningCircle"
import { XIcon } from "@phosphor-icons/react/dist/ssr/X"

import { createIcon } from "./icon-base"

export const CaretDown = /* @__PURE__ */ createIcon(CaretDownIcon)
export const Check = /* @__PURE__ */ createIcon(CheckIcon)
export const CircleNotch = /* @__PURE__ */ createIcon(CircleNotchIcon)
export const Info = /* @__PURE__ */ createIcon(InfoIcon)
export const List = /* @__PURE__ */ createIcon(ListIcon)
export const MagnifyingGlass = /* @__PURE__ */ createIcon(MagnifyingGlassIcon)
export const SignOut = /* @__PURE__ */ createIcon(SignOutIcon)
export const WarningCircle = /* @__PURE__ */ createIcon(WarningCircleIcon)
export const X = /* @__PURE__ */ createIcon(XIcon)
