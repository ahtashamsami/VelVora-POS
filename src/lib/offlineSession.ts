/**
 * Offline login: after one successful online login on this device, the same
 * username + password (or fingerprint) can open the app later without internet.
 * Only a salted PBKDF2 hash of the password is stored, never the password itself.
 * Bills made offline are queued and synced once internet comes back (offlineSync.ts).
 */
import type { AuthUser } from '../types/pos.ts';

const OFFLINE_SESSION_KEY = 'velvora_offline_session_v1';

interface StoredOfflineSession {
  username: string;
  user: AuthUser;
  token: string;
  salt: string;
  hash: string;
  savedAt: string;
}

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function hashPassword(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 120000, hash: 'SHA-256' },
    key,
    256
  );
  return toHex(bits);
}

function normalizeUsername(u: string): string {
  return u.trim().toLowerCase();
}

function readSession(): StoredOfflineSession | null {
  try {
    const raw = localStorage.getItem(OFFLINE_SESSION_KEY);
    return raw ? (JSON.parse(raw) as StoredOfflineSession) : null;
  } catch {
    return null;
  }
}

export function canUseOfflineLogin(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle);
}

/** Remember this login so it also works without internet next time. */
export async function rememberOfflineLogin(
  username: string,
  password: string,
  user: AuthUser,
  token: string
): Promise<void> {
  if (!canUseOfflineLogin()) return;
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const session: StoredOfflineSession = {
      username: normalizeUsername(username),
      user,
      token,
      salt: toHex(salt),
      hash: await hashPassword(password, salt),
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // storage full or crypto unavailable: offline login just won't be offered
  }
}

/** Keep the saved user/token fresh (e.g. after an automatic re-login). */
export function updateOfflineSessionToken(token: string, user?: AuthUser): void {
  const s = readSession();
  if (!s) return;
  s.token = token;
  if (user) s.user = user;
  try {
    localStorage.setItem(OFFLINE_SESSION_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

/** Check username + password against the saved offline copy. */
export async function tryOfflineLogin(
  username: string,
  password: string
): Promise<{ user: AuthUser; token: string } | null> {
  const s = readSession();
  if (!s || !canUseOfflineLogin()) return null;
  if (s.username !== normalizeUsername(username)) return null;
  try {
    const hash = await hashPassword(password, fromHex(s.salt));
    if (hash !== s.hash) return null;
    return { user: s.user, token: s.token };
  } catch {
    return null;
  }
}

export function hasOfflineLoginFor(username: string): boolean {
  const s = readSession();
  return Boolean(s && s.username === normalizeUsername(username));
}

export function clearOfflineLogin(): void {
  try {
    localStorage.removeItem(OFFLINE_SESSION_KEY);
  } catch {
    // ignore
  }
}
