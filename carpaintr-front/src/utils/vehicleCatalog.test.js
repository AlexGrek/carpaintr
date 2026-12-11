import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bodyTypeMismatch,
  euroClassMismatch,
  findCatalogKey,
  formatModelName,
  suggestionMatches,
  toSuggestions,
} from "./vehicleCatalog.js";

describe("findCatalogKey", () => {
  const makes = ["land-rover", "mazda", "alfa-romeo"];
  it("matches ignoring case and separators", () => {
    assert.equal(findCatalogKey("MAZDA", makes), "mazda");
    assert.equal(findCatalogKey("Land Rover", makes), "land-rover");
    assert.equal(findCatalogKey("  alfaromeo ", makes), "alfa-romeo");
  });
  it("does not match partial or unknown input", () => {
    assert.equal(findCatalogKey("maz", makes), null);
    assert.equal(findCatalogKey("", makes), null);
    assert.equal(findCatalogKey("bmw", makes), null);
  });
});

describe("display-name catalog keys", () => {
  const makes = ["Land Rover", "BMW", "Rolls Royce"];
  it("matches typed text and passes display names through unchanged", () => {
    assert.equal(findCatalogKey("land-rover", makes), "Land Rover");
    assert.equal(findCatalogKey("bmw", makes), "BMW");
    assert.equal(findCatalogKey("rollsroyce", makes), "Rolls Royce");
    assert.equal(formatModelName("BMW"), "BMW");
    assert.equal(formatModelName("GLA"), "GLA");
    assert.equal(formatModelName("Mazda3"), "Mazda3");
    assert.equal(formatModelName("Land Rover"), "Land Rover");
  });
});

describe("suggestions", () => {
  const items = toSuggestions(["mazda3", "cx-5", "mx-5"]);
  it("sorts and formats labels, keeps catalog key as value", () => {
    assert.deepEqual(items.map((i) => i.value), ["cx-5", "mazda3", "mx-5"]);
    assert.equal(formatModelName("cx-5"), "CX-5");
    assert.equal(items[1].label, "MAZDA3");
  });
  it("filters case-insensitively ignoring separators", () => {
    const hit = (q) => items.filter((i) => suggestionMatches(q, i)).map((i) => i.value);
    assert.deepEqual(hit("CX"), ["cx-5"]);
    assert.deepEqual(hit("cx 5"), ["cx-5"]);
    assert.deepEqual(hit("5"), ["cx-5", "mx-5"]);
    assert.deepEqual(hit(""), ["cx-5", "mazda3", "mx-5"]);
  });
});

describe("euroClassMismatch", () => {
  const models = { "cx-5": { euro_class: "SUV 1" }, mazda3: { euro_class: "C" } };
  it("returns the catalog class when the chosen class differs", () => {
    assert.equal(euroClassMismatch("CX 5", "C", models), "SUV 1");
    assert.equal(euroClassMismatch("Mazda3", "D", models), "C");
  });
  it("is null when classes agree or nothing can be compared", () => {
    assert.equal(euroClassMismatch("mazda3", "C", models), null);
    assert.equal(euroClassMismatch("mazda3", null, models), null);
    assert.equal(euroClassMismatch("unknown", "C", models), null);
    assert.equal(euroClassMismatch("", "C", models), null);
  });
});

describe("bodyTypeMismatch", () => {
  const models = {
    mazda3: { euro_body_types: ["hatchback 5 doors", "sedan"] },
    empty: { euro_body_types: [] },
  };
  it("returns catalog body types when the chosen one is not listed", () => {
    assert.deepEqual(bodyTypeMismatch("Mazda 3", "wagon", models), [
      "hatchback 5 doors",
      "sedan",
    ]);
  });
  it("is null when listed or not comparable", () => {
    assert.equal(bodyTypeMismatch("mazda3", "sedan", models), null);
    assert.equal(bodyTypeMismatch("mazda3", null, models), null);
    assert.equal(bodyTypeMismatch("empty", "sedan", models), null);
    assert.equal(bodyTypeMismatch("unknown", "sedan", models), null);
  });
});
