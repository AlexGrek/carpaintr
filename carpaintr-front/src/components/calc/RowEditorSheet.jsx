import { useEffect, useRef } from 'react';
import { Button, Drawer, Toggle } from 'rsuite';
import { Info } from 'lucide-react';
import { useLocale, registerTranslations } from '../../localization/LocaleContext';
import CalculationCell from './CalculationCell';
import { MONEY_FIELDS, formatMoneyCell } from './cellStatus';
import './RowEditorSheet.css';

registerTranslations('ua', {
  'Row details': 'Деталі рядка',
  Done: 'Готово',
  'Additional fields': 'Додаткові поля',
});

const PRIMARY_ROW_FIELDS = [['name', 'Name'], ['estimation', 'Estimation'], ['unit', 'Unit'], ['price', 'Price'], ['sum', 'Sum']];
const SECONDARY_ROW_FIELDS = [['category', 'Category'], ['orderingNum', 'Ordering'], ['tooltip', 'Tooltip']];

/**
 * Editor for one calculation row (or a table-level entity) in a drawer.
 * Edits commit live through onEdit/onReset — "Done" only closes.
 *
 * target: { entity, fields?: [[field,label]], secondaryOnly?, title? }
 */
export default function RowEditorSheet({ target, onClose, isMobile, drafts, onEdit, onReset, onFocus, onBlur, onShowTrace, currency }) {
  const { str } = useLocale();
  const entity = target?.entity;
  const entityId = entity?.id;
  // Mirror input focus semantics for the whole sheet so by-category layout
  // stays frozen while a row's category is being edited. Handlers live in a
  // ref: callers pass fresh closures every render, and re-running the
  // focus/blur pair on each edit would defeat the freeze.
  const handlers = useRef({});
  useEffect(() => { handlers.current = { onFocus, onBlur }; });
  useEffect(() => {
    if (!entityId) return undefined;
    const { onFocus: focus, onBlur: blur } = handlers.current;
    focus?.(entityId, 'category');
    return () => blur?.(entityId, 'category');
  }, [entityId]);

  const cell = ([field, label]) => <CalculationCell key={field} appearance="field" entity={entity} field={field} value={entity[field]}
    drafts={drafts} onEdit={onEdit} onReset={onReset}
    label={label} formatAtRest={MONEY_FIELDS.has(field) ? formatMoneyCell : undefined}
    className={field === 'name' || field === 'tooltip' ? 'col-span-2' : ''} />;

  const isRow = !target?.fields;
  const primary = isRow ? (target?.secondaryOnly ? [] : PRIMARY_ROW_FIELDS) : target?.fields ?? [];
  return (
    <Drawer open={!!target} onClose={onClose} placement={isMobile ? 'bottom' : 'right'} size={isMobile ? undefined : 'xs'}
      className="calc-row-sheet" data-testid="calc-row-sheet">
      <Drawer.Header closeButton={false}>
        <Drawer.Title>
          <div className="truncate text-base font-semibold">{target?.title ?? entity?.name ?? str('Row details')}</div>
        </Drawer.Title>
        <Drawer.Actions>
          <Button appearance="primary" size="sm" onClick={onClose} data-testid="calc-row-sheet-done">{str('Done')}</Button>
        </Drawer.Actions>
      </Drawer.Header>
      <Drawer.Body className="calc-row-sheet-body">
        {entity && <div className="flex flex-col gap-4">
          {primary.length > 0 && <div className="grid grid-cols-2 gap-3">
            {primary.map(cell)}
            {currency && <div className="col-span-2 text-xs text-slate-400">{str('Price')} / {str('Sum')}: {currency}</div>}
          </div>}
          {isRow && <>
            {primary.length > 0 && <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{str('Additional fields')}</div>}
            <div className="grid grid-cols-2 gap-3">
              {SECONDARY_ROW_FIELDS.map(cell)}
            </div>
            <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2">
              <span className="text-sm text-slate-700">{str('Include in document')}</span>
              <Toggle checked={!entity.excluded} onChange={checked => onEdit(entity.id, 'excluded', !checked)}
                data-testid={`calc-include-${entity.id}`} />
            </label>
            {entity.trace && onShowTrace && <button type="button" className="inline-flex items-center gap-1.5 self-start text-sm text-blue-600"
              onClick={() => onShowTrace(entity.trace)} data-testid={`calc-sheet-trace-${entity.id}`}>
              <Info size={14} />{str('Data source')}
            </button>}
          </>}
        </div>}
      </Drawer.Body>
    </Drawer>
  );
}
