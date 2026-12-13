import { useCallback, useEffect, useRef, useState } from "react";
import { ARROW_DELTA } from "../constants";

/**
 * In-cell editing: the overlay input's value/focus, commit/cancel, and the
 * overlay's own keyboard handling. `editing` lives in the caller so undo/redo
 * can cancel an edit without a circular hook dependency.
 */
export default function useCellEditing({
  editing,
  setEditing,
  rows,
  viewOrder,
  scrollCellIntoView,
  setCells,
  setFocus,
}) {
  const [editValue, setEditValue] = useState("");
  const editInputRef = useRef(null);

  const startEdit = useCallback(
    (r, c, initial, mode = "edit") => {
      const base = viewOrder[r];
      if (base == null) return;
      setEditing({ r, c, mode });
      setEditValue(initial != null ? initial : String(rows[base][c] ?? ""));
      scrollCellIntoView(r, c);
    },
    [viewOrder, rows, scrollCellIntoView, setEditing],
  );

  const commitEdit = useCallback(
    (move) => {
      if (!editing) return;
      const base = viewOrder[editing.r];
      const current = String(rows[base]?.[editing.c] ?? "");
      if (current !== editValue)
        setCells([{ r: base, c: editing.c, value: editValue }]);
      setEditing(null);
      if (move) setFocus(editing.r + move.dr, editing.c + move.dc, false);
    },
    [editing, editValue, viewOrder, rows, setCells, setFocus, setEditing],
  );

  const cancelEdit = useCallback(() => setEditing(null), [setEditing]);

  useEffect(() => {
    if (editing && editInputRef.current) {
      // The formula bar starts an edit too and keeps the caret.
      if (document.activeElement?.dataset?.testid === "sheet-formulabar-input")
        return;
      const el = editInputRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [editing]);

  const editOverlayKeyDown = useCallback(
    (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        commitEdit({ dr: e.shiftKey ? -1 : 1, dc: 0 });
      } else if (e.key === "Tab") {
        e.preventDefault();
        commitEdit({ dr: 0, dc: e.shiftKey ? -1 : 1 });
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelEdit();
      } else if (editing?.mode === "enter" && ARROW_DELTA[e.key]) {
        e.preventDefault();
        const [dr, dc] = ARROW_DELTA[e.key];
        commitEdit({ dr, dc });
      }
    },
    [editing, commitEdit, cancelEdit],
  );

  return {
    editValue,
    setEditValue,
    editInputRef,
    startEdit,
    commitEdit,
    cancelEdit,
    editOverlayKeyDown,
  };
}
