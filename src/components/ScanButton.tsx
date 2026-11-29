import React, { useState } from 'react';
import { ScanLine } from 'lucide-react';
import { isCameraScannerAvailable, scanBarcodeWithCamera } from '../lib/barcodeScanner.ts';

interface ScanButtonProps {
  onScan: (code: string) => void;
  onError?: (message: string) => void;
  className?: string;
  label?: string;
}

/** Camera scan icon. Renders nothing outside the Android app. */
export const ScanButton: React.FC<ScanButtonProps> = ({ onScan, onError, className, label }) => {
  const [busy, setBusy] = useState(false);
  if (!isCameraScannerAvailable()) return null;

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    try {
      const code = await scanBarcodeWithCamera();
      if (code) onScan(code);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      disabled={busy}
      aria-label={label || 'Scan barcode with camera'}
      title={label || 'Scan barcode with camera'}
      className={
        className ||
        'absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-md text-[#6B1E33] hover:bg-[#F8EFF1] disabled:opacity-50 cursor-pointer'
      }
    >
      <ScanLine className="w-5 h-5" />
    </button>
  );
};
