import { useCallback, useEffect, useMemo, useState } from "react";
import { clamp, clampSelection } from "../sheetOps";
import { cellSelection } from "../constants";

/** Selection rectangle in view coordinates plus the movement helpers. */
export default function useSelection({ rowCount, colCount, scrollCellIntoView }) {
  const [selection, setSelection] = useState(() => cellSelection(0, 0));

  // Rows/columns can vanish under the selection (delete, filter, undo).
  useEffect(() => {
    setSelection((prev) => clampSelection(prev, rowCount, colCount));
  }, [rowCount, colCount]);

  const selRect = useMemo(() => {
    const { anchor, focus } = selection;
    return {
      r1: Math.min(anchor.r, focus.r),
      r2: Math.max(anchor.r, focus.r),
      c1: Math.min(anchor.c, focus.c),
      c2: Math.max(anchor.c, focus.c),
    };
  }, [selection]);

  const setFocus = useCallback(
    (r, c, extend) => {
      const nr = clamp(r, 0, Math.max(0, rowCount - 1));
      const nc = clamp(c, 0, Math.max(0, colCount - 1));
      setSelection((prev) =>
        extend
          ? { anchor: prev.anchor, focus: { r: nr, c: nc }, active: { r: nr, c: nc } }
          : { anchor: { r: nr, c: nc }, focus: { r: nr, c: nc }, active: { r: nr, c: nc } },
      );
      scrollCellIntoView(nr, nc);
    },
    [rowCount, colCount, scrollCellIntoView],
  );

  const selectColumn = useCallback(
    (c, extend) => {
      setSelection((prev) => ({
        anchor: { r: 0, c: extend ? prev.anchor.c : c },
        focus: { r: rowCount - 1, c },
        active: { r: 0, c },
      }));
    },
    [rowCount],
  );

  const selectRow = useCallback(
    (r, extend) => {
      setSelection((prev) => ({
        anchor: { r: extend ? prev.anchor.r : r, c: 0 },
        focus: { r, c: colCount - 1 },
        active: { r, c: 0 },
      }));
    },
    [colCount],
  );

  const selectAll = useCallback(() => {
    setSelection({
      anchor: { r: 0, c: 0 },
      focus: { r: rowCount - 1, c: colCount - 1 },
      active: { r: 0, c: 0 },
    });
  }, [rowCount, colCount]);

  return {
    selection,
    setSelection,
    selRect,
    setFocus,
    selectColumn,
    selectRow,
    selectAll,
  };
}
