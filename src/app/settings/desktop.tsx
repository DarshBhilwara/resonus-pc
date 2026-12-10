/** Settings › Desktop: what Resonus Desktop adds around the player (tray, media
 *  keys, window, keyboard shortcuts). Only listed in the desktop app. */
import { SelectList, SettingsGroup, SettingsPage, SettingsScroll, settingsStyles, SliderRow, SwitchList } from '@/components/SettingsUI';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { useT } from '@/i18n';
import { useTheme } from '@/theme';

import { useDesktopSettings } from '../../../desktop/runtime/settings';

export default function DesktopSettings() {
  useTheme();
  const t = useT();
  const s = useDesktopSettings((d) => d.settings);
  const set = useDesktopSettings((d) => d.set);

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
        <Text style={[settingsStyles.sectionTitle, { marginTop: 0 }]}>{t('System')}</Text>
        <SwitchList
          options={[
            {
              label: t('Media keys and media controls'),
              description: t("Play, pause and skip from your keyboard and your desktop's media widget"),
              value: s.mpris,
              onChange: (v) => set({ mpris: v }),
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
