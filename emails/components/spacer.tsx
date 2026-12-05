// Vertical space between two blocks, as its own element.
//
// A margin on a <p> collapses in some clients and is ignored between two tables
// in Outlook, so space that matters is a block with a height and nothing in it.

export interface SpacerProps {
  height: number
}

export function Spacer({ height }: SpacerProps) {
  return (
    <div
      style={{ height: `${height}px`, lineHeight: `${height}px`, fontSize: 0 }}
      data-skip-in-text="true"
      aria-hidden="true"
    />
  )
}
