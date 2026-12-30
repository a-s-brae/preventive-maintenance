import sharp from "sharp";

/** A small square copy of a photo, for lists. Throws when it isn't a picture we can read. */
export async function thumbnail(photo: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  // Upright first: phones store a turned photo plus a note saying which way is up.
  // A picture cut slightly short still shows in a browser, so it is fine here too.
  const jpeg = await sharp(photo, { limitInputPixels: 60_000_000, failOn: "none" }).rotate().resize(320, 320, { fit: "cover" }).flatten({ background: "#ffffff" }).jpeg({ quality: 78 }).toBuffer();
  return new Uint8Array(jpeg);
}
