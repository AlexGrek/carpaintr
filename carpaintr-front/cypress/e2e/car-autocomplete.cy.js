// calc2 "Additional info": free-text brand/model fields autocomplete from the
// catalog (case-insensitive) and warn when the typed car contradicts the
// selected class / body type. Real API, no mocking.
const MAKE = '[data-testid="calc-car-make-input"]';
const MODEL = '[data-testid="calc-car-model-input"]';

// RSuite may put the test id on the <input> itself or on a wrapper
const inputOf = (selector) =>
  cy
    .get(selector)
    .then(($el) => cy.wrap($el.is("input") ? $el : $el.find("input").first()));

const typeInto = (selector, text) => inputOf(selector).clear().type(text);

// Catalog keys are slugs ("land-rover") or display names ("Land Rover"); find
// an element by test id ignoring case and separators so the spec holds for both.
const squash = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const byKey = (prefix, key, options = {}) =>
  cy
    .get(`[data-testid^="${prefix}"]`, options)
    .filter(
      (_, el) =>
        el.getAttribute("data-testid").startsWith(prefix) &&
        squash(el.getAttribute("data-testid").slice(prefix.length)) === squash(key),
    );
const makeOption = (key) => byKey("calc-car-make-input-option-", key);
const modelOption = (key) => byKey("calc-car-model-input-option-", key);

// BMW X5 → class "SUV 3", body type "suv 5 doors"; reveals "Additional info"
const reachAdditionalInfo = () => {
  cy.visit("/app/calc2");
  cy.getByTestId("calc-main-create-by-brand-button", { timeout: 20000 }).click();
  cy.getByTestId("calc-car-select-stage", { timeout: 20000 }).should("be.visible");
  byKey("calc-vehicle-make-select-option-", "bmw", { timeout: 20000 }).click();
  byKey("calc-vehicle-model-select-option-", "x5", { timeout: 20000 }).click();
  cy.get('[data-testid^="calc-vehicle-body-type-select-option-"]').first().click();
  cy.getByTestId("calc-vehicle-year-select").click();
  cy.get(".rs-picker-select-menu-item").first().click();
  cy.getByTestId("calc-car-make-input", { timeout: 20000 }).should("exist");
};

describe("Car make/model autocomplete in calc2", () => {
  before(() => {
    cy.ensureSeedUserLicensed();
  });

  beforeEach(() => {
    cy.loginAsSeedUser();
    reachAdditionalInfo();
  });

  it("suggests catalog makes case-insensitively and ignoring separators", () => {
    typeInto(MAKE, "MAZ");
    makeOption("mazda").should("be.visible");
    makeOption("bmw").should("not.exist");

    typeInto(MAKE, "land rov");
    makeOption("land-rover").should("be.visible");

    typeInto(MAKE, "mAzDa");
    makeOption("mazda").first().click();
    inputOf(MAKE).invoke("val").should("match", /^mazda$/i);
  });

  it("loads the models of a matched make and suggests them", () => {
    cy.intercept("GET", /\/api\/v1\/user\/carmodels\/mazda$/i).as("mazdaModels");

    typeInto(MAKE, "MAZDA");
    cy.wait("@mazdaModels").its("response.statusCode").should("eq", 200);

    typeInto(MODEL, "cx 5");
    modelOption("cx-5").should("be.visible");

    typeInto(MODEL, "MAZDA");
    modelOption("mazda3").first().should("be.visible").click();
    inputOf(MODEL).invoke("val").should("match", /^mazda-?3$/i);
  });

  it("offers no model suggestions when the make is not in the catalog", () => {
    typeInto(MAKE, "Zzzmobile");
    typeInto(MODEL, "x");
    cy.get('[data-testid^="calc-car-model-input-option-"]').should("not.exist");
  });

  it("warns when the typed model's catalog class and body type differ from the selection", () => {
    // Selection is BMW X5 (SUV 3, suv 5 doors): consistent, no warnings
    cy.getByTestId("calc-car-class-mismatch-warning").should("not.exist");
    cy.getByTestId("calc-car-body-type-mismatch-warning").should("not.exist");

    // Mazda3 is class C with hatchback/sedan bodies
    typeInto(MAKE, "Mazda");
    typeInto(MODEL, "Mazda 3");
    cy.getByTestId("calc-car-class-mismatch-warning", { timeout: 20000 })
      .should("be.visible")
      .and("contain.text", "SUV 3")
      .and("contain.text", "C");
    // Body types are localized in the UI, so only check that the warning shows
    cy.getByTestId("calc-car-body-type-mismatch-warning").should("be.visible");

    // Back to a consistent car: warnings disappear
    typeInto(MAKE, "BMW");
    typeInto(MODEL, "X5");
    cy.getByTestId("calc-car-class-mismatch-warning").should("not.exist");
    cy.getByTestId("calc-car-body-type-mismatch-warning").should("not.exist");
  });

  it("does not warn for a car that is not in the catalog", () => {
    typeInto(MAKE, "Zzzmobile");
    typeInto(MODEL, "Foo 9000");
    cy.getByTestId("calc-car-class-mismatch-warning").should("not.exist");
    cy.getByTestId("calc-car-body-type-mismatch-warning").should("not.exist");
  });
});
