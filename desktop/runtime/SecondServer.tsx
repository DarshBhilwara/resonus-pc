/** Settings › Desktop: listen to another saved profile's server along with yours. */
import { useQueryClient } from '@tanstack/react-query';
import { Text } from 'react-native';

import { SelectList, settingsStyles } from '@/components/SettingsUI';
import { useT } from '@/i18n';
import { serverKey, useExtraServer } from '@/lib/multiServer';
import { useAuthStore } from '@/store/auth';

export function SecondServer() {
  const t = useT();
  const queryClient = useQueryClient();
  const auth = useAuthStore((s) => s.auth);
  const profiles = useAuthStore((s) => s.profiles);
  const chosen = useExtraServer((s) => s.key);
  const setChosen = useExtraServer((s) => s.set);
  const others = profiles.flatMap((p) =>
    p._type === 'server' && auth && serverKey(p) !== serverKey(auth)
      ? [{ value: serverKey(p), label: `${p.username} · ${p.serverUrl.replace(/^https?:\/\//, '')}` }]
      : [],
  );
  if (others.length === 0) {
    return (
      <Text style={settingsStyles.sectionDescription}>
        {t("Add your friend's server as a second profile, switch back to yours, then pick it here.")}
      </Text>
    );
  }
  return (
    <>
      <SelectList
        label={t('Also play from')}
        options={[{ value: '', label: t('Off') }, ...others]}
        value={others.some((o) => o.value === chosen) ? (chosen as string) : ''}
        onChange={(v) => {
          setChosen(v || null);
          // Every list on screen was made with or without it.
          void queryClient.resetQueries();
        }}
      />
      <Text style={settingsStyles.sectionDescription}>
        {t('Its music is part of your library, playlists and Jams. For a Jam, your friend needs this on too, with your server.')}
      </Text>
    </>
  );
}
