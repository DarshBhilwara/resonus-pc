/** Settings › Desktop: what Resonus Desktop adds around the player (tray, media
 *  keys, window, keyboard shortcuts). Only listed in the desktop app. */
import { SelectList, SettingsGroup, SettingsPage, SettingsScroll, settingsStyles, SliderRow, SwitchList } from '@/components/SettingsUI';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';

import { useT } from '@/i18n';
import { useAccent } from '@/hooks/useAccent';
import { useTheme } from '@/theme';

import { SecondServer } from '../../../desktop/runtime/SecondServer';
import { useDesktopSettings } from '../../../desktop/runtime/settings';
import { useFrame } from '../../../desktop/shell/frame';
import { HotkeySettings } from '../../../desktop/runtime/Hotkeys';

export default function DesktopSettings() {
  useTheme();
  const t = useT();
  const accent = useAccent();
  const s = useDesktopSettings((d) => d.settings);
  const set = useDesktopSettings((d) => d.set);
  const layout = useFrame((f) => f.wanted);
  const setLayout = useFrame((f) => f.setWanted);

  // What the engine can play through: "auto" first, then each card and server.
  const [devices, setDevices] = useState<{ name: string; description: string }[]>([]);
  useEffect(() => {
    invoke<{ name: string; description: string }[]>('audio_devices')
      .then(setDevices)
      .catch(() => {});
  }, []);

  return (
    <SettingsPage title={t('Desktop')}>
      <SettingsScroll>
        <Text style={[settingsStyles.sectionTitle, { marginTop: 0 }]}>{t('Features')}</Text>
        <SwitchList
          options={[
            {
              label: t('Desktop layout'),
              description: t('Library on the left, player along the bottom. Off, it looks like the phone app'),
              value: layout,
              onChange: setLayout,
            },
            {
              label: t('Side panel'),
              description: t('Queue or lyrics beside your library, in a wide window'),
              value: s.sidePanel,
              onChange: (v) => set({ sidePanel: v }),
            },
            {
              label: t('Drag to playlist'),
              description: t('Drag a song and drop it on a playlist'),
              value: s.dragToPlaylist,
              onChange: (v) => set({ dragToPlaylist: v }),
            },
            {
              label: t('Right-click menu'),
              description: t('Play next, add to queue or playlist, on any song'),
              value: s.rightClickMenu,
              onChange: (v) => set({ rightClickMenu: v }),
            },
            {
              label: t('Quick search'),
              description: t('Ctrl+K from anywhere in the app'),
              value: s.quickSearch,
              onChange: (v) => set({ quickSearch: v }),
            },
            {
              label: t('Mini window'),
              description: t('A small player that stays on top'),
              value: s.miniWindow,
              onChange: (v) => set({ miniWindow: v }),
            },
            {
              label: t('Song popup'),
              description: t('A notification when the song changes'),
              value: s.songPopup,
              onChange: (v) => set({ songPopup: v }),
            },
            {
              label: t('Visualizer'),
              description: t('Bars that move with the music in the full player'),
              value: s.visualizer,
              onChange: (v) => set({ visualizer: v }),
            },
            {
              label: t('Cast to speakers'),
              description: t('Network speakers show up in the Output sheet'),
              value: s.castToSpeakers,
              onChange: (v) => set({ castToSpeakers: v }),
            },
            {
              label: t('Listening stats'),
              description: t('Your top songs and artists, counted on this computer'),
              value: s.listeningStats,
              onChange: (v) => set({ listeningStats: v }),
            },
            {
              label: t('Smart playlists'),
              description: t('Playlists made from rules'),
              value: s.smartPlaylists,
              onChange: (v) => set({ smartPlaylists: v }),
            },
          ]}
        />
        {s.listeningStats ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/stats' as never)}>
            <Text style={[settingsStyles.sectionDescription, { color: accent }]}>{t('Open listening stats')}</Text>
          </Pressable>
        ) : null}
        {s.smartPlaylists ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/smart' as never)}>
            <Text style={[settingsStyles.sectionDescription, { color: accent }]}>{t('Open smart playlists')}</Text>
          </Pressable>
        ) : null}
        <Text style={settingsStyles.sectionDescription}>{t('Discord status is under Services.')}</Text>

        <Text style={settingsStyles.sectionTitle}>{t('Other servers')}</Text>
        <SecondServer />

        <Text style={settingsStyles.sectionTitle}>{t('Global hotkeys')}</Text>
        <HotkeySettings />

        <Text style={settingsStyles.sectionTitle}>{t('System')}</Text>
        <SwitchList
          options={[
            {
              label: t('Media keys and media controls'),
              description: t("Play, pause and skip from your keyboard and your desktop's media widget"),
              value: s.mpris,
              onChange: (v) => set({ mpris: v }),
            },
            // The Windows installer puts it in the Start menu itself.
            ...(navigator.userAgent.includes('Windows')
              ? []
              : [
                  {
                    label: t('Show in the application menu'),
                    description: t('So it can be found in the launcher and search (AppImage)'),
                    value: s.appMenuEntry,
                    onChange: (v: boolean) => set({ appMenuEntry: v }),
                  },
                ]),
            {
              label: t('Start with the computer'),
              description: t('Opens in the tray, or minimized when the tray icon is off'),
              value: s.autostart,
              onChange: (v: boolean) => set({ autostart: v }),
            },
            {
              label: t('Tray icon'),
              value: s.trayIcon,
              onChange: (v) => set({ trayIcon: v }),
            },
            {
              label: t('Close to the tray'),
              description: t('The close button hides the window and the music keeps playing'),
              value: s.closeToTray,
              disabled: !s.trayIcon,
              onChange: (v) => set({ closeToTray: v }),
            },
            {
              label: t('Start minimized'),
              description: t('Opens in the tray, or minimized when the tray icon is off'),
              value: s.startMinimized,
              onChange: (v) => set({ startMinimized: v }),
            },
          ]}
        />

        <Text style={settingsStyles.sectionTitle}>{t('Audio')}</Text>
        <SelectList
          label={t('Output device')}
          value={s.audioDevice}
          options={devices.map((d) => ({
            value: d.name,
            label: d.name === 'auto' ? t('System default') : d.description || d.name,
          }))}
          onChange={(v) => set({ audioDevice: v })}
        />

        <SwitchList
          options={[
            {
              label: t('Volume slider'),
              description: t('Above the mini player'),
              value: s.showVolume,
              onChange: (v) => set({ showVolume: v }),
            },
          ]}
        />

        <Text style={settingsStyles.sectionTitle}>{t('Cast')}</Text>
        <Text style={settingsStyles.sectionDescription}>
          {t('Show up in the Output sheet of Resonus on your phone, so you can play on this computer from there')}
        </Text>
        <SwitchList
          options={[
            {
              label: t('Appear as a cast target'),
              value: s.renderer,
              onChange: (v) => set({ renderer: v }),
            },
          ]}
        />

        <Text style={settingsStyles.sectionTitle}>{t('Window')}</Text>
        <SwitchList
          options={[
            {
              label: t('Remember size and position'),
              value: s.rememberWindow,
              onChange: (v) => set({ rememberWindow: v }),
            },
            {
              label: t('Always on top'),
              value: s.alwaysOnTop,
              onChange: (v) => set({ alwaysOnTop: v }),
            },
          ]}
        />

        <Text style={settingsStyles.sectionTitle}>{t('Keyboard shortcuts')}</Text>
        <Text style={settingsStyles.sectionDescription}>
          {t('Space play/pause · ←/→ seek · ↑/↓ volume · N next · P previous · S shuffle · R repeat · F5 refresh')}
        </Text>
        <SettingsGroup>
          <SwitchList
            options={[
              {
                label: t('Keyboard shortcuts'),
                value: s.keyboardShortcuts,
                onChange: (v) => set({ keyboardShortcuts: v }),
              },
            ]}
          />
          <SliderRow
            label={t('Seek step')}
            value={s.seekStepSec}
            min={1}
            max={30}
            disabled={!s.keyboardShortcuts}
            formatValue={(v) => `${v} s`}
            onChange={(v) => set({ seekStepSec: v })}
          />
          <SliderRow
            label={t('Volume step')}
            value={s.volumeStep}
            min={1}
            max={20}
            disabled={!s.keyboardShortcuts}
            formatValue={(v) => `${v} %`}
            onChange={(v) => set({ volumeStep: v })}
          />
        </SettingsGroup>
      </SettingsScroll>
    </SettingsPage>
  );
}
