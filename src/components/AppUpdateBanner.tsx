import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import {
  checkForAppUpdate,
  currentBuildNumber,
  downloadAndInstallUpdate,
  type AppUpdateInfo,
} from '../lib/appUpdate.ts';
import { isAndroidApp } from '../lib/nativePlugins.ts';

const SNOOZE_KEY = 'velvora.updateSnoozedBuild';
const RECHECK_MS = 6 * 60 * 60 * 1000;

/** Android app only: shows "New update available" with an Update button. */
export function AppUpdateBanner() {
  const [info, setInfo] = useState<AppUpdateInfo | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isAndroidApp()) return;
    let cancelled = false;
    const run = async () => {
      const found = await checkForAppUpdate();
      if (cancelled || !found) return;
      if (localStorage.getItem(SNOOZE_KEY) === String(found.build)) return;
      setInfo(found);
    };
    void run();
    const t = window.setInterval(() => void run(), RECHECK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, []);

  if (!info) return null;

  const downloading = percent !== null && !error;

  async function handleUpdate() {
    if (!info) return;
    setError('');
    setPercent(0);
    try {
      await downloadAndInstallUpdate(info, setPercent);
      setPercent(100);
      // Installer is open now; bring the button back in case the user taps Cancel there.
      window.setTimeout(() => setPercent(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
      setPercent(null);
    }
  }

  function handleLater() {
    if (info) localStorage.setItem(SNOOZE_KEY, String(info.build));
    setInfo(null);
  }

  return (
    <div
      data-glass-cover=""
      className="fixed inset-0 z-[60] bg-[#2B1D1B]/55 backdrop-blur-md flex items-center justify-center p-4"
    >
    <div
      role="dialog"
      aria-modal="true"
      className="w-full max-w-md rounded-2xl border border-[#6B1E33]/30 bg-white shadow-xl p-4"
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-[#F8EFF1] text-[#6B1E33] flex items-center justify-center shrink-0">
          <Download className="w-4.5 h-4.5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#2B1D1B]">New update available (build {info.build})</div>
          <div className="text-xs text-[#6E5A56] mt-0.5">
            You have build {currentBuildNumber()}. Tap Update, then tap "Update" / "Install" on the Android screen. Your data
            stays safe.
          </div>
          {downloading && (
            <div className="mt-2">
              <div className="h-1.5 rounded-full bg-[#E9DFD9] overflow-hidden">
                <div className="h-full bg-[#6B1E33] transition-all" style={{ width: `${percent}%` }} />
              </div>
              <div className="text-[11px] text-[#6E5A56] mt-1">
                {percent! < 100 ? `Downloading… ${percent}%` : 'Opening the install screen…'}
              </div>
            </div>
          )}
          {error && <div className="text-xs text-[#B91C1C] mt-1.5">{error}</div>}
          {!downloading && (
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => void handleUpdate()}
                className="h-9 px-4 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Update
              </button>
              <button
                type="button"
                onClick={handleLater}
                className="h-9 px-3 rounded-lg border border-[#E9DFD9] text-xs text-[#6E5A56] whitespace-nowrap cursor-pointer"
              >
                Later
              </button>
            </div>
          )}
        </div>
        {!downloading && (
          <button type="button" onClick={handleLater} aria-label="Close" className="text-[#6E5A56] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
    </div>
  );
}
