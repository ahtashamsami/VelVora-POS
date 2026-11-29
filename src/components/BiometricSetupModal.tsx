import React, { useEffect, useState } from 'react';
import { CheckCircle2, Fingerprint, Lock, X } from 'lucide-react';
import { ApiHttpError, apiRequest, isNetworkOfflineError } from '../lib/api.ts';
import {
  clearBiometricLogin,
  getBiometricStatus,
  isBiometricCancel,
  saveBiometricLogin,
  type BiometricStatus,
} from '../lib/biometricLogin.ts';
import { tryOfflineLogin } from '../lib/offlineSession.ts';

interface BiometricSetupModalProps {
  open: boolean;
  username: string;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

/** "Add fingerprint / face" screen, opened from the menu (Android app only). */
export function BiometricSetupModal({ open, username, onClose, onNotify }: BiometricSetupModalProps) {
  const [status, setStatus] = useState<BiometricStatus | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setStatus(await getBiometricStatus());
  }

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setError(null);
    setStatus(null);
    void refresh();
  }, [open]);

  if (!open) return null;

  const enabledForMe = Boolean(status?.hasSaved && status.username === username);

  async function verifyPassword(pw: string): Promise<boolean> {
    try {
      await apiRequest('/api/auth/login', { method: 'POST', body: { username, password: pw } });
      return true;
    } catch (err) {
      if (isNetworkOfflineError(err)) return Boolean(await tryOfflineLogin(username, pw));
      if (err instanceof ApiHttpError && err.status < 500) return false;
      throw err;
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    try {
      if (!(await verifyPassword(password))) {
        setError('Incorrect password.');
        return;
      }
      await saveBiometricLogin(username, password);
      await refresh();
      setPassword('');
      onNotify('Fingerprint / face login added. Next time just scan to sign in.', 'success');
    } catch (err) {
      if (!isBiometricCancel(err)) {
        setError(err instanceof Error ? err.message : 'Could not add fingerprint login.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    await clearBiometricLogin();
    await refresh();
    onNotify('Fingerprint / face login turned off.', 'success');
  }

  let body: React.ReactNode;
  if (!status) {
    body = <p className="text-sm text-[#6E5A56]">Checking this phone...</p>;
  } else if (status.error) {
    body = (
      <p className="text-sm text-[#B91C1C]">
        Fingerprint check failed on this phone: {status.error}
      </p>
    );
  } else if (!status.available) {
    body = (
      <p className="text-sm text-[#6E5A56]">
        This phone does not offer fingerprint or face unlock to apps.
      </p>
    );
  } else if (!status.enrolled) {
    body = (
      <p className="text-sm text-[#6E5A56]">
        No fingerprint or face is saved on this phone yet. Add one in phone{' '}
        <span className="font-semibold text-[#2B1D1B]">Settings &gt; Security &gt; Fingerprint</span>, then
        come back here.
      </p>
    );
  } else if (enabledForMe) {
    body = (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium text-[#2E7D5B]">
          <CheckCircle2 className="w-5 h-5" />
          Fingerprint / face login is ON for {username}.
        </div>
        <button
          type="button"
          onClick={() => void handleRemove()}
          className="w-full h-11 rounded-lg border border-[#E9DFD9] text-sm font-medium text-[#B91C1C] cursor-pointer"
        >
          Turn off
        </button>
      </div>
    );
  } else {
    body = (
      <form onSubmit={handleAdd} className="space-y-3">
        <p className="text-sm text-[#6E5A56]">
          Confirm your password once, then scan your fingerprint or face. After that you can sign in
          as <span className="font-semibold text-[#2B1D1B]">{username}</span> with a scan, even without
          internet.
          {status.hasSaved && status.username && status.username !== username
            ? ` (This replaces the saved login for ${status.username}.)`
            : ''}
        </p>
        <div className="relative">
          <Lock className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
            className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm focus:outline-none focus:border-[#6B1E33] focus:bg-white"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="w-full h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
        >
          <Fingerprint className="w-5 h-5" />
          {busy ? 'Waiting for scan...' : 'Add fingerprint / face'}
        </button>
      </form>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bio-setup-title"
      className="fixed inset-0 z-[80] bg-[#2B1D1B]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm bg-white border border-[#E9DFD9] rounded-2xl p-6 shadow-xl">
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#F8EFF1] flex items-center justify-center">
              <Fingerprint className="w-6 h-6 text-[#6B1E33]" />
            </div>
            <h3 id="bio-setup-title" className="font-display text-xl font-semibold text-[#2B1D1B]">
              Fingerprint / Face login
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-[#6E5A56] hover:bg-[#FAF7F4] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {body}
        {error && <p className="mt-3 text-sm text-[#B91C1C]">{error}</p>}
      </div>
    </div>
  );
}
