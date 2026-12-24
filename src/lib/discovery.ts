/**
 * The weekly playlists Explo (a server-side tool) builds from ListenBrainz.
 * It signs them in the description, which is what tells them apart.
 */
import type { Playlist } from '@/api/subsonic';

export function discoveryPlaylists(lists: Playlist[], username: string | undefined): Playlist[] {
  return lists
    .filter((p) => /by Explo\b/i.test(p.comment ?? '') && (!p.owner || !username || p.owner === username))
    .sort((a, b) => (b.changed ?? '').localeCompare(a.changed ?? ''))
    .slice(0, 6);
}
