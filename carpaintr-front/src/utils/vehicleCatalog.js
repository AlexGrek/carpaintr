// Helpers for matching free-text make/model input against catalog keys
// (catalog keys are display names such as "Land Rover", "CX 5"; legacy
// lowercase slugs such as "land-rover" still match).

/** Case/punctuation-insensitive form: "Land Rover", "land-rover" -> "landrover". */
export const normalizeKey = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Display form of a catalog key. Current keys ("Land Rover", "BMW", "CX 5") are
 * already display names and pass through; legacy lowercase slugs are formatted:
 * "land-rover" -> "Land-Rover", "cx-5" -> "CX-5".
 */
export const formatModelName = (name) => {
  if (/[A-Z]/.test(name)) return name;
  return name.replace(/\b[a-z0-9]+\b/gi, (word) => {
    if (/^[a-z]+$/.test(word) && word.length > 2) {
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }
    return word.toUpperCase();
  });
};

/** Catalog key for typed text ignoring case and separators, or null. */
export const findCatalogKey = (text, keys = []) => {
  const needle = normalizeKey(text);
  if (!needle) return null;
  return keys.find((k) => normalizeKey(k) === needle) ?? null;
};

/** Autocomplete options ({label, value}) for a list of catalog keys. */
export const toSuggestions = (keys = []) =>
  [...keys]
    .sort((a, b) => a.localeCompare(b))
    .map((key) => ({ label: formatModelName(key), value: key }));

/** Filter for AutoComplete: case-insensitive, ignores spaces/dashes. */
export const suggestionMatches = (query, item) => {
  const needle = normalizeKey(query);
  return (
    !needle ||
    normalizeKey(item.value).includes(needle) ||
    normalizeKey(item.label).includes(needle)
  );
};

/**
 * Catalog euro class of the typed make/model when it differs from the chosen
 * class, else null. `models` is the make's catalog ({modelKey: {euro_class}}).
 */
export const euroClassMismatch = (modelText, carClass, models = {}) => {
  if (!carClass) return null;
  const key = findCatalogKey(modelText, Object.keys(models));
  const expected = key ? models[key]?.euro_class : null;
  return expected && expected !== carClass ? expected : null;
};

/**
 * Catalog body types of the typed make/model when the chosen body type is not
 * among them, else null (also null when the catalog lists none).
 */
export const bodyTypeMismatch = (modelText, bodyType, models = {}) => {
  if (!bodyType) return null;
  const key = findCatalogKey(modelText, Object.keys(models));
  const expected = key ? models[key]?.euro_body_types : null;
  return Array.isArray(expected) && expected.length > 0 && !expected.includes(bodyType)
    ? expected
    : null;
};
