/** Camera barcode scanning — Android app only (native VelvoraScanner plugin). */
import { getNativePlugin } from './nativePlugins.ts';

interface NativeScannerPlugin {
  scan(): Promise<{ value: string }>;
}

function getPlugin(): NativeScannerPlugin | null {
  return getNativePlugin<NativeScannerPlugin>('VelvoraScanner');
}

export function isCameraScannerAvailable(): boolean {
  return getPlugin() !== null;
}

/** Opens the camera scanner. Resolves with the code, or null if the user cancelled. */
export async function scanBarcodeWithCamera(): Promise<string | null> {
  const plugin = getPlugin();
  if (!plugin) throw new Error('Camera scanning is available in the Android app.');
  try {
    const res = await plugin.scan();
    return res.value;
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e?.code === 'CANCELLED' || /cancel/i.test(e?.message ?? '')) return null;
    throw err instanceof Error ? err : new Error(e?.message || 'Scan failed.');
  }
}
