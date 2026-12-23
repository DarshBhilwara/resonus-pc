/**
 * What runs beside the interface: the song popup, and the commands the app's
 * media controls do not have (a global hotkey's volume, favorite, mini window).
 */
import { invoke } from '@tauri-apps/api/core';

import { useDesktopSettings } from './settings';

function player() {
  return (require('@/store/player') as typeof import('@/store/player'));
}

export async function toggleFavorite() {
  const { currentSong, usePlayerStore } = player();
  const song = currentSong(usePlayerStore.getState());
  if (!song || song.url) return;
  const data = require('@/api/data') as typeof import('@/api/data');
  const { queryClient } = require('@/lib/query') as typeof import('@/lib/query');
  const { applyStarChange, resyncFavorites } = require('@/lib/favoritesCache') as typeof import('@/lib/favoritesCache');
  const { useToast } = require('@/store/toast') as typeof import('@/store/toast');
  const { tg } = require('@/i18n') as typeof import('@/i18n');
  try {
    const starred = await queryClient.ensureQueryData({ queryKey: ['starred'], queryFn: () => data.getStarred() });
    const on = !starred.songs.some((s) => s.id === song.id);
    await (on ? data.star(song.id) : data.unstar(song.id));
    applyStarChange('song', song.id, on, song);
    useToast.getState().show(on ? tg('Added to favorites') : tg('Removed from favorites'));
  } catch {
    resyncFavorites();
    useToast.getState().show(tg("Couldn't complete the action"));
  }
}

/** A notification at every change of song, if that is switched on. */
export function installSongPopup() {
  let shown = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stop: (() => void) | null = null;
  const start = () => {
    const { currentSong, usePlayerStore } = player();
    shown = currentSong(usePlayerStore.getState())?.id ?? '';
    return usePlayerStore.subscribe((st) => {
      const song = currentSong(st);
      // A restored queue is not a change of song; playing is.
      if (!song || !st.isPlaying || song.id === shown) return;
      shown = song.id;
      if (timer) clearTimeout(timer);
      // Skipping through a list shows where it ended, not every step.
      timer = setTimeout(() => {
        const { songCoverUrl, COVER } = require('@/api/data') as typeof import('@/api/data');
        void invoke('song_popup', {
          title: song.title,
          body: [song.artist, song.album].filter(Boolean).join(' · '),
          cover: songCoverUrl(song, COVER.thumb) ?? '',
        }).catch(() => {});
      }, 800);
    });
  };
  const apply = (on: boolean) => {
    if (on && !stop) stop = start();
    else if (!on && stop) {
      stop();
      stop = null;
    }
  };
  useDesktopSettings.subscribe((s) => {
    if (s.settings.songPopup !== !!stop) apply(s.settings.songPopup);
  });
}
