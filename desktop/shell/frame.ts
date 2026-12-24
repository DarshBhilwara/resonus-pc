/**
 * The desktop layout: whether it is on, and what the app's own screens ask it.
 *
 * With it on, the app's screens are the middle of a window with a library on
 * the left, what is playing on the right and a player along the bottom, so the
 * phone's tab bar, mini player and back arrows step aside. Only this file is
 * imported by the app's own code; it has no imports of the app's, so it can be
 * read from anywhere without a cycle.
 */
import { useState } from 'react';
import { create } from 'zustand';

const KEY = 'resonus.desktop.layout';
const store = typeof localStorage === 'undefined' ? null : localStorage;

export const useFrame = create<{
  /** On screen right now: set by Shell.tsx, which knows the window and route. */
  on: boolean;
  /** The user's switch (Settings › Desktop). */
  wanted: boolean;
  setWanted: (wanted: boolean) => void;
}>((set) => ({
  on: false,
  wanted: store?.getItem(KEY) !== 'phone',
  setWanted: (wanted) => {
    store?.setItem(KEY, wanted ? 'desktop' : 'phone');
    set({ wanted });
  },
}));

export const useShell = () => useFrame((s) => s.on);

/** Side padding of a page in the layout, or null for the app's own. Settings
 *  keep their narrow column: a switch a metre from its name is hard to read. */
export function shellPadding(): number | null {
  if (!useFrame.getState().on || /^\/settings/.test(window.location.pathname)) return null;
  return 24;
}

/** What is typed in the top bar, which is Search's box in the layout. */
export const useShellSearch = create<{ text: string; set: (text: string) => void }>((set) => ({
  text: '',
  set: (text) => set({ text }),
}));

/** Search's own text on a phone, the top bar's here. */
export function useSearchText(): [string, (text: string) => void] {
  const shell = useShell();
  const own = useState('');
  const text = useShellSearch((s) => s.text);
  const set = useShellSearch((s) => s.set);
  return shell ? [text, set] : own;
}
