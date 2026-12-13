export const ROW_H = 28;
export const HEADER_H = 34;
export const FILTER_H = 32;
export const DEFAULT_COL_W = 140;
export const MIN_COL_W = 48;
export const MAX_COL_W = 480;
export const OVERSCAN_Y = 8;
export const OVERSCAN_X = 3;
export const MAX_HISTORY = 60;
export const STATS_LIMIT = 200000;

export const ARROW_DELTA = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

// Selection in VIEW coordinates: { anchor, focus, active }.
// anchor/focus define the selected rectangle; active is the highlighted
// cell within it (Excel semantics: Enter/Tab cycle `active` inside a
// multi-cell block without changing the rectangle).
export const cellSelection = (r, c) => ({
  anchor: { r, c },
  focus: { r, c },
  active: { r, c },
});

// Tracks a mouse drag on the window until release; `onEnd` runs on mouseup.
export const trackDrag = (onMove, onEnd) => {
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    onEnd?.();
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
};
