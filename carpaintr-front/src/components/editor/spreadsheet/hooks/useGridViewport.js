import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { clamp } from "../sheetOps";
import {
  DEFAULT_COL_W,
  FILTER_H,
  HEADER_H,
  OVERSCAN_X,
  OVERSCAN_Y,
  ROW_H,
} from "../constants";

/**
 * Virtualized grid geometry: column offsets, canvas size, the visible
 * row/column windows, scroll tracking and scroll-into-view.
 */
export default function useGridViewport({
  open,
  colWidths,
  colCount,
  rowCount,
  frozenCols,
  showFilters,
}) {
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const scrollRef = useRef(null);
  const rafRef = useRef(0);

  // ---- Column offsets (prefix sums) ----
  const colOffsets = useMemo(() => {
    const offs = new Array(colCount + 1);
    offs[0] = 0;
    for (let i = 0; i < colCount; i++)
      offs[i + 1] = offs[i] + (colWidths[i] || DEFAULT_COL_W);
    return offs;
  }, [colWidths, colCount]);

  const gutterW = useMemo(
    () => Math.max(48, 20 + String(rowCount).length * 9),
    [rowCount],
  );
  const totalColW = colOffsets[colCount] || 0;
  const headerTotal = HEADER_H + (showFilters ? FILTER_H : 0);
  const canvasW = gutterW + totalColW;
  const canvasH = headerTotal + rowCount * ROW_H;
  const frozenColsClamped = Math.min(frozenCols, Math.max(0, colCount - 1));
  const frozenWidth = colOffsets[frozenColsClamped] || 0;

  // ---- Visible ranges ----
  const firstRow = clamp(
    Math.floor(scroll.top / ROW_H) - OVERSCAN_Y,
    0,
    Math.max(0, rowCount),
  );
  const lastRow = clamp(
    Math.ceil((scroll.top + viewport.height) / ROW_H) + OVERSCAN_Y,
    0,
    rowCount,
  );

  const findCol = useCallback(
    (x) => {
      let lo = 0;
      let hi = colCount;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (colOffsets[mid] <= x) lo = mid + 1;
        else hi = mid;
      }
      return clamp(lo - 1, 0, colCount - 1);
    },
    [colOffsets, colCount],
  );

  const firstCol = clamp(findCol(scroll.left - gutterW) - OVERSCAN_X, 0, colCount);
  const lastCol = clamp(
    findCol(scroll.left + viewport.width - gutterW) + 1 + OVERSCAN_X,
    0,
    colCount,
  );
  const isColVisible = useCallback(
    (c) => c < frozenColsClamped || (c >= firstCol && c < lastCol),
    [frozenColsClamped, firstCol, lastCol],
  );

  // ---- Scroll handling (rAF-throttled) ----
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      setScroll({ top: el.scrollTop, left: el.scrollLeft });
    });
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setViewport({ width: el.clientWidth, height: el.clientHeight });
    });
    ro.observe(el);
    setViewport({ width: el.clientWidth, height: el.clientHeight });
    return () => ro.disconnect();
  }, [open]);

  const resetScroll = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
    setScroll({ top: 0, left: 0 });
  }, []);

  const scrollCellIntoView = useCallback(
    (r, c) => {
      const el = scrollRef.current;
      if (!el) return;
      const cellTop = r * ROW_H;
      const cellBottom = cellTop + ROW_H;
      const viewTop = el.scrollTop;
      const usableH = el.clientHeight - headerTotal;
      if (cellTop < viewTop) el.scrollTop = cellTop;
      else if (cellBottom > viewTop + usableH) el.scrollTop = cellBottom - usableH;

      if (c >= frozenColsClamped) {
        const cellLeft = colOffsets[c];
        const cellRight = colOffsets[c + 1];
        const viewLeft = el.scrollLeft;
        const usableW = el.clientWidth - gutterW;
        if (cellLeft < viewLeft + frozenWidth)
          el.scrollLeft = Math.max(0, cellLeft - frozenWidth);
        else if (cellRight > viewLeft + usableW) el.scrollLeft = cellRight - usableW;
      }
    },
    [colOffsets, gutterW, headerTotal, frozenColsClamped, frozenWidth],
  );

  return {
    scrollRef,
    scroll,
    viewport,
    colOffsets,
    gutterW,
    headerTotal,
    canvasW,
    canvasH,
    frozenColsClamped,
    frozenWidth,
    firstRow,
    lastRow,
    findCol,
    isColVisible,
    handleScroll,
    resetScroll,
    scrollCellIntoView,
  };
}
