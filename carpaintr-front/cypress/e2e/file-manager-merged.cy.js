/**
 * E2E: the file manager shows one merged tree of default and user files.
 *
 * Editing a default file creates an override (flagged in the list), and
 * deleting the override brings the default back.
 *
 * Requires: backend + frontend (task cypress), seed users populated.
 */

const TEST_USER_INDEX = 27;
const FILE_NAME = "repair_types.csv";
const TABLE_PATH = `tables/${FILE_NAME}`;

describe("File manager: merged default and user files", () => {
  let token;

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const readUrl = (kind) =>
    `/api/v1/editor/read_${kind}_file/${encodeURIComponent(TABLE_PATH)}`;

  before(() => {
    cy.ensureSeedUserLicensed(TEST_USER_INDEX);
    cy.getAuthToken(TEST_USER_INDEX).then((t) => {
      token = t;
      cy.deleteUserFile({ token, path: TABLE_PATH });
    });
  });

  after(() => {
    cy.deleteUserFile({ token, path: TABLE_PATH });
  });

  it("overrides a default file on save and restores it on delete", () => {
    cy.loginAsSeedUser(TEST_USER_INDEX);
    cy.visit("/app/fileeditor?path=tables");
    cy.getByTestId(`file-entry-${FILE_NAME}`).should("have.length", 1);
    cy.getByTestId(`file-overridden-${FILE_NAME}`).should("not.exist");

    // A default file cannot be deleted.
    cy.getByTestId(`file-entry-${FILE_NAME}`).click();
    cy.getByTestId("file-editor-delete").should("be.disabled");
    cy.getByTestId("file-editor-overridden").should("not.exist");

    cy.getByTestId("file-editor-edit-text").should("not.be.disabled").click();
    cy.get("textarea").type("{moveToEnd}\nOverrideMarker");
    cy.getByTestId("file-editor-save").click();

    cy.getByTestId("file-editor-overridden").should("be.visible");
    cy.getByTestId("file-editor-delete").should("not.be.disabled");
    cy.request({ url: readUrl("user"), headers: auth() })
      .its("body")
      .should("include", "OverrideMarker");

    cy.getByTestId("file-editor-close").click();
    cy.getByTestId(`file-entry-${FILE_NAME}`).should("have.length", 1);
    cy.getByTestId(`file-overridden-${FILE_NAME}`).should("be.visible");

    // The override is what gets opened from now on.
    cy.intercept("GET", "**/editor/read_user_file/**").as("readOverride");
    cy.getByTestId(`file-entry-${FILE_NAME}`).click();
    cy.wait("@readOverride")
      .its("response.body")
      .should("include", "OverrideMarker");

    cy.getByTestId("file-editor-delete").click();
    cy.getByTestId("file-editor-delete-confirm").click();

    cy.getByTestId(`file-entry-${FILE_NAME}`).should("have.length", 1);
    cy.getByTestId(`file-overridden-${FILE_NAME}`).should("not.exist");
    cy.request({
      url: readUrl("user"),
      headers: auth(),
      failOnStatusCode: false,
    })
      .its("status")
      .should("not.eq", 200);
  });
});
