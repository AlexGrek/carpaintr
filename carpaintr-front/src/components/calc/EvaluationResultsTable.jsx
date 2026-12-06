import { useCallback, useState } from 'react';
import { Message, Modal } from 'rsuite';
import { useMediaQuery } from 'react-responsive';
import { Ellipsis, Info } from 'lucide-react';
import { useLocale, registerTranslations } from '../../localization/LocaleContext';
import Trans from '../../localization/Trans';
import CalculationCell from './CalculationCell';
import NormRatePicker from './NormRatePicker';
import RowEditorSheet from './RowEditorSheet';
import { cellStatus, formatMoneyCell, rowState } from './cellStatus';
import { isValidTableEntry, rowSum, toRealNumber } from '../../calc/collapseTables';
import { partScopeId } from '../../calc/calculationDocument';
import './EvaluationResultsTable.css';
registerTranslations('ua', {
  Name: 'Найменування', Part: 'Деталь', Estimation: 'Оцінка', Price: 'Ціна', Sum: 'Сума', Total: 'Всього',
  'Data source': 'Джерело даних', Table: 'Таблиця', Field: 'Поле', 'Ordering': 'Порядок', Tooltip: 'Підказка',
  Unit: 'Од.', Category: 'Категорія', 'Row options': 'Параметри рядка', 'Table details': 'Параметри таблиці',
});
const defaultGetEditorUrl = file => `/app/fileeditor?fs=Common&path=${encodeURIComponent(file)}`;
const ROW_FIELDS = ['name', 'estimation', 'unit', 'price', 'sum', 'category', 'orderingNum', 'tooltip'];
const TABLE_SHEET_FIELDS = [['name', 'Name'], ['total', 'Total']];
const fmt = formatMoneyCell;
const money = { formatAtRest: formatMoneyCell };

// Enter / Shift+Enter moves to the same field in the next / previous row.
const moveVertically = event => {
  if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
  const field = event.target.dataset.field;
  if (!field) return;
  event.preventDefault();
  const step = event.shiftKey ? 'previousElementSibling' : 'nextElementSibling';
  for (let tr = event.target.closest('tr')?.[step]; tr; tr = tr[step]) {
    const input = tr.querySelector(`input[data-field="${field}"]`);
    if (input) { input.focus(); input.select(); return; }
  }
  event.target.blur();
};

export const EvaluationResultsTable = ({ data, normRates, tableRateOverrides, onTableRateChange, currency = '', basePrice = 1,
  hideTableHeaders = false, showPartColumn = false, getEditorUrl = defaultGetEditorUrl, onCellEdit, onCellReset, onCellFocus, onCellBlur, cellDrafts, setData }) => {
  const { str } = useLocale();
  const isMobile = useMediaQuery({ maxWidth: 767 });
  const [trace, setTrace] = useState(null);
  // { id, secondaryOnly?, fields? } — the entity is re-resolved from `data`
  // on every render so the sheet always shows live values.
  const [sheet, setSheet] = useState(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  // The old calc1 renderer remains compatible. Calc2 always dispatches addressed cell edits.
  const legacyEdit = setData ? (id, field, value) => setData(data.map((table, ti) => ({ ...table, ...(id === `legacy-table-${ti}` ? { [field]: value } : {}), result: table.result.map((row, ri) => (row.id ?? `legacy-row-${ti}-${ri}`) === id ? { ...row, [field]: value, sum: field === 'sum' ? value : undefined } : row) }))) : null;
  const edit = onCellEdit ?? legacyEdit;
  if (!Array.isArray(data)) return <Message type="error">Invalid calculation tables</Message>;

  const tables = data.map((rawEntry, index) => onCellEdit ? rawEntry : { ...rawEntry, id: rawEntry.id ?? `legacy-table-${index}`, result: rawEntry.result?.map((row, ri) => ({ ...row, id: row.id ?? `legacy-row-${index}-${ri}` })) });
  const sheetEntity = sheet && tables.reduce((found, table) => found ?? (table.id === sheet.id ? table : table.result?.find(row => row.id === sheet.id)), undefined);
  const cell = (entity, field, label = field, extra = {}) => <CalculationCell entity={entity} field={field} value={entity[field]}
    onFocus={onCellFocus} onBlur={onCellBlur} drafts={cellDrafts} onEdit={edit} onReset={onCellReset} label={label} {...extra} />;
  const tableTotal = entry => toRealNumber(entry.total ?? entry.result.reduce((sum, row) => sum + rowSum(row, basePrice), 0));
  const ratePicker = entry => edit && onTableRateChange && <NormRatePicker compact rates={normRates}
    value={tableRateOverrides?.[entry.id] ?? (data.filter(table => table.name === entry.name).length === 1 ? tableRateOverrides?.[entry.name] : undefined)}
    onChange={id => onTableRateChange(entry.id ?? entry.name, id)} label="Table labor rate" testId={`calc-table-rate-${entry.name}`} />;
  const calculatedHint = entry => entry._overrides?.includes('total') &&
    <span className="et-hint">{str('Calculated total')}: {fmt(entry.computedTotal)}</span>;

  const renderDesktop = entry => {
    const cols = showPartColumn ? 7 : 6;
    return <>
      {(!hideTableHeaders || (edit && onTableRateChange)) && <div className="et-head">
        <h4 className="et-head-title">{!hideTableHeaders && cell(entry, "name", "Name", { appearance: "title" })}</h4>
        {ratePicker(entry)}
      </div>}
      <table className="evaluation-table">
        <colgroup>
          <col className="et-col-idx" /><col />{showPartColumn && <col className="et-col-part" />}
          <col className="et-col-est" /><col className="et-col-unit" /><col className="et-col-price" /><col className="et-col-sum" />
        </colgroup>
        <thead><tr>
          <th>#</th><th>{str('Name')}</th>{showPartColumn && <th>{str('Part')}</th>}
          <th className="et-num">{str('Estimation')}</th><th>{str('Unit')}</th>
          <th className="et-num">{str('Price')}</th><th className="et-num">{str('Sum')}{currency && <span className="et-currency"> {currency}</span>}</th>
        </tr></thead>
        <tbody onKeyDown={edit ? moveVertically : undefined}>
          {entry.result.map((row, i) => <tr key={row.id ?? i} data-testid={`calc-row-${row.id}`} data-excluded={row.excluded ? 'true' : undefined}>
            <td className="et-idx">{i + 1}</td>
            <td><div className="et-name">
              <div className="et-name-cell">{cell(row, 'name', 'Name')}</div>
              <span className="et-row-actions">
                {row.trace && <button type="button" className="et-row-btn" onClick={() => setTrace(row.trace)}
                  data-testid={`calc-trace-${row.id}`} aria-label={str('Data source')} title={str('Data source')}><Info size={14} /></button>}
                {edit && <button type="button" className="et-row-btn" onClick={() => setSheet({ id: row.id, secondaryOnly: true })}
                  data-sheet-for={row.id} data-testid={`calc-row-options-${row.id}`} aria-label={str('Row options')} title={str('Row options')}><Ellipsis size={14} /></button>}
              </span>
            </div></td>
            {showPartColumn && <td>{cell({ id: partScopeId(row._partKey ?? row.part), name: row.part, _overrides: row._partOverrides }, 'name', 'Part')}</td>}
            <td className="et-num">{cell(row, 'estimation', 'Estimation')}</td>
            <td>{cell(row, 'unit', 'Unit')}</td>
            <td className="et-num">{cell(row, 'price', 'Price', money)}</td>
            <td className="et-num et-sum">{edit ? cell(row, 'sum', 'Sum', money) : rowSum(row, basePrice).toFixed(2)}</td>
          </tr>)}
        </tbody>
        <tfoot><tr className="total-row">
          <td colSpan={cols - 1} className="et-total-label">{calculatedHint(entry)}{str('Total')}</td>
          <td className="et-num et-sum">{edit ? cell(entry, 'total', 'Total', money) : tableTotal(entry).toFixed(2)}</td>
        </tr></tfoot>
      </table>
    </>;
  };

  const renderMobile = entry => {
    const open = id => edit ? () => setSheet({ id }) : undefined;
    const tap = id => edit ? {
      role: 'button', tabIndex: 0, 'data-sheet-for': id, onClick: open(id),
      onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSheet({ id }); } },
    } : {};
    const tableNameState = cellStatus(entry, 'name', entry.name, cellDrafts).state;
    const totalState = cellStatus(entry, 'total', entry.total, cellDrafts).state;
    return <>
      {(!hideTableHeaders || (edit && onTableRateChange)) && <div className="et-head">
        <h4 className="et-head-title">{!hideTableHeaders && <span className="et-m-tap" data-state={tableNameState} {...tap(entry.id)}
          data-testid={`calc-table-name-${entry.id}`}>{cellStatus(entry, 'name', entry.name, cellDrafts).text}</span>}</h4>
        {ratePicker(entry)}
      </div>}
      <table className="evaluation-table evaluation-table--mobile">
        <tbody>
          {entry.result.map((row, i) => {
            const status = field => cellStatus(row, field, row[field], cellDrafts);
            const sum = status('sum');
            const priceStatus = status('price');
            const price = priceStatus.draft === undefined ? fmt(row.price) : priceStatus.text;
            const meta = [[status('estimation').text, status('unit').text].filter(Boolean).join(' '), price && `× ${price}`].filter(Boolean).join(' ');
            return <tr key={row.id ?? i} data-testid={`calc-row-${row.id}`} data-excluded={row.excluded ? 'true' : undefined}
              data-state={edit ? rowState(row, ROW_FIELDS, cellDrafts) : undefined} {...tap(row.id)}>
              <td className="et-m-main">
                <div className="et-m-name">{status('name').text}</div>
                {(meta || showPartColumn) && <div className="et-m-meta">{meta}{showPartColumn && row.part ? `${meta ? ' · ' : ''}${row.part}` : ''}</div>}
              </td>
              <td className="et-m-sum">{edit ? (sum.error ? sum.text : fmt(row.sum)) : rowSum(row, basePrice).toFixed(2)}</td>
            </tr>;
          })}
        </tbody>
        <tfoot><tr className="total-row" data-state={totalState} {...tap(entry.id)} data-testid={`calc-total-row-${entry.id}`}>
          <td className="et-m-main">{str('Total')}{currency && <span className="et-currency"> {currency}</span>}{calculatedHint(entry)}</td>
          <td className="et-m-sum">{edit ? (totalState === 'invalid' ? cellStatus(entry, 'total', entry.total, cellDrafts).text : fmt(entry.total)) : tableTotal(entry).toFixed(2)}</td>
        </tr></tfoot>
      </table>
    </>;
  };

  return <div className="flex flex-col gap-3">
    <Modal open={!!trace} onClose={() => setTrace(null)} size="xs" data-testid="calc-source-modal">
      <Modal.Header><Modal.Title><Trans>Data source</Trans></Modal.Title></Modal.Header>
      <Modal.Body>{trace && <><a href={getEditorUrl(`tables/${trace.table}.csv`)} target="_blank" rel="noopener noreferrer">{trace.table}</a><p>{trace.field}</p></>}</Modal.Body>
    </Modal>
    {edit && <RowEditorSheet isMobile={isMobile} currency={currency}
      target={sheetEntity ? { entity: sheetEntity, secondaryOnly: sheet.secondaryOnly, fields: sheetEntity.result ? TABLE_SHEET_FIELDS : undefined, title: sheetEntity.result ? str('Table details') : undefined } : null}
      onClose={closeSheet} drafts={cellDrafts} onEdit={edit} onReset={onCellReset} onFocus={onCellFocus} onBlur={onCellBlur}
      onShowTrace={setTrace} />}
    {tables.map((entry, index) => !isValidTableEntry(entry) ? <Message type="error" key={index}>{entry?.text ?? 'Invalid table'}</Message> :
      <section key={entry.id ?? index} className="et-section" data-testid={`calc-evaluation-${entry.id ?? index}`}>
        {isMobile ? renderMobile(entry) : renderDesktop(entry)}
      </section>)}
  </div>;
};
