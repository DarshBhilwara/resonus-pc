/**
 * How much of the window the side panel takes, and how the app is told.
 *
 * Every screen lays itself out by the width of the window. With the panel open
 * that width is the window's less the panel's, so both places React Native Web
 * reads it from say so: `visualViewport` (behind `Dimensions`), replaced here,
 * and `useWindowDimensions` (shims/useWindowDimensions.ts), which also gives a
 * screen drawn inside the panel the panel's own width.
 */
import { createContext, useContext } from 'react';
import { create } from 'zustand';

export const PANEL_WIDTH = 360;
/** Narrower than this there is no room for a panel beside the library. */
export const PANEL_MIN_WINDOW = 860;

export type PanelView = 'queue' | 'lyrics';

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

let taken = 0;
const viewport = new EventTarget();

/** Takes `px` off the right of the app and lays it out again. */
export function takeRight(px: number) {
  if (px === taken) return;
  taken = px;
  const root = document.getElementById('root');
  if (root) {
    root.style.boxSizing = 'border-box';
    root.style.paddingRight = px ? `${px}px` : '';
  }
  viewport.dispatchEvent(new Event('resize'));
}

const real = typeof window !== 'undefined' ? window.visualViewport : null;
if (real && '__TAURI_INTERNALS__' in window) {
  real.addEventListener('resize', () => viewport.dispatchEvent(new Event('resize')));
  Object.defineProperties(viewport, {
    width: { get: () => real.width - taken / real.scale },
    height: { get: () => real.height },
    scale: { get: () => real.scale },
    offsetTop: { get: () => real.offsetTop },
    offsetLeft: { get: () => real.offsetLeft },
  });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
}
