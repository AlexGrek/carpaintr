import { authFetch } from "./authFetch";

// Calculation photos API (see docs/photo-attachments.md). Photo objects look like
//   { id, fileName, contentType, size, createdAt, partName, url }
// `url` is a permalink that needs no auth, so it can go straight into <img src>.
// `partName` is reserved for assigning a photo to a car part and is always null for now.

/** Server default; the list response carries the authoritative `max`. */
export const DEFAULT_MAX_PHOTOS = 15;

const photosUrl = (calculationId) => `/api/v1/user/calc-photos/${encodeURIComponent(calculationId)}`;

async function failure(response) {
  let message = response.statusText || `HTTP ${response.status}`;
  try {
    const body = await response.json();
    if (body?.message) message = body.message;
  } catch {
    // Body was not JSON; keep the status text.
  }
  const error = new Error(message);
  error.status = response.status;
  return error;
}

/** @returns {Promise<{ photos: object[], max: number, saved: boolean }>} */
export async function listPhotos(calculationId) {
  const response = await authFetch(photosUrl(calculationId));
  if (!response.ok) throw await failure(response);
  return response.json();
}

/**
 * Upload one image. `storeFileName` (the saved file name, if the calculation has been saved)
 * lets the server link the photos to the saved calculation straight away.
 */
export async function uploadPhoto(calculationId, blob, fileName, storeFileName) {
  const form = new FormData();
  if (storeFileName) form.append("storeFileName", storeFileName);
  form.append("file", blob, fileName);
  // No Content-Type header: the browser must set the multipart boundary itself.
  const response = await authFetch(photosUrl(calculationId), { method: "POST", body: form });
  if (!response.ok) throw await failure(response);
  return response.json();
}

/** Deleting also revokes the photo's permalink. Already-deleted photos are not an error. */
export async function deletePhoto(calculationId, photoId) {
  const response = await authFetch(`${photosUrl(calculationId)}/${encodeURIComponent(photoId)}`, {
    method: "DELETE",
  });
  if (!response.ok && response.status !== 404) throw await failure(response);
}

/** Absolute, shareable form of a photo permalink. */
export function absolutePhotoUrl(photo) {
  return new URL(photo.url, window.location.origin).href;
}
