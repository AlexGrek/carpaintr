# API Documentation

**Base URL:** `/api/v1`
**Backend Port:** `8080` (default; override with the `PORT` env var)

All protected endpoints require `Authorization: Bearer <token>` header.

---

## Authentication Flow

1. `POST /api/v1/register` — create account (returns empty body)
2. `POST /api/v1/login` — get JWT token
3. `POST /api/v1/license_upload` — upload license file (or admin generates one)
4. Access `/api/v1/user/*` endpoints with JWT + valid license

---

## Middleware Layers

| Layer | Applies to |
|-------|-----------|
| `jwt_auth` | All protected routes |
| `admin_check` | `/admin/*` routes |
| `license_expiry` | `/user/*`, `/editor/*`, company info, calc routes |

---

## Public Endpoints

### `GET /api/v1/health`
Liveness/readiness check. No authentication required. Used by Kubernetes probes.

**Response:** `200 OK` (empty body)

---

### `POST /api/v1/register`
Create a new user account.

**Request:**
```json
{
  "email": "user@example.com",
  "password": "secret",
  "invite": ""
}
```

**Response:** `200 OK` (empty body)

---

### `POST /api/v1/login`
Authenticate and receive JWT token.

**Request:**
```json
{ "email": "user@example.com", "password": "secret" }
```

**Response:**
```json
{ "token": "<jwt>" }
```

---

### `GET /api/v1/public/photos/{token}`
Permalink to a calculation photo; the unguessable token in the URL is the credential. No authentication.
See [Calculation Photo Endpoints](#calculation-photo-endpoints).

---

## License Endpoints

Auth: **JWT required**

### `GET /api/v1/license`
Get current active license details.

**Response:**
```json
{
  "claims": { "sub": "user@example.com", "exp": 1234567890, "level": "Basic" },
  "expiration_date": "2026-01-01T00:00:00Z",
  "days_left": 90,
  "level": "Basic"
}
```

---

### `GET /api/v1/getlicenses`
List all license filenames for the authenticated user.

**Response:** `["license1.license", "license2.jwt"]`

---

### `GET /api/v1/getactivelicense`
Check for an active (non-expired) license.

**Response:**
```json
{
  "has_active_license": true,
  "license": { /* LicenseData or null */ }
}
```

---

### `GET /api/v1/mylicenses`
Get full data for all user license files.

**Response:** Array of `LicenseData` objects.

---

### `POST /api/v1/license_upload`
Upload a license file.

**Request:** Multipart form, field name `license`, extension `.license` or `.jwt`.

**Validation:** JWT signature verified, email must match authenticated user, expiry checked.

**Response:** JSON string message.

---

## User / Company Endpoints

Auth: **JWT + license**

### `GET /api/v1/getcompanyinfo`
Get company profile. Creates default if none exists.

**Response:**
```json
{
  "email": "user@example.com",
  "license": null,
  "company_name": "My Company",
  "company_addr": "",
  "current_time": "2026-03-23T00:00:00Z",
  "lang_ui": "ua",
  "lang_output": "ua",
  "pricing_preferences": {
    "preferred_currency": "UAH",
    "norm_price": { "amount": 0, "currency": "UAH" },
    "norm_rates": [{ "id": "paint", "name": "Painting", "amount": 900 }]
  }
}
```

---

### `POST /api/v1/updatecompanyinfo`
Update company profile.

**Request:** Same structure as `GET /getcompanyinfo` response.

`norm_price` is the base hourly rate. `norm_rates` is an optional, unbounded list
of additional named rates (unique stable `id`, `name`, non-negative numeric
`amount`), all in the base rate's currency. Existing profiles default to `[]`.
Calc2 copies these rates into `normRates` in the saved calculation and stores
part/table selections in `normRateOverrides`. Pricing inherits table → part →
base; material, processor-specific and manually edited row prices are preserved.
Calculation rate edits do not change the company defaults.

**Response:** Updated `CompanyInfo` object.

---

## Notification Endpoints

Auth: **JWT required** (no license check)

### `GET /api/v1/notifications`
List all notifications for the authenticated user.

**Response:**
```json
[
  {
    "id": "abc123",
    "email": "user@example.com",
    "title": "Your license expires soon",
    "body": "Renew before 2026-04-01",
    "read": false,
    "timestamp": "2026-03-20T10:00:00Z"
  }
]
```

---

### `GET /api/v1/notifications/unread-count`
Count unread notifications.

**Response:** `{ "count": 3 }`

---

### `PATCH /api/v1/notifications/{id}/read`
Mark a notification as read.

**Response:** Updated `Notification` object.

---

## Support Endpoints

Auth: **JWT required**

### `POST /api/v1/user/support_request_submit`
Submit a new support ticket.

**Request:**
```json
{
  "title": "Issue title",
  "description": "Detailed description",
  "req_type": "bug",
  "contacts": { "phone": "+380..." },
  "attachments": ["attachment-id-1"]
}
```

**Response:** Created `SupportRequest` object (with auto-generated `id` and `timestamp`).

---

### `GET /api/v1/user/support_requests`
List all support tickets for the authenticated user.

**Response:** Array of `SupportRequest` objects.

---

### `GET /api/v1/user/support_request?email=<email>&id=<id>`
Get a specific support ticket (must belong to authenticated user).

---

### `POST /api/v1/user/support_message?email=<email>&id=<id>`
Add a message to a support ticket. `is_support_response` is forced to `false`.

**Request:**
```json
{ "text": "My reply", "resolved": false }
```

---

### `POST /api/v1/support_frontend_failure`
Report a frontend error.

**Request:**
```json
{
  "component": "CalcWizard",
  "message": "Cannot read property...",
  "app_version": "1.2.3"
}
```

**Response:** `200 OK` (empty)

---

## Attachment Endpoints

Auth: **JWT required**

### `POST /api/v1/user/attach`
Upload a file attachment (multipart).

**Response:**
```json
{
  "id": "uuid",
  "file_name": "photo.jpg",
  "file_path": "obfuscated/path",
  "owner_user_email": "user@example.com",
  "size": 204800,
  "is_public": false
}
```

---

### `GET /api/v1/user/attachment/{id}`
Download an attachment. Admins can access any; users only their own.

**Response:** Binary file with `Content-Type` and `Content-Disposition` headers.

---

### `GET /api/v1/user/attachment_meta/{id}`
Get attachment metadata without downloading.

**Response:** Attachment handle object (same structure as upload response).

---

### `GET /api/v1/user/attachment_list`
List all attachments for the authenticated user.

**Response:** Array of attachment handle objects.

---

## Calculation / Data Endpoints

Auth: **JWT + license**

### `GET /api/v1/user/carmakes`
List all car manufacturers. Names are display names (the `data/common/cars/<Make>.yaml` file name), e.g. `"Land Rover"`, `"BMW"`.

**Response:** `["Toyota", "BMW", "Land Rover", ...]`

---

### `GET /api/v1/user/carmodels/{maker}`
Get all models for a manufacturer.

**Path:** `maker` is matched against the make list ignoring case and separators, so `Land%20Rover`, `land-rover` and `landrover` are equivalent. Unknown makes return 404.

**Response:** Parsed YAML car data, keyed by model display name (`"3 Series"`, `"CX 5"`, ...).

---

### `GET /api/v1/user/carparts/{class}/{body_type}`
Get car parts for a class/body-type from the T1 table.

**Response:** Array of `CarPart` objects.

---

### `GET /api/v1/user/carparts_t2/{class}/{body_type}`
Get T2 subcomponents for a class/body-type.

**Response:** Array of parsed T2 entries.

---

### `GET /api/v1/user/all_parts`
Get all unique part names from the T1 table.

**Response:** `["bumper_front", "hood", ...]`

---

### `GET /api/v1/user/all_parts_t2`
Get all T2 subcomponents.

**Response:**
```json
{ "data": [...], "errors": [] }
```

---

### `GET /api/v1/user/list_repair_types`
Get all repair type categories.

**Response:** Array of repair type strings.

---

### `GET /api/v1/user/lookup_all_tables?car_class=<>&car_type=<>&part=<>`
Lookup parts across all repair tables by class, body type, and part name.

**Response:** Array of matching rows.

---

### `GET /api/v1/user/lookup_all_tables_all?part=<>`
Lookup parts across all tables regardless of car class/type.

**Response:** Array of matching rows.

---

### `GET /api/v1/user/list_class_body_types`
Get car class → body type mapping (YAML).

**Response:** Plain text YAML.

---

### `GET /api/v1/user/season`
Get current season data from `global/seasons.yaml`.

**Response:** Season object.

---

### `GET /api/v1/user/global/{path}`
Read a global configuration file (from `global/` directory).

**Response:** Plain text file content.

---

## Calculation Persistence Endpoints

Auth: **JWT + license**

### `POST /api/v1/user/calculationstore`
Save a calculation.

**Request:**
```json
{
  "car": {
    "make": "Toyota",
    "model": "Corolla",
    "year": "2020",
    "car_class": "B",
    "body_type": "sedan",
    "license_plate": "AA1234BB",
    "vin": null,
    "notes": null,
    "store_file_name": null
  },
  "calculations": { /* calculation data */ }
}
```

**Response:** `{ "saved_file_path": "corolla_2020.json" }`

---

Calc2 additionally saves an additive `schemaVersion: 2` document. Storage
preserves `generatedCalculations`, addressed `cellOverrides`/`cellDrafts`,
`inputOverrides`, processor/lookup/file/pricing snapshots, active/inactive rows,
processing diagnostics, `calculationId`, `revision`, and `lastSavedRevision`.
`calculations`, `totalTables`, `categoryTables`, `grandTotal` and
`computedGrandTotal` contain the resolved snapshot. `car.year` remains a string.
The client serializes saves and applies response metadata without replacing
newer edits. See [calculation document contract](calculation-engine.md).

### `GET /api/v1/user/calculationstore?filename=<filename>`
Load a saved calculation by filename.

**Response:** Full `CarCalcData` object.

---

### `GET /api/v1/user/calculationstore/list`
List all saved calculations for the user.

**Response:** Array of file summary objects.

---

## Calculation Photo Endpoints

Auth: **JWT + license** for managing photos; **none** for viewing (see the permalink below).
Design, storage layout and the planned per-part assignment:
[photo-attachments.md](photo-attachments.md).

A calculation can carry up to **15 photos** (JPEG, PNG or WebP, max **10 MiB** each). They are keyed by the
calculation's top-level `calculationId` (a client-generated UUID that exists before the first save), so photos
can be added before the calculation is saved. `calculationId` must match `[A-Za-z0-9_-]{8,128}`, otherwise
`400`. Each user has a separate photo space: the same `calculationId` under another account is a different,
empty set.

Photo object:
```json
{
  "id": "9f2c…64 hex chars…",
  "fileName": "IMG_0001.jpg",
  "contentType": "image/jpeg",
  "size": 204800,
  "createdAt": "2026-12-06T17:35:09.520Z",
  "partName": null,
  "url": "/api/v1/public/photos/9f2c…"
}
```
`id` is a 256-bit random token and the secret in the permalink `url`. `partName` is reserved for assigning a
photo to a car part and is always `null` for now.

### `GET /api/v1/user/calc-photos/{calculationId}`
List the photos of a calculation (empty list if it has none).

**Response:** `{ "photos": [ <photo> ], "max": 15, "saved": false }`. `saved` becomes `true` once the owning
calculation has been saved.

---

### `POST /api/v1/user/calc-photos/{calculationId}`
Upload one photo (multipart). Fields: `file` (required) and `storeFileName` (optional, the saved calculation's
file name if it has one, used to link the photos to the saved calculation immediately).

The format is detected from the file's bytes, not from the declared type or name. The web client downscales to
at most 1920 px before uploading; the server does not resize.

**Response:** `201 Created` with the photo object.

| Status | Reason |
|--------|--------|
| `400` | Invalid `calculationId`, missing/empty `file`, malformed multipart |
| `409` | The calculation already has 15 photos |
| `413` | Photo larger than 10 MiB |
| `415` | Not a JPEG, PNG or WebP image (SVG, HTML, GIF, … are rejected) |

---

### `DELETE /api/v1/user/calc-photos/{calculationId}/{photoId}`
Delete a photo. This also **revokes its permalink**.

**Response:** `204 No Content`; `404` if the photo does not exist.

---

### `GET /api/v1/public/photos/{token}` (no auth)
Permalink to a photo: the URL **is** the secret. Anyone who has it can view the photo, with no
`Authorization` header, so it works in `<img src>`, in emails and (later) in PDFs. `{token}` is the photo's
`id`. Unknown, malformed and revoked tokens all return the same plain `404`.

**Response:** the image bytes with `Content-Type: image/jpeg|png|webp`, `Content-Disposition: inline`,
`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` and
`Cache-Control: public, max-age=3600` (a deleted photo can stay visible in browser caches for up to an hour).

---

## Calculation Output Endpoints

Auth: **JWT + license**

### `POST /api/v1/user/generate_pdf_table`
Generate a PDF from calculation data.

**Request:**
```json
{
  "custom_template_content": null,
  "template_name": "default",
  "calculation": { /* calculation JSON */ },
  "metadata": { /* template metadata */ }
}
```

**Response:** PDF binary (`Content-Type: application/pdf`, `Content-Disposition: attachment`).

---

### `POST /api/v1/user/generate_html_table`
Generate an HTML table from calculation data (same request as PDF).

**Response:** HTML text (`Content-Type: text/plain`, `Content-Disposition: attachment`).

---

## Plugin / Template Endpoints

Auth: **JWT + license**

### `GET /api/v1/user/processors_bundle`
Get all JavaScript processor plugins bundled into one file.

**Response:** `Content-Type: text/javascript` — `exports.default = [...]`

---

### `GET /api/v1/user/list_templates`
List available HTML templates.

**Response:** `["default.html", "custom.html"]`

---

### `GET /api/v1/user/list_samples`
List available calculation samples.

**Response:** Array of sample filenames.

---

### `GET /api/v1/user/get_template/{path}`
Read an HTML template file.

**Response:** HTML text content.

---

### `GET /api/v1/user/get_sample/{path}`
Read a sample calculation file.

**Response:** JSON content.

---

## Editor Endpoints

Auth: **JWT + license**

### `GET /api/v1/editor/list_user_files`
List user's editable files with version history metadata.

**Response:** Array of file metadata objects (include git commit info).

---

### `GET /api/v1/editor/list_common_files`
List common/shared editable files.

**Response:** Array of file metadata objects.

---

### `GET /api/v1/editor/all_tables_headers`
Get column headers from all CSV tables.

**Response:** `{ "table_name": ["col1", "col2", ...], ... }`

---

### `GET /api/v1/editor/read_user_file/{path}`
Read a user file.

**Response:** Plain text / YAML / CSV content.

---

### `GET /api/v1/editor/validate_user_file/{path}`
Validate a CSV file for structural issues.

**Response:** Validation error report. (Only `.csv` files supported.)

---

### `GET /api/v1/editor/fix_user_file/{path}`
Auto-fix CSV issues and commit the fix.

**Response:** Fix report object.

---

### `POST /api/v1/editor/upload_user_file/{path}`
Upload or overwrite a user file. Creates a git commit.

**Request:** Multipart file upload.

**Response:** JSON success message.

---

### `DELETE /api/v1/editor/delete_user_file/{path}`
Delete a user file. Creates a git commit.

**Response:** String message.

---

### `GET /api/v1/editor/read_common_file/{path}`
Read a shared/common file.

**Response:** Plain text content.

---

### `GET /api/v1/editor/list_commits`
List git commits for the user's file repository.

**Response:** Array of commit objects.

---

### `POST /api/v1/editor/revert_commit`
Revert to a previous commit. Clears all caches.

**Request:**
```json
{ "commit_hash": "last" }
```
Use `"last"` for the most recent commit, or provide a specific hash.

**Response:** Revert result object.

---

## Admin Endpoints

Auth: **JWT + admin role** (email must be in `admins.txt`)

### `GET /api/v1/admin/check_admin_status`
Verify admin status.

**Response:** `{ "is_admin": true }`

---

### `GET /api/v1/admin/listusers`
List all registered user emails.

**Response:** `["user1@example.com", "user2@example.com"]`

---

### `POST /api/v1/admin/impersonate`
Generate a JWT token for another user.

**Request:**
```json
{ "action": "impersonate", "email": "target@example.com" }
```

**Response:** `{ "token": "<jwt>" }`

---

### `GET /api/v1/admin/logs?lines=<n>`
Get the last N lines from the application log.

**Response:** Array of log line strings.

---

### `GET /api/v1/admin/logs_frontend?lines=<n>`
Get the last N lines from the frontend failure log.

**Response:** Array of log line strings.

---

### `GET /api/v1/admin/cache_status`
Get current cache statistics.

**Response:** Cache size/stats object.

---

### `POST /api/v1/admin/cache_clear_all`
Clear all in-memory caches.

**Response:** `{ "cache_invalidated": true }`

---

### `POST /api/v1/admin/users/bulk`
Create many user accounts in one request. Skips emails that already exist.

**Request:**
```json
{
  "users": [
    { "email": "user1@example.com", "password": "test1" },
    { "email": "user2@example.com", "password": "test2" }
  ]
}
```

**Response:**
```json
{
  "created": ["user1@example.com"],
  "skipped": ["user2@example.com"]
}
```

---

### `POST /api/v1/admin/manageuser`
Delete a user or change their password.

**Request (delete):**
```json
{ "action": "delete", "email": "user@example.com" }
```

**Request (change password):**
```json
{ "action": "change_pass", "email": "user@example.com", "data": "newpassword" }
```

**Response:** `200 OK` (empty)

---

### `POST /api/v1/admin/license/generate`
Generate a license for a user (saves to their license directory).

**Request (by days):**
```json
{ "email": "user@example.com", "days": 365, "level": "Basic" }
```

**Request (by date):**
```json
{ "email": "user@example.com", "expiry_date": "2027-01-01T00:00:00Z", "level": "Basic" }
```

`level` is optional (default: `"Basic"`). Uses an **untagged enum** — send JSON directly without variant tags.

**Response:** String message.

---

### `POST /api/v1/admin/license/invalidate/{email}`
Invalidate the cached license for a user.

**Response:** String message.

---

### `GET /api/v1/admin/license/list/{user_email}`
List all license files for a user.

**Response:** Array of license filenames.

---

### `GET /api/v1/admin/license/{user_email}/{license_filename}`
Read the raw JWT content of a license file.

**Response:** Plain text JWT token.

---

### `DELETE /api/v1/admin/license/{user_email}/{license_filename}`
Delete a license file. Invalidates the user's license cache.

**Response:** `200 OK` (empty)

---

### `POST /api/v1/admin/invite/generate`
Generate an invitation code.

**Request:**
```json
{
  "evaluation_license_type": "Basic",
  "evaluation_license_duration_days": 30,
  "usage_policy": "UseOnce"
}
```

`usage_policy` options: `"UseOnce"`, `"UseForever"`, `{ "UseUpToCertainLimit": 5 }`

**Response:** `Invite` object.

---

### `GET /api/v1/admin/invite/list`
List all active invitations.

**Response:** Array of `Invite` objects.

---

### `GET /api/v1/admin/invite/list_archived`
List all archived invitations.

**Response:** Array of `Invite` objects.

---

### `GET /api/v1/admin/export_user_data/{user_email}`
Export a user's personal directory as a ZIP archive.

**Response:** ZIP binary (`Content-Type: application/zip`, filename: `user_export_<email>.zip`).

---

### `GET /api/v1/admin/last_visit/{user_email}`
Get the last recorded visit time for a user. Updated on every authenticated request the user makes (see `jwt_auth_middleware`), stored in a dedicated `last_visit` Sled tree keyed by email.

**Response:**
```json
{
  "email": "user@example.com",
  "last_visit": "2026-09-16T12:34:56.789Z"
}
```
`last_visit` is `null` if the user has never made an authenticated request.

---

### `GET /api/v1/admin/last_visit/recent?limit=10`
Get the most recently active users, most recent first. `limit` is optional (default `10`).

**Response:**
```json
[
  { "email": "user@example.com", "last_visit": "2026-09-16T12:34:56.789Z" },
  { "email": "other@example.com", "last_visit": "2026-09-16T11:02:10.123Z" }
]
```
Users who have never made an authenticated request are excluded (they have no entry in the `last_visit` tree).

---

### `POST /api/v1/admin/trigger_list_class_body_types_rebuild_global`
Rebuild the car class → body type mapping from the T1 table.

**Response:** `HashMap<String, Vec<String>>` mapping.

---

### `GET /api/v1/admin/support_all`
List all support tickets across all users.

**Response:** Array of `SupportRequest` objects.

---

### `GET /api/v1/admin/support_unresponded`
List support tickets with no admin response.

**Response:** Array of `SupportRequest` objects.

---

### `GET /api/v1/admin/support_get?email=<>&id=<>`
Get a specific support ticket by user email and ticket ID.

**Response:** `SupportRequest` object.

---

### `DELETE /api/v1/admin/support_delete?email=<>&id=<>`
Delete a support ticket (archived to `deleted_support_requests/`).

**Response:** `200 OK` (empty)

---

### `POST /api/v1/admin/support_message?email=<>&id=<>`
Add an admin message to a support ticket. `is_support_response` is set to `true`.

**Request:** `{ "text": "Admin reply", "resolved": true }`

**Response:** `200 OK` (empty)

---

### `GET /api/v1/admin/notifications`
List all notifications for all users.

**Response:** Array of `Notification` objects.

---

### `POST /api/v1/admin/notifications`
Create a notification for a user.

**Request:**
```json
{ "email": "user@example.com", "title": "Notice", "body": "Details here" }
```

**Response:** Created `Notification` object.

---

### `GET /api/v1/admin/attachment_list`
List all file attachments across all users.

**Response:** Array of attachment handle objects.

---

### Admin Editor Endpoints

### `GET /api/v1/admin/editor/list_files`
List all global admin-managed files.

**Response:** Array of file metadata objects.

---

### `GET /api/v1/admin/editor/read_file/{path}`
Read a global file (path uses `/` separators, URL encoded).

**Response:** Plain text content.

---

### `POST /api/v1/admin/editor/upload_file/{path}`
Upload/overwrite a global file.

**Request:** Multipart file upload.

**Response:** JSON success message.

---

### `DELETE /api/v1/admin/editor/delete_file/{path}`
Delete a global file.

**Response:** String message.

---

## Error Responses

All errors return a JSON body with an error message:

```json
{ "error": "Description of the error" }
```

| HTTP Status | Meaning |
|-------------|---------|
| `400` | Bad request / invalid input |
| `401` | Unauthorized (missing/invalid JWT, license expired or not found) |
| `403` | Forbidden (not admin, or accessing another user's resource) |
| `404` | Resource not found |
| `500` | Internal server error |

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `JWT_SECRET` | `supersecretjwtkey` | Signs user JWT tokens |
| `LICENSE_JWT_SECRET` | `licensejwtsecretkey` | Signs license tokens |
| `DATABASE_URL` | `data/sled_db` | Sled database path |
| `DATA_DIR_PATH` | `data` | Root data directory |
| `ADMIN_FILE_PATH` | `admins.txt` | Path to admin email list |
| `LOG_FILE_PATH` | `application.log` | Application log path |
| `PDF_GEN_URL_POST` | `localhost:5000/generate` | PDF service endpoint |
| `LICENSE_CACHE_SIZE` | `100` | Max cached licenses |


## MCP and saved PDFs

See [Autolab MCP](mcp.md) for tool schemas, interaction flow, OAuth and deployment.
The deployed dev MCP endpoint is **`https://autolab-dev.alexgr.space/mcp`**.
`POST /mcp` uses Streamable HTTP with OAuth access tokens or scoped MCP API keys;
application JWTs authenticate the management and owner-download routes below.

| Method | Path | Request / result |
|---|---|---|
| GET | `/api/v1/mcp/keys` | `{keys, mcp_url, scopes}`; key metadata, never secrets. |
| POST | `/api/v1/mcp/keys` | `{name, scopes?}` → `{id, key, name, expires_at, mcp_url}`. Secret shown once. |
| DELETE | `/api/v1/mcp/keys/{id}` | Revoke an owned API key. |
| GET | `/api/v1/mcp/connections` | Owned OAuth connections with names and scopes. |
| DELETE | `/api/v1/mcp/connections/{id}` | Revoke a connection and all its tokens. |
| POST | `/api/v1/mcp/authorize` | `{request}` previews consent; `{request, decision}` (approve or deny) → `{redirect}`. |
| POST | `/api/v1/pdfs` | Existing `GeneratePdfRequest` (calculation, metadata, template) → saved PDF metadata. Active license required. |
| GET | `/api/v1/pdfs` | Array of owned PDF metadata, newest first. |
| GET | `/api/v1/pdfs/{id}` | Owned PDF bytes, also available after share/license expiry. |
| POST | `/api/v1/pdfs/{id}/share` | Rotate public capability and renew 30-day expiry. Active license required. |
| DELETE | `/api/v1/pdfs/{id}/share` | Revoke public link while retaining owner download. |
| GET | `/public/pdfs/{token}` | Public bilingual download page; starts attachment download without navigating away. Same expiry/revocation as the file. |
| GET | `/public/pdfs/{token}.pdf` | Public PDF download without auth; 404 for invalid, expired or revoked links. |

PDF metadata fields: `document_id`, `filename`, `created_at`, `calculation_id`,
`revision`, `public_url` (direct PDF bytes), `public_page_url` (browser download page; both null when inactive), `download_url`, `expires_at`,
`revoked`. Times are Unix seconds. Saving an identical request returns the same
document. Omitted/null/blank order numbers default to `001` for saved/transient PDF and HTML generation, including custom templates. The existing transient PDF generation endpoints remain available.
MCP-managed calculation saves must include the last returned `lastSavedRevision`
and preserve `calculationId`; stale saves fail with HTTP 400.

Public OAuth endpoints: discovery at `/.well-known/oauth-protected-resource/mcp`
and `/.well-known/oauth-authorization-server`; JSON dynamic registration at
`POST /oauth/register` (201); redirecting `GET /oauth/authorize`; form-encoded
`POST /oauth/token` and `POST /oauth/revoke`. PKCE S256 and the configured `/mcp`
resource indicator are required. Registered HTTP loopback callbacks may select
an ephemeral port (RFC 8252); host, path and query must still match. HTTPS
callbacks match exactly. Token exchange requires the exact callback URI used
in the authorization request, including its selected port.

| Environment variable | Default | Purpose |
|---|---|---|
| `PUBLIC_BASE_URL` | `http://localhost:${FRONTEND_PORT:-3000}` | External origin for OAuth, MCP and public PDF URLs. HTTPS required except on loopback. |
| `MCP_ALLOWED_ORIGINS` | empty | Additional comma-separated exact origins permitted by MCP validation. |
