import { useCallback, useEffect, useRef, useState } from "react";
import { Message, toaster } from "rsuite";
import { buildClipboardText, colLabel, parseClipboard } from "../sheetOps";
import { DEFAULT_COL_W } from "../constants";

/** Copy / cut / paste, including the copy marquee and Excel-style deferred cut. */
export default function useSheetClipboard({
  model,
  selRect,
  setSelection,
  pushHistory,
  editInputRef,
  str,
}) {
  const {
    headers,
    setHeaders,
    rows,
    setRows,
    colWidths,
    setColWidths,
    colCount,
    rowCount,
    identityView,
    viewOrder,
  } = model;

  const [copied, setCopied] = useState(null); // { r1,r2,c1,c2, cut } view coords
  const cutSourceRef = useRef(null); // { baseRows:number[], c1, c2, text }

  // A copy/cut marquee and a pending cut only make sense for the data they
  // were taken from: any change to the rows, columns, filters or sort ends
  // them (Excel cancels the marquee on edit too).
  useEffect(() => {
    cutSourceRef.current = null;
    setCopied(null);
  }, [viewOrder, headers]);

  const resetClipboard = useCallback(() => {
    cutSourceRef.current = null;
    setCopied(null);
  }, []);

  const isEditingActive = useCallback(
    () => editInputRef.current && document.activeElement === editInputRef.current,
    [editInputRef],
  );

  // Puts the selection on the clipboard; returns the text that was written.
  const writeSelectionToClipboard = useCallback(
    (e) => {
      const { r1, r2, c1, c2 } = selRect;
      const text = buildClipboardText(rows, viewOrder, r1, r2, c1, c2);
      if (e?.clipboardData) {
        e.clipboardData.setData("text/plain", text);
        e.preventDefault();
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      return text;
    },
    [selRect, rows, viewOrder],
  );

  const doCopy = useCallback(
    (e) => {
      if (isEditingActive()) return;
      const { r1, r2, c1, c2 } = selRect;
      writeSelectionToClipboard(e);
      cutSourceRef.current = null;
      setCopied({ r1, r2, c1, c2, cut: false });
    },
    [selRect, isEditingActive, writeSelectionToClipboard],
  );

  const doCut = useCallback(
    (e) => {
      if (isEditingActive()) return;
      const { r1, r2, c1, c2 } = selRect;
      const text = writeSelectionToClipboard(e);
      const baseRows = [];
      for (let vr = r1; vr <= r2; vr++) baseRows.push(viewOrder[vr]);
      cutSourceRef.current = { baseRows, c1, c2, text };
      setCopied({ r1, r2, c1, c2, cut: true });
    },
    [selRect, viewOrder, isEditingActive, writeSelectionToClipboard],
  );

  const applyPaste = useCallback(
    (matrix, sourceText) => {
      if (!matrix.length) return;
      const { r1, c1 } = selRect;
      const pRows = matrix.length;
      const pColsRaw = Math.max(...matrix.map((m) => m.length));
      const selRows = selRect.r2 - selRect.r1 + 1;
      const selCols = selRect.c2 - selRect.c1 + 1;
      const tileR = selRows > pRows && selRows % pRows === 0 ? selRows / pRows : 1;
      const tileC =
        selCols > pColsRaw && selCols % pColsRaw === 0 ? selCols / pColsRaw : 1;
      const effRows = pRows * tileR;
      const effCols = pColsRaw * tileC;
      const getPasteValue = (i, j) => matrix[i % pRows][j % pColsRaw];

      const neededRows = r1 + effRows;
      const neededCols = c1 + effCols;

      let workingHeaders = headers;
      let workingWidths = colWidths;
      if (neededCols > colCount) {
        workingHeaders = headers.slice();
        workingWidths = colWidths.slice();
        for (let c = colCount; c < neededCols; c++) {
          workingHeaders.push(colLabel(c));
          workingWidths.push(DEFAULT_COL_W);
        }
      }

      let extraRows = 0;
      if (neededRows > rowCount) {
        if (identityView) extraRows = neededRows - rowCount;
        else
          toaster.push(
            <Message type="warning" showIcon closable>
              {str("Cannot add rows while sorted or filtered")}
            </Message>,
            { placement: "topCenter", duration: 4000 },
          );
      }

      pushHistory();
      const targetCols = Math.max(colCount, neededCols);
      if (workingHeaders !== headers) {
        setHeaders(workingHeaders);
        setColWidths(workingWidths);
      }

      // Only finish a cut when the clipboard still holds what was cut;
      // text copied elsewhere in the meantime must not wipe the source.
      const normalize = (t) => String(t).replace(/\r\n?/g, "\n").replace(/\n$/, "");
      const cutInfo =
        cutSourceRef.current &&
        normalize(cutSourceRef.current.text) === normalize(sourceText ?? "")
          ? cutSourceRef.current
          : null;
      const pastedKeys = new Set();

      setRows((prev) => {
        const next = prev.slice();
        for (let i = 0; i < extraRows; i++)
          next.push(new Array(targetCols).fill(""));
        const limit = identityView ? next.length : prev.length;
        for (let i = 0; i < effRows; i++) {
          const vr = r1 + i;
          if (vr >= limit) break;
          const base = identityView ? vr : viewOrder[vr];
          if (base == null) break;
          let arr = next[base];
          if (arr === prev[base]) arr = arr.slice();
          while (arr.length < targetCols) arr.push("");
          for (let j = 0; j < effCols; j++) {
            const v = getPasteValue(i, j);
            if (v !== undefined) {
              arr[c1 + j] = v;
              pastedKeys.add(base + ":" + (c1 + j));
            }
          }
          next[base] = arr;
        }
        if (cutInfo) {
          for (const br of cutInfo.baseRows) {
            if (br == null || br >= next.length) continue;
            let arr = next[br];
            for (let c = cutInfo.c1; c <= cutInfo.c2; c++) {
              if (pastedKeys.has(br + ":" + c)) continue;
              if (arr === prev[br]) arr = arr.slice();
              while (arr.length <= c) arr.push("");
              arr[c] = "";
            }
            next[br] = arr;
          }
        }
        return next;
      });
      cutSourceRef.current = null;
      setCopied(null);
      setSelection({
        anchor: { r: r1, c: c1 },
        focus: { r: r1 + effRows - 1, c: c1 + effCols - 1 },
        active: { r: r1, c: c1 },
      });
    },
    [
      selRect,
      headers,
      setHeaders,
      setRows,
      colWidths,
      setColWidths,
      colCount,
      rowCount,
      identityView,
      viewOrder,
      pushHistory,
      setSelection,
      str,
    ],
  );

  const doPaste = useCallback(
    (e) => {
      if (isEditingActive()) return;
      if (e?.clipboardData) {
        const text = e.clipboardData.getData("text/plain");
        e.preventDefault();
        applyPaste(parseClipboard(text), text);
      } else if (navigator.clipboard) {
        navigator.clipboard
          .readText()
          .then((t) => applyPaste(parseClipboard(t), t))
          .catch(() =>
            toaster.push(
              <Message type="error" showIcon closable>
                {str("Nothing to paste")}
              </Message>,
              { placement: "topCenter" },
            ),
          );
      }
    },
    [applyPaste, str, isEditingActive],
  );

  return { copied, setCopied, resetClipboard, doCopy, doCut, doPaste };
}
