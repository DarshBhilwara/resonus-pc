/** Back and forward, Home, the search box, the Jam and the account. */
import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';

import { JamAvatars } from '@/components/jam/JamAvatars';
import Icon from '@/components/Icon';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { ProfileSwitcherSheet } from '@/components/ProfileSwitcherSheet';
import { useT } from '@/i18n';
import { useAuthStore } from '@/store/auth';
import { avatarKey } from '@/store/avatars';
import { jamAvailable, useJam } from '@/store/jam';
import { openJamSheet } from '@/store/jamSheet';
import { colors } from '@/theme';

import { useShellSearch } from './frame';

/** To a tab, dropping the pages piled on it. */
export function goTab(href: string) {
  if (router.canDismiss()) router.dismissAll();
  router.navigate(href as never);
}

export function TopBar() {
  const t = useT();
  const path = usePathname();
  const text = useShellSearch((s) => s.text);
  const setText = useShellSearch((s) => s.set);
  const input = useRef<HTMLInputElement>(null);
  const auth = useAuthStore((s) => s.auth);
  const offline = useAuthStore((s) => s.offline);
  const members = useJam((s) => s.state?.members);
  const inJam = useJam((s) => s.role !== 'off');
  const switchRef = useRef<() => void>(() => {});
  const home = path === '/' || path === '/index';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const search = (value: string) => {
    setText(value);
    if (value && path !== '/search') goTab('/search');
  };

  return (
    <div className="rs rs-top">
      <div>
        <button className="rs-dim" style={{ width: 32, height: 32 }} aria-label={t('Back')} onClick={() => (router.canGoBack() ? router.back() : goTab('/'))}>
          <Icon name="chevron-back" size={24} color={colors.text} />
        </button>
        <button className="rs-dim" style={{ width: 32, height: 32 }} aria-label={t('Forward')} onClick={() => window.history.forward()}>
          <Icon name="chevron-forward" size={24} color={colors.text} />
        </button>
      </div>
      <div>
        <button className="rs-round" title={t('Home')} aria-label={t('Home')} onClick={() => goTab('/')}>
          <Icon name={home ? 'home' : 'home-outline'} size={24} color={colors.text} />
        </button>
        <label className="rs-search">
          <Icon name="search" size={22} color={colors.textSecondary} />
          <input
            ref={input}
            placeholder={t('What do you want to listen to?')}
            value={text}
            onChange={(e) => search(e.target.value)}
            onFocus={() => path !== '/search' && goTab('/search')}
            onKeyDown={(e) => e.key === 'Escape' && input.current?.blur()}
          />
          {text ? (
            <button aria-label={t('Clear')} onClick={() => setText('')}>
              <Icon name="close" size={20} color={colors.textSecondary} />
            </button>
          ) : null}
          <span className="cut" />
          <button className="rs-dim" title={t('Explore')} aria-label={t('Explore')} onClick={() => goTab('/explore')}>
            <Icon name={path === '/explore' ? 'albums' : 'albums-outline'} size={22} color={colors.text} />
          </button>
        </label>
      </div>
      <div style={{ justifyContent: 'flex-end' }}>
        {inJam || jamAvailable(auth, offline) ? (
          <button className={`rs-pill${inJam ? ' live' : ''}`} onClick={() => openJamSheet()}>
            {inJam && members ? (
              <JamAvatars users={members.map((m) => m.user)} size={20} max={3} ring={colors.accent} />
            ) : (
              <Icon name="people-outline" size={18} color={colors.text} />
            )}
            {inJam ? 'Jam' : t('Start a Jam')}
          </button>
        ) : null}
        <button className="rs-dim" style={{ width: 34, height: 34 }} title={t('Recently played')} aria-label={t('Recently played')} onClick={() => router.push('/history' as never)}>
          <Icon name="time-outline" size={22} color={colors.text} />
        </button>
        <button className="rs-dim" style={{ width: 34, height: 34 }} title={t('Settings')} aria-label={t('Settings')} onClick={() => !path.startsWith('/settings') && router.push('/settings' as never)}>
          <Icon name="settings-outline" size={22} color={colors.text} />
        </button>
        <button aria-label={t('Switch profile')} title={auth?.username} onClick={() => switchRef.current()}>
          <ProfileAvatar photoKey={avatarKey(auth)} name={auth?.username} size={34} auth={auth} dim={offline} />
        </button>
        <ProfileSwitcherSheet openRef={switchRef} />
      </div>
    </div>
  );
}
