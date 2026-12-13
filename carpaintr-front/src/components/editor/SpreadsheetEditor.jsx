import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Drawer, Button, Message, toaster } from "rsuite";
import { useLocale } from "../../localization/LocaleContext";
import Trans from "../../localization/Trans";
import ColumnMenu from "./spreadsheet/ColumnMenu";
import FindReplacePanel from "./spreadsheet/FindReplacePanel";
import FormulaBar from "./spreadsheet/FormulaBar";
import SheetContextMenu from "./spreadsheet/SheetContextMenu";
import SheetGrid from "./spreadsheet/SheetGrid";
import SheetStatusBar from "./spreadsheet/SheetStatusBar";
import SheetToolbar from "./spreadsheet/SheetToolbar";
import UnsavedChangesDialog from "./spreadsheet/UnsavedChangesDialog";
import useCellEditing from "./spreadsheet/hooks/useCellEditing";
import useCellMutations from "./spreadsheet/hooks/useCellMutations";
import useColumnMenu from "./spreadsheet/hooks/useColumnMenu";
import useDataCleanup from "./spreadsheet/hooks/useDataCleanup";
import useFindReplace from "./spreadsheet/hooks/useFindReplace";
import useGridKeyboard from "./spreadsheet/hooks/useGridKeyboard";
import useGridViewport from "./spreadsheet/hooks/useGridViewport";
import usePointerInteractions from "./spreadsheet/hooks/usePointerInteractions";
import useRowColumnOps from "./spreadsheet/hooks/useRowColumnOps";
import useSelection from "./spreadsheet/hooks/useSelection";
import useSheetClipboard from "./spreadsheet/hooks/useSheetClipboard";
import useSheetHistory from "./spreadsheet/hooks/useSheetHistory";
import useSheetModel from "./spreadsheet/hooks/useSheetModel";
import useSheetSave from "./spreadsheet/hooks/useSheetSave";
import { DEFAULT_COL_W, STATS_LIMIT, cellSelection } from "./spreadsheet/constants";
import { clamp, colLabel, parseAddress, parseCsv, selectionStats } from "./spreadsheet/sheetOps";
import "./spreadsheet/translations";
import "./SpreadsheetEditor.css";

/**
 * Excel-like CSV editor in a full-screen drawer. This component only wires the
 * pieces together; each concern lives in `spreadsheet/`:
 *   hooks/useSheetModel          data + filters/sort -> view order
 *   hooks/useSheetHistory        undo/redo
 *   hooks/useGridViewport        virtualization geometry and scrolling
 *   hooks/useSelection           selection rectangle and movement
 *   hooks/useCellEditing         in-cell editor
 *   hooks/useCellMutations       cell writes, clear, fill
 *   hooks/useSheetClipboard      copy / cut / paste
 *   hooks/useRowColumnOps        insert/delete rows & columns, rename, auto-fit
 *   hooks/useDataCleanup         dedupe, trim, apply sort, clear filters
 *   hooks/useFindReplace         find & replace
 *   hooks/useColumnMenu          column dropdown state
 *   hooks/usePointerInteractions mouse selection, fill handle, column resize
 *   hooks/useGridKeyboard        keyboard shortcuts
 *   hooks/useSheetSave           save / close / unsaved-changes flow
 */
const SpreadsheetEditor = ({ open, onClose, onSave, fileName, csvData }) => {
  const { str } = useLocale();

  const model = useSheetModel();
  const {
    headers,
    rows,
    colWidths,
    frozenCols,
    filters,
    valueFilters,
    quickFilter,
    showFilters,
    viewOrder,
    rowCount,
    colCount,
    hasFilters,
    sort,
    setHeaders,
    setRows,
    setColWidths,
    setFrozenCols,
    setFilters,
    setValueFilters,
    setQuickFilter,
    setShowFilters,
    setSort,
  } = model;

  // Lives here (not in useCellEditing) so undo/redo can cancel an edit
  // without a circular hook dependency.
  const [editing, setEditing] = useState(null); // { r, c, mode: 'edit' | 'enter' }
  const [contextMenu, setContextMenu] = useState(null); // { x, y }

  const history = useSheetHistory({ model, setEditing });
  const { pushHistory } = history;

  const layout = useGridViewport({
    open,
    colWidths,
    colCount,
    rowCount,
    frozenCols,
    showFilters,
  });
  const { scrollRef, scrollCellIntoView } = layout;

  const sel = useSelection({ rowCount, colCount, scrollCellIntoView });
  const { selection, setSelection, selRect, setFocus } = sel;

  const mutations = useCellMutations({
    rows,
    setRows,
    colCount,
    viewOrder,
    selRect,
    setSelection,
    pushHistory,
  });
  const { setCells } = mutations;

  const edit = useCellEditing({
    editing,
    setEditing,
    rows,
    viewOrder,
    scrollCellIntoView,
    setCells,
    setFocus,
  });
  const { editValue, commitEdit, startEdit } = edit;

  const clipboard = useSheetClipboard({
    model,
    selRect,
    setSelection,
    pushHistory,
    editInputRef: edit.editInputRef,
    str,
  });

  const colOps = useRowColumnOps({
    model,
    selRect,
    selection,
    setSelection,
    pushHistory,
    str,
  });

  const cleanup = useDataCleanup({
    model,
    selRect,
    setSelection,
    setCells,
    pushHistory,
    str,
  });

  const find = useFindReplace({
    rows,
    viewOrder,
    colCount,
    setFocus,
    setCells,
    str,
  });

  const columnMenu = useColumnMenu({
    rows,
    filters,
    valueFilters,
    quickFilter,
    activeRow: selection.active.r,
    scrollCellIntoView,
  });
  const { colMenu, setColMenu, colMenuValueSource } = columnMenu;

  const pointer = usePointerInteractions({
    scrollRef,
    gutterW: layout.gutterW,
    headerTotal: layout.headerTotal,
    frozenWidth: layout.frozenWidth,
    findCol: layout.findCol,
    rowCount,
    colCount,
    selRect,
    setSelection,
    editing,
    commitEdit,
    applyFill: mutations.applyFill,
    colWidths,
    setColWidths,
    pushHistory,
  });

  const toggleFilters = useCallback(() => setShowFilters((s) => !s), [setShowFilters]);

  const nameBoxRef = useRef(null);

  const onKeyDown = useGridKeyboard({
    editing,
    renaming: colOps.renaming,
    selection,
    setSelection,
    selRect,
    viewportHeight: layout.viewport.height,
    rowCount,
    colCount,
    rows,
    viewOrder,
    setFocus,
    startEdit,
    clearSelection: mutations.clearSelection,
    undo: history.undo,
    redo: history.redo,
    fillDown: mutations.fillDown,
    fillRight: mutations.fillRight,
    deleteSelectionRowsOrCols: colOps.deleteSelectionRowsOrCols,
    insertSelectionRowsOrCols: colOps.insertSelectionRowsOrCols,
    openColumnMenuFor: columnMenu.openColumnMenuFor,
    selectColumn: sel.selectColumn,
    selectRow: sel.selectRow,
    selectAll: sel.selectAll,
    scrollCellIntoView,
    openFind: find.openFind,
    toggleFilters,
    setCopied: clipboard.setCopied,
    nameBoxRef,
  });

  const save = useSheetSave({
    headers,
    rows,
    viewOrder,
    colCount,
    editing,
    editValue,
    setEditing,
    onSave,
    onClose,
  });
  const { unsavedDialogOpen, setUnsavedDialogOpen, handleSave } = save;

  // ---- Load / reset when opened with new data ----
  const { resetClipboard } = clipboard;
  const { setFillPreview } = pointer;
  const { resetFind } = find;
  const { markSaved } = save;
  const { resetHistory } = history;
  const { resetScroll } = layout;
  useEffect(() => {
    if (!open) return;
    const { headers: h, rows: r } = parseCsv(csvData);
    setHeaders(h);
    setRows(r);
    setColWidths(h.map(() => DEFAULT_COL_W));
    setFrozenCols(0);
    setFilters({});
    setValueFilters({});
    setQuickFilter("");
    setSort(null);
    setSelection(cellSelection(0, 0));
    setEditing(null);
    resetClipboard();
    setFillPreview(null);
    setContextMenu(null);
    setColMenu(null);
    resetFind();
    setUnsavedDialogOpen(false);
    markSaved(h, r);
    resetHistory();
    resetScroll();
  }, [
    open,
    csvData,
    setHeaders,
    setRows,
    setColWidths,
    setFrozenCols,
    setFilters,
    setValueFilters,
    setQuickFilter,
    setSort,
    setSelection,
    resetClipboard,
    setFillPreview,
    setColMenu,
    resetFind,
    setUnsavedDialogOpen,
    markSaved,
    resetHistory,
    resetScroll,
  ]);

  const openContextMenu = useCallback((e) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  }, []);

  const stats = useMemo(() => {
    const { r1, r2, c1, c2 } = selRect;
    return selectionStats(rows, viewOrder, r1, r2, c1, c2, STATS_LIMIT);
  }, [selRect, rows, viewOrder]);

  const multiRowSel = selRect.r2 > selRect.r1;

  const activeBase = viewOrder[selection.active.r];
  const activeAddressLabel =
    activeBase != null ? `${colLabel(selection.active.c)}${activeBase + 1}` : "";
  const activeRawValue =
    activeBase != null ? String(rows[activeBase]?.[selection.active.c] ?? "") : "";
  const formulaBarValue = editing ? editValue : activeRawValue;

  const jumpToAddress = (input) => {
    const addr = parseAddress(input);
    if (!addr) {
      toaster.push(
        <Message type="warning" showIcon closable>
          {str("Invalid reference")}
        </Message>,
        { placement: "topCenter" },
      );
      return;
    }
    // Labels show original row numbers; translate to view rows.
    const lastBase = Math.max(0, rows.length - 1);
    const r1 = viewOrder.indexOf(Math.min(addr.r1, lastBase));
    const r2 = viewOrder.indexOf(Math.min(addr.r2, lastBase));
    if (r1 < 0 || r2 < 0) {
      toaster.push(
        <Message type="warning" showIcon closable>
          {str("Row is hidden by the current filter")}
        </Message>,
        { placement: "topCenter" },
      );
      return;
    }
    const c1 = clamp(addr.c1, 0, Math.max(0, colCount - 1));
    const c2 = clamp(addr.c2, 0, Math.max(0, colCount - 1));
    setSelection({
      anchor: { r: r1, c: c1 },
      focus: { r: r2, c: c2 },
      active: { r: Math.min(r1, r2), c: c1 },
    });
    scrollCellIntoView(Math.min(r1, r2), c1);
    scrollRef.current?.focus();
  };

  return (
    <Drawer open={open} onClose={save.requestClose} size="full" keyboard={false}>
      <Drawer.Header>
        <Drawer.Title>
          <Trans>Edit CSV</Trans>: {fileName}
        </Drawer.Title>
        <Drawer.Actions>
          <Button onClick={save.requestClose} appearance="subtle" data-testid="sheet-cancel">
            <Trans>Cancel</Trans>
          </Button>
          <Button onClick={handleSave} appearance="primary" data-testid="sheet-save">
            <Trans>Save</Trans>
          </Button>
        </Drawer.Actions>
      </Drawer.Header>
      <Drawer.Body style={{ padding: 0, height: "100%", overflow: "hidden" }}>
        {open && (
          <div className="sheet-editor-root" onKeyDownCapture={save.onRootKeyDownCapture}>
            <SheetToolbar
              model={model}
              history={history}
              clipboard={clipboard}
              colOps={colOps}
              cleanup={cleanup}
              activeCol={selection.active.c}
              multiRowSel={multiRowSel}
              findOpen={find.findOpen}
              onToggleFind={() => find.setFindOpen((s) => !s)}
            />

            <FormulaBar
              nameBoxRef={nameBoxRef}
              addressLabel={activeAddressLabel}
              value={formulaBarValue}
              onNameJump={jumpToAddress}
              onFocusContent={() => {
                if (!editing) startEdit(selection.active.r, selection.active.c, null, "edit");
              }}
              onChangeContent={(v) => edit.setEditValue(v)}
              onCommitContent={(move) => commitEdit(move)}
              onCancelContent={() => edit.cancelEdit()}
              onBlurContent={() => commitEdit(null)}
            />

            <SheetGrid
              model={model}
              layout={layout}
              sel={sel}
              editing={editing}
              edit={edit}
              pointer={pointer}
              colOps={colOps}
              columnMenu={columnMenu}
              copied={clipboard.copied}
              handlers={{
                onKeyDown,
                onCopy: clipboard.doCopy,
                onCut: clipboard.doCut,
                onPaste: clipboard.doPaste,
                onContextMenu: openContextMenu,
              }}
            >
              {find.findOpen && (
                <FindReplacePanel
                  showReplace={find.findShowReplace}
                  onToggleReplace={() => find.setFindShowReplace((s) => !s)}
                  query={find.findQuery}
                  onQueryChange={find.setFindQuery}
                  replacement={find.findReplacement}
                  onReplacementChange={find.setFindReplacement}
                  matchCase={find.findMatchCase}
                  onMatchCaseChange={find.setFindMatchCase}
                  wholeCell={find.findWholeCell}
                  onWholeCellChange={find.setFindWholeCell}
                  matchCount={find.findMatchList.length}
                  matchIndex={
                    find.findMatchList.length
                      ? find.findActiveIndex % find.findMatchList.length
                      : -1
                  }
                  onNavigate={find.navigateMatch}
                  onReplaceOne={find.replaceOneAction}
                  onReplaceAll={find.replaceAllAction}
                  onClose={() => find.setFindOpen(false)}
                />
              )}
            </SheetGrid>

            <SheetStatusBar
              rowCount={rowCount}
              colCount={colCount}
              totalRows={rows.length}
              hasFilters={hasFilters}
              stats={stats}
              activeAddressLabel={activeAddressLabel}
            />

            {contextMenu && (
              <SheetContextMenu
                x={contextMenu.x}
                y={contextMenu.y}
                onClose={() => setContextMenu(null)}
                model={model}
                selection={selection}
                selRect={selRect}
                clipboard={clipboard}
                colOps={colOps}
                clearSelection={mutations.clearSelection}
              />
            )}

            {colMenu && (
              <ColumnMenu
                x={colMenu.x}
                y={colMenu.y}
                onClose={() => setColMenu(null)}
                colIndex={colMenu.col}
                columnLabel={headers[colMenu.col]}
                sortDir={sort && sort.col === colMenu.col ? sort.dir : null}
                isFrozen={colMenu.col < layout.frozenColsClamped}
                colCount={colCount}
                allValues={colMenuValueSource.values}
                hasBlanks={colMenuValueSource.hasBlanks}
                selected={valueFilters[colMenu.col] ?? null}
                onSort={(dir) => setSort({ col: colMenu.col, dir })}
                onClearSort={() => setSort(null)}
                onApplyFilter={(set) => {
                  setValueFilters((prev) => {
                    if (set == null) {
                      const next = { ...prev };
                      delete next[colMenu.col];
                      return next;
                    }
                    return { ...prev, [colMenu.col]: set };
                  });
                }}
                onClearFilter={() =>
                  setValueFilters((prev) => {
                    const next = { ...prev };
                    delete next[colMenu.col];
                    return next;
                  })
                }
                onRename={() => {
                  colOps.setRenaming(colMenu.col);
                  colOps.setRenameValue(headers[colMenu.col]);
                }}
                onAutoFit={() => colOps.autoFitColumn(colMenu.col)}
                onFreezeHere={() => setFrozenCols(colMenu.col + 1)}
                onFreezeFirst={() => setFrozenCols(1)}
                onUnfreeze={() => setFrozenCols(0)}
              />
            )}
          </div>
        )}
      </Drawer.Body>

      <UnsavedChangesDialog
        open={unsavedDialogOpen}
        onSave={() => {
          setUnsavedDialogOpen(false);
          handleSave();
        }}
        onDiscard={() => {
          setUnsavedDialogOpen(false);
          onClose();
        }}
        onCancel={() => setUnsavedDialogOpen(false)}
      />
    </Drawer>
  );
};

export default SpreadsheetEditor;
