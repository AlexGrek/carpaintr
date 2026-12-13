import { useCallback } from "react";
import { Message, toaster } from "rsuite";
import { findDuplicateRows } from "../sheetOps";
import { cellSelection } from "../constants";

/** "Data" menu actions: dedupe, trim, bake sort into data, clear filters. */
export default function useDataCleanup({
  model,
  selRect,
  setSelection,
  setCells,
  pushHistory,
  str,
}) {
  const {
    rows,
    setRows,
    colCount,
    viewOrder,
    sort,
    setSort,
    hasFilters,
    setFilters,
    setValueFilters,
    setQuickFilter,
  } = model;

  const removeDuplicateRowsAction = useCallback(() => {
    const dupIndices = findDuplicateRows(rows);
    if (!dupIndices.length) {
      toaster.push(
        <Message type="info" showIcon closable>
          {str("No duplicate rows found")}
        </Message>,
        { placement: "topCenter", duration: 3000 },
      );
      return;
    }
    const dupSet = new Set(dupIndices);
    pushHistory();
    setRows((prev) => {
      const next = prev.filter((_, i) => !dupSet.has(i));
      return next.length ? next : [new Array(colCount).fill("")];
    });
    setSelection(cellSelection(0, 0));
    toaster.push(
      <Message type="success" showIcon closable>
        {dupIndices.length} {str("duplicate rows removed")}
      </Message>,
      { placement: "topCenter", duration: 3000 },
    );
  }, [rows, colCount, pushHistory, setRows, setSelection, str]);

  const trimWhitespaceAction = useCallback(() => {
    const { r1, r2, c1, c2 } = selRect;
    const wholeSheet = r1 === r2 && c1 === c2;
    const changes = [];
    if (wholeSheet) {
      for (let base = 0; base < rows.length; base++) {
        for (let c = 0; c < colCount; c++) {
          const v = rows[base][c];
          if (v == null) continue;
          const t = String(v).trim();
          if (t !== v) changes.push({ r: base, c, value: t });
        }
      }
    } else {
      for (let vr = r1; vr <= r2; vr++) {
        const base = viewOrder[vr];
        if (base == null) continue;
        for (let c = c1; c <= c2; c++) {
          const v = rows[base][c];
          if (v == null) continue;
          const t = String(v).trim();
          if (t !== v) changes.push({ r: base, c, value: t });
        }
      }
    }
    if (!changes.length) {
      toaster.push(
        <Message type="info" showIcon closable>
          {str("Nothing to trim")}
        </Message>,
        { placement: "topCenter", duration: 3000 },
      );
      return;
    }
    setCells(changes);
    toaster.push(
      <Message type="success" showIcon closable>
        {changes.length} {str("cells trimmed")}
      </Message>,
      { placement: "topCenter", duration: 3000 },
    );
  }, [selRect, rows, colCount, viewOrder, setCells, str]);

  const applySortToDataAction = useCallback(() => {
    if (!sort || hasFilters) return;
    pushHistory();
    setRows(viewOrder.map((i) => rows[i]));
    setSort(null);
    setSelection(cellSelection(0, 0));
  }, [sort, hasFilters, viewOrder, rows, pushHistory, setRows, setSort, setSelection]);

  const clearAllFiltersAction = useCallback(() => {
    setFilters({});
    setValueFilters({});
    setQuickFilter("");
  }, [setFilters, setValueFilters, setQuickFilter]);

  return {
    removeDuplicateRowsAction,
    trimWhitespaceAction,
    applySortToDataAction,
    clearAllFiltersAction,
  };
}
