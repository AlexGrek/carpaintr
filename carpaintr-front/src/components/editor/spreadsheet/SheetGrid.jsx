import { useCallback, useMemo } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Filter } from "lucide-react";
import { useLocale } from "../../../localization/LocaleContext";
import { colLabel, isNumeric } from "./sheetOps";
import { DEFAULT_COL_W, FILTER_H, HEADER_H, ROW_H } from "./constants";

/**
 * The virtualized grid: header + filter row, visible data rows, and the
 * selection / fill / copy / edit overlays. Pure rendering; all behaviour comes
 * in through the hook results passed as props.
 *
 * Props:
 *  - model:    useSheetModel() result
 *  - layout:   useGridViewport() result
 *  - sel:      useSelection() result
 *  - editing / edit: current edit target + useCellEditing() result
 *  - pointer:  usePointerInteractions() result
 *  - colOps:   useRowColumnOps() result (rename / auto-fit)
 *  - columnMenu: useColumnMenu() result
 *  - copied:   copy/cut marquee rectangle (or null)
 *  - handlers: scroll-container event handlers
 *  - children: rendered after the scroll container (find panel)
 */
const SheetGrid = ({
  model,
  layout,
  sel,
  editing,
  edit,
  pointer,
  colOps,
  columnMenu,
  copied,
  handlers,
  children,
}) => {
  const { str } = useLocale();
  const {
    headers,
    rows,
    colWidths,
    filters,
    setFilters,
    valueFilters,
    sort,
    showFilters,
    viewOrder,
    rowCount,
    colCount,
  } = model;
  const {
    scrollRef,
    scroll,
    colOffsets,
    gutterW,
    headerTotal,
    canvasW,
    canvasH,
    frozenColsClamped,
    frozenWidth,
    firstRow,
    lastRow,
    isColVisible,
    handleScroll,
  } = layout;
  const { selection, selRect, selectAll } = sel;
  const { editValue, setEditValue, editInputRef, startEdit, commitEdit, editOverlayKeyDown } = edit;
  const {
    fillPreview,
    resizingCol,
    onCellMouseDown,
    onHeaderMouseDown,
    onRowNumMouseDown,
    onFillMouseDown,
    onResizeMouseDown,
  } = pointer;
  const { renaming, setRenaming, renameValue, setRenameValue, commitRename, autoFitColumn } =
    colOps;
  const { headerRefs, setColMenu } = columnMenu;

  // Frozen columns sit in a `position: sticky` wrapper that is a flex sibling
  // of the row-number gutter, so they stay put on horizontal scroll yet occupy
  // the same row band. Their cells are positioned relative to the wrapper.
  const frozenWrapperStyle = (height) => ({
    position: "sticky",
    left: gutterW,
    flex: "none",
    width: frozenWidth,
    height,
  });

  const renderHeaderCells = () => {
    const cells = [];
    const frozenCells = [];
    for (let c = 0; c < colCount; c++) {
      if (!isColVisible(c)) continue;
      const frozen = c < frozenColsClamped;
      const left = frozen ? colOffsets[c] : gutterW + colOffsets[c];
      const width = colWidths[c] || DEFAULT_COL_W;
      const isColSel = c >= selRect.c1 && c <= selRect.c2;
      const dir = sort && sort.col === c ? sort.dir : null;
      const isFilteredCol = !!valueFilters[c] || !!filters[c];
      (frozen ? frozenCells : cells).push(
        <div
          key={c}
          ref={(el) => {
            headerRefs.current[c] = el;
          }}
          className={`sheet-head-cell${isColSel ? " is-col-selected" : ""}${frozen ? " sheet-frozen" : ""}${
            frozen && c === frozenColsClamped - 1 ? " is-frozen-edge" : ""
          }`}
          style={{ position: "absolute", left, width, height: HEADER_H }}
          data-testid={`sheet-head-${c}`}
          onMouseDown={(e) => onHeaderMouseDown(e, c)}
        >
          <span className="sheet-head-badge">{colLabel(c)}</span>
          {renaming === c ? (
            <input
              className="sheet-head-rename-input"
              value={renameValue}
              autoFocus
              data-testid={`sheet-head-rename-${c}`}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={commitRename}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") commitRename();
                else if (e.key === "Escape") setRenaming(null);
              }}
            />
          ) : (
            <div
              className="sheet-head-name"
              title={headers[c]}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setRenaming(c);
                setRenameValue(headers[c]);
              }}
            >
              <span className="sheet-head-label">{headers[c]}</span>
              {dir && (
                <span className="sheet-head-sort">
                  {dir === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            className={`sheet-head-menu-btn${isFilteredCol ? " is-filtered" : ""}`}
            data-testid={`sheet-col-menu-${c}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const btnRect = e.currentTarget.getBoundingClientRect();
              setColMenu({ col: c, x: btnRect.left, y: btnRect.bottom + 2 });
            }}
          >
            {isFilteredCol ? <Filter size={12} /> : <ChevronDown size={12} />}
          </button>
          <div
            className={`sheet-resize-handle${resizingCol === c ? " is-active" : ""}`}
            data-testid={`sheet-resize-${c}`}
            onMouseDown={(e) => onResizeMouseDown(e, c)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              autoFitColumn(c);
            }}
          />
        </div>,
      );
    }
    return { cells, frozenCells };
  };

  const renderFilterCells = () => {
    if (!showFilters) return { cells: [], frozenCells: [] };
    const cells = [];
    const frozenCells = [];
    for (let c = 0; c < colCount; c++) {
      if (!isColVisible(c)) continue;
      const frozen = c < frozenColsClamped;
      const left = frozen ? colOffsets[c] : gutterW + colOffsets[c];
      const width = colWidths[c] || DEFAULT_COL_W;
      (frozen ? frozenCells : cells).push(
        <div
          key={c}
          className={`sheet-filter-cell${frozen ? " sheet-frozen" : ""}${
            frozen && c === frozenColsClamped - 1 ? " is-frozen-edge" : ""
          }`}
          style={{ position: "absolute", left, width, top: HEADER_H, height: FILTER_H }}
        >
          <input
            className="sheet-filter-input"
            placeholder={str("Filter")}
            value={filters[c] || ""}
            data-testid={`sheet-filter-${c}`}
            onChange={(e) => setFilters((prev) => ({ ...prev, [c]: e.target.value }))}
            // The grid owns key/clipboard/context-menu handling on its scroll
            // container; typing or pasting here must not leak into the cells.
            onKeyDown={(e) => e.stopPropagation()}
            onCopy={(e) => e.stopPropagation()}
            onCut={(e) => e.stopPropagation()}
            onPaste={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
          />
        </div>,
      );
    }
    return { cells, frozenCells };
  };

  const renderRows = () => {
    const els = [];
    for (let vr = firstRow; vr < lastRow; vr++) {
      const base = viewOrder[vr];
      const row = rows[base] || [];
      const rowSel = vr >= selRect.r1 && vr <= selRect.r2;
      const cells = [];
      const frozenCells = [];
      for (let c = 0; c < colCount; c++) {
        if (!isColVisible(c)) continue;
        const frozen = c < frozenColsClamped;
        const left = frozen ? colOffsets[c] : gutterW + colOffsets[c];
        const width = colWidths[c] || DEFAULT_COL_W;
        const val = row[c] == null ? "" : row[c];
        const isEditing = editing && editing.r === vr && editing.c === c;
        (frozen ? frozenCells : cells).push(
          <div
            key={c}
            className={`sheet-cell${vr % 2 ? " is-alt" : ""}${frozen ? " sheet-frozen" : ""}${
              frozen && c === frozenColsClamped - 1 ? " is-frozen-edge" : ""
            }`}
            style={{ position: "absolute", top: 0, left, width, height: ROW_H }}
            data-testid={`sheet-cell-${vr}-${c}`}
            onMouseDown={(e) => onCellMouseDown(e, vr, c)}
            onDoubleClick={() => startEdit(vr, c, null, "edit")}
          >
            {!isEditing && (
              <span className={`sheet-cell-text${isNumeric(val) ? " is-number" : ""}`}>{val}</span>
            )}
          </div>,
        );
      }
      els.push(
        <div key={base} className="sheet-row" style={{ top: vr * ROW_H, height: ROW_H, width: canvasW }}>
          <div
            className={`sheet-rownum${rowSel ? " is-row-selected" : ""}`}
            style={{ width: gutterW, height: ROW_H }}
            data-testid={`sheet-rownum-${vr}`}
            onMouseDown={(e) => onRowNumMouseDown(e, vr)}
          >
            {base + 1}
          </div>
          {frozenColsClamped > 0 && (
            <div style={frozenWrapperStyle(ROW_H)}>{frozenCells}</div>
          )}
          {cells}
        </div>,
      );
    }
    return els;
  };

  const headerCellEls = renderHeaderCells();
  const filterCellEls = renderFilterCells();

  // Overlay boxes in canvas coordinates. A rectangle crossing the freeze line
  // is split in two: the frozen part rides along with the horizontal scroll,
  // the scrolling part is clipped where it slides under the frozen columns.
  const overlayLeft = frozenColsClamped > 0 ? scroll.left : 0;
  const overlayBoxes = useCallback(
    (r1, r2, c1, c2) => {
      const top = r1 * ROW_H;
      const height = (r2 - r1 + 1) * ROW_H;
      const fc = frozenColsClamped;
      const boxes = [];
      if (fc > 0 && c1 < fc) {
        const last = Math.min(c2, fc - 1);
        boxes.push({
          left: gutterW + colOffsets[c1] + overlayLeft,
          width: colOffsets[last + 1] - colOffsets[c1],
          top,
          height,
        });
      }
      if (c2 >= fc) {
        let l = colOffsets[Math.max(c1, fc)];
        if (fc > 0) l = Math.max(l, overlayLeft + frozenWidth);
        const r = colOffsets[c2 + 1];
        if (r > l) boxes.push({ left: gutterW + l, width: r - l, top, height });
      }
      return boxes;
    },
    [frozenColsClamped, frozenWidth, gutterW, colOffsets, overlayLeft],
  );

  const overlays = useMemo(() => {
    if (!rowCount || !colCount) return null;
    const { r1, r2, c1, c2 } = selRect;
    const { r, c } = selection.active;
    const handleBoxes = overlayBoxes(r2, r2, c2, c2);
    const handleBox = handleBoxes.length ? handleBoxes[handleBoxes.length - 1] : null;
    return (
      <>
        {overlayBoxes(r1, r2, c1, c2).map((b, i) => (
          <div key={`sel${i}`} className="sheet-selection" style={b} />
        ))}
        {overlayBoxes(r, r, c, c).map((b, i) => (
          <div key={`act${i}`} className="sheet-active" style={b} />
        ))}
        {!editing && handleBox && (
          <div
            className="sheet-fill-handle"
            data-testid="sheet-fill-handle"
            style={{ left: handleBox.left + handleBox.width - 4, top: (r2 + 1) * ROW_H - 4 }}
            onMouseDown={onFillMouseDown}
          />
        )}
        {copied &&
          overlayBoxes(copied.r1, copied.r2, copied.c1, copied.c2).map((b, i) => (
            <div key={`cp${i}`} className={`sheet-copied${copied.cut ? " is-cut" : ""}`} style={b} />
          ))}
        {fillPreview &&
          overlayBoxes(fillPreview.r1, fillPreview.r2, fillPreview.c1, fillPreview.c2).map((b, i) => (
            <div key={`fp${i}`} className="sheet-fill-preview" style={b} />
          ))}
      </>
    );
  }, [
    rowCount,
    colCount,
    selRect,
    selection.active,
    overlayBoxes,
    editing,
    copied,
    fillPreview,
    onFillMouseDown,
  ]);

  const editOverlay = useMemo(() => {
    if (!editing) return null;
    const frozen = editing.c < frozenColsClamped;
    // The editor lives outside the frozen wrapper, so a frozen cell's box
    // follows the horizontal scroll by hand.
    const left = gutterW + colOffsets[editing.c] + (frozen ? overlayLeft : 0);
    const top = headerTotal + editing.r * ROW_H;
    const width = Math.max(colWidths[editing.c] || DEFAULT_COL_W, 80);
    return (
      <input
        ref={editInputRef}
        className="sheet-cell-input"
        style={{
          position: "absolute",
          left,
          top,
          width,
          height: ROW_H,
          zIndex: frozen ? 13 : 12,
        }}
        value={editValue}
        data-testid="sheet-cell-input"
        onChange={(e) => setEditValue(e.target.value)}
        onBlur={(e) => {
          if (e.relatedTarget?.dataset?.testid === "sheet-formulabar-input") return;
          commitEdit(null);
        }}
        onKeyDown={editOverlayKeyDown}
      />
    );
  }, [
    editing,
    editValue,
    editInputRef,
    setEditValue,
    gutterW,
    colOffsets,
    colWidths,
    headerTotal,
    frozenColsClamped,
    overlayLeft,
    commitEdit,
    editOverlayKeyDown,
  ]);

  return (
    <div className="sheet-grid">
      <div
        className="sheet-scroll"
        ref={scrollRef}
        tabIndex={0}
        data-testid="sheet-scroll"
        onScroll={handleScroll}
        onKeyDown={handlers.onKeyDown}
        onCopy={handlers.onCopy}
        onCut={handlers.onCut}
        onPaste={handlers.onPaste}
        onContextMenu={handlers.onContextMenu}
      >
        <div className="sheet-canvas" style={{ width: canvasW, height: canvasH }}>
          <div className="sheet-header" style={{ width: canvasW, height: headerTotal }}>
            <div
              className="sheet-corner"
              style={{ width: gutterW, height: headerTotal }}
              data-testid="sheet-select-all"
              onClick={selectAll}
            />
            {frozenColsClamped > 0 && (
              <div style={{ ...frozenWrapperStyle(headerTotal), zIndex: 5 }}>
                {headerCellEls.frozenCells}
                {filterCellEls.frozenCells}
              </div>
            )}
            {headerCellEls.cells}
            {showFilters && (
              <div
                className="sheet-filter-corner"
                style={{ width: gutterW, top: HEADER_H, height: FILTER_H }}
              />
            )}
            {filterCellEls.cells}
          </div>
          <div
            className="sheet-body"
            style={{ top: headerTotal, width: canvasW, height: rowCount * ROW_H }}
          >
            {renderRows()}
            {overlays}
          </div>
          {editOverlay}
        </div>
      </div>
      {children}
    </div>
  );
};

export default SheetGrid;
