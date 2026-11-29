import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  ApiHttpError,
  apiRequest,
  isNetworkOfflineError,
  setAuthToken,
  setReloginCredentials,
} from '../lib/api.ts';
import { APP_BUILD, isAndroidApp } from '../lib/nativePlugins.ts';
import { hasOfflineLoginFor, rememberOfflineLogin, tryOfflineLogin } from '../lib/offlineSession.ts';
import {
  clearBiometricLogin,
  getBiometricStatus,
  isBiometricCancel,
  saveBiometricLogin,
  unlockBiometricLogin,
} from '../lib/biometricLogin.ts';
import { VELVORA_LOGO_PATH } from '../types/pos.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { AuthUser } from '../types/pos.ts';

interface AuthScreenProps {
  needsSetup: boolean;
  envPasscodeActive: boolean;
  storeInfo: {
    storeName: string;
    tagline: string;
    address: string;
    phone: string;
  };
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthScreen({
  needsSetup,
  storeInfo,
  onAuthenticated,
}: AuthScreenProps) {
  const [setupPin, setSetupPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [pinVerified, setPinVerified] = useState(false);
  const [invalidPinPopupOpen, setInvalidPinPopupOpen] = useState(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [displayName, setDisplayName] = useState('VelVora Owner');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showPinGate = needsSetup && !pinVerified;

  // Fingerprint / face login (Android app only)
  const [bioSavedUser, setBioSavedUser] = useState<string | null>(null);
  const [bioOffer, setBioOffer] = useState<{
    user: AuthUser;
    username: string;
    password: string;
  } | null>(null);
  const bioAutoTriedRef = useRef(false);

  useEffect(() => {
    if (needsSetup) return;
    let cancelled = false;
    void getBiometricStatus().then((st) => {
      if (cancelled) return;
      if (st.hasSaved && st.enrolled) {
        setBioSavedUser(st.username);
        if (st.username) setUsername(st.username);
        if (!bioAutoTriedRef.current) {
          bioAutoTriedRef.current = true;
          void handleBiometricLogin();
        }
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSetup]);

  async function handleBiometricLogin() {
    setError(null);
    let creds: { username: string; password: string };
    try {
      creds = await unlockBiometricLogin();
    } catch (err) {
      if (!isBiometricCancel(err)) {
        setError(err instanceof Error ? err.message : 'Fingerprint login failed.');
        const st = await getBiometricStatus();
        if (!st.hasSaved) setBioSavedUser(null);
      }
      return;
    }

    setLoading(true);
    try {
      const user = await loginOnlineOrOffline(creds.username, creds.password);
      onAuthenticated(user);
    } catch (err) {
      if (err instanceof ApiHttpError && (err.status === 401 || err.status === 403 || err.status === 400)) {
        // Password was changed or account removed: forget the saved fingerprint login
        await clearBiometricLogin();
        setBioSavedUser(null);
        setError('Saved login no longer works (password may have changed). Please sign in with your password.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setLoading(false);
    }
  }

  /**
   * Signs in against the server; with no internet, falls back to the offline copy
   * saved at the last online login on this phone.
   */
  async function loginOnlineOrOffline(user: string, pass: string): Promise<AuthUser> {
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { username: user, password: pass },
      });
      setAuthToken(res.token);
      setReloginCredentials({ username: user, password: pass });
      await rememberOfflineLogin(user, pass, res.user, res.token);
      return res.user;
    } catch (err) {
      if (!isNetworkOfflineError(err)) throw err;
      const offline = await tryOfflineLogin(user, pass);
      if (offline) {
        setAuthToken(offline.token);
        setReloginCredentials({ username: user, password: pass });
        return offline.user;
      }
      throw new Error(
        hasOfflineLoginFor(user)
          ? 'No internet, and the password does not match the one saved on this phone.'
          : 'No internet. Offline login works only after you have signed in once with internet on this phone.'
      );
    }
  }

  async function finishBiometricOffer(enable: boolean) {
    const offer = bioOffer;
    if (!offer) return;
    if (enable) {
      try {
        await saveBiometricLogin(offer.username, offer.password);
      } catch (err) {
        if (!isBiometricCancel(err)) {
          setError(err instanceof Error ? err.message : 'Could not turn on fingerprint login.');
          return;
        }
      }
    }
    setBioOffer(null);
    onAuthenticated(offer.user);
  }

  async function forgetBiometricLogin() {
    await clearBiometricLogin();
    setBioSavedUser(null);
    setUsername('');
  }

  function closeInvalidPinPopup() {
    setInvalidPinPopupOpen(false);
    setSetupPin('');
    window.setTimeout(() => {
      pinInputRef.current?.focus();
    }, 40);
  }

  async function handleVerifyPin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedPin = setupPin.trim();
    if (!trimmedPin) {
      setInvalidPinPopupOpen(true);
      return;
    }

    setLoading(true);
    try {
      await apiRequest<{ verified: boolean }>('/api/auth/verify-setup-pin', {
        method: 'POST',
        body: { pin: trimmedPin },
      });
      setPinVerified(true);
    } catch {
      setInvalidPinPopupOpen(true);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (needsSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      let loggedIn: AuthUser;
      if (needsSetup) {
        const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/setup', {
          method: 'POST',
          body: { username, displayName, password, setupPin: setupPin.trim() },
        });
        setAuthToken(res.token);
        setReloginCredentials({ username, password });
        await rememberOfflineLogin(username, password, res.user, res.token);
        loggedIn = res.user;
      } else {
        loggedIn = await loginOnlineOrOffline(username, password);
      }
      const res = { user: loggedIn };

      // Offer fingerprint / face login once (Android app, phone has a fingerprint/face set up)
      const bio = await getBiometricStatus();
      if (bio.enrolled && !(bio.hasSaved && bio.username === username)) {
        setBioOffer({ user: res.user, username, password });
        return;
      }
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF7F4] flex flex-col justify-between px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-[440px] bg-white border border-[#E9DFD9] rounded-2xl p-6 sm:p-8">
          {/* Official VelVora Mark & Identity */}
          <div className="flex flex-col items-center text-center pb-6 border-b border-[#E9DFD9]">
            <img
              src={VELVORA_LOGO_PATH}
              alt="VelVora mark"
              className="w-16 h-16 mb-3"
            />
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#2B1D1B]">
              {storeInfo.storeName}
            </h1>
          </div>

          {/* Form Header */}
          <div className="pt-6 pb-4">
            <h2 className="font-display text-2xl font-semibold text-[#2B1D1B]">
              {showPinGate
                ? 'Shop Activation PIN'
                : needsSetup
                  ? 'Create Owner Admin Account'
                  : 'Sign In'}
            </h2>
            {showPinGate && (
              <p className="text-sm text-[#6E5A56] mt-1">
                Enter the activation PIN provided by <span className="font-semibold text-[#2B1D1B]">Ecorzo LLC</span> before creating your Owner POS account.
              </p>
            )}
            {needsSetup && pinVerified && (
              <p className="text-sm text-[#6E5A56] mt-1">
                Set your primary Admin credentials to unlock VelVora POS and add Salesperson accounts.
              </p>
            )}
          </div>

          {error && (
            <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {error}
            </div>
          )}

          {showPinGate ? (
            <form onSubmit={handleVerifyPin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#6E5A56] mb-1.5">
                  Ecorzo LLC Activation PIN
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={pinInputRef}
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    maxLength={16}
                    value={setupPin}
                    onChange={(e) => setSetupPin(e.target.value)}
                    placeholder="Enter activation PIN"
                    className="w-full h-11 pl-10 pr-11 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 font-mono tracking-widest text-sm text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33] focus:bg-white transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B] cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] active:scale-[0.99] text-white text-sm font-semibold transition-all disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Verifying PIN...' : 'Verify PIN & Continue'}
              </button>
            </form>
          ) : (
            <>
            {!needsSetup && bioSavedUser && (
              <div className="mb-5">
                <button
                  type="button"
                  onClick={() => void handleBiometricLogin()}
                  disabled={loading}
                  className="w-full h-14 rounded-xl bg-[#6B1E33] hover:bg-[#541627] active:scale-[0.99] text-white text-sm font-semibold transition-all disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2.5"
                >
                  <Fingerprint className="w-6 h-6" />
                  {loading ? 'Signing In...' : `Login with fingerprint / face (${bioSavedUser})`}
                </button>
                <div className="flex items-center justify-between mt-2 text-xs text-[#6E5A56]">
                  <span>Or sign in with password below</span>
                  <button
                    type="button"
                    onClick={() => void forgetBiometricLogin()}
                    className="underline hover:text-[#2B1D1B] cursor-pointer"
                  >
                    Turn off fingerprint login
                  </button>
                </div>
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              {needsSetup && (
                <div>
                  <label className="block text-xs font-medium text-[#6E5A56] mb-1.5">
                    Owner Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="VelVora Owner"
                    className="w-full h-11 px-3.5 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33] focus:bg-white transition-colors"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#6E5A56] mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5A56] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={needsSetup ? 6 : 1}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={needsSetup ? 'Minimum 6 characters' : 'Enter password'}
                    className="w-full h-11 pl-10 pr-11 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33] focus:bg-white transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#6E5A56] hover:text-[#2B1D1B]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label className="block text-xs font-medium text-[#6E5A56] mb-1.5">
                    Confirm Password
                  </label>
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 text-[#6E5A56] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#E9DFD9] bg-[#FAF7F4]/60 text-sm text-[#2B1D1B] focus:outline-none focus:border-[#6B1E33] focus:bg-white transition-colors"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] active:scale-[0.99] text-white text-sm font-semibold transition-all disabled:opacity-60 cursor-pointer"
              >
                {loading
                  ? needsSetup
                    ? 'Creating Owner Account...'
                    : 'Signing In...'
                  : needsSetup
                    ? 'Claim Admin Account & Open POS'
                    : 'Sign In to VelVora POS'}
              </button>
            </form>
            </>
          )}

          <div className="mt-3 empty:hidden">
            <PWAInstallButton variant="card" />
          </div>
        </div>
      </div>

      <footer className="text-center text-xs text-[#6E5A56] pt-6">
        {storeInfo.storeName} Point of Sale
        {isAndroidApp() && <div className="mt-1 text-[11px] opacity-70">Android app · build {APP_BUILD}</div>}
      </footer>

      {bioOffer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bio-offer-title"
          className="fixed inset-0 z-50 bg-[#2B1D1B]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white border border-[#E9DFD9] rounded-2xl p-6 text-center shadow-xl">
            <div className="w-12 h-12 rounded-xl bg-[#FAF7F4] border border-[#E9DFD9] flex items-center justify-center mx-auto mb-4">
              <Fingerprint className="w-7 h-7 text-[#6B1E33]" />
            </div>
            <h3 id="bio-offer-title" className="font-display text-2xl font-semibold text-[#2B1D1B]">
              Fingerprint / Face login
            </h3>
            <p className="text-sm text-[#6E5A56] mt-2">
              Next time, sign in as <span className="font-semibold text-[#2B1D1B]">{bioOffer.username}</span> with
              your fingerprint or face instead of typing the password?
            </p>
            {error && <p className="text-xs text-[#B91C1C] mt-2">{error}</p>}
            <button
              type="button"
              autoFocus
              onClick={() => void finishBiometricOffer(true)}
              className="mt-5 w-full h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Yes, turn it on
            </button>
            <button
              type="button"
              onClick={() => void finishBiometricOffer(false)}
              className="mt-2 w-full h-11 rounded-lg border border-[#E9DFD9] text-[#2B1D1B] text-sm font-medium cursor-pointer"
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {invalidPinPopupOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="invalid-pin-title"
          aria-describedby="invalid-pin-desc"
          className="fixed inset-0 z-50 bg-[#2B1D1B]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white border border-[#E9DFD9] rounded-2xl p-6 text-center shadow-xl">
            <div className="w-12 h-12 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-6 h-6 text-[#B91C1C]" />
            </div>
            <h3
              id="invalid-pin-title"
              className="font-display text-2xl font-semibold text-[#2B1D1B]"
            >
              Invalid PIN
            </h3>
            <p id="invalid-pin-desc" className="text-sm text-[#6E5A56] mt-2">
              Invalid PIN. Enter the correct PIN.
            </p>
            <button
              type="button"
              autoFocus
              onClick={closeInvalidPinPopup}
              className="mt-5 w-full h-11 rounded-lg bg-[#6B1E33] hover:bg-[#541627] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
