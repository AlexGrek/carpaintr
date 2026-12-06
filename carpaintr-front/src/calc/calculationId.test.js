import assert from "node:assert/strict";
import test from "node:test";
import { legacyCalculationId } from "./calculationId.js";

const VALID = /^[A-Za-z0-9_-]{8,128}$/;

test("derives a stable id from the saved file name", () => {
  const document = { car: { storeFileName: "volkswagen_golf_2020_2026-12-06T17_35_09_520Z.json" } };
  const id = legacyCalculationId(document);
  assert.equal(id, "legacy-volkswagen_golf_2020_2026-12-06T17_35_09_520Z");
  assert.equal(legacyCalculationId(document), id);
  assert.match(id, VALID);
});

test("returns null for documents that were never saved", () => {
  assert.equal(legacyCalculationId({ car: {} }), null);
  assert.equal(legacyCalculationId({ car: { storeFileName: null } }), null);
  assert.equal(legacyCalculationId({}), null);
  assert.equal(legacyCalculationId(undefined), null);
  assert.equal(legacyCalculationId({ car: { storeFileName: ".json" } }), null);
});

test("strips characters the photos API would reject", () => {
  const id = legacyCalculationId({ car: { storeFileName: "../../a b/c.d%20e.json" } });
  assert.equal(id, "legacy-abcd20e");
  assert.match(id, VALID);
});

test("never exceeds the maximum id length", () => {
  const id = legacyCalculationId({ car: { storeFileName: `${"x".repeat(500)}.json` } });
  assert.equal(id.length, 128);
  assert.match(id, VALID);
});
