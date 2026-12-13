import Trans from "../../../localization/Trans";

const fmt = (n) => Number(n.toFixed(4)).toLocaleString();

/** Row/column counts, selection statistics and the active cell address. */
const SheetStatusBar = ({
  rowCount,
  colCount,
  totalRows,
  hasFilters,
  stats,
  activeAddressLabel,
}) => (
  <div className="sheet-statusbar" data-testid="sheet-statusbar">
    <span>
      <strong>{rowCount}</strong> <Trans>rows</Trans>
      {hasFilters && totalRows !== rowCount ? ` / ${totalRows}` : ""}
    </span>
    <span>
      <strong>{colCount}</strong> <Trans>columns</Trans>
    </span>
    <div className="sheet-stat-spacer" />
    {stats.count != null && stats.total > 1 && (
      <>
        <span>
          <Trans>Count</Trans>: <strong>{stats.count}</strong>
        </span>
        {stats.numCount > 0 && (
          <>
            <span>
              <Trans>Sum</Trans>: <strong>{fmt(stats.sum)}</strong>
            </span>
            <span>
              <Trans>Average</Trans>: <strong>{fmt(stats.sum / stats.numCount)}</strong>
            </span>
            <span>
              <Trans>Min</Trans>: <strong>{fmt(stats.min)}</strong>
            </span>
            <span>
              <Trans>Max</Trans>: <strong>{fmt(stats.max)}</strong>
            </span>
          </>
        )}
      </>
    )}
    <span data-testid="sheet-active-address">{activeAddressLabel}</span>
  </div>
);

export default SheetStatusBar;
