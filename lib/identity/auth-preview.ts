// The photographs the desktop auth panel can show.
//
// Two portraits: the main one in the tall arch frame, the second one smaller,
// overlapping its lower corner. They are decorative, so their alt text is empty
// and no sentence on the page depends on them. The files are the ones in
// public/images/photography/, licensed from Unsplash; the photographer and the
// photo address for each are in docs/credits-photography.md.
//
// The list is data, not a component. While it is empty the panel renders no
// photograph at all and reserves no space for one, so the layout is unchanged
// and an environment without the files is not a broken environment.

export interface AuthPhoto {
  /** The path under public/, as a browser requests it. */
  src: string
  /** The intrinsic width of the file, so the browser can reserve the box. */
  width: number
  /** The intrinsic height of the file. */
  height: number
  /**
   * Decorative, so empty. A photograph in this panel is never the only place a
   * fact lives, and a screen reader has nothing to add.
   */
  alt: ""
}

export const AUTH_PHOTOS: readonly AuthPhoto[] = [
  { src: "/images/photography/auth-main.jpg", width: 800, height: 1200, alt: "" },
  { src: "/images/photography/auth-secondary.jpg", width: 640, height: 800, alt: "" },
]
