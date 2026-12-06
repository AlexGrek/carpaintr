const fixture = () => ({ schemaVersion: 2, car: { carClass: 'B', bodyType: 'sedan', year: '2020', make: 'Volkswagen', model: 'Golf' }, paint: { color: 'White' }, tableMode: 'detailed',
  normRates: { base: 100, currency: 'EUR', additional: [{ id: 'paint', name: 'Painting', amount: 250 }] }, cellOverrides: {},
  parts: { selectedParts: [{ name: 'Hood', action: 'repair' }, { name: 'Front bumper', action: 'paint' }] },
  generatedCalculations: {
    Hood: [{ name: 'Painting', processorId: 'fixture', result: [{ key: 'coat', name: 'Paint hood, two-layer metallic with clear coat', estimation: 2, category: 'paint' }, { key: 'unpriced', name: 'Material', estimation: 3, unit: 'л', category: 'materials' }, { key: 'prep', name: 'Surface preparation', estimation: 1.5, category: 'paint' }] },
           { name: 'Assembly', processorId: 'fixture2', result: [{ key: 'rm', name: 'Remove / install hood', estimation: 0.8, category: 'arm' }] }],
    'Front bumper': [{ name: 'Painting', processorId: 'fixture', result: [{ key: 'coat', name: 'Paint bumper', estimation: 1.7, category: 'paint' }] }],
  } });
const open = () => { cy.loginAsSeedUser(27); cy.window().then(win => win.localStorage.setItem('unsaved_calculation', JSON.stringify(fixture()))); cy.visit('/app/calc2?stage=tableStage');
  cy.getByTestId('calc-main-resume-previous-button').should('be.visible'); cy.window().then(win => win.history.replaceState(null, '', '/app/calc2?stage=tableStage')); cy.getByTestId('calc-main-resume-previous-button').click(); cy.getByTestId('calc-final-grand-total').should('be.visible'); };
describe('tmp screens', () => {
  before(() => cy.ensureSeedUserLicensed(27));
  [[1280, 'desk'], [375, 'mob']].forEach(([w, tag]) => it(tag, () => {
    cy.viewport(w, 900); open();
    cy.window().then(win => { const doc = JSON.parse(win.localStorage.getItem('unsaved_calculation')); const rowId = doc.calculations.Hood[0].result.find(r => r.key === 'coat').id; cy.editCalcCell(rowId, 'price', '12,25'); });
    cy.wait(400); cy.getByTestId('calc-final-summary').scrollIntoView().screenshot(`summary-${tag}`, { disableTimersAndAnimations: false }); cy.getByTestId('calc-final-tables-panel').screenshot(`final-detailed-${tag}`, { disableTimersAndAnimations: false });
    cy.getByTestId('calc-final-mode-by-category').click(); cy.wait(300); cy.getByTestId('calc-final-tables-panel').screenshot(`final-bycat-${tag}`, { disableTimersAndAnimations: false });
    cy.getByTestId('calc-final-mode-collapsed').click(); cy.wait(300); cy.getByTestId('calc-final-tables-panel').screenshot(`final-collapsed-${tag}`, { disableTimersAndAnimations: false });
    cy.getByTestId('calc-final-mode-detailed').click();
    if (tag === 'mob') { cy.get('[data-testid^="calc-row-"][role="button"]').first().click(); cy.wait(600); cy.screenshot(`sheet-${tag}`, { disableTimersAndAnimations: false }); cy.getByTestId('calc-row-sheet-done').click(); }
    else { cy.get('[data-testid^="calc-row-options-"]').first().click(); cy.wait(600); cy.screenshot(`sheet-${tag}`, { disableTimersAndAnimations: false }); cy.getByTestId('calc-row-sheet-done').click(); }
    cy.getByTestId('calc-final-stage-back-button').click(); cy.getByTestId('calc-body-part-toggle-hood').click(); cy.wait(500);
    cy.getByTestId('calc-body-selected-parts').screenshot(`parts-${tag}`, { disableTimersAndAnimations: false }); cy.getByTestId('calc-repair-quality-picker').parent().screenshot(`parts-top-${tag}`, { capture: 'viewport', disableTimersAndAnimations: false });
  }));
});
