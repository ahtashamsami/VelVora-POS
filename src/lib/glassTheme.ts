// "Glass view": an optional see-through (frosted glass) look for the POS.
// Saved per device. Default is the normal look.
const KEY = 'velvora.glassView';
const CLASS = 'theme-glass';
const listeners = new Set<(on: boolean) => void>();

export function isGlassView(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function applyGlassView(on: boolean = isGlassView()): void {
  document.documentElement.classList.toggle(CLASS, on);
}

export function setGlassView(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* storage blocked: still switch for this visit */
  }
  applyGlassView(on);
  listeners.forEach((fn) => fn(on));
}

export function subscribeGlassView(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
