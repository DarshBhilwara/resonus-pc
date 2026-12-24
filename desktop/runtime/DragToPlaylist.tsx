/** Desktop: drag a song, and the playlists appear to drop it on. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { create } from 'zustand';

import { addToPlaylist, getPlaylists } from '@/api/data';
import type { Song } from '@/api/subsonic';
import { useT } from '@/i18n';
import { useAuthStore } from '@/store/auth';
import { useToast } from '@/store/toast';
import { colors } from '@/theme';

import { useShell } from '../shell/frame';
import { isDesktop, useDesktopSettings } from './settings';

export const useDrag = create<{ song: Song | null }>(() => ({ song: null }));

/** Makes a song's row draggable. */
export function DragSong({ song, off, children }: { song: Song; off?: boolean; children: ReactNode }) {
  const on = useDesktopSettings((d) => d.settings.dragToPlaylist);
  if (!isDesktop || !on || off || song.podcastChannelId) return <>{children}</>;
  return (
    <div
      draggable
      style={{ display: 'flex', flexDirection: 'column' }}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', song.title);
        e.dataTransfer.effectAllowed = 'copy';
        // Changing the page inside dragstart itself cancels the drag.
        setTimeout(() => useDrag.setState({ song }));
      }}
      onDragEnd={() => useDrag.setState({ song: null })}
    >
      {children}
    </div>
  );
}

export function PlaylistDrop() {
  const song = useDrag((d) => d.song);
  // In the desktop layout the library is there to drop it on.
  const shell = useShell();
  return song && !shell ? <Panel song={song} /> : null;
}

function Panel({ song }: { song: Song }) {
  const t = useT();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.auth?.username);
  const toast = useToast((s) => s.show);
  const [over, setOver] = useState('');
  const { data } = useQuery({ queryKey: ['playlists'], queryFn: getPlaylists });
  // A row that is unmounted while dragged never says the drag ended.
  useEffect(() => {
    const end = () => useDrag.setState({ song: null });
    window.addEventListener('drop', end);
    window.addEventListener('mouseup', end);
    return () => {
      window.removeEventListener('drop', end);
      window.removeEventListener('mouseup', end);
    };
  }, []);
  const mine = (data ?? []).filter((p) => !p.readonly && (!p.owner || p.owner === user));
  return (
    <div
      style={{
        position: 'fixed', top: 12, right: 12, bottom: 12, width: 220, zIndex: 1000, overflowY: 'auto',
        padding: 8, borderRadius: 12, background: colors.surfaceHighlight, color: colors.text,
        boxShadow: '0 8px 32px #0008', fontFamily: 'inherit', fontSize: 14,
      }}
    >
      <div style={{ padding: 8, color: colors.textSecondary }}>
        {mine.length ? t('Drop on a playlist') : t('No playlists yet')}
      </div>
      {mine.map((p) => (
        <div
          key={p.id}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(p.id);
          }}
          onDragLeave={() => setOver('')}
          onDrop={(e) => {
            e.preventDefault();
            useDrag.setState({ song: null });
            addToPlaylist(p.id, song.id)
              .then(() => {
                toast(t('Added to {name}', { name: p.name }));
                void queryClient.invalidateQueries({ queryKey: ['playlist', p.id] });
                void queryClient.invalidateQueries({ queryKey: ['playlists'] });
              })
              .catch(() => toast(t("Couldn't complete the action")));
          }}
          style={{
            padding: '10px 8px', borderRadius: 8, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
            background: over === p.id ? colors.accent : 'transparent',
            color: over === p.id ? colors.onAccent : colors.text,
          }}
        >
          {p.name}
        </div>
      ))}
    </div>
  );
}
