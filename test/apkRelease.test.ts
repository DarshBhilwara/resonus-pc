import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newestApk } from '../src/lib/apkRelease';

const apk = { name: 'Resonus-0.8.13-android.apk' };

test('takes the highest numbered release that has an APK', () => {
  const found = newestApk([
    { tag_name: 'desktop-51', assets: [{ name: 'Resonus.AppImage' }] },
    { tag_name: 'desktop-49', assets: [apk] },
    { tag_name: 'desktop-50', assets: [{ name: 'x-setup.exe' }, apk] },
  ]);
  assert.equal(found?.build, 50);
  assert.equal(found?.apk, apk);
});

test('passes over drafts and other tags', () => {
  assert.equal(newestApk([{ tag_name: 'v9.9.9', assets: [apk] }, { tag_name: 'desktop-7', draft: true, assets: [apk] }]), null);
});
