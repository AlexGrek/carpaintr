import { useState } from 'react';
import { Input } from 'rsuite';
import { Pencil } from 'lucide-react';
import { useLocale, registerTranslations } from '../../localization/LocaleContext';
import { cellStatus } from './cellStatus';
import './CalculationCell.css';
registerTranslations('ua', {
  'Reset all edited cells': 'Скинути всі змінені клітинки',
  'Reset to default': 'Повернути типове значення',
  'Edited': 'Змінено',
  'Edit': 'Змінити',
  'Enter a finite number': 'Введіть скінченне число',
  'More row fields': 'Інші поля рядка',
  'Include in document': 'Додати до документа',
  'Source values for this calculation': 'Вихідні значення для цього розрахунку',
  'Calculated total': 'Обчислений підсумок',
  'Refresh calculation defaults': 'Оновити типові значення розрахунку',
  'Saved edits for inactive rows': 'Збережені зміни неактивних рядків',
  'Restore row': 'Відновити рядок',
  'Undo last change': 'Скасувати останню зміну',
  'Fix invalid cells before generating a document': 'Виправте некоректні клітинки перед створенням документа',
});

/**
 * One addressed, editable value of the calculation document.
 *
 * appearance:
 *  - "cell"  (default) borderless spreadsheet input that reads as table text
 *  - "title" same, sized to its content, for headings and totals
 *  - "field" labelled form input, used inside the row sheet
 *  - "total" formatted read-out (via `format`) that turns into a title input
 *    on click; keeps headline totals readable as text
 */
export default function CalculationCell({ entity, field, value, drafts, onEdit, onReset, testId, label, onFocus, onBlur,
  appearance = 'cell', className = '', format = String, formatAtRest }) {
  const { str } = useLocale();
  const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false);
  const { text, draft, numeric, error, edited, touched, state } = cellStatus(entity, field, value, drafts);
  // Untouched cells may show a formatted read-out (e.g. money) until focused.
  const shown = formatAtRest && !focused && draft === undefined && value != null && value !== '' ? formatAtRest(value) : text;
  if (!onEdit) return <span className={className}>{value == null ? '' : String(value)}</span>;
  const id = testId ?? `calc-cell-${entity.id}-${field}`;
  const title = error ? str(error) : edited ? str('Edited') : undefined;
  const reset = touched && onReset && (
    <button type="button" className="calc-cell-reset" onClick={() => onReset(entity.id, field)}
      aria-label={str('Reset to default')} title={str('Reset to default')} data-testid={`calc-reset-${entity.id}-${field}`}>↺</button>
  );
  const common = {
    value: shown,
    onFocus: () => { setFocused(true); onFocus?.(entity.id, field); },
    onBlur: () => { setFocused(false); onBlur?.(entity.id, field); },
    'aria-label': str(label ?? field),
    'aria-invalid': !!error,
    title,
    'data-testid': id,
    'data-field': field,
    inputMode: numeric ? 'decimal' : undefined,
  };

  if (appearance === 'total' && !editing) {
    return <span className={`calc-total-wrap ${className}`}>
      <button type="button" className="calc-total-display" data-state={state} title={title ?? str('Edit')}
        aria-label={`${str('Edit')}: ${str(label ?? field)}`}
        onClick={() => setEditing(true)} data-sheet-for={entity.id} data-testid={`${id}-display`}>
        <span>{error ? text : format(value)}</span>
        <Pencil size={12} className="calc-total-pencil" aria-hidden />
      </button>
      {reset}
    </span>;
  }

  if (appearance === 'field') {
    return <div className={`calc-field ${className}`} data-state={state}>
      <span className="calc-field-label">{str(label ?? field)}</span>
      <div className="calc-field-row">
        <Input {...common} onChange={next => onEdit(entity.id, field, next)} />
        {reset}
      </div>
      {error && <span className="calc-field-error">{str(error)}</span>}
    </div>;
  }

  const isTitle = appearance === 'title' || appearance === 'total';
  const totalProps = appearance === 'total' ? {
    autoFocus: true,
    onFocus: event => { event.target.select(); common.onFocus(); },
    onBlur: () => { setEditing(false); common.onBlur(); },
    onKeyDown: event => { if (event.key === 'Enter' || event.key === 'Escape') event.target.blur(); },
  } : {};
  return <span className={`calc-cell-wrap${isTitle ? ' calc-cell-wrap--title' : ''}${numeric ? ' calc-cell-wrap--num' : ''} ${className}`} data-state={state}>
    {reset}
    {/* Hidden mirror sizes title inputs to their content (inline-grid overlay). */}
    {isTitle && <span className="calc-cell-mirror" aria-hidden>{shown || ' '}</span>}
    <input {...common} {...totalProps} className="calc-cell" type="text" autoComplete="off"
      onChange={event => onEdit(entity.id, field, event.target.value)} />
  </span>;
}
