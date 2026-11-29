/**
 * Single place that talks to the Android app's native plugins.
 * `registerPlugin` must come from @capacitor/core: the native bridge alone does not
 * provide it, which is why earlier builds could not reach fingerprint/printer plugins.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

const cache = new Map<string, unknown>();

/** Returns the native plugin proxy in the Android app, or null in a browser. */
export function getNativePlugin<T>(name: string): T | null {
  if (!isAndroidApp()) return null;
  if (!cache.has(name)) cache.set(name, registerPlugin<T>(name));
  return cache.get(name) as T;
}

/** Build number of this Android app (shown on screen so you can tell which APK is running). */
export const APP_BUILD: string = (import.meta.env.VITE_APP_BUILD as string | undefined) || 'dev';
