/** Which of this fork's releases the phone can install. No imports, so it can be tested. */

export type GithubRelease = {
  tag_name?: string;
  html_url?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name?: string; browser_download_url?: string; size?: number }[];
};

/**
 * The newest release with an APK on it, by its number (`desktop-<n>`). A
 * release whose Android build has not finished, or failed, is passed over.
 */
export function newestApk(releases: GithubRelease[]) {
  let best: { build: number; release: GithubRelease; apk: NonNullable<GithubRelease['assets']>[number] } | null = null;
  for (const release of releases) {
    const build = Number(/^desktop-(\d+)$/.exec(release.tag_name ?? '')?.[1] ?? 0);
    const apk = release.assets?.find((a) => a.name?.endsWith('.apk'));
    if (!build || !apk || release.draft || release.prerelease) continue;
    if (!best || build > best.build) best = { build, release, apk };
  }
  return best;
}
