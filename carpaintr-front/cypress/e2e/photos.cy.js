// Calculation photos: header + camera button on every tab but the first, and the photo manager.
const USER = 28;
const MAX_PHOTOS = 15;

// Fixture with enough data to land directly on later tabs (same trick as norm-rates.cy.js).
const fixture = (calculationId) => ({
  calculationId,
  car: { make: "Volkswagen", model: "Golf", year: "2020", carClass: "B", bodyType: "sedan" },
  paint: { color: "White" },
  tableMode: "detailed",
  normRates: { base: 100, currency: "UAH", additional: [] },
  parts: { selectedParts: [{ name: "Hood", action: "repair" }] },
  calculations: {
    Hood: [{ name: "Painting", result: [{ name: "Paint hood", estimation: 2, priceSource: "norm", category: "paint" }] }],
  },
});

const newCalculationId = () => `photos-e2e-${Date.now()}-${Cypress._.random(1e6)}`;

const openCalculation = (stage = "paintSelectStage") => {
  const calculationId = newCalculationId();
  cy.loginAsSeedUser(USER);
  cy.window().then((win) => win.localStorage.setItem("unsaved_calculation", JSON.stringify(fixture(calculationId))));
  cy.visit(`/app/calc2?stage=${stage}`);
  cy.getByTestId("calc-main-resume-previous-button").should("be.visible");
  // CalcPage installs a history entry on mount; set the stage after that, before the wizard reads the URL.
  cy.window().then((win) => win.history.replaceState(null, "", `/app/calc2?stage=${stage}`));
  cy.getByTestId("calc-main-resume-previous-button").click();
  return cy.wrap(calculationId);
};

/** A real JPEG (decodable by the browser), so the downscale path runs. */
const makeJpeg = (win, width, height) => {
  const canvas = win.document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#d33");
  gradient.addColorStop(1, "#36c");
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  return Cypress.Buffer.from(canvas.toDataURL("image/jpeg", 0.9).split(",")[1], "base64");
};

const selectPhotos = (files) =>
  cy.getByTestId("calc-photos-file-input").selectFile(files, { force: true });

const jpegFile = (win, name, width = 640, height = 480) => ({
  contents: makeJpeg(win, width, height),
  fileName: name,
  mimeType: "image/jpeg",
});

describe("Calc2 photos", () => {
  before(() => cy.ensureSeedUserLicensed(USER));

  it("shows the car header with a camera button on every tab except the first", () => {
    openCalculation("tableStage");
    cy.getByTestId("calc-stage-header").should("be.visible");

    ["paintSelectStage", "bodyPartsSelectStage", "tableStage"].forEach((stage) => {
      cy.getByTestId(`calc-stage-tab-${stage}`).click();
      cy.getByTestId("calc-stage-header").should("be.visible");
      cy.getByTestId("calc-stage-header-title").should("have.text", "Volkswagen Golf");
      cy.getByTestId("calc-stage-header-year").should("have.text", "2020");
      cy.getByTestId("calc-photos-button").should("be.visible").and("not.be.disabled");
    });

    cy.getByTestId("calc-stage-tab-carSelectStage").click();
    cy.getByTestId("calc-car-select-stage").should("be.visible");
    cy.getByTestId("calc-stage-header").should("not.exist");
    cy.getByTestId("calc-photos-button").should("not.exist");
  });

  [1280, 320].forEach((width) => {
    it(`adds, shares and deletes a photo at ${width}px`, () => {
      cy.viewport(width, 900);
      openCalculation();

      cy.getByTestId("calc-photos-button").click();
      cy.getByTestId("calc-photos-modal").should("be.visible");
      cy.getByTestId("calc-photos-empty").should("be.visible");
      cy.getByTestId("calc-photos-counter").should("contain", `0 / ${MAX_PHOTOS}`);

      // 3000x2000 must be downscaled to 1920 on the longest side before upload.
      cy.window().then((win) => selectPhotos(jpegFile(win, "front-left.jpg", 3000, 2000)));
      cy.get('[data-testid^="calc-photo-tile-"]').should("have.length", 1);
      cy.getByTestId("calc-photos-counter").should("contain", `1 / ${MAX_PHOTOS}`);

      cy.get('[data-testid^="calc-photo-tile-"]').first().click();
      cy.getByTestId("calc-photo-viewer-image").should(($img) => {
        expect($img[0].naturalWidth, "downscaled width").to.eq(1920);
        expect($img[0].naturalHeight, "downscaled height").to.eq(1280);
      });

      // The permalink works with no Authorization header at all.
      cy.getByTestId("calc-photo-link-input")
        .invoke("val")
        .then((link) => {
          expect(link).to.match(/\/api\/v1\/public\/photos\/[0-9a-f]{64}$/);
          cy.request(link).then((response) => {
            expect(response.status).to.eq(200);
            expect(response.headers["content-type"]).to.eq("image/jpeg");
            expect(response.headers["x-content-type-options"]).to.eq("nosniff");
            expect(response.headers["referrer-policy"]).to.eq("no-referrer");
          });

          cy.getByTestId("calc-photo-delete-button").click();
          cy.getByTestId("calc-photo-delete-cancel-button").click();
          cy.getByTestId("calc-photo-delete-button").should("be.visible");
          cy.getByTestId("calc-photo-delete-button").click();
          cy.getByTestId("calc-photo-delete-confirm-button").click();
          cy.getByTestId("calc-photos-empty").should("be.visible");
          cy.getByTestId("calc-photos-counter").should("contain", `0 / ${MAX_PHOTOS}`);

          // Deleting revokes the link.
          cy.request({ url: link, failOnStatusCode: false }).its("status").should("eq", 404);
        });
    });
  });

  it("shows the photo count on the header badge and keeps photos across tabs and reloads", () => {
    openCalculation().then((calculationId) => {
      cy.getByTestId("calc-photos-count").should("not.exist");
      cy.getByTestId("calc-photos-button").click();
      cy.window().then((win) =>
        selectPhotos([jpegFile(win, "a.jpg"), jpegFile(win, "b.jpg"), jpegFile(win, "c.jpg")]),
      );
      cy.get('[data-testid^="calc-photo-tile-"]').should("have.length", 3);
      cy.getByTestId("calc-photos-close-button").click();
      cy.getByTestId("calc-photos-count").should("have.text", "3");

      // Same photos on another tab (the header stays mounted)...
      cy.getByTestId("calc-stage-tab-paintSelectStage").click();
      cy.getByTestId("calc-photos-count").should("have.text", "3");

      // ...and after a reload of the same unsaved calculation.
      cy.reload();
      cy.getByTestId("calc-main-resume-previous-button").should("be.visible");
      cy.window().then((win) => win.history.replaceState(null, "", "/app/calc2?stage=paintSelectStage"));
      cy.getByTestId("calc-main-resume-previous-button").click();
      cy.getByTestId("calc-photos-count").should("have.text", "3");

      cy.window().then((win) => {
        expect(JSON.parse(win.localStorage.getItem("unsaved_calculation")).calculationId).to.eq(calculationId);
      });
    });
  });

  it(`enforces the ${MAX_PHOTOS}-photo limit`, () => {
    openCalculation().then((calculationId) => {
      // Fill the calculation through the API, in the page, so the bytes stay intact.
      cy.window().then(async (win) => {
        const token = win.localStorage.getItem("authToken");
        for (let i = 0; i < MAX_PHOTOS; i += 1) {
          const form = new win.FormData();
          form.append("file", new win.Blob([makeJpeg(win, 64, 48)], { type: "image/jpeg" }), `seed-${i}.jpg`);
          const response = await win.fetch(`/api/v1/user/calc-photos/${calculationId}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: form,
          });
          expect(response.status, `seed upload ${i}`).to.eq(201);
        }
      });

      cy.reload();
      cy.getByTestId("calc-main-resume-previous-button").should("be.visible");
      cy.window().then((win) => win.history.replaceState(null, "", "/app/calc2?stage=paintSelectStage"));
      cy.getByTestId("calc-main-resume-previous-button").click();

      cy.getByTestId("calc-photos-count").should("have.text", String(MAX_PHOTOS));
      cy.getByTestId("calc-photos-button").click();
      cy.getByTestId("calc-photos-counter").should("contain", `${MAX_PHOTOS} / ${MAX_PHOTOS}`);
      cy.getByTestId("calc-photos-limit-note").should("be.visible");
      cy.getByTestId("calc-photos-add-button").should("be.disabled");

      // Even if a file gets through (e.g. dropped by another route), the 16th is not added.
      cy.window().then((win) => selectPhotos(jpegFile(win, "one-too-many.jpg")));
      // The app may run in English or Ukrainian; the notice always names the limit.
      cy.getByTestId("calc-photos-notice").should("contain", String(MAX_PHOTOS));
      cy.get('[data-testid^="calc-photo-tile-"]').should("have.length", MAX_PHOTOS);
    });
  });
});
