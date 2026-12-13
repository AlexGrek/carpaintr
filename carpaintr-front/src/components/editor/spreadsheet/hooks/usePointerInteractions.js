import { useCallback, useState } from "react";
import { clamp, computeFillRect } from "../sheetOps";
import {
  DEFAULT_COL_W,
  MIN_COL_W,
  ROW_H,
  cellSelection,
  trackDrag,
} from "../constants";

/** Mouse interactions on the grid: drag-select, header/row-number select, fill handle, column resize. */
export default function usePointerInteractions({
  scrollRef,
  gutterW,
  headerTotal,
  frozenWidth,
  findCol,
  rowCount,
  colCount,
  selRect,
  setSelection,
  editing,
  commitEdit,
  applyFill,
  colWidths,
  setColWidths,
  pushHistory,
}) {
  const [fillPreview, setFillPreview] = useState(null); // { r1,r2,c1,c2 } view coords
  const [resizingCol, setResizingCol] = useState(null);

  // Pointer -> cell mapping (frozen-column aware)
  const pointerToCell = useCallback(
    (clientX, clientY) => {
      const el = scrollRef.current;
      const rect = el.getBoundingClientRect();
      const relX = clientX - rect.left - gutterW;
      const canvasX = relX < frozenWidth ? relX : relX + el.scrollLeft;
      const y = clientY - rect.top + el.scrollTop - headerTotal;
      const c = findCol(canvasX);
      const r = clamp(Math.floor(y / ROW_H), 0, Math.max(0, rowCount - 1));
      return { r, c };
    },
    [scrollRef, gutterW, headerTotal, findCol, rowCount, frozenWidth],
  );

  const onCellMouseDown = useCallback(
    (e, r, c) => {
      if (e.button === 2) {
        if (r < selRect.r1 || r > selRect.r2 || c < selRect.c1 || c > selRect.c2)
          setSelection(cellSelection(r, c));
        return;
      }
      if (editing) commitEdit(null);
      scrollRef.current?.focus();
      const extend = e.shiftKey;
      setSelection((prev) => ({
        anchor: extend ? prev.anchor : { r, c },
        focus: { r, c },
        active: { r, c },
      }));
      const onMove = (ev) => {
        const cell = pointerToCell(ev.clientX, ev.clientY);
        setSelection((prev) => ({ anchor: prev.anchor, focus: cell, active: cell }));
      };
      trackDrag(onMove);
    },
    [editing, commitEdit, pointerToCell, selRect, scrollRef, setSelection],
  );

  const onHeaderMouseDown = useCallback(
    (e, c) => {
      if (e.button !== 0) return;
      if (editing) commitEdit(null);
      scrollRef.current?.focus();
      setSelection((prev) => ({
        anchor: { r: 0, c: e.shiftKey ? prev.anchor.c : c },
        focus: { r: rowCount - 1, c },
        active: { r: 0, c },
      }));
      const onMove = (ev) => {
        const cell = pointerToCell(ev.clientX, ev.clientY);
        setSelection((prev) => ({
          anchor: { r: 0, c: prev.anchor.c },
          focus: { r: rowCount - 1, c: cell.c },
          active: { r: 0, c: cell.c },
        }));
      };
      trackDrag(onMove);
    },
    [editing, commitEdit, rowCount, pointerToCell, scrollRef, setSelection],
  );

  const onRowNumMouseDown = useCallback(
    (e, vr) => {
      if (e.button !== 0) return;
      if (editing) commitEdit(null);
      scrollRef.current?.focus();
      setSelection((prev) => ({
        anchor: { r: e.shiftKey ? prev.anchor.r : vr, c: 0 },
        focus: { r: vr, c: colCount - 1 },
        active: { r: vr, c: 0 },
      }));
      const onMove = (ev) => {
        const cell = pointerToCell(ev.clientX, ev.clientY);
        setSelection((prev) => ({
          anchor: { r: prev.anchor.r, c: 0 },
          focus: { r: cell.r, c: colCount - 1 },
          active: { r: cell.r, c: 0 },
        }));
      };
      trackDrag(onMove);
    },
    [editing, commitEdit, colCount, pointerToCell, scrollRef, setSelection],
  );

  const onFillMouseDown = useCallback(
    (e) => {
      e.stopPropagation();
      e.preventDefault();
      scrollRef.current?.focus();
      let last = null;
      const onMove = (ev) => {
        last = pointerToCell(ev.clientX, ev.clientY);
        setFillPreview(computeFillRect(selRect, last));
      };
      trackDrag(onMove, () => {
        if (last) applyFill(last);
        setFillPreview(null);
      });
    },
    [pointerToCell, applyFill, selRect, scrollRef],
  );

  const onResizeMouseDown = useCallback(
    (e, col) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = colWidths[col] || DEFAULT_COL_W;
      setResizingCol(col);
      let recorded = false;
      const onMove = (ev) => {
        if (!recorded) {
          recorded = true;
          pushHistory();
        }
        const w = Math.max(MIN_COL_W, startW + ev.clientX - startX);
        setColWidths((prev) => {
          const next = prev.slice();
          next[col] = w;
          return next;
        });
      };
      trackDrag(onMove, () => setResizingCol(null));
    },
    [colWidths, pushHistory, setColWidths],
  );

  return {
    fillPreview,
    setFillPreview,
    resizingCol,
    onCellMouseDown,
    onHeaderMouseDown,
    onRowNumMouseDown,
    onFillMouseDown,
    onResizeMouseDown,
  };
}
