// Browser-side downscaling for calculation photos. Phone photos are 3-10 MB; resizing before
// upload keeps the upload fast on mobile networks and the stored files small.
// Re-encoding also strips EXIF metadata (including GPS location) from the stored image.

export const MAX_DIMENSION = 1920;
export const JPEG_QUALITY = 0.82;
/** Must match MAX_PHOTO_BYTES on the backend. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const PASSTHROUGH_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Scale (width, height) down so the longest side is at most `max`, keeping the aspect ratio. */
export function fitWithin(width, height, max = MAX_DIMENSION) {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** "IMG 01.HEIC" -> "IMG 01.jpg" (the re-encoded file is always a JPEG). */
export function jpegFileName(name) {
  const base = String(name ?? "").replace(/\.[^./\\]*$/, "").trim();
  return `${base || "photo"}.jpg`;
}

/**
 * Decode, downscale and re-encode an image file as JPEG.
 * If the browser cannot decode it (for example HEIC outside Safari), a JPEG/PNG/WebP within the
 * upload limit is sent unchanged; anything else is rejected.
 * @returns {Promise<{ blob: Blob, fileName: string }>}
 */
export async function prepareImage(file, { max = MAX_DIMENSION, quality = JPEG_QUALITY } = {}) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
      if (width && height) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        // JPEG has no alpha: flatten transparent PNG/WebP onto white instead of black.
        context.fillStyle = "#fff";
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob) return { blob, fileName: jpegFileName(file.name) };
      }
    } finally {
      bitmap.close?.();
    }
  } catch {
    // Not decodable here; fall through to the pass-through check.
  }
  if (PASSTHROUGH_TYPES.has(file.type) && file.size <= MAX_UPLOAD_BYTES) {
    return { blob: file, fileName: file.name || "photo" };
  }
  throw new Error("Unsupported image");
}
