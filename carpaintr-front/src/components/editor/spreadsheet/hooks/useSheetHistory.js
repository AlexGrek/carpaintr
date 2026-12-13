import { useCallback, useRef, useState } from "react";
import { MAX_HISTORY } from "../constants";

/**
 * Undo/redo over whole-grid snapshots. Snapshots always hold the grid content.
 * Column insert/delete also stash the column-keyed view state (filters, sort,
 * freeze) so undoing them puts those back in step with the columns; other
 * edits leave that state alone.
 */
export default function useSheetHistory({ model, setEditing }) {
  const {
    headers,
    setHeaders,
    rows,
    setRows,
    colWidths,
    setColWidths,
    filters,
    setFilters,
    valueFilters,
    setValueFilters,
    sort,
    setSort,
    frozenCols,
    setFrozenCols,
  } = model;

  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const [, forceHistory] = useState(0);

  const takeSnapshot = useCallback(
    (withColState) => ({
      headers,
      rows,
      colWidths,
      ...(withColState
        ? { colState: { filters, valueFilters, sort, frozenCols } }
        : {}),
    }),
    [headers, rows, colWidths, filters, valueFilters, sort, frozenCols],
  );

  const applySnapshot = useCallback(
    (snap) => {
      setHeaders(snap.headers);
      setRows(snap.rows);
      setColWidths(snap.colWidths);
      if (snap.colState) {
        setFilters(snap.colState.filters);
        setValueFilters(snap.colState.valueFilters);
        setSort(snap.colState.sort);
        setFrozenCols(snap.colState.frozenCols);
      }
      setEditing(null);
    },
    [
      setHeaders,
      setRows,
      setColWidths,
      setFilters,
      setValueFilters,
      setSort,
      setFrozenCols,
      setEditing,
    ],
  );

  const pushHistory = useCallback(
    (withColState = false) => {
      pastRef.current.push(takeSnapshot(withColState));
      if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
      futureRef.current = [];
      forceHistory((n) => n + 1);
    },
    [takeSnapshot],
  );

  const undo = useCallback(() => {
    if (!pastRef.current.length) return;
    const snap = pastRef.current.pop();
    futureRef.current.unshift(takeSnapshot(!!snap.colState));
    applySnapshot(snap);
    forceHistory((n) => n + 1);
  }, [takeSnapshot, applySnapshot]);

  const redo = useCallback(() => {
    if (!futureRef.current.length) return;
    const snap = futureRef.current.shift();
    pastRef.current.push(takeSnapshot(!!snap.colState));
    applySnapshot(snap);
    forceHistory((n) => n + 1);
  }, [takeSnapshot, applySnapshot]);

  const resetHistory = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    forceHistory((n) => n + 1);
  }, []);

  return {
    pushHistory,
    undo,
    redo,
    resetHistory,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
  };
}
