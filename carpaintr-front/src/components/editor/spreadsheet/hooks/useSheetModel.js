import { useMemo, useState } from "react";
import { isNumeric } from "../sheetOps";

/**
 * The sheet's data and its view over it: grid content, column layout state,
 * filters/sort, and the derived `viewOrder` (base row indices after
 * filtering and sorting).
 */
export default function useSheetModel() {
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [colWidths, setColWidths] = useState([]);
  const [frozenCols, setFrozenCols] = useState(0);

  const [filters, setFilters] = useState({});
  const [valueFilters, setValueFilters] = useState({}); // { col: Set<string> }
  const [quickFilter, setQuickFilter] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState(null); // { col, dir: 'asc' | 'desc' }

  // Identity view? (needed to safely append rows)
  const hasFilters = useMemo(
    () =>
      quickFilter.trim() !== "" ||
      Object.values(filters).some((v) => v) ||
      Object.values(valueFilters).some((v) => v),
    [quickFilter, filters, valueFilters],
  );
  const identityView = !sort && !hasFilters;

  // Derived view order (filter + sort), array of base row indices
  const viewOrder = useMemo(() => {
    let idx = rows.map((_, i) => i);
    const q = quickFilter.trim().toLowerCase();
    const colFilters = Object.entries(filters).filter(([, v]) => v);
    const valFilterEntries = Object.entries(valueFilters).filter(([, v]) => v);
    if (q || colFilters.length || valFilterEntries.length) {
      idx = idx.filter((i) => {
        const row = rows[i];
        if (q && !row.some((cell) => String(cell).toLowerCase().includes(q)))
          return false;
        for (const [c, v] of colFilters) {
          if (!String(row[c] ?? "").toLowerCase().includes(v.toLowerCase()))
            return false;
        }
        for (const [cStr, set] of valFilterEntries) {
          const c = Number(cStr);
          const val = row[c] == null ? "" : String(row[c]);
          if (!set.has(val)) return false;
        }
        return true;
      });
    }
    if (sort) {
      const { col, dir } = sort;
      const mul = dir === "desc" ? -1 : 1;
      idx = [...idx].sort((a, b) => {
        const av = rows[a][col] ?? "";
        const bv = rows[b][col] ?? "";
        if (isNumeric(av) && isNumeric(bv))
          return (parseFloat(av) - parseFloat(bv)) * mul;
        return (
          String(av).localeCompare(String(bv), undefined, { numeric: true }) *
          mul
        );
      });
    }
    return idx;
  }, [rows, filters, quickFilter, valueFilters, sort]);

  return {
    headers,
    setHeaders,
    rows,
    setRows,
    colWidths,
    setColWidths,
    frozenCols,
    setFrozenCols,
    filters,
    setFilters,
    valueFilters,
    setValueFilters,
    quickFilter,
    setQuickFilter,
    showFilters,
    setShowFilters,
    sort,
    setSort,
    hasFilters,
    identityView,
    viewOrder,
    rowCount: viewOrder.length,
    colCount: headers.length,
  };
}
