/**
 * Sync between your devices through the helper beside your server. Every
 * device leaves a copy of what it learned and reads the others'; nothing is
 * added into its own records, so nothing is ever counted twice. Only the smart
 * playlists are taken over: the device that changed them last wins.
 */
import type { DjEntry } from '@/lib/djMix';
import { askHelper } from '@/lib/getMusic';
import { safeKey } from '@/lib/queue';
import { isForeign } from '@/lib/multiServer';
import { primaryUrl } from '@/lib/serverUrls';
import { useAuthStore } from '@/store/auth';
import { useSettings } from '@/store/settings';

import * as kv from '../../desktop/runtime/kv';
import { months, readMonth } from '../../desktop/runtime/stats';
import type { Month } from '../../desktop/runtime/statsSum';

export const SMART_KEY = 'resonus.desktop.smart';
export const SMART_AT_KEY = 'resonus.desktop.smart.at';

type Named = { id: string };

export type Device = {
  dj?: DjEntry[];
  stats?: Record<string, Month>;
  smart?: { at: number; lists: unknown[] };
};

function account(): string | null {
  const { auth } = useAuthStore.getState();
  return auth ? `resonus.sync.${safeKey(primaryUrl(auth))}.${safeKey(auth.username)}` : null;
}

function read<T>(key: string, none: T): T {
  try {
    return (JSON.parse(kv.read(key) ?? 'null') as T) ?? none;
  } catch {
    return none;
  }
}

/** What your other devices left at the last sync; nothing while sync is off. */
export function others(): Device[] {
  const key = account();
  return key && useSettings.getState().sync ? read<Device[]>(key, []) : [];
}

function deviceId(): string {
  let id = kv.read('resonus.sync.device');
  if (!id) {
    id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    kv.write('resonus.sync.device', id);
  }
  return id;
}

/** True when it went through. `log` is this device's DJ log. */
export async function syncNow(log: DjEntry[]): Promise<boolean> {
  const key = account();
  const { sync, helperUrl } = useSettings.getState();
  if (!key || !sync || !helperUrl.trim()) return false;
  const lists = read<unknown[] | null>(SMART_KEY, null);
  const mine: Device = {
    // A friend's songs go by ids only this device knows.
    dj: log.filter((e) => !isForeign(e.song.id)),
    stats: Object.fromEntries(months().map((m) => [m, readMonth(m)])),
    smart: lists ? { at: Number(kv.read(SMART_AT_KEY) ?? 0), lists } : undefined,
  };
  try {
    const first = kv.read(key) === null;
    const answer = await askHelper<{ others: Device[] }>('/sync', { device: deviceId(), data: JSON.stringify(mine) });
    kv.write(key, JSON.stringify(answer.others));
    const newest = answer.others.map((d) => d.smart).sort((a, b) => (b?.at ?? 0) - (a?.at ?? 0))[0];
    if (newest && Array.isArray(newest.lists)) {
      if (first && mine.smart?.at) {
        // Joining with lists of its own: keep both, so none is lost.
        const byId = new Map([...(mine.smart.lists as Named[]), ...(newest.lists as Named[])].map((l) => [l.id, l]));
        kv.write(SMART_KEY, JSON.stringify([...byId.values()]));
        kv.write(SMART_AT_KEY, String(Date.now()));
      } else if (newest.at > (mine.smart?.at ?? 0)) {
        kv.write(SMART_KEY, JSON.stringify(newest.lists));
        kv.write(SMART_AT_KEY, String(newest.at));
      }
    }
    return true;
  } catch {
    return false;
  }
}
