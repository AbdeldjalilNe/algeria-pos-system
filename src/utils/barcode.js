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

