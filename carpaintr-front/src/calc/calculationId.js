// Calculation photos are stored under the calculation's `calculationId`. Documents saved before
// that field existed have none, and generating a random one on every load would orphan their
// photos. Derive a stable id from the saved file name instead.

/** Longest id the photos API accepts. */
const MAX_ID_LENGTH = 128;

/**
 * Stable calculationId for a legacy saved document, or null when it was never saved.
 * Result matches the backend's `[A-Za-z0-9_-]{8,128}` rule.
 */
export function legacyCalculationId(document) {
  const stem = String(document?.car?.storeFileName ?? "")
    .replace(/\.json$/i, "")
    .replace(/[^A-Za-z0-9_-]/g, "");
  return stem ? `legacy-${stem}`.slice(0, MAX_ID_LENGTH) : null;
}
