import { useCallback } from "react";
import { computeFillRect, fillSeries } from "../sheetOps";

/** Cell-content writes: batched set, clear, and the fill family (drag, Ctrl+D, Ctrl+R). */
export default function useCellMutations({
  rows,
  setRows,
  colCount,
  viewOrder,
  selRect,
  setSelection,
  pushHistory,
}) {
  // Grouped, minimal copies.
  const setCells = useCallback(
    (changes) => {
      if (!changes.length) return;
      pushHistory();
      setRows((prev) => {
        const byRow = new Map();
        for (const ch of changes) {
          if (ch.r < 0 || ch.r >= prev.length) continue;
          let arr = byRow.get(ch.r);
          if (!arr) {
            arr = prev[ch.r].slice();
            while (arr.length < colCount) arr.push("");
            byRow.set(ch.r, arr);
          }
          arr[ch.c] = ch.value;
        }
        const next = prev.slice();
        for (const [r, arr] of byRow) next[r] = arr;
        return next;
      });
    },
    [pushHistory, setRows, colCount],
  );

  const clearSelection = useCallback(() => {
    const { r1, r2, c1, c2 } = selRect;
    const changes = [];
    for (let vr = r1; vr <= r2; vr++) {
      const base = viewOrder[vr];
      for (let c = c1; c <= c2; c++) changes.push({ r: base, c, value: "" });
    }
    setCells(changes);
  }, [selRect, viewOrder, setCells]);

  const applyFill = useCallback(
    (target) => {
      const src = selRect;
      const result = computeFillRect(src, target);
      if (!result) return;
      const { r1, r2, c1, c2, axis, direction } = result;
      const changes = [];
      if (axis === "row") {
        for (let c = c1; c <= c2; c++) {
          const baseValues = [];
          for (let vr = src.r1; vr <= src.r2; vr++)
            baseValues.push(String(rows[viewOrder[vr]]?.[c] ?? ""));
          const ordered = direction === 1 ? baseValues : baseValues.slice().reverse();
          const filled = fillSeries(ordered, r2 - r1 + 1);
          const finalSeries = direction === 1 ? filled : filled.slice().reverse();
          for (let i = 0; i < finalSeries.length; i++) {
            const vr = r1 + i;
            if (vr >= src.r1 && vr <= src.r2) continue;
            const base = viewOrder[vr];
            if (base == null) continue;
            changes.push({ r: base, c, value: finalSeries[i] });
          }
        }
      } else {
        for (let vr = r1; vr <= r2; vr++) {
          const base = viewOrder[vr];
          if (base == null) continue;
          const baseValues = [];
          for (let c = src.c1; c <= src.c2; c++)
            baseValues.push(String(rows[base]?.[c] ?? ""));
          const ordered = direction === 1 ? baseValues : baseValues.slice().reverse();
          const filled = fillSeries(ordered, c2 - c1 + 1);
          const finalSeries = direction === 1 ? filled : filled.slice().reverse();
          for (let i = 0; i < finalSeries.length; i++) {
            const c = c1 + i;
            if (c >= src.c1 && c <= src.c2) continue;
            changes.push({ r: base, c, value: finalSeries[i] });
          }
        }
      }
      setCells(changes);
      setSelection({
        anchor: { r: r1, c: c1 },
        focus: { r: r2, c: c2 },
        active: { r: r1, c: c1 },
      });
    },
    [selRect, viewOrder, rows, setCells, setSelection],
  );

  const fillDown = useCallback(() => {
    const { r1, r2, c1, c2 } = selRect;
    const changes = [];
    if (r1 === r2) {
      if (r1 === 0) return;
      const aboveBase = viewOrder[r1 - 1];
      const base = viewOrder[r1];
      if (aboveBase == null || base == null) return;
      for (let c = c1; c <= c2; c++)
        changes.push({ r: base, c, value: rows[aboveBase]?.[c] ?? "" });
    } else {
      const topBase = viewOrder[r1];
      if (topBase == null) return;
      for (let c = c1; c <= c2; c++) {
        const value = rows[topBase]?.[c] ?? "";
        for (let vr = r1 + 1; vr <= r2; vr++) {
          const base = viewOrder[vr];
          if (base == null) continue;
          changes.push({ r: base, c, value });
        }
      }
    }
    setCells(changes);
  }, [selRect, viewOrder, rows, setCells]);

  const fillRight = useCallback(() => {
    const { r1, r2, c1, c2 } = selRect;
    const changes = [];
    if (c1 === c2) {
      if (c1 === 0) return;
      for (let vr = r1; vr <= r2; vr++) {
        const base = viewOrder[vr];
        if (base == null) continue;
        changes.push({ r: base, c: c1, value: rows[base]?.[c1 - 1] ?? "" });
      }
    } else {
      for (let vr = r1; vr <= r2; vr++) {
        const base = viewOrder[vr];
        if (base == null) continue;
        const value = rows[base]?.[c1] ?? "";
        for (let c = c1 + 1; c <= c2; c++) changes.push({ r: base, c, value });
      }
    }
    setCells(changes);
  }, [selRect, viewOrder, rows, setCells]);

  return { setCells, clearSelection, applyFill, fillDown, fillRight };
}
