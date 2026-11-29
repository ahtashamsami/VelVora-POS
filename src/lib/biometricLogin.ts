/**
 * Fingerprint / face login — Android app only (native VelvoraBiometric plugin).
 * In a normal browser every helper here reports "not available" and does nothing.
 */
import { getNativePlugin } from './nativePlugins.ts';

interface BiometricStatus {
  available: boolean;
  enrolled: boolean;
  hasSaved: boolean;
  username: string | null;
}

interface NativeBiometricPlugin {
  status(): Promise<BiometricStatus>;
  save(opts: { username: string; password: string }): Promise<void>;
  unlock(): Promise<{ username: string; password: string }>;
  clear(): Promise<void>;
}

function getPlugin(): NativeBiometricPlugin | null {
  return getNativePlugin<NativeBiometricPlugin>('VelvoraBiometric');
}

const NOT_AVAILABLE: BiometricStatus = {
  available: false,
  enrolled: false,
  hasSaved: false,
  username: null,
};

export async function getBiometricStatus(): Promise<BiometricStatus> {
  const plugin = getPlugin();
  if (!plugin) return NOT_AVAILABLE;
  try {
    return await plugin.status();
  } catch {
    return NOT_AVAILABLE;
  }
}

export async function saveBiometricLogin(username: string, password: string): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) throw new Error('Fingerprint login is only available in the Android app.');
  await plugin.save({ username, password });
}

export async function unlockBiometricLogin(): Promise<{ username: string; password: string }> {
  const plugin = getPlugin();
  if (!plugin) throw new Error('Fingerprint login is only available in the Android app.');
  return plugin.unlock();
}

export async function clearBiometricLogin(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.clear();
  } catch {
    // ignore
  }
}

export function isBiometricCancel(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === 'CANCELLED' || /cancel/i.test(e?.message ?? '');
}
