import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * The two sizes an input has.
 *
 * `md` is the dashboard field: 44px. `lg` is the auth field: 48px, which is the
 * one input a person meets before they trust the product with a password.
 *
 * The size is a prop rather than a class passed in from outside because the
 * height and the radius are the same property group: a caller's `h-12` lands
 * next to this element's `h-control-md`, and which one wins depends on the order
 * Tailwind emitted them in, not on what the caller meant. A size picks one set.
 *
 * It is called `fieldSize`, not `size`, because `size` is already an HTML input
 * attribute (the width in characters) and shadowing it would type the element as
 * `number` everywhere it is spread.
 */
const SIZE: Readonly<Record<'md' | 'lg', string>> = {
  md: 'h-control-md rounded-md',
  lg: 'h-12 rounded-control',
}

const Input = React.forwardRef<
  HTMLInputElement,
  React.ComponentProps<'input'> & { fieldSize?: 'md' | 'lg' }
>(({ className, type, fieldSize = 'md', ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        // A 1px control border that clears 3:1 and the system focus ring. The
        // invalid state is a border colour plus the message a Field renders,
        // never the border alone.
        'focus-ring flex w-full border border-border-control bg-background px-3 py-2 text-dense text-foreground transition-colors duration-150 file:border-0 file:bg-transparent file:text-small file:font-medium file:text-foreground placeholder:text-text-subtle disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-text-subtle aria-[invalid=true]:border-danger',
        SIZE[fieldSize],
        className,
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = 'Input'

export { Input }
