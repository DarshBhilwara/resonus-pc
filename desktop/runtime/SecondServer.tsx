/** Settings › Desktop, or Extras on the phone: listen to other saved profiles' servers along with yours. */
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Pressable, Text } from 'react-native';

import { getArtists } from '@/api/backend';
import { settingsStyles, SwitchList } from '@/components/SettingsUI';
import { useAccent } from '@/hooks/useAccent';
import { useT } from '@/i18n';
import { reached, serverKey, useExtraServer, WAIT_MS } from '@/lib/multiServer';
import { useAuthStore } from '@/store/auth';
import { enabledFolderIds } from '@/store/libraries';

import { isDesktop } from './settings';

export function SecondServer() {
  const t = useT();
  const accent = useAccent();
  const queryClient = useQueryClient();
  const auth = useAuthStore((s) => s.auth);
  const profiles = useAuthStore((s) => s.profiles);
  const chosen = useExtraServer((s) => s.keys);
  const toggle = useExtraServer((s) => s.toggle);
  const show = useExtraServer((s) => s.show);
  const setShow = useExtraServer((s) => s.setShow);
  const prefs = useExtraServer((s) => s.prefs);
  const setPrefs = useExtraServer((s) => s.setPrefs);
  const others = profiles.flatMap((p) => (p._type === 'server' && auth && serverKey(p) !== serverKey(auth) ? [p] : []));
  // Each ticked server is asked here, where a failure can be said: the lists
  // just leave it out.
  const checks = useQueries({
    queries: others.map((server) => ({
      queryKey: ['second-server', serverKey(server)],
      enabled: chosen.includes(serverKey(server)),
      queryFn: async () => {
        const from = Date.now();
        const artists = (await getArtists(server)).length;
        const slow = Date.now() - from > WAIT_MS;
        if (!slow) reached(server);
        return { artists, slow };
      },
      staleTime: 0,
      retry: false,
    })),
  });

  if (others.length === 0) {
    return (
      <Text style={settingsStyles.sectionDescription}>
        {t("Add your friend's server as a second profile, switch back to yours, then tick it here.")}
      </Text>
    );
  }
  const status = (i: number) => {
    const { data, error, isFetching } = checks[i];
    if (!chosen.includes(serverKey(others[i]))) return undefined;
    if (enabledFolderIds(auth)) return t('Its music is hidden while some of your libraries are unticked.');
    if (error) return t('Cannot be reached: {reason}', { reason: error.message });
    if (data?.slow) return t('It answers too slowly, so its music can be left out.');
    if (data) return t('Connected. Artists on it: {count}', { count: data.artists });
    return isFetching ? t('Connecting…') : undefined;
  };
  return (
    <>
      <SwitchList
        options={others.map((p, i) => ({
          label: `${p.username} · ${p.serverUrl.replace(/^https?:\/\//, '')}`,
          description: status(i),
          value: chosen.includes(serverKey(p)),
          onChange: () => {
            toggle(serverKey(p));
            // Every list on screen was made with or without it.
            void queryClient.resetQueries();
          },
        }))}
      />
      <SwitchList
        options={[
          {
            label: t("Show each song's server"),
            description: t('In song lists and Song info'),
            value: show,
            onChange: setShow,
          },
          {
            label: t('Show each song once'),
            description: t('A song that several servers have is listed once, yours first'),
            value: prefs.dedupe,
            onChange: (dedupe) => {
              setPrefs({ dedupe });
              void queryClient.resetQueries();
            },
          },
          {
            label: t('New from my library'),
            description: t('A row on Home with what was added to your own server'),
            value: prefs.mineNew,
            onChange: (mineNew) => setPrefs({ mineNew }),
          },
          {
            label: t('New from your friend'),
            description: t('A row on Home with what was added to the other servers'),
            value: prefs.friendNew,
            onChange: (friendNew) => setPrefs({ friendNew }),
          },
          // The phone has no music folder of your server's to save into.
          ...(isDesktop
            ? [
                {
                  label: t('Copy to my server'),
                  description: prefs.copyFolder || t("On their songs' menu. You pick your music folder the first time."),
                  value: prefs.copy,
                  onChange: (copy: boolean) => setPrefs({ copy }),
                },
            ]
            : []),
        ]}
      />
      {isDesktop && prefs.copy && prefs.copyFolder ? (
        <Pressable accessibilityRole="button" onPress={() => setPrefs({ copyFolder: '' })}>
          <Text style={[settingsStyles.sectionDescription, { color: accent }]}>{t('Forget the copy folder')}</Text>
        </Pressable>
      ) : null}
      <Text style={settingsStyles.sectionDescription}>
        {t('Their music is part of your library, playlists and Jams. For a Jam, your friend needs this on too, with your server.')}
      </Text>
    </>
  );
}
