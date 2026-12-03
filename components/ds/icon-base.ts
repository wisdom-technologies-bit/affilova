// The icon factory, on its own.
//
// `components/ds/icons.ts` re-exports seventy-five icons for the dashboards, and
// a module that imports one of them from that barrel drags the other
// seventy-four into its chunk: the barrel is one module, so a client component
// that touches it gets every icon the barrel names. On a dashboard that is
// invisible. On a public page it was 47 KB of gzipped JavaScript for a caret.
//
// So the factory lives here, with no icon in it at all, and a client island that
// needs two icons builds those two from their own Phosphor modules
// (`components/ds/icons-client.ts`). The barrel keeps its shape for every screen
// that is already behind a sign-in, where the whole set is honest.
//
// The rules the factory enforces are the ones in components/ds/icons.ts, and
// they are not restated here: three sizes, weight from size and meaning, fill
// only for a status, decorative by default.

import type { Icon as PhosphorIcon, IconProps as PhosphorIconProps, IconWeight } from "@phosphor-icons/react"
import { createElement, type ComponentType } from "react"

/** The three sizes an icon may be drawn at, in px. */
export const ICON_SIZE = { sm: 16, md: 20, lg: 24 } as const

export type IconSize = keyof typeof ICON_SIZE

export interface IconProps
  extends Omit<PhosphorIconProps, "size" | "weight" | "alt" | "aria-hidden" | "role"> {
  /** A size token, not a class. Defaults to `sm` (16px). */
  size?: IconSize
  /** Overrides the weight the size and the tone would otherwise choose. */
  weight?: IconWeight
  /**
   * The icon carries meaning that is not in the surrounding text, so it is
   * exposed as an image with this name. Leave it out for a decorative icon.
   */
  label?: string
  /**
   * The status the icon stands for. Setting it draws the icon in `fill`, so the
   * meaning survives in greyscale, and it is the only way to get a filled icon.
   */
  tone?: "success" | "warning" | "danger" | "info"
}

/** What every icon is: a component that takes an `IconProps`. */
export type IconComponent = ComponentType<IconProps>

function weightFor(size: IconSize, tone: IconProps["tone"]): IconWeight {
  if (tone !== undefined) {
    return "fill"
  }

  return size === "sm" ? "bold" : "regular"
}

/** Wrap one Phosphor icon in the size, weight and naming rules. */
export function createIcon(Base: PhosphorIcon): IconComponent {
  function Icon({ size = "sm", weight, label, tone, ...rest }: IconProps) {
    const resolvedWeight = weight ?? weightFor(size, tone)

    return createElement(Base, {
      ...rest,
      size: ICON_SIZE[size],
      weight: resolvedWeight,
      alt: label,
      role: label === undefined ? undefined : "img",
      "aria-hidden": label === undefined ? true : undefined,
      focusable: "false",
    })
  }

  Icon.displayName = Base.displayName?.replace(/Icon$/, "") ?? "Icon"

  return Icon
}
