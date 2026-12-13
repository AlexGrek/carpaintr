import { useCallback, useState } from "react";
import { Message, toaster } from "rsuite";
import {
  clamp,
  colLabel,
  columnAfterDelete,
  columnAfterInsert,
  estimateColumnWidth,
  remapColumnKeys,
} from "../sheetOps";
import { DEFAULT_COL_W, MAX_COL_W, MIN_COL_W } from "../constants";

/** Structural edits: insert/delete rows and columns, add at end, rename, auto-fit. */
export default function useRowColumnOps({
  model,
  selRect,
  selection,
  setSelection,
  pushHistory,
  str,
}) {
  const {
    headers,
    setHeaders,
    rows,
    setRows,
    setColWidths,
    setFilters,
    setValueFilters,
    setSort,
    setFrozenCols,
    identityView,
    viewOrder,
    rowCount,
    colCount,
  } = model;

  const [renaming, setRenaming] = useState(null); // col index
  const [renameValue, setRenameValue] = useState("");

  const insertRows = useCallback(
    (atBase, count = 1) => {
      pushHistory();
      setRows((prev) => {
        const next = prev.slice();
        const blank = () => new Array(colCount).fill("");
        const pos = clamp(atBase, 0, next.length);
        for (let i = 0; i < count; i++) next.splice(pos, 0, blank());
        return next;
      });
    },
    [pushHistory, setRows, colCount],
  );

  const deleteRows = useCallback(() => {
    const { r1, r2 } = selRect;
    const bases = new Set();
    for (let vr = r1; vr <= r2; vr++) bases.add(viewOrder[vr]);
    pushHistory();
    setRows((prev) => {
      const next = prev.filter((_, i) => !bases.has(i));
      return next.length ? next : [new Array(colCount).fill("")];
    });
    setSelection({
      anchor: { r: Math.min(selection.anchor.r, r1), c: selection.anchor.c },
      focus: { r: Math.min(selection.focus.r, r1), c: selection.focus.c },
      active: { r: Math.min(selection.active.r, r1), c: selection.active.c },
    });
  }, [selRect, viewOrder, pushHistory, setRows, setSelection, colCount, selection]);

  const insertColumns = useCallback(
    (at, count = 1) => {
      pushHistory(true);
      const pos = clamp(at, 0, colCount);
      const mapCol = (col) => columnAfterInsert(col, pos, count);
      setFilters((prev) => remapColumnKeys(prev, mapCol));
      setValueFilters((prev) => remapColumnKeys(prev, mapCol));
      setSort((prev) => (prev ? { ...prev, col: mapCol(prev.col) } : prev));
      setFrozenCols((f) => (pos < f ? f + count : f));
      setHeaders((prev) => {
        const next = prev.slice();
        for (let i = 0; i < count; i++)
          next.splice(pos + i, 0, colLabel(colCount + i));
        return next;
      });
      setColWidths((prev) => {
        const next = prev.slice();
        for (let i = 0; i < count; i++) next.splice(pos + i, 0, DEFAULT_COL_W);
        return next;
      });
      setRows((prev) =>
        prev.map((r) => {
          const next = r.slice();
          for (let i = 0; i < count; i++) next.splice(pos + i, 0, "");
          return next;
        }),
      );
    },
    [
      pushHistory,
      colCount,
      setFilters,
      setValueFilters,
      setSort,
      setFrozenCols,
      setHeaders,
      setColWidths,
      setRows,
    ],
  );

  const deleteColumns = useCallback(() => {
    const { c1, c2 } = selRect;
    if (colCount - (c2 - c1 + 1) < 1) return;
    pushHistory(true);
    const keep = (arr) => arr.filter((_, i) => i < c1 || i > c2);
    const mapCol = (col) => columnAfterDelete(col, c1, c2);
    setFilters((prev) => remapColumnKeys(prev, mapCol));
    setValueFilters((prev) => remapColumnKeys(prev, mapCol));
    // A sort on a deleted column goes away with it.
    setSort((prev) => {
      if (!prev) return prev;
      const col = mapCol(prev.col);
      return col == null ? null : { ...prev, col };
    });
    setHeaders((prev) => keep(prev));
    setColWidths((prev) => keep(prev));
    setRows((prev) => prev.map((r) => keep(r)));
    setSelection({
      anchor: { r: selection.anchor.r, c: Math.min(selection.anchor.c, c1) },
      focus: { r: selection.focus.r, c: Math.min(selection.focus.c, c1) },
      active: { r: selection.active.r, c: Math.min(selection.active.c, c1) },
    });
    // Only the deleted columns that were actually frozen shrink the freeze.
    setFrozenCols((f) => Math.max(0, f - Math.max(0, Math.min(c2 + 1, f) - c1)));
  }, [
    selRect,
    colCount,
    pushHistory,
    selection,
    setFilters,
    setValueFilters,
    setSort,
    setHeaders,
    setColWidths,
    setRows,
    setSelection,
    setFrozenCols,
  ]);

  const insertRowsAtSelection = useCallback(
    (before) => {
      const { r1, r2 } = selRect;
      const n = r2 - r1 + 1;
      const atBase = before ? viewOrder[r1] : viewOrder[r2] + 1;
      insertRows(atBase, n);
    },
    [selRect, viewOrder, insertRows],
  );

  const insertColumnsAtSelection = useCallback(
    (before) => {
      const { c1, c2 } = selRect;
      const n = c2 - c1 + 1;
      const at = before ? c1 : c2 + 1;
      insertColumns(at, n);
    },
    [selRect, insertColumns],
  );

  const selectionIsFullRows = selRect.c1 === 0 && selRect.c2 === colCount - 1;
  const selectionIsFullCols = selRect.r1 === 0 && selRect.r2 === rowCount - 1;

  const deleteSelectionRowsOrCols = useCallback(() => {
    if (selectionIsFullCols && !selectionIsFullRows) deleteColumns();
    else deleteRows();
  }, [selectionIsFullCols, selectionIsFullRows, deleteColumns, deleteRows]);

  const insertSelectionRowsOrCols = useCallback(() => {
    if (selectionIsFullCols && !selectionIsFullRows) insertColumnsAtSelection(true);
    else insertRowsAtSelection(true);
  }, [selectionIsFullCols, selectionIsFullRows, insertColumnsAtSelection, insertRowsAtSelection]);

  const addColumnEnd = useCallback(
    () => insertColumns(colCount, 1),
    [insertColumns, colCount],
  );
  const addRowEnd = useCallback(() => {
    if (!identityView) {
      toaster.push(
        <Message type="warning" showIcon closable>
          {str("Cannot add rows while sorted or filtered")}
        </Message>,
        { placement: "topCenter", duration: 4000 },
      );
      return;
    }
    insertRows(rows.length, 1);
  }, [identityView, insertRows, rows.length, str]);

  const commitRename = useCallback(() => {
    if (renaming == null) return;
    const name = renameValue.trim() || colLabel(renaming);
    pushHistory();
    setHeaders((prev) => {
      const next = prev.slice();
      next[renaming] = name;
      return next;
    });
    setRenaming(null);
  }, [renaming, renameValue, pushHistory, setHeaders]);

  const autoFitColumn = useCallback(
    (c) => {
      const values = [headers[c], ...rows.map((r) => r[c])];
      const w = estimateColumnWidth(values, { min: MIN_COL_W, max: MAX_COL_W });
      pushHistory();
      setColWidths((prev) => {
        const next = prev.slice();
        next[c] = w;
        return next;
      });
    },
    [headers, rows, pushHistory, setColWidths],
  );

  return {
    insertRows,
    deleteRows,
    insertColumns,
    deleteColumns,
    insertRowsAtSelection,
    insertColumnsAtSelection,
    deleteSelectionRowsOrCols,
    insertSelectionRowsOrCols,
    addColumnEnd,
    addRowEnd,
    renaming,
    setRenaming,
    renameValue,
    setRenameValue,
    commitRename,
    autoFitColumn,
  };
}
