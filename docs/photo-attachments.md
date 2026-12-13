# Calculation Photo Attachments

Operators can attach up to **15 photos** to a calculation to document the car's condition. Photos live in a
dedicated per-user space (not in the calculation JSON, and not in the support-ticket attachment store), and every
photo has a **permalink** that works without logging in.

API reference: [Calculation Photo Endpoints](api.md#calculation-photo-endpoints).

## What users see

In the calc2 wizard every tab **except the first** ("Car select") shows a header above its content:

- the car (make and model, year; falls back to the body type for calculations started by car type), and
- a **camera button** with a badge showing how many photos the calculation has.

The button opens the photo manager: a thumbnail grid, **Add photos** (on phones the OS offers camera or gallery),
and a viewer for a single photo with its permalink (copy / open) and delete. Photos can be added before the
calculation is first saved. Assigning a photo to a car part is **not in the UI yet** (see
[Part assignment](#part-assignment-planned)).

Code: `carpaintr-front/src/components/calc/` (`CalcStageHeader.jsx`, `PhotosModal.jsx`, `useCalcPhotos.js`),
`StageView.jsx` (`stageHeader` prop), `utils/calcPhotos.js` (API), `utils/imageResize.js` (resize).

## How photos are keyed

A calculation's photos are stored under its top-level **`calculationId`**: a UUID the client generates when the
calculation is created, so it exists long before the first save (the saved file name, `car.storeFileName`, does
not). It is saved with the calculation and round-trips through `additionalFields`.

Calculations saved before `calculationId` existed have none. On load, the client derives a stable id from the
saved file name (`legacy-<file stem>`, see `src/calc/calculationId.js`) instead of a random one, so their photos
are still there after reopening.

`calculationId` is validated server-side as `[A-Za-z0-9_-]{8,128}` because it becomes a directory name.

## Storage

Under the owner's directory (so soft-deleting a user and the PVC backup cover photos automatically):

```
data/users/{percent-encoded email}/photos/{calculationId}/manifest.json
data/users/{percent-encoded email}/photos/{calculationId}/{uuid}.{jpg|png|webp}
```

`manifest.json`:

```json
{
  "calculationId": "…",
  "calcFile": "volkswagen_golf_2020_….json",
  "saved": true,
  "updatedAt": "2026-12-06T17:35:09Z",
  "photos": [
    { "id": "<64 hex>", "file": "<uuid>.jpg", "fileName": "IMG_0001.jpg", "contentType": "image/jpeg",
      "size": 204800, "createdAt": "…", "partName": null }
  ]
}
```

- `id` is the permalink token (see below). `file` is the on-disk name and is **deliberately unrelated** to `id`.
- `fileName` is the sanitized original name, display only.
- `partName` is reserved (always `null` now).
- A sled tree `photo_links` maps `token -> { owner, calculationId, file, contentType }`. It is how the
  unauthenticated route finds a file.

All writes for a user are serialized with the same per-user lock that `save_calculation` uses
(`app_state.mcp.account_lock`), so the 15-photo cap and the manifest read-modify-write are race free.

Limits (constants in `backend-service-rust/src/api/v1/photos/model.rs`): 15 photos per calculation, 10 MiB per photo,
JPEG / PNG / WebP only (detected from the bytes). The route has its own body limit because axum's 2 MiB default
would reject phone photos.

### Resizing

The browser downscales every photo to at most 1920 px on the longest side and re-encodes it as JPEG (quality
0.82) before upload. This keeps uploads fast on mobile networks and files small (roughly 300-500 KB), and strips
EXIF metadata such as GPS location. The server does not resize. If the browser cannot decode a file (for example
HEIC outside Safari) a JPEG/PNG/WebP within the limit is uploaded unchanged; anything else is rejected.

### Unsaved calculations and cleanup

A photo set starts as `saved: false`. It becomes `saved: true` when the calculation is saved
(`save_calculation` links it by `calculationId`), or at upload time if the client passes the `storeFileName` of
an existing saved file. A set that is still unsaved **7 days after its last change** is deleted by the periodic
cleanup task (startup and every 3 hours, `cleanup.rs` -> `photos::cleanup_unsaved`), along with its permalinks.

There is no calculation-delete endpoint today, so nothing cascades. When one is added it must also delete
`photos/{calculationId}` and the matching `photo_links` entries.

## Permalinks and security

`GET /api/v1/public/photos/{token}` needs no authentication: **the URL is the secret** (a capability URL). This
lets photos be used in `<img src>`, sent to a customer or an insurer, and (later) embedded in PDFs without
passing credentials around.

- The token is 256 random bits from an OS-seeded CSPRNG (64 hex characters), so it cannot be guessed. Unknown,
  malformed and revoked tokens all return the same plain `404`.
- Only JPEG, PNG and WebP are accepted and served (never SVG or HTML), with `X-Content-Type-Options: nosniff`.
  The response also sends `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`, so the URL does
  not leak through the Referer header or get indexed.
- **Anyone holding the link can view the photo**, including after the owner's license expires. Deleting the photo
  revokes the link; browsers may keep serving a cached copy for up to an hour (`Cache-Control: max-age=3600`).
  Rotating a link without deleting the photo is not supported.
- Deleting a user moves `users/{email}` to `deleted_users/`, so their links start returning `404`.

### Keeping tokens out of logs

Anything that records the token hands the photo to whoever can read it. This is handled in two places, and
both are covered by tests:

1. The on-disk file name is a separate UUID, **not** the token, because `utils::filesystem` logs every path it
   reads or writes at DEBUG.
2. The request logger (`TraceLayer` in `main.rs`) masks tokens in the logged URI
   (`photos::redact_photo_tokens`), so `RUST_LOG=debug` logs `/api/v1/public/photos/<redacted>`.

Not covered by the application: **reverse-proxy / ingress access logs** (for example Traefik) record the request
path, so tokens appear there. Treat access-log retention accordingly.

## Part assignment (planned)

Not implemented. Assigning a photo to a specific car part is meant to build on the current model without a data
migration:

- **Data:** `partName` already exists on every photo (always `null`). Parts are identified by **name**, the same
  string used in `parts.selectedParts[].name` and as the key of `calculations` / `part-total:<Name>` in the
  calculation document (for example `"Hood"`).
- **API:** add `PATCH /api/v1/user/calc-photos/{calculationId}/{photoId}` with body `{ "partName": "Hood" }`
  (or `null` to detach). The server should check that the name is in the saved calculation's
  `parts.selectedParts` (or accept any name while the calculation is unsaved) and bump the manifest's
  `updatedAt`. The upload endpoint could optionally accept a `partName` field too.
- **Removing a part:** when a part is removed from the calculation, its photos should fall back to
  "whole calculation" (`partName = null`), not be deleted. The client already knows when parts change.
- **UI:**
  - a camera button on each selected part in the body-parts tab and on its row on the Finalize tab, opening the
    same `PhotosModal` pre-filtered to that part (and defaulting new uploads to it);
  - a part filter/chip row inside `PhotosModal`, plus a way to move a photo between parts;
  - a small photo-count badge next to parts that have photos.
- **Output:** photos with a `partName` can be grouped under that part when photos are added to PDFs.

## Photos in PDFs (not implemented)

Calculation JSON is sent to the PDF service by the web client (`generate_pdf_table`) and the MCP flow
(`mcp/pdf.rs`). Because permalinks need no auth, the template could reference `<img src=".../public/photos/…">`
as long as the PDF service can reach the backend's URL. Remember that MCP PDF caching hashes the request
(include the photo ids), and that the PDF service is memory-constrained (see `known-issues.md`).

## Known limitations and follow-ups

- **Admin export / `autolab check`:** `GET /admin/export_user_data/{email}` zips the whole user directory in
  memory, so it now includes photos and can get large. Left unchanged.
- **Storage:** about 0.5 MB x 15 per calculation. The dev PVC is 500 Mi, so photos can fill it quickly there.
- **No thumbnails:** the grid loads the downscaled photos themselves (lazy). Server-side thumbnails would need an
  image-processing dependency.
- **Link rotation / expiry** and a **per-user photo quota** are not implemented.
- The photo list is not part of the calculation document, so it is not covered by calculation revisions or Undo.
