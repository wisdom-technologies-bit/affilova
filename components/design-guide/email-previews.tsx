import type { EmailTemplateEntry } from "@/emails/catalog"
import { unwrapDarkModeCss } from "@/emails/dark-mode"
import { CopyHtmlButton } from "@/components/design-guide/copy-html-button"

// The Emails section of the style guide.
//
// Every message this product sends, drawn by the template that sends it: not a
// mock-up and not a screenshot, the actual HTML, in a sandboxed iframe. Four
// frames per message, because an email is read on a phone as often as on a laptop
// and half the phones are in dark mode: 600 and 360 wide, each in light and in
// dark, with the plain-text version beside them.
//
// The dark frames are not a second design. They are the same document with its
// `prefers-color-scheme` block lifted to the top level by emails/dark-mode.ts,
// because a frame on a page cannot ask the operating system anything. That is the
// toggle: a disclosure, rendered on the server, that opens the dark pair.
//
// The iframe is sandboxed with an empty sandbox attribute: no scripts, no forms,
// no top navigation. An email is untrusted by construction (a vendor types the
// product title), so the one place it is displayed in our own UI is the one place
// it can do nothing.

/** The two widths an email is reviewed at. 600 is the widest a client gives. */
export const EMAIL_PREVIEW_WIDTHS = [600, 360] as const

/**
 * How tall each frame is.
 *
 * A frame cannot size itself to its content without a script, so these are the
 * tallest message at each width plus room for a longer product title. A message
 * that grows past it scrolls inside its frame rather than being cut off.
 */
export const EMAIL_PREVIEW_HEIGHTS: Readonly<Record<(typeof EMAIL_PREVIEW_WIDTHS)[number], number>> = {
  600: 1080,
  360: 1360,
}

export interface EmailPreviewsProps {
  entries: readonly EmailTemplateEntry[]
}

/** The four Supabase templates are pasted into a dashboard, so they can be copied. */
function isSupabaseTemplate(name: string): boolean {
  return name.startsWith("supabase_")
}

export function EmailPreviews({ entries }: EmailPreviewsProps) {
  return (
    <div className="space-y-12">
      {entries.map((entry) => (
        <article key={entry.name} id={entry.name} className="border-t border-border pt-8 first:border-t-0 first:pt-0">
          <h2 className="text-h2 text-foreground">{entry.title}</h2>
          <p className="mt-1 max-w-reading text-dense text-text-muted">{entry.when}</p>

          <dl className="mt-3 grid gap-x-6 gap-y-1 text-small sm:grid-cols-2">
            <div className="flex gap-2">
              <dt className="text-text-muted">Subject</dt>
              <dd className="min-w-0 break-words text-foreground">{entry.subject}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-text-muted">Preheader</dt>
              <dd className="min-w-0 break-words text-foreground">{entry.preheader}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-text-muted">Kicker</dt>
              <dd className="text-foreground">{entry.kicker}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-text-muted">Headline</dt>
              <dd className="min-w-0 break-words text-foreground">{entry.headline}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-text-muted">Template name</dt>
              <dd className="font-mono text-caption text-foreground">{entry.name}</dd>
            </div>
          </dl>

          <div className="mt-5 grid gap-8 lg:grid-cols-[auto_minmax(0,1fr)]">
            <div className="min-w-0">
              <p className="mb-2 text-caption font-medium text-text-muted">Light</p>
              <div className="flex flex-wrap gap-6">
                {EMAIL_PREVIEW_WIDTHS.map((width) => (
                  <figure key={width} className="min-w-0">
                    <figcaption className="mb-2 text-caption text-text-muted">{width}px wide</figcaption>
                    <iframe
                      title={`${entry.title} at ${width}px, light`}
                      srcDoc={entry.html}
                      sandbox=""
                      width={width}
                      height={EMAIL_PREVIEW_HEIGHTS[width]}
                      className="block max-w-full rounded-md border border-border bg-background"
                      style={{ width, maxWidth: "100%", height: EMAIL_PREVIEW_HEIGHTS[width] }}
                    />
                  </figure>
                ))}
              </div>

              <details className="mt-5">
                <summary className="cursor-pointer text-small font-medium text-foreground">
                  Dark mode, 600 and 360 wide
                </summary>
                <p className="mt-2 max-w-reading text-caption text-text-muted">
                  The same document with its <code>prefers-color-scheme</code> block lifted to the top
                  level, so the frame can show what Apple Mail and Outlook for Mac will show. Gmail&apos;s
                  apps invert the colours themselves and ignore the block.
                </p>
                <div className="mt-3 flex flex-wrap gap-6">
                  {EMAIL_PREVIEW_WIDTHS.map((width) => (
                    <figure key={width} className="min-w-0">
                      <figcaption className="mb-2 text-caption text-text-muted">
                        {width}px wide, dark
                      </figcaption>
                      <iframe
                        title={`${entry.title} at ${width}px, dark`}
                        srcDoc={unwrapDarkModeCss(entry.html)}
                        sandbox=""
                        width={width}
                        height={EMAIL_PREVIEW_HEIGHTS[width]}
                        className="block max-w-full rounded-md border border-border bg-background"
                        style={{ width, maxWidth: "100%", height: EMAIL_PREVIEW_HEIGHTS[width] }}
                      />
                    </figure>
                  ))}
                </div>
              </details>

              {isSupabaseTemplate(entry.name) ? (
                <div className="mt-5">
                  <CopyHtmlButton html={entry.html} />
                  <p className="mt-2 max-w-reading text-caption text-text-muted">
                    Paste this into Authentication, Emails, Templates in the Supabase dashboard. The
                    subject line is the one above, typed into the Subject box.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="min-w-0">
              <p className="mb-2 text-caption font-medium text-text-muted">Plain text</p>
              <pre className="max-h-[1080px] overflow-auto rounded-md border border-border bg-surface-subtle p-3 text-caption whitespace-pre-wrap text-foreground">
                {entry.text}
              </pre>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
