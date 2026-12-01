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
  // Close the old port (or a stuck one) before opening the chosen port
  if (activePort) await resetPort();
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

let printQueue: Promise<unknown> = Promise.resolve();

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      }
    );
  });
}

/** Closes the port even if a write is stuck, so the next print starts clean. */
async function resetPort(): Promise<void> {
  const port = activePort;
  activePort = null;
  if (!port) return;
  try {
    if (port.writable?.locked) {
      // A stuck writer from an earlier print: abort the stream to free the lock
      await withTimeout(port.writable.abort(), 2000).catch(() => undefined);
    }
  } catch {
    // ignore
  }
  await withTimeout(port.close(), 2000).catch(() => undefined);
}

async function writeAll(bytes: Uint8Array): Promise<boolean> {
  if (!(await restoreSerialPrinter()) || !activePort?.writable) return false;
  // Left locked by an earlier print that never finished: start over on a fresh port
  if (activePort.writable.locked) {
    await resetPort();
    if (!(await restoreSerialPrinter()) || !activePort?.writable || activePort.writable.locked) {
      throw new Error('Printer port is busy. Turn the printer off and on, then refresh the page.');
    }
  }
  const writer = activePort.writable.getWriter();
  try {
    for (let offset = 0; offset < bytes.length; offset += 512) {
      // A write that never finishes means the printer is not answering on this port
      await withTimeout(writer.write(bytes.slice(offset, Math.min(offset + 512, bytes.length))), 8000);
      await new Promise((r) => window.setTimeout(r, 15));
    }
    writer.releaseLock();
  } catch (err) {
    try {
      writer.releaseLock();
    } catch {
      // still locked by the stuck write; resetPort aborts it
    }
    await resetPort();
    const stuck = err instanceof Error && err.message === 'timeout';
    throw new Error(
      stuck
        ? 'Printer did not answer on this port. Make sure it is on, or tap "Change printer port (COM)" and pick the other COM port.'
        : `Printer port stopped responding. Turn the printer on, then try again. (${err instanceof Error ? err.message : 'error'})`
    );
  }
  return true;
}

/**
 * Sends receipt bytes to the saved COM-port printer, in small paced pieces so the
 * printer's buffer never overflows. Prints run one after another, never at once.
 * Returns false when no COM printer is set up.
 */
export function printBytesViaSerial(bytes: Uint8Array): Promise<boolean> {
  const run = printQueue.then(() => writeAll(bytes));
  printQueue = run.catch(() => undefined);
  return run;
}
