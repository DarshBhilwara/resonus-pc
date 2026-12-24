/** The play button that comes up over a card under the mouse. */
import Icon from '@/components/Icon';
import { usePlaying } from '@/store/jam';
import { usePlayerStore } from '@/store/player';
import { useT } from '@/i18n';
import { colors, useTheme } from '@/theme';

import { useShell } from './frame';
import type { Kind } from './actions';

export function CardPlay({ kind, id, width }: { kind: Kind; id: string; width: number }) {
  return useShell() ? <Button kind={kind} id={id} width={width} /> : null;
}

function Button({ kind, id, width }: { kind: Kind; id: string; width: number }) {
  useTheme();
  const t = useT();
  // Loaded when used: the cards are imported before the player store is.
  const actions = () => require('./actions') as typeof import('./actions');
  const here = usePlayerStore((s) => s.sourceHref === actions().hrefOf(kind, id));
  const playing = usePlaying();
  return (
    <button
      className="rs-cardplay"
      style={{ top: width - 54, right: 8 }}
      aria-label={here && playing ? t('Pause') : t('Play')}
      onClick={(e) => {
        // The card is a link.
        e.preventDefault();
        e.stopPropagation();
        void actions().playThing(kind, id);
      }}
    >
      <Icon name={here && playing ? 'pause' : 'play'} size={22} color={colors.onAccent} />
    </button>
  );
}
