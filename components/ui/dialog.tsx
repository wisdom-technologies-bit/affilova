"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "@/components/ds/icons"

import { rememberOpener, returnFocusTo } from "@/lib/a11y/focus-return"
import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-foreground/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

// The panel.
//
// Radix owns the naming of a dialog: its Root generates one id for the title and
// one for the description, DialogTitle and DialogDescription print those ids on
// the elements they render, and the panel points aria-labelledby and
// aria-describedby at them once those two have mounted. Nothing here writes an
// id, and nothing here reaches into `children`.
//
// That last part is the fix this pass is about. The panel used to generate its
// own ids and clone a DialogTitle it could see in `children` to stamp the id on
// it. Every dialog in the product puts its title inside DialogHeader, so the
// clone never matched, no element ever carried the id, and aria-labelledby
// pointed at nothing: to a screen reader every dialog was an unnamed "dialog".
// Delegating to Radix removes the guess entirely, because the element that prints
// the id is the same element that registers itself.
//
// A dialog with no description is a dialog Radix warns about, and the warning is
// right: a panel whose purpose is not in the accessibility tree is a panel a
// screen reader announces as a box. Pass `aria-describedby={undefined}` on the
// panel where a description genuinely adds nothing, and Radix stops asking.
//
// Where focus goes when the panel closes is handled here too, once, for every
// dialog. Radix's modal close handler cancels the focus scope's own restore and
// focuses the DialogTrigger instead, and no dialog in this product uses a
// DialogTrigger: every one is opened from a plain button that sets state. Nothing
// took focus, so a keyboard user who closed a dialog was left on <body> and the
// next Tab started from the top of the page.
//
// So the panel remembers what had focus when it opened (onOpenAutoFocus, which runs
// before Radix moves focus into the panel) and puts focus back when it closes
// (onCloseAutoFocus, after cancelling Radix's own attempt). The rule itself lives in
// lib/a11y/focus-return.ts, where it is unit tested: the opener if it is still in
// the document, otherwise the page's main landmark. A caller that passes its own
// onCloseAutoFocus still gets it, and its work happens before the focus is moved.
// scripts/design-review/dialog-a11y.mjs proves both paths in a browser, after
// Escape and after the Cancel button.
const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /**
     * Classes for the close button alone.
     *
     * It is 36px, which is a dense desktop control. A panel that becomes a whole
     * screen on a phone has that button as its only visible way out, so it needs
     * the 44px touch size there and nowhere else. Opt in from that panel rather
     * than making every dialog's close button bigger.
     */
    closeClassName?: string
  }
>(({ className, closeClassName, children, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
  // What had focus when this panel opened. One ref per panel, so two dialogs open
  // at once each return focus to their own opener.
  const opener = React.useRef<Element | null>(null)

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        onOpenAutoFocus={(event) => {
          opener.current = rememberOpener(document)
          onOpenAutoFocus?.(event)
        }}
        onCloseAutoFocus={(event) => {
          // Radix would focus the (absent) trigger; this panel decides instead.
          event.preventDefault()
          onCloseAutoFocus?.(event)
          returnFocusTo(opener.current, document)
        }}
        className={cn(
          "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border border-border bg-background p-6 shadow-overlay duration-150 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          className={cn(
            "focus-ring absolute right-3 top-3 inline-flex h-control-sm w-control-sm items-center justify-center rounded-sm text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-foreground",
            closeClassName,
          )}
        >
          <X aria-hidden="true" className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)} {...props} />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)} {...props} />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-h3 text-foreground", className)}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-dense text-text-muted", className)} {...props} />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
