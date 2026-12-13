import { useCallback, useEffect, useRef, useState } from "react";
import { serializeCsv } from "../sheetOps";

/** Save/close flow: dirty tracking, the unsaved-changes dialog, and Ctrl/Cmd+S. */
export default function useSheetSave({
  headers,
  rows,
  viewOrder,
  colCount,
  editing,
  editValue,
  setEditing,
  onSave,
  onClose,
}) {
  const [unsavedDialogOpen, setUnsavedDialogOpen] = useState(false);
  const savedHeadersRef = useRef([]);
  const savedRowsRef = useRef([]);

  // Marks the freshly loaded content as the clean baseline.
  const markSaved = useCallback((savedHeaders, savedRows) => {
    savedHeadersRef.current = savedHeaders;
    savedRowsRef.current = savedRows;
  }, []);

  const requestClose = useCallback(() => {
    if (headers !== savedHeadersRef.current || rows !== savedRowsRef.current) {
      setUnsavedDialogOpen(true);
    } else {
      onClose();
    }
  }, [headers, rows, onClose]);

  const handleSave = useCallback(() => {
    let outRows = rows;
    if (editing) {
      const base = viewOrder[editing.r];
      if (base != null && String(rows[base]?.[editing.c] ?? "") !== editValue) {
        outRows = rows.slice();
        const arr = outRows[base].slice();
        while (arr.length < colCount) arr.push("");
        arr[editing.c] = editValue;
        outRows[base] = arr;
      }
      setEditing(null);
    }
    const csv = serializeCsv(headers, outRows);
    savedHeadersRef.current = headers;
    savedRowsRef.current = outRows;
    onSave(csv);
    onClose();
  }, [editing, editValue, viewOrder, colCount, headers, rows, onSave, onClose, setEditing]);

  // Ctrl/Cmd+S saves from anywhere in the editor (grid, cell editor, formula
  // bar, name box, find panel). Captured on the root because those inputs stop
  // key propagation, and the browser would otherwise open "Save page as".
  // Goes through a ref so the handler doesn't change on every render.
  const handleSaveRef = useRef(handleSave);
  useEffect(() => {
    handleSaveRef.current = handleSave;
  }, [handleSave]);

  const onRootKeyDownCapture = useCallback((e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      e.stopPropagation();
      handleSaveRef.current();
    }
  }, []);

  return {
    unsavedDialogOpen,
    setUnsavedDialogOpen,
    markSaved,
    requestClose,
    handleSave,
    onRootKeyDownCapture,
  };
}
