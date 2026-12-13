import { ArrowDown, ArrowUp, ClipboardPaste, Copy, Filter, Pin, Scissors, Trash2 } from "lucide-react";
import Trans from "../../../localization/Trans";
import FloatingMenu from "./FloatingMenu";

/** Right-click menu for the grid. Every action closes the menu. */
const SheetContextMenu = ({
  x,
  y,
  onClose,
  model,
  selection,
  selRect,
  clipboard,
  colOps,
  clearSelection,
}) => {
  const { rows, viewOrder, setValueFilters, setFrozenCols, setSort } = model;
  const { doCopy, doCut, doPaste } = clipboard;
  const { insertRows, insertColumns, deleteRows, deleteColumns } = colOps;
  const activeCol = selection.active.c;

  // Runs an action, then dismisses the menu.
  const act = (fn) => () => {
    fn();
    onClose();
  };

  return (
    <FloatingMenu
      x={x}
      y={y}
      onClose={onClose}
      className="sheet-context-menu"
      testId="sheet-context-menu"
    >
      <div className="sheet-context-item" data-testid="ctx-copy" onClick={act(() => doCopy(null))}>
        <Copy size={15} /> <Trans>Copy</Trans>
        <span className="sheet-context-shortcut">Ctrl+C</span>
      </div>
      <div className="sheet-context-item" data-testid="ctx-cut" onClick={act(() => doCut(null))}>
        <Scissors size={15} /> <Trans>Cut</Trans>
        <span className="sheet-context-shortcut">Ctrl+X</span>
      </div>
      <div className="sheet-context-item" data-testid="ctx-paste" onClick={act(() => doPaste(null))}>
        <ClipboardPaste size={15} /> <Trans>Paste</Trans>
        <span className="sheet-context-shortcut">Ctrl+V</span>
      </div>
      <div className="sheet-context-sep" />
      <div
        className="sheet-context-item"
        data-testid="ctx-insert-row-above"
        onClick={act(() => insertRows(viewOrder[selRect.r1], 1))}
      >
        <Trans>Insert row above</Trans>
      </div>
      <div
        className="sheet-context-item"
        data-testid="ctx-insert-row-below"
        onClick={act(() => insertRows(viewOrder[selRect.r2] + 1, 1))}
      >
        <Trans>Insert row below</Trans>
      </div>
      <div
        className="sheet-context-item"
        data-testid="ctx-insert-col-left"
        onClick={act(() => insertColumns(selRect.c1, 1))}
      >
        <Trans>Insert column left</Trans>
      </div>
      <div
        className="sheet-context-item"
        data-testid="ctx-insert-col-right"
        onClick={act(() => insertColumns(selRect.c2 + 1, 1))}
      >
        <Trans>Insert column right</Trans>
      </div>
      <div className="sheet-context-sep" />
      <div
        className="sheet-context-item"
        data-testid="ctx-filter-by-value"
        onClick={act(() => {
          const base = viewOrder[selection.active.r];
          const v = base != null ? String(rows[base]?.[activeCol] ?? "") : "";
          setValueFilters((prev) => ({ ...prev, [activeCol]: new Set([v]) }));
        })}
      >
        <Filter size={15} /> <Trans>Filter by value</Trans>
      </div>
      <div
        className="sheet-context-item"
        data-testid="ctx-freeze"
        onClick={act(() => setFrozenCols(activeCol + 1))}
      >
        <Pin size={15} /> <Trans>Freeze up to this column</Trans>
      </div>
      <div className="sheet-context-sep" />
      <div
        className="sheet-context-item"
        data-testid="ctx-sort-asc"
        onClick={act(() => setSort({ col: activeCol, dir: "asc" }))}
      >
        <ArrowUp size={15} /> <Trans>Sort ascending</Trans>
      </div>
      <div
        className="sheet-context-item"
        data-testid="ctx-sort-desc"
        onClick={act(() => setSort({ col: activeCol, dir: "desc" }))}
      >
        <ArrowDown size={15} /> <Trans>Sort descending</Trans>
      </div>
      <div className="sheet-context-sep" />
      <div
        className="sheet-context-item is-danger"
        data-testid="ctx-clear"
        onClick={act(clearSelection)}
      >
        <Trans>Clear contents</Trans>
      </div>
      <div
        className="sheet-context-item is-danger"
        data-testid="ctx-delete-rows"
        onClick={act(deleteRows)}
      >
        <Trash2 size={15} /> <Trans>Delete rows</Trans>
      </div>
      <div
        className="sheet-context-item is-danger"
        data-testid="ctx-delete-cols"
        onClick={act(deleteColumns)}
      >
        <Trans>Delete columns</Trans>
      </div>
    </FloatingMenu>
  );
};

export default SheetContextMenu;
