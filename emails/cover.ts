import { cloudinaryImageUrl } from "@/lib/catalog/public"

// The cover of a product, sized for an email.
//
// Two decisions, both of them about clients that are not browsers:
//
//   * JPEG, never `f_auto`. Cloudinary serves WebP to anything that says it
//     accepts it, and Outlook's renderer does not draw WebP: the cover would be
//     an empty box on the one client where a vendor reads their sales.
//   * 240 pixels square for a 120 pixel box. The image is stored at 2x so it is
//     sharp on a phone, and it is square so a portrait cover is cropped rather
//     than letterboxed inside the row.
//
// A missing or malformed public id is null, never a URL that 404s: a template
// with no cover draws no image at all, which is a page, not a broken picture.

/** The box the cover is drawn in, in CSS pixels. */
export const EMAIL_COVER_BOX = 120

/** The width and height the file is fetched at: twice the box, for a phone. */
export const EMAIL_COVER_PIXELS = EMAIL_COVER_BOX * 2

/**
 * An absolute JPEG URL for a product's cover, or null when there is no usable
 * image. `cloudName` is the project's Cloudinary cloud, read where the caller
 * already reads it.
 */
export function emailCoverUrl(
  publicId: string | null | undefined,
  cloudName: string | null | undefined,
): string | null {
  if (publicId === null || publicId === undefined || cloudName === null || cloudName === undefined) {
    return null
  }

  return cloudinaryImageUrl(publicId, cloudName, EMAIL_COVER_PIXELS, {
    format: "jpg",
    height: EMAIL_COVER_PIXELS,
  })
}
