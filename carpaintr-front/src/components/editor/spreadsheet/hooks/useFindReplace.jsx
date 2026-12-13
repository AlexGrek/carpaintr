import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Message, toaster } from "rsuite";
import { findMatches, replaceInCell } from "../sheetOps";

/** Find & Replace panel state, match list, navigation and replace actions. */
export default function useFindReplace({
  rows,
  viewOrder,
  colCount,
  setFocus,
  setCells,
  str,
}) {
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findReplacement, setFindReplacement] = useState("");
  const [findMatchCase, setFindMatchCase] = useState(false);
  const [findWholeCell, setFindWholeCell] = useState(false);
  const [findShowReplace, setFindShowReplace] = useState(false);
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const deferredFindQuery = useDeferredValue(findQuery);

  const findMatchList = useMemo(() => {
    if (!findOpen || !deferredFindQuery) return [];
    return findMatches(rows, viewOrder, colCount, deferredFindQuery, {
      matchCase: findMatchCase,
      wholeCell: findWholeCell,
    });
  }, [findOpen, deferredFindQuery, rows, viewOrder, colCount, findMatchCase, findWholeCell]);

  useEffect(() => {
    setFindActiveIndex(0);
  }, [deferredFindQuery, findMatchCase, findWholeCell, findOpen]);

  const resetFind = useCallback(() => {
    setFindOpen(false);
    setFindQuery("");
    setFindReplacement("");
  }, []);

  const openFind = useCallback((showReplace) => {
    setFindOpen(true);
    setFindShowReplace(showReplace);
  }, []);

  const navigateMatch = useCallback(
    (delta) => {
      if (!findMatchList.length) return;
      setFindActiveIndex((prev) => {
        const next = (prev + delta + findMatchList.length) % findMatchList.length;
        const m = findMatchList[next];
        setFocus(m.vr, m.c, false);
        return next;
      });
    },
    [findMatchList, setFocus],
  );

  const replaceOneAction = useCallback(() => {
    if (!findMatchList.length) return;
    const m = findMatchList[findActiveIndex % findMatchList.length];
    const base = viewOrder[m.vr];
    const current = rows[base]?.[m.c] ?? "";
    const next = replaceInCell(current, deferredFindQuery, findReplacement, {
      matchCase: findMatchCase,
      wholeCell: findWholeCell,
    });
    setCells([{ r: base, c: m.c, value: next }]);
  }, [
    findMatchList,
    findActiveIndex,
    viewOrder,
    rows,
    deferredFindQuery,
    findReplacement,
    findMatchCase,
    findWholeCell,
    setCells,
  ]);

  const replaceAllAction = useCallback(() => {
    if (!findMatchList.length) return;
    const changes = findMatchList.map((m) => {
      const base = viewOrder[m.vr];
      const current = rows[base]?.[m.c] ?? "";
      return {
        r: base,
        c: m.c,
        value: replaceInCell(current, deferredFindQuery, findReplacement, {
          matchCase: findMatchCase,
          wholeCell: findWholeCell,
        }),
      };
    });
    setCells(changes);
    toaster.push(
      <Message type="success" showIcon closable>
        {str("Replaced")} {changes.length} {str("occurrences")}
      </Message>,
      { placement: "topCenter", duration: 3000 },
    );
  }, [
    findMatchList,
    viewOrder,
    rows,
    deferredFindQuery,
    findReplacement,
    findMatchCase,
    findWholeCell,
    setCells,
    str,
  ]);

  return {
    findOpen,
    setFindOpen,
    findQuery,
    setFindQuery,
    findReplacement,
    setFindReplacement,
    findMatchCase,
    setFindMatchCase,
    findWholeCell,
    setFindWholeCell,
    findShowReplace,
    setFindShowReplace,
    findActiveIndex,
    findMatchList,
    resetFind,
    openFind,
    navigateMatch,
    replaceOneAction,
    replaceAllAction,
  };
}
