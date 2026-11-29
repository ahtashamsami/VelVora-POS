/** Camera barcode scanning — Android app only (native VelvoraScanner plugin). */

interface NativeScannerPlugin {
  scan(): Promise<{ value: string }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  registerPlugin?: <T>(name: string) => T;
}

let pluginRef: NativeScannerPlugin | null | undefined;

function getPlugin(): NativeScannerPlugin | null {
  if (pluginRef !== undefined) return pluginRef;
  pluginRef = null;
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android' && cap.registerPlugin) {
    pluginRef = cap.registerPlugin<NativeScannerPlugin>('VelvoraScanner');
  }
  return pluginRef;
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
