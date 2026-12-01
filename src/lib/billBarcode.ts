// Bill barcode (Code 128). The barcode holds the bill number's digits, e.g.
// VLV-261201-001 -> 261201001. Scanning it on the Returns screen fetches the
// whole bill (items, date and time, salesperson) from the POS.

// Code 128 bar/space widths for values 0..106 (106 = stop, 13 modules)
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const STOP = 106;

/** Digits stored in the barcode for a bill number, or null when the bill has no barcode. */
export function billBarcodeValue(billNumber: string): string | null {
  // Only real POS bills (VLV-YYMMDD-NNN). Offline bills get a new number when they sync.
  if (!/^VLV-\d{6}-\d{3,}$/i.test(billNumber.trim())) return null;
  return billNumber.replace(/\D/g, '');
}

/** True when a scanned/typed value looks like a bill barcode (digits only). */
export function looksLikeBillBarcode(value: string): boolean {
  // YYMMDD + 3-4 digit counter (product codes like EAN-13 are longer)
  const v = value.trim();
  if (!/^\d{9,10}$/.test(v)) return false;
  const month = Number(v.slice(2, 4));
  const day = Number(v.slice(4, 6));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/** Turns a scanned bill barcode back into a bill number: 261201001 -> VLV-261201-001. */
export function billNumberFromBarcode(value: string): string | null {
  const v = value.trim();
  if (!looksLikeBillBarcode(v)) return null;
  return `VLV-${v.slice(0, 6)}-${v.slice(6)}`;
}

/** Code 128 for a digits-only value: module widths alternating bar, space, bar... */
export function code128Modules(digits: string): number[] {
  if (!/^\d+$/.test(digits)) throw new Error('Barcode value must be digits.');
  const values: number[] = [];
  let rest = digits;
  if (rest.length % 2 === 1) {
    // Odd length: first digit in set B, then the remaining pairs in set C
    values.push(START_B, rest.charCodeAt(0) - 32, CODE_C);
    rest = rest.slice(1);
  } else {
    values.push(START_C);
  }
  for (let i = 0; i < rest.length; i += 2) values.push(Number(rest.slice(i, i + 2)));
  let sum = values[0];
  for (let i = 1; i < values.length; i++) sum += values[i] * i;
  values.push(sum % 103, STOP);
  return values.flatMap((v) => PATTERNS[v].split('').map(Number));
}

/** Total width of the barcode in modules (without quiet zones). */
export function code128Width(digits: string): number {
  return code128Modules(digits).reduce((a, b) => a + b, 0);
}
