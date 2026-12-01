// "My fit": size finder, saved only in this browser.

export interface FitProfile {
  braSize?: string; // e.g. "34C"
  briefSize?: string; // e.g. "M"
}

const FIT_KEY = 'velvora-shop-fit-v1';

export function loadFit(): FitProfile {
  try {
    const raw = JSON.parse(localStorage.getItem(FIT_KEY) || '{}') as FitProfile;
    return {
      braSize: typeof raw.braSize === 'string' ? raw.braSize : undefined,
      briefSize: typeof raw.briefSize === 'string' ? raw.briefSize : undefined,
    };
  } catch {
    return {};
  }
}

export function saveFit(fit: FitProfile): void {
  localStorage.setItem(FIT_KEY, JSON.stringify(fit));
}

const CUPS = ['A', 'B', 'C', 'D', 'DD', 'DDD', 'G', 'H'];

/**
 * Bra size from two measurements in inches.
 * Band: underbust rounded to the nearest whole inch, odd numbers go up to the next even size.
 * Cup: each inch of difference between bust and band is one cup (1 = A, 2 = B, ...).
 */
export function braSizeFrom(underbustIn: number, bustIn: number): string | null {
  if (!(underbustIn >= 24 && underbustIn <= 54) || !(bustIn > underbustIn && bustIn <= 66)) return null;
  let band = Math.round(underbustIn);
  if (band % 2 === 1) band += 1;
  const diff = Math.round(bustIn - band);
  const cup = CUPS[Math.min(CUPS.length - 1, Math.max(0, diff - 1))];
  return `${band}${cup}`;
}

/** Brief size from hip measurement in inches. */
export function briefSizeFrom(hipIn: number): string | null {
  if (!(hipIn >= 28 && hipIn <= 60)) return null;
  if (hipIn <= 35) return 'S';
  if (hipIn <= 38) return 'M';
  if (hipIn <= 41) return 'L';
  if (hipIn <= 44) return 'XL';
  return 'XXL';
}

export function normalizeSize(size: string): string {
  return size.replace(/\s+/g, '').toUpperCase();
}

const BRA_SIZE_RE = /^\d{2}[A-Z]{1,3}$/;
const LETTER_SIZE_RE = /^(XS|S|M|L|XL|XXL|XXXL|2XL|3XL)$/;

/** The size from the customer's fit that matches this product's size, if any. */
export function isMySize(size: string, fit: FitProfile): boolean {
  const s = normalizeSize(size);
  if (BRA_SIZE_RE.test(s)) return !!fit.braSize && s === normalizeSize(fit.braSize);
  if (LETTER_SIZE_RE.test(s)) {
    const mine = fit.briefSize ? normalizeSize(fit.briefSize) : '';
    return !!mine && (s === mine || (s === '2XL' && mine === 'XXL') || (s === 'XXL' && mine === '2XL'));
  }
  return false;
}

export function fitSummary(fit: FitProfile): string | null {
  const parts = [
    fit.braSize ?? null,
    fit.briefSize ? `${fit.briefSize} brief` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}
