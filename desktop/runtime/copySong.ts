/** Saves a song of another server into the music folder your own server reads. */
import { invoke } from '@tauri-apps/api/core';

import { downloadUrl, startScan } from '@/api/backend';
import type { Song } from '@/api/subsonic';
import { useExtraServer } from '@/lib/multiServer';
import { useAuthStore } from '@/store/auth';

/** The file's place under the folder, and what the app says when it is done. */
export async function copyToMyServer(song: Song): Promise<'copied' | 'there' | 'cancelled'> {
  const auth = useAuthStore.getState().auth;
  if (!auth) return 'cancelled';
  let folder = useExtraServer.getState().prefs.copyFolder;
  if (!folder) {
    folder = (await invoke<string | null>('pick_folder', { start: null })) ?? '';
    if (!folder) return 'cancelled';
    useExtraServer.getState().setPrefs({ copyFolder: folder });
  }
  const track = song.track ? `${String(song.track).padStart(2, '0')} - ` : '';
  try {
    await invoke('copy_song', {
      url: downloadUrl(auth, song.id),
      folder,
      artist: song.artist ?? '',
      album: song.album ?? '',
      name: `${track}${song.title}.${song.suffix ?? 'mp3'}`,
      headers: {},
    });
  } catch (e) {
    if (e === 'exists') return 'there';
    throw new Error(String(e));
  }
  // Only an admin may ask for a scan; the server finds it on its own later.
  void startScan(auth).catch(() => {});
  return 'copied';
}
