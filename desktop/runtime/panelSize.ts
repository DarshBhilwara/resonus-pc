/**
 * How much of the window the desktop keeps for itself, and how the app is told.
 *
 * Every screen lays itself out by the width of the window. With the side panel
 * open, or inside the desktop layout (desktop/shell), that size is the window's
 * less what is around it, so both places React Native Web reads it from say so:
 * `visualViewport` (behind `Dimensions`), replaced here, and
 * `useWindowDimensions` (shims/useWindowDimensions.ts), which also gives a
 * screen drawn inside the panel the panel's own width.
 */
import { createContext, useContext } from 'react';
import { create } from 'zustand';

export const PANEL_WIDTH = 360;
/** Narrower than this there is no room for a panel beside the library. */
export const PANEL_MIN_WINDOW = 860;

/** `now` is the desktop layout's: what is playing, with the Jam and the artist. */
export type PanelView = 'now' | 'queue' | 'lyrics';

const KEY = 'resonus.desktop.sidePanel';

type State = { view: PanelView | null; show: (view: PanelView | null) => void };

/** What the panel was left showing. Whether it is on screen also depends on the
 *  setting and the window (see SidePanel). */
export const usePanel = create<State>((set) => ({
  view: ((typeof localStorage !== 'undefined' && localStorage.getItem(KEY)) || null) as PanelView | null,
  show: (view) => {
    if (view) localStorage.setItem(KEY, view);
    else localStorage.removeItem(KEY);
    set({ view });
  },
}));

/** Set inside the panel, for the screens it borrows. */
export const InPanel = createContext(false);

/** `router.back()` for a screen that may be in the panel, where it closes it. */
export function usePanelBack(back: () => void): () => void {
  return useContext(InPanel) ? () => usePanel.getState().show(null) : back;
}

export type Edges = { left: number; right: number; top: number; bottom: number };
const NONE: Edges = { left: 0, right: 0, top: 0, bottom: 0 };
let taken = NONE;
const viewport = new EventTarget();

/** Takes this much off each side of the app and lays it out again. */
export function takeEdges(edges: Edges = NONE) {
  if ((Object.keys(NONE) as (keyof Edges)[]).every((k) => edges[k] === taken[k])) return;
  taken = edges;
  const root = document.getElementById('root');
  if (root) {
    root.style.boxSizing = 'border-box';
    root.style.padding = edges === NONE ? '' : `${edges.top}px ${edges.right}px ${edges.bottom}px ${edges.left}px`;
  }
  viewport.dispatchEvent(new Event('resize'));
}

/** Takes `px` off the right of the app only. */
export const takeRight = (px: number) => takeEdges(px ? { ...NONE, right: px } : NONE);

const real = typeof window !== 'undefined' ? window.visualViewport : null;
if (real && '__TAURI_INTERNALS__' in window) {
  real.addEventListener('resize', () => viewport.dispatchEvent(new Event('resize')));
  Object.defineProperties(viewport, {
    width: { get: () => real.width - (taken.left + taken.right) / real.scale },
    height: { get: () => real.height - (taken.top + taken.bottom) / real.scale },
    scale: { get: () => real.scale },
    offsetTop: { get: () => real.offsetTop },
    offsetLeft: { get: () => real.offsetLeft },
  });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
}
