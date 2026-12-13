import { Button, Dropdown, IconButton, Input, InputGroup } from "rsuite";
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Copy,
  Filter,
  Pin,
  Plus,
  Redo2,
  Scissors,
  Search,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import { useLocale } from "../../../localization/LocaleContext";
import Trans from "../../../localization/Trans";

/** Editor toolbar: history, clipboard, insert/delete, filters, freeze, data cleanup, find, quick filter. */
const SheetToolbar = ({
  model,
  history,
  clipboard,
  colOps,
  cleanup,
  activeCol,
  multiRowSel,
  findOpen,
  onToggleFind,
}) => {
  const { str } = useLocale();
  const {
    headers,
    rowCount,
    colCount,
    showFilters,
    setShowFilters,
    frozenCols,
    setFrozenCols,
    sort,
    setSort,
    hasFilters,
    quickFilter,
    setQuickFilter,
  } = model;
  const { canUndo, canRedo, undo, redo } = history;
  const { doCut, doCopy, doPaste } = clipboard;
  const {
    addRowEnd,
    addColumnEnd,
    insertRowsAtSelection,
    insertColumnsAtSelection,
    deleteRows,
    deleteColumns,
  } = colOps;
  const {
    removeDuplicateRowsAction,
    trimWhitespaceAction,
    applySortToDataAction,
    clearAllFiltersAction,
  } = cleanup;

  return (
    <div className="sheet-editor-toolbar">
      <IconButton
        size="sm"
        icon={<Undo2 size={16} />}
        appearance="subtle"
        disabled={!canUndo}
        onClick={undo}
        title={str("Undo")}
        data-testid="sheet-undo"
      />
      <IconButton
        size="sm"
        icon={<Redo2 size={16} />}
        appearance="subtle"
        disabled={!canRedo}
        onClick={redo}
        title={str("Redo")}
        data-testid="sheet-redo"
      />
      <div className="sheet-toolbar-divider" />
      <IconButton
        size="sm"
        icon={<Scissors size={16} />}
        appearance="subtle"
        onClick={() => doCut(null)}
        title={str("Cut")}
        data-testid="sheet-cut"
      />
      <IconButton
        size="sm"
        icon={<Copy size={16} />}
        appearance="subtle"
        onClick={() => doCopy(null)}
        title={str("Copy")}
        data-testid="sheet-copy"
      />
      <IconButton
        size="sm"
        icon={<ClipboardPaste size={16} />}
        appearance="subtle"
        onClick={() => doPaste(null)}
        title={str("Paste")}
        data-testid="sheet-paste"
      />
      <div className="sheet-toolbar-divider" />
      <Button size="sm" appearance="subtle" onClick={addRowEnd} data-testid="sheet-add-row">
        <Plus size={15} style={{ marginRight: 4 }} />
        <span className="sheet-toolbar-label">
          <Trans>Add row</Trans>
        </span>
      </Button>
      <Button size="sm" appearance="subtle" onClick={addColumnEnd} data-testid="sheet-add-column">
        <Plus size={15} style={{ marginRight: 4 }} />
        <span className="sheet-toolbar-label">
          <Trans>Add column</Trans>
        </span>
      </Button>
      <Dropdown
        trigger="click"
        placement="bottomStart"
        data-testid="sheet-insert-menu"
        title={
          <span className="sheet-toolbar-dd-title">
            <Plus size={14} />
            <span className="sheet-toolbar-label">
              <Trans>Insert</Trans>
            </span>
          </span>
        }
      >
        <Dropdown.Item data-testid="menu-insert-row-above" onClick={() => insertRowsAtSelection(true)}>
          <Trans>Insert row above</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-insert-row-below" onClick={() => insertRowsAtSelection(false)}>
          <Trans>Insert row below</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-insert-col-left" onClick={() => insertColumnsAtSelection(true)}>
          <Trans>Insert column left</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-insert-col-right" onClick={() => insertColumnsAtSelection(false)}>
          <Trans>Insert column right</Trans>
        </Dropdown.Item>
      </Dropdown>
      <Dropdown
        trigger="click"
        placement="bottomStart"
        data-testid="sheet-delete-menu"
        title={
          <span className="sheet-toolbar-dd-title">
            <Trash2 size={14} />
            <span className="sheet-toolbar-label">
              <Trans>Delete</Trans>
            </span>
          </span>
        }
      >
        <Dropdown.Item
          data-testid="sheet-delete-rows"
          disabled={!multiRowSel && rowCount <= 1}
          onClick={deleteRows}
        >
          <Trans>Delete rows</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="sheet-delete-columns" disabled={colCount <= 1} onClick={deleteColumns}>
          <Trans>Delete columns</Trans>
        </Dropdown.Item>
      </Dropdown>
      <div className="sheet-toolbar-divider" />
      <IconButton
        size="sm"
        icon={<Filter size={16} />}
        appearance={showFilters ? "primary" : "subtle"}
        onClick={() => setShowFilters((s) => !s)}
        title={str("Filters")}
        data-testid="sheet-toggle-filters"
      />
      <Dropdown
        trigger="click"
        placement="bottomStart"
        data-testid="sheet-freeze-menu"
        title={
          <span className="sheet-toolbar-dd-title">
            <Pin size={14} />
            <span className="sheet-toolbar-label">
              <Trans>Freeze</Trans>
            </span>
          </span>
        }
      >
        <Dropdown.Item data-testid="menu-freeze-first" onClick={() => setFrozenCols(1)}>
          <Trans>Freeze first column</Trans>
        </Dropdown.Item>
        <Dropdown.Item
          data-testid="menu-freeze-here"
          disabled={activeCol >= colCount - 1}
          onClick={() => setFrozenCols(activeCol + 1)}
        >
          <Trans>Freeze up to this column</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-unfreeze" disabled={frozenCols === 0} onClick={() => setFrozenCols(0)}>
          <Trans>Unfreeze columns</Trans>
        </Dropdown.Item>
      </Dropdown>
      <Dropdown
        trigger="click"
        placement="bottomStart"
        data-testid="sheet-data-menu"
        title={
          <span className="sheet-toolbar-dd-title">
            <Wand2 size={14} />
            <span className="sheet-toolbar-label">
              <Trans>Data</Trans>
            </span>
          </span>
        }
      >
        <Dropdown.Item data-testid="menu-remove-duplicates" onClick={removeDuplicateRowsAction}>
          <Trans>Remove duplicate rows</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-trim-whitespace" onClick={trimWhitespaceAction}>
          <Trans>Trim whitespace</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-apply-sort" disabled={!sort || hasFilters} onClick={applySortToDataAction}>
          <Trans>Apply sort to data</Trans>
        </Dropdown.Item>
        <Dropdown.Item data-testid="menu-clear-filters" disabled={!hasFilters} onClick={clearAllFiltersAction}>
          <Trans>Clear all filters</Trans>
        </Dropdown.Item>
      </Dropdown>
      <IconButton
        size="sm"
        icon={<Search size={16} />}
        appearance={findOpen ? "primary" : "subtle"}
        onClick={onToggleFind}
        title={str("Find")}
        data-testid="sheet-find-toggle"
      />
      {sort && (
        <div className="sheet-sort-chip" data-testid="sheet-sort-chip">
          <Trans>Sorted by</Trans> <strong>{headers[sort.col]}</strong>
          {sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
          <button
            type="button"
            className="sheet-sort-chip-apply"
            disabled={hasFilters}
            title={hasFilters ? str("Clear filters to apply sort to data") : undefined}
            onClick={applySortToDataAction}
            data-testid="sheet-apply-sort"
          >
            <Trans>Apply</Trans>
          </button>
          <button
            type="button"
            className="sheet-sort-chip-clear"
            onClick={() => setSort(null)}
            data-testid="sheet-clear-sort"
          >
            ×
          </button>
        </div>
      )}
      <div className="sheet-toolbar-spacer" />
      <InputGroup size="sm" className="sheet-quickfilter">
        <Input
          placeholder={str("Search all cells…")}
          value={quickFilter}
          onChange={setQuickFilter}
          data-testid="sheet-quickfilter"
        />
        <InputGroup.Addon>
          <Search size={14} />
        </InputGroup.Addon>
      </InputGroup>
    </div>
  );
};

export default SheetToolbar;
