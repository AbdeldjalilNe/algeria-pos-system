/**
 * Normalizes barcode input scanned from factory-default USB HID barcode scanners
 * on Algerian Windows PCs running French (AZERTY) or Arabic keyboard layouts.
 *
 * - Always converts Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII 0-9.
 * - Converts French/Belgian AZERTY unshifted number-row characters (&é"'(-è_çà§!)
 *   to ASCII 0-9 ONLY when the entire token consists solely of digits and those
 *   AZERTY symbols (so normal French/Arabic product names like "café" or
 *   "après-rasage" are NEVER altered).
 */
const AZERTY_DIGIT_MAP = {
  '&': '1',
  'é': '2',
  'É': '2',
  '"': '3',
  "'": '4',
  '(': '5',
  '-': '6',
  '§': '6',
  'è': '7',
  'È': '7',
  '_': '8',
  '!': '8',
  'ç': '9',
  'Ç': '9',
  'à': '0',
  'À': '0',
};

const PURE_AZERTY_BARCODE_RE = /^[0-9&éÉ"'(\-§èÈ_!çÇàÀ]+$/;
const HAS_AZERTY_SYMBOL_RE = /[&éÉ"'(\-§èÈ_!çÇàÀ]/;

export function normalizeScannedBarcode(raw, { minLengthForSearch = 1 } = {}) {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).replace(/[\r\n]+/g, '').trim();
  if (!str) return '';

  // 1. Convert Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits to ASCII 0-9
  str = str
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0));

  // 2. Convert French/Belgian AZERTY unshifted top-row symbols ONLY if the whole string is barcode-like
  if (
    str.length >= minLengthForSearch &&
    PURE_AZERTY_BARCODE_RE.test(str) &&
    HAS_AZERTY_SYMBOL_RE.test(str)
  ) {
    let mapped = '';
    for (const ch of str) {
      mapped += AZERTY_DIGIT_MAP[ch] ?? ch;
    }
    return mapped;
  }

  return str;
}

/**
 * Live input sanitizer for POS / Inventory / Barcodes / Suppliers scan fields.
 * Converts Arabic-Indic digits immediately and converts French AZERTY top-row barcode
 * bursts (e.g. `&é""'(-è_çà`) to ASCII digits in real time once >= 4 barcode chars are present,
 * including optional `N*` multiplier prefix (e.g. `6*&é"'(-`).
 * Normal French/Arabic search words (e.g. `café`, `après-rasage`) are left completely untouched.
 */
export function normalizeLiveBarcodeInput(raw) {
  if (raw === null || raw === undefined) return '';
  const str = String(raw);
  if (!str) return '';

  // Support optional pre-scan multiplier prefix like `6*&é"'(-`
  const multMatch = /^(\s*[1-9][0-9]{0,3}\*)(.*)$/.exec(str);
  if (multMatch) {
    const prefix = multMatch[1];
    const rest = multMatch[2];
    const cleanRest = normalizeScannedBarcode(rest, { minLengthForSearch: 3 });
    return prefix + cleanRest;
  }

  // Always normalize Arabic-Indic digits immediately
  const arabicFixed = str
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0));

  const trimmed = arabicFixed.trim();
  if (
    trimmed.length >= 3 &&
    PURE_AZERTY_BARCODE_RE.test(trimmed) &&
    HAS_AZERTY_SYMBOL_RE.test(trimmed)
  ) {
    return normalizeScannedBarcode(trimmed, { minLengthForSearch: 3 });
  }

  return arabicFixed;
}

