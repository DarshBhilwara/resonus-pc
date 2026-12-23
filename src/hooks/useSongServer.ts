import { useT } from '@/i18n';
import { originOf, useExtraServer } from '@/lib/multiServer';

/** The server to name beside a song; null when there is nothing to say. */
export function useSongServer(id: string | undefined): string | null {
  const t = useT();
  const show = useExtraServer((s) => s.show);
  useExtraServer((s) => s.keys);
  const origin = show && id ? originOf(id) : null;
  return origin === null ? null : origin || t('Your server');
}
