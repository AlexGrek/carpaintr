import { numericFields, parseCell } from '../../calc/calculationDocument';
import { toRealNumber } from '../../calc/collapseTables';

// Shared view-state of one addressed cell: the text to show (draft wins over
// the effective value), whether it parses, and whether the user touched it.
export const cellStatus = (entity, field, value, drafts) => {
  const draft = drafts?.[entity?.id]?.[field];
  const numeric = numericFields.has(field);
  const text = draft ?? (value == null ? '' : String(value));
  const error = parseCell(text, numeric).error;
  const edited = !!entity?._overrides?.includes(field);
  const touched = edited || draft !== undefined;
  return { text, draft, numeric, error, edited, touched, state: error ? 'invalid' : touched ? 'edited' : undefined };
};

// Aggregate marker for a whole row (mobile rows show one marker per row).
export const rowState = (row, fields, drafts) => {
  const states = fields.map(field => cellStatus(row, field, row[field], drafts).state);
  return states.includes('invalid') ? 'invalid' : states.includes('edited') ? 'edited' : undefined;
};

// Money fields read as 2-decimal amounts at rest; raw text shows while editing.
export const MONEY_FIELDS = new Set(['price', 'sum', 'total']);
export const formatMoneyCell = value => {
  if (value == null || value === '') return '';
  const number = toRealNumber(value);
  return Number.isFinite(number) ? number.toFixed(2) : String(value);
};
