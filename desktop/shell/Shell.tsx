/**
 * The desktop layout: a library, the app's own screens in the middle, what is
 * playing, and a player along the bottom.
 *
 * The middle is the app untouched, told that its window is that much smaller
 * (runtime/panelSize.ts). It steps aside for the screens that take the whole
 * window (the full player, signing in), and for a window too narrow for it,
 * where the phone's own layout is the better one.
 */
import { useSegments } from 'expo-router';
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useAuthStore } from '@/store/auth';
import { colors, themeMode, useTheme } from '@/theme';

import { useMini } from '../runtime/mini';
import { useWindowWidth } from '../runtime/PanelButton';
import { PANEL_WIDTH, takeEdges, usePanel } from '../runtime/panelSize';
import { isDesktop } from '../runtime/settings';
import { BOTTOM, GAP, installCss, RAIL, TOP } from './css';
import { useFrame } from './frame';
import { Library } from './Library';
import { NowPanel } from './NowPanel';
import { PlayerBar } from './PlayerBar';
import { TopBar } from './TopBar';

const MIN_WINDOW = 800;
/** What the middle is never squeezed under. */
const MIN_PAGE = 420;
const FULL = ['player', 'login', 'offline', 'share-card', 'wrapped'];
const WIDTH_KEY = 'resonus.desktop.libraryWidth';
const PANEL_KEY = 'resonus.desktop.sidePanel';

export function Shell() {
  const width = useWindowWidth();
  const wanted = useFrame((s) => s.wanted);
  const mini = useMini((s) => s.on);
  const ready = useAuthStore((s) => !!s.auth || s.offline);
  const root = useSegments()[0] as string | undefined;
  const on = isDesktop && wanted && ready && !mini && width >= MIN_WINDOW && !FULL.includes(root ?? '');
  // Before the paint, so no frame shows the phone's layout across the window.
  useLayoutEffect(() => {
    useFrame.setState({ on });
    if (!on) takeEdges();
  }, [on]);
  return on ? <Frame width={width} /> : null;
}

function vars(): Record<string, string> {
  const dark = themeMode() !== 'light';
  return {
    '--rs-outer': dark ? '#000' : colors.surfaceHighlight,
    '--rs-bg': colors.background,
    '--rs-raised': colors.surface,
    '--rs-hover': colors.surfaceHighlight,
    '--rs-line': colors.border,
    '--rs-text': colors.text,
    '--rs-sub': colors.textSecondary,
    '--rs-accent': colors.accent,
    '--rs-on-accent': colors.onAccent,
    '--rs-track': dark ? 'rgba(255,255,255,.28)' : 'rgba(0,0,0,.2)',
    '--rs-veil': dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.05)',
    '--rs-veil2': dark ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.1)',
  };
}

function Frame({ width }: { width: number }) {
  useTheme();
  const view = usePanel((s) => s.view);
  const [saved, setSaved] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 300);
  const save = (w: number) => {
    localStorage.setItem(WIDTH_KEY, String(w));
    setSaved(w);
  };
  // A small window folds the library to its covers before anything else gives.
  const rail = saved <= RAIL || width < 960;
  const lib = rail ? RAIL : Math.min(saved, Math.round(width * 0.36));
  const room = width - lib - GAP * 4 - PANEL_WIDTH >= MIN_PAGE;
  // The words have the middle here: a panel left on them from the narrow layout is not one.
  const panel = room && (view === 'now' || view === 'queue');

  useEffect(() => {
    // The first time, what is playing is on show, as anybody expects it there.
    if (localStorage.getItem(PANEL_KEY) === null && !localStorage.getItem(`${PANEL_KEY}.seen`)) usePanel.getState().show('now');
    localStorage.setItem(`${PANEL_KEY}.seen`, '1');
  }, []);
  useLayoutEffect(() => {
    installCss();
    document.body.classList.add('rs-on');
    return () => document.body.classList.remove('rs-on');
  }, []);
  useLayoutEffect(() => {
    for (const [k, v] of Object.entries(vars())) document.documentElement.style.setProperty(k, v);
  });
  useLayoutEffect(() => {
    takeEdges({ top: TOP, bottom: BOTTOM + GAP, left: lib + GAP * 2, right: panel ? PANEL_WIDTH + GAP * 2 : GAP });
  }, [lib, panel]);

  const drag = (down: React.PointerEvent) => {
    down.preventDefault();
    const move = (e: PointerEvent) => save(e.clientX < 170 ? RAIL : Math.min(480, Math.max(240, e.clientX - GAP)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return createPortal(
    <>
      <TopBar />
      <Library width={lib} rail={rail} toggleRail={() => save(saved <= RAIL ? 300 : RAIL)} />
      {width >= 960 ? <div className="rs-grip" style={{ left: lib + GAP }} onPointerDown={drag} /> : null}
      {panel ? <NowPanel /> : null}
      <PlayerBar width={width} room={room} />
    </>,
    document.body,
  );
}
