// Printing from a computer browser to a Bluetooth Classic (SPP) thermal printer.
// Web Bluetooth only talks to BLE printers, but most shop printers are Bluetooth
// Classic. On a computer, once the printer is paired in Windows/Mac settings it
// becomes a serial (COM) port, and Chrome/Edge can write to it with Web Serial.

const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';
const SAVED_KEY = 'velvora_pos_serial_printer_v1';

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: number | string };
}

interface SerialLike {
  requestPort(options?: { filters?: unknown[]; allowedBluetoothServiceClassIds?: string[] }): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}

function getSerial(): SerialLike | null {
  const nav = navigator as unknown as { serial?: SerialLike };
  return nav.serial && typeof nav.serial.requestPort === 'function' ? nav.serial : null;
}

let activePort: SerialPortLike | null = null;

/** Web Serial exists (Chrome / Edge on a computer). */
export function isSerialPrintingAvailable(): boolean {
  return getSerial() !== null;
}

export function hasSavedSerialPrinter(): boolean {
  try {
    return window.localStorage.getItem(SAVED_KEY) === '1';
  } catch {
    return false;
  }
}

function markSaved(saved: boolean): void {
  try {
    if (saved) window.localStorage.setItem(SAVED_KEY, '1');
    else window.localStorage.removeItem(SAVED_KEY);
  } catch {
    // ignore
  }
}

async function openPort(port: SerialPortLike): Promise<SerialPortLike> {
  if (!port.writable) {
    // Baud rate does not matter for Bluetooth serial ports, 9600 is the usual printer default
    await port.open({ baudRate: 9600 });
  }
  activePort = port;
  markSaved(true);
  return port;
}

/** Shows Chrome's port picker. Needs a click. */
export async function connectSerialPrinter(): Promise<void> {
  const serial = getSerial();
  if (!serial) throw new Error('This browser cannot use COM ports. Use Chrome or Edge on a computer.');
  let port: SerialPortLike;
  try {
    port = await serial.requestPort({ allowedBluetoothServiceClassIds: [SPP_UUID] });
  } catch (err) {
    if (err instanceof Error && err.name === 'NotFoundError') throw new Error('No printer port selected.');
    throw err;
  }
  try {
    await openPort(port);
  } catch (err) {
    throw new Error(
      `Could not open the printer port. Make sure the printer is on and paired in Bluetooth settings. (${
        err instanceof Error ? err.message : 'error'
      })`
    );
  }
}

/** Reopens the port chosen before (no picker). Returns false when there is none. */
async function restoreSerialPrinter(): Promise<boolean> {
  if (activePort?.writable) return true;
  const serial = getSerial();
  if (!serial || !hasSavedSerialPrinter()) return false;
  const ports = await serial.getPorts();
  for (const port of ports) {
    try {
      await openPort(port);
      return true;
    } catch {
      // try the next one
    }
  }
  return false;
}

export async function disconnectSerialPrinter(): Promise<void> {
  markSaved(false);
  const port = activePort;
  activePort = null;
  try {
    await port?.close();
  } catch {
    // ignore
  }
}

export function isSerialPrinterConnected(): boolean {
  return Boolean(activePort?.writable);
}

/**
 * Sends receipt bytes to the saved COM-port printer, in small paced pieces so the
 * printer's buffer never overflows. Returns false when no COM printer is set up.
 */
export async function printBytesViaSerial(bytes: Uint8Array): Promise<boolean> {
  if (!(await restoreSerialPrinter()) || !activePort?.writable) return false;
  const writer = activePort.writable.getWriter();
  try {
    for (let offset = 0; offset < bytes.length; offset += 256) {
      await writer.write(bytes.slice(offset, Math.min(offset + 256, bytes.length)));
      await new Promise((r) => window.setTimeout(r, 30));
    }
  } catch (err) {
    activePort = null;
    throw new Error(
      `Printer port stopped responding. Turn the printer on, then connect it again. (${
        err instanceof Error ? err.message : 'error'
      })`
    );
  } finally {
    writer.releaseLock();
  }
  return true;
}
