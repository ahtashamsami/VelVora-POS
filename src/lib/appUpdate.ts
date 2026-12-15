/**
 * In-app update for the Android APK.
 * Official builds (made from `main`) are published as the "latest" GitHub release
 * `apk-build-N`. The app compares N with its own build number and, if newer,
 * downloads the APK and opens Android's install screen (VelvoraUpdater plugin).
 */
import type { PluginListenerHandle } from '@capacitor/core';
import { APP_BUILD, getNativePlugin, isAndroidApp } from './nativePlugins.ts';

const LATEST_RELEASE_API =
  (import.meta.env.VITE_UPDATE_API as string | undefined) ||
  'https://api.github.com/repos/ahtashamsami/VelVora-POS/releases/latest';

export interface AppUpdateInfo {
  build: number;
  url: string;
}

interface UpdaterPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallPermission(): Promise<void>;
  downloadAndInstall(opts: { url: string }): Promise<void>;
  addListener(
    event: 'progress',
    cb: (data: { percent: number }) => void
  ): Promise<PluginListenerHandle>;
}

export function currentBuildNumber(): number {
  const n = Number(APP_BUILD);
  return Number.isFinite(n) ? n : 0;
}

/** Returns the newer official build, or null when this app is up to date / offline / in a browser. */
export async function checkForAppUpdate(): Promise<AppUpdateInfo | null> {
  if (!isAndroidApp()) return null;
  const mine = currentBuildNumber();
  if (!mine) return null;
  try {
    const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      assets?: Array<{ name: string; browser_download_url: string }>;
    };
    const match = /^apk-build-(\d+)$/.exec(String(data.tag_name || ''));
    if (!match) return null;
    const build = Number(match[1]);
    const asset = (data.assets || []).find((a) => a.name.toLowerCase().endsWith('.apk'));
    if (!asset || build <= mine) return null;
    return { build, url: asset.browser_download_url };
  } catch {
    return null;
  }
}

/** Downloads the APK and opens Android's installer. Throws with a readable message on failure. */
export async function downloadAndInstallUpdate(
  info: AppUpdateInfo,
  onProgress: (percent: number) => void
): Promise<void> {
  const plugin = getNativePlugin<UpdaterPlugin>('VelvoraUpdater');
  if (!plugin) throw new Error('Update works only in the Android app.');
  const handle = await plugin.addListener('progress', (d) => onProgress(Number(d.percent) || 0));
  try {
    await plugin.downloadAndInstall({ url: info.url });
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e?.code === 'NEEDS_PERMISSION') {
      throw new Error('Settings mein "Allow from this source" ON karein, phir wapas aa kar dobara Update dabayein.');
    }
    throw new Error(e?.message || 'Update download nahi ho saka. Internet check karke dobara try karein.');
  } finally {
    void handle.remove();
  }
}
