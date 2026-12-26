/** The right side: what is playing, the Jam, the words, the artist, or the
 *  app's own queue. */
import { router } from 'expo-router';

import QueueScreen from '@/app/queue';
import { COVER, songCoverUrl } from '@/api/data';
import { episodeHeart } from '@/api/podcasts';
import { ArtistPlayerCard } from '@/components/ArtistPlayerCard';
import { Cover } from '@/components/Cover';
import { FavoriteButton } from '@/components/FavoriteButton';
import Icon from '@/components/Icon';
import { JamAvatars } from '@/components/jam/JamAvatars';
import { JamCatchUp, JamFloats } from '@/components/jam/JamPlayer';
import { JamPending, VotePill } from '@/components/jam/JamQueue';
import { LyricsCard } from '@/components/LyricsCard';
import { useFavoriteIds } from '@/hooks/useFavoriteIds';
import { useT } from '@/i18n';
import { stationOf } from '@/lib/stationLook';
import { albumHref } from '@/lib/albumHref';
import { listeners, REACTIONS } from '@/lib/jam';
import { jamName, leaderOf, useJam } from '@/store/jam';
import { useJamSheet } from '@/store/jamSheet';
import { currentSong, usePlayerStore } from '@/store/player';
import { colors } from '@/theme';

import { InPanel, PANEL_WIDTH, usePanel } from '../runtime/panelSize';
import { ArtistLinks } from './DesktopRow';

const ART = PANEL_WIDTH - 32;

export function NowPanel() {
  const view = usePanel((s) => s.view);
  return (
    <div className="rs rs-panel rs-right" style={{ width: PANEL_WIDTH }}>
      <InPanel.Provider value>{view === 'queue' ? <QueueScreen /> : <NowPlaying />}</InPanel.Provider>
    </div>
  );
}

function NowPlaying() {
  const t = useT();
  const song = usePlayerStore(currentSong);
  const source = usePlayerStore((s) => s.source);
  const href = usePlayerStore((s) => s.sourceHref);
  const stream = usePlayerStore((s) => s.streamInfo);
  const show = usePanel((s) => s.show);
  const paused = useJam((s) => s.paused);
  const jam = useJam((s) => s.role !== 'off');
  const favIds = useFavoriteIds(true);
  return (
    <>
      <div className="rs-head">
        <b className={`rs-cut${href ? ' rs-link' : ''}`} style={{ flex: 1 }} onClick={() => href && router.push(href as never)}>
          {source || t('Now playing')}
        </b>
        <button className="rs-dim" aria-label={t('Close')} onClick={() => show(null)}>
          <Icon name="close" size={20} color={colors.text} />
        </button>
      </div>
      <div className="rs-scroll" style={{ padding: 0 }}>
        {song ? (
          <div className="rs-npv">
            <div style={{ position: 'relative', width: ART, height: ART, borderRadius: 8, overflow: 'hidden' }}>
              <Cover uri={songCoverUrl(song, COVER.full)} size={ART} station={stationOf(song)} />
              {jam ? (
                <>
                  {paused ? <JamCatchUp /> : null}
                  <JamFloats height={ART} />
                </>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 className={song.albumId && !song.url ? 'rs-link' : undefined} onClick={() => song.albumId && !song.url && router.push(albumHref(song) as never)}>
                  {song.title}
                </h2>
                <div className="rs-cut" style={{ color: 'var(--rs-sub)', fontSize: 15, marginTop: 4 }}>
                  {stream ? [stream.artist, stream.title].filter(Boolean).join(' · ') : <ArtistLinks song={song} />}
                </div>
              </div>
              {song.url && !song.podcastChannelId ? null : (
                <FavoriteButton id={song.id} starred={!!favIds?.has(song.id)} size={24} podcast={episodeHeart(song)} />
              )}
            </div>
            {jam ? <JamBox /> : null}
            {/* Made for the player, which insets them itself. */}
            <div style={{ margin: '0 -16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              <LyricsCard />
              <ArtistPlayerCard />
            </div>
            <NextUp />
          </div>
        ) : (
          <div className="rs-sub" style={{ padding: 16 }}>{t('Nothing is playing')}</div>
        )}
      </div>
    </>
  );
}

/** Everything a Jam needs at hand: who is in it, reactions, and what is asked for. */
function JamBox() {
  const t = useT();
  const state = useJam((s) => s.state);
  const role = useJam((s) => s.role);
  const remote = useJam((s) => s.remote);
  const react = useJam((s) => s.react);
  const open = useJamSheet((s) => s.open);
  const members = state?.members ?? [];
  const leader = leaderOf(state);
  return (
    <div className="rs-box">
      <header>
        <span>{role === 'lead' ? t('Your Jam') : t("{name}'s Jam", { name: jamName(leader?.user ?? '') })}</span>
        <span className="rs-link rs-sub" onClick={() => open('invite')}>{t('Invite')}</span>
      </header>
      <div className="rs-link" style={{ display: 'flex', alignItems: 'center', gap: 10 }} onClick={() => open('people')}>
        <JamAvatars users={members.map((m) => m.user)} size={30} ring={colors.surfaceHighlight} />
        <span className="rs-sub">{remote ? t('Remote only') : t('{count} listening', { count: listeners(members) })}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12 }}>
        {REACTIONS.map((emoji, i) => (
          <button key={emoji} className="rs-dim" style={{ fontSize: 22 }} aria-label={emoji} onClick={() => react(i)}>{emoji}</button>
        ))}
      </div>
      {role === 'lead' && state?.pending.length ? (
        <div style={{ margin: '12px -14px -4px' }}><JamPending /></div>
      ) : null}
    </div>
  );
}

function NextUp() {
  const t = useT();
  const show = usePanel((s) => s.show);
  const guest = useJam((s) => s.role === 'guest');
  const jam = useJam((s) => s.role !== 'off');
  const jamNext = useJam((s) => s.state?.next);
  const jamSongs = useJam((s) => s.songs);
  const queue = usePlayerStore((s) => s.queue);
  const index = usePlayerStore((s) => s.index);
  const jumpTo = usePlayerStore((s) => s.jumpTo);
  const next = guest
    ? (jamNext ?? []).slice(0, 4).flatMap(([id]) => (jamSongs[id] ? [{ song: jamSongs[id]!, at: -1 }] : []))
    : queue.slice(index + 1, index + 5).map((song, i) => ({ song, at: index + 1 + i }));
  if (!next.length) return null;
  return (
    <div className="rs-box">
      <header>
        <span>{t('Next in queue')}</span>
        <span className="rs-link rs-sub" onClick={() => show('queue')}>{t('View queue')}</span>
      </header>
      {next.map(({ song, at }, i) => (
        <div key={`${song.id}-${i}`} className="rs-item" style={{ margin: '0 -8px' }} onDoubleClick={() => at >= 0 && jumpTo(at)}>
          <Cover uri={songCoverUrl(song, COVER.thumb)} size={44} station={stationOf(song)} />
          <div className="txt">
            <div className="name rs-cut">{song.title}</div>
            <div className="rs-sub rs-cut">{song.artist}</div>
          </div>
          {jam ? <VotePill id={song.id} /> : null}
        </div>
      ))}
    </div>
  );
}
