/**
 * Android app (Capacitor) only: the Android WebView has no Web Bluetooth, so this file
 * provides a small `navigator.bluetooth` stand-in backed by the native VelvoraPrinter
 * plugin (Bluetooth Classic SPP — what most 58mm/80mm thermal printers use).
 * The existing printer code in thermalPrinter.ts then works unchanged.
 * In a normal browser this file does nothing.
 */

interface NativePrinterPlugin {
  pickDevice(): Promise<{ id: string; name: string }>;
  listPaired(): Promise<{ devices: Array<{ id: string; name: string }> }>;
  connect(opts: { address: string }): Promise<{ connected: boolean; latencyMs?: number }>;
  write(opts: { data: string }): Promise<void>;
  disconnect(): Promise<void>;
  addListener?(event: 'disconnected', cb: () => void): unknown;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  registerPlugin?: <T>(name: string) => T;
}

const SPP_SERVICE_UUID = '00001101-0000-1000-8000-00805f9b34fb';
const SPP_STREAM_UUID = '00001101-0000-1000-8000-00805f9b34fb-stream';
const PRINTER_STORAGE_KEY = 'velvora_device_printer_v1';

let nativeSppActive = false;

/** True when printing goes through the native Android Bluetooth (SPP) bridge. */
export function isNativeSppBluetooth(): boolean {
  return nativeSppActive;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function toBytes(value: BufferSource): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return new Uint8Array(value as ArrayBuffer);
}

function install(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'android') return;
  if (typeof cap.registerPlugin !== 'function') return;
  if ((navigator as Navigator & { bluetooth?: unknown }).bluetooth) return;

  const plugin = cap.registerPlugin<NativePrinterPlugin>('VelvoraPrinter');
  const devices = new Map<string, NativeDevice>();
  let activeDevice: NativeDevice | null = null;

  class NativeDevice {
    id: string;
    name: string;
    gatt: NativeGatt;
    private listeners = new Map<string, Set<(ev: Event) => void>>();

    constructor(id: string, name: string) {
      this.id = id;
      this.name = name;
      this.gatt = new NativeGatt(this);
    }

    addEventListener(type: string, listener: (ev: Event) => void): void {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(listener);
    }

    removeEventListener(type: string, listener: (ev: Event) => void): void {
      this.listeners.get(type)?.delete(listener);
    }

    dispatch(type: string): void {
      const ev = new Event(type);
      this.listeners.get(type)?.forEach((l) => {
        try {
          l(ev);
        } catch {
          // ignore listener errors
        }
      });
    }
  }

  class NativeGatt {
    connected = false;
    private device: NativeDevice;
    private service: {
      uuid: string;
      getCharacteristics: () => Promise<unknown[]>;
    };

    constructor(device: NativeDevice) {
      this.device = device;
      const characteristic = {
        uuid: SPP_STREAM_UUID,
        properties: { write: true, writeWithoutResponse: false },
        writeValueWithResponse: async (value: BufferSource) => {
          try {
            await plugin.write({ data: toBase64(toBytes(value)) });
          } catch (err) {
            this.markDisconnected();
            throw err;
          }
        },
      };
      this.service = {
        uuid: SPP_SERVICE_UUID,
        getCharacteristics: async () => [characteristic],
      };
    }

    markDisconnected(): void {
      if (!this.connected) return;
      this.connected = false;
      if (activeDevice === this.device) activeDevice = null;
      this.device.dispatch('gattserverdisconnected');
    }

    async connect(): Promise<NativeGatt> {
      if (activeDevice && activeDevice !== this.device) {
        activeDevice.gatt.markDisconnected();
      }
      await plugin.connect({ address: this.device.id });
      this.connected = true;
      activeDevice = this.device;
      return this;
    }

    disconnect(): void {
      void plugin.disconnect().catch(() => undefined);
      this.markDisconnected();
    }

    async getPrimaryServices() {
      if (!this.connected) throw new Error('Printer is not connected.');
      return [this.service];
    }

    async getPrimaryService(uuid: string) {
      if (!this.connected) throw new Error('Printer is not connected.');
      if (uuid.toLowerCase() !== SPP_SERVICE_UUID) throw new Error('Service not found.');
      return this.service;
    }
  }

  const getDevice = (id: string, name: string): NativeDevice => {
    let d = devices.get(id);
    if (!d) {
      d = new NativeDevice(id, name);
      devices.set(id, d);
    } else if (name) {
      d.name = name;
    }
    return d;
  };

  try {
    plugin.addListener?.('disconnected', () => {
      activeDevice?.gatt.markDisconnected();
    });
  } catch {
    // listener support is optional
  }

  const bluetooth = {
    requestDevice: async () => {
      const picked = await plugin.pickDevice();
      return getDevice(picked.id, picked.name);
    },
    // Only hand back the printer this phone saved earlier, so auto-reconnect never
    // grabs some other paired gadget (headphones, watch...).
    getDevices: async () => {
      let savedId: string | null = null;
      try {
        const raw = localStorage.getItem(PRINTER_STORAGE_KEY);
        savedId = raw ? (JSON.parse(raw).lastBluetoothId as string | null) : null;
      } catch {
        savedId = null;
      }
      if (!savedId) return [];
      const { devices: paired } = await plugin.listPaired();
      const match = paired.find((d) => d.id === savedId);
      return match ? [getDevice(match.id, match.name)] : [];
    },
  };

  try {
    Object.defineProperty(navigator, 'bluetooth', { value: bluetooth, configurable: true });
    nativeSppActive = true;
  } catch {
    nativeSppActive = false;
  }
}

install();
