import { useCallback, useMemo, useRef, useState } from "react";

/**
 * Column dropdown menu: open position, the distinct-value source for its
 * value filter (honours every other active filter), and keyboard opening.
 */
export default function useColumnMenu({
  rows,
  filters,
  valueFilters,
  quickFilter,
  activeRow,
  scrollCellIntoView,
}) {
  const [colMenu, setColMenu] = useState(null); // { col, x, y }
  const headerRefs = useRef({});

  const colMenuValueSource = useMemo(() => {
    if (!colMenu) return { values: [], hasBlanks: false };
    const col = colMenu.col;
    const q = quickFilter.trim().toLowerCase();
    const textFilterEntries = Object.entries(filters).filter(([, v]) => v);
    const values = [];
    let hasBlanks = false;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (q && !row.some((cell) => String(cell).toLowerCase().includes(q))) continue;
      let ok = true;
      for (const [fc, fv] of textFilterEntries) {
        if (!String(row[fc] ?? "").toLowerCase().includes(fv.toLowerCase())) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const [fcStr, fset] of Object.entries(valueFilters)) {
        const fc = Number(fcStr);
        if (fc === col || !fset) continue;
        if (!fset.has(row[fc] == null ? "" : String(row[fc]))) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const v = row[col] == null ? "" : String(row[col]);
      if (v === "") hasBlanks = true;
      else values.push(v);
    }
    return { values, hasBlanks };
  }, [colMenu, rows, filters, quickFilter, valueFilters]);

  const openColumnMenuFor = useCallback(
    (c) => {
      scrollCellIntoView(activeRow, c);
      requestAnimationFrame(() => {
        const el = headerRefs.current[c];
        const rect = el ? el.getBoundingClientRect() : null;
        if (rect) setColMenu({ col: c, x: rect.left, y: rect.bottom + 2 });
      });
    },
    [activeRow, scrollCellIntoView],
  );

  return { colMenu, setColMenu, colMenuValueSource, openColumnMenuFor, headerRefs };
}
