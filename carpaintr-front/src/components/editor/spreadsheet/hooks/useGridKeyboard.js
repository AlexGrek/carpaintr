import { useCallback } from "react";
import { advanceActiveInBlock, dataEdge } from "../sheetOps";
import { ARROW_DELTA, ROW_H } from "../constants";

/** Keyboard shortcuts and navigation on the grid's scroll container. */
export default function useGridKeyboard({
  editing,
  renaming,
  selection,
  setSelection,
  selRect,
  viewportHeight,
  rowCount,
  colCount,
  rows,
  viewOrder,
  setFocus,
  startEdit,
  clearSelection,
  undo,
  redo,
  fillDown,
  fillRight,
  deleteSelectionRowsOrCols,
  insertSelectionRowsOrCols,
  openColumnMenuFor,
  selectColumn,
  selectRow,
  selectAll,
  scrollCellIntoView,
  openFind,
  toggleFilters,
  setCopied,
  nameBoxRef,
}) {
  return useCallback(
    (e) => {
      if (editing || renaming != null) return;
      const meta = e.ctrlKey || e.metaKey;
      const { r, c } = selection.active;
      const rect = selRect;
      const isBlock = rect.r2 > rect.r1 || rect.c2 > rect.c1;
      const pageRows = Math.max(1, Math.floor(viewportHeight / ROW_H) - 1);

      if (meta && e.key.toLowerCase() === "g") {
        e.preventDefault();
        nameBoxRef.current?.focus();
        nameBoxRef.current?.select();
        return;
      }
      if (meta && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openFind(false);
        return;
      }
      if (meta && e.key.toLowerCase() === "h") {
        e.preventDefault();
        openFind(true);
        return;
      }
      if (meta && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        toggleFilters();
        return;
      }
      if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        openColumnMenuFor(c);
        return;
      }
      if (meta && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
        return;
      }
      if (meta && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        e.preventDefault();
        redo();
        return;
      }
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (meta && e.key.toLowerCase() === "d") {
        e.preventDefault();
        fillDown();
        return;
      }
      if (meta && e.key.toLowerCase() === "r") {
        e.preventDefault();
        fillRight();
        return;
      }
      if (meta && e.key === "-") {
        e.preventDefault();
        deleteSelectionRowsOrCols();
        return;
      }
      if (meta && e.shiftKey && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        insertSelectionRowsOrCols();
        return;
      }
      if (meta && ARROW_DELTA[e.key]) {
        e.preventDefault();
        const [dr, dc] = ARROW_DELTA[e.key];
        const getValue = (rr, cc) => rows[viewOrder[rr]]?.[cc];
        const dest = dataEdge(getValue, r, c, dr, dc, rowCount, colCount);
        setFocus(dest.r, dest.c, e.shiftKey);
        return;
      }

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          setFocus(r + 1, c, e.shiftKey);
          return;
        case "ArrowUp":
          e.preventDefault();
          setFocus(r - 1, c, e.shiftKey);
          return;
        case "ArrowRight":
          e.preventDefault();
          setFocus(r, c + 1, e.shiftKey);
          return;
        case "ArrowLeft":
          e.preventDefault();
          setFocus(r, c - 1, e.shiftKey);
          return;
        case "Home":
          e.preventDefault();
          setFocus(r, 0, e.shiftKey);
          return;
        case "End":
          e.preventDefault();
          setFocus(r, colCount - 1, e.shiftKey);
          return;
        case "PageDown":
          e.preventDefault();
          setFocus(r + pageRows, c, e.shiftKey);
          return;
        case "PageUp":
          e.preventDefault();
          setFocus(r - pageRows, c, e.shiftKey);
          return;
        case " ":
          if (meta) {
            e.preventDefault();
            selectColumn(c, false);
          } else if (e.shiftKey) {
            e.preventDefault();
            selectRow(r, false);
          }
          return;
        case "Tab": {
          e.preventDefault();
          if (isBlock) {
            const next = advanceActiveInBlock(rect, selection.active, "col", e.shiftKey);
            setSelection((prev) => ({ ...prev, active: next }));
            scrollCellIntoView(next.r, next.c);
          } else {
            setFocus(r, c + (e.shiftKey ? -1 : 1), false);
          }
          return;
        }
        case "Enter": {
          e.preventDefault();
          if (isBlock) {
            const next = advanceActiveInBlock(rect, selection.active, "row", e.shiftKey);
            setSelection((prev) => ({ ...prev, active: next }));
            scrollCellIntoView(next.r, next.c);
          } else {
            setFocus(e.shiftKey ? r - 1 : r + 1, c, false);
          }
          return;
        }
        case "F2":
          e.preventDefault();
          startEdit(r, c, null, "edit");
          return;
        case "Delete":
        case "Backspace":
          e.preventDefault();
          clearSelection();
          return;
        case "Escape":
          e.preventDefault();
          e.stopPropagation();
          setCopied(null);
          return;
        default:
          if (e.key.length === 1 && !meta && !e.altKey) {
            e.preventDefault();
            startEdit(r, c, e.key, "enter");
          }
      }
    },
    [
      editing,
      renaming,
      selection,
      setSelection,
      selRect,
      viewportHeight,
      rowCount,
      colCount,
      rows,
      viewOrder,
      setFocus,
      startEdit,
      clearSelection,
      undo,
      redo,
      fillDown,
      fillRight,
      deleteSelectionRowsOrCols,
      insertSelectionRowsOrCols,
      openColumnMenuFor,
      selectColumn,
      selectRow,
      selectAll,
      scrollCellIntoView,
      openFind,
      toggleFilters,
      setCopied,
      nameBoxRef,
    ],
  );
}
