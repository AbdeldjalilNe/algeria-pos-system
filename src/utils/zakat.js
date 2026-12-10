/**
 * Official Algeria MARW (Ministère des Affaires Religieuses et des Wakfs — marw.gov.dz)
 * Business Zakat Calculation Engine (زكاة عروض التجارة / Zakat al-Mal)
 *
 * CRITICAL CONSTANT GUARDRAIL:
 * Algeria's official Nisab standard is strictly 85 grams of gold (20 gold dinars × 4.25g).
 * NEVER use South Asian tola weights (87.48g gold / 612.36g silver).
 */

export const NISAB_GOLD_GRAMS = 85;
export const DEFAULT_GOLD_PRICE_PER_GRAM_DA = 27000; // Official MARW 1447 H / June 18, 2026 AGENOR 18k rate
export const DEFAULT_NISAB_DA = NISAB_GOLD_GRAMS * DEFAULT_GOLD_PRICE_PER_GRAM_DA; // 2,295,000 DA
export const ZAKAT_RATE = 0.025; // 2.5% (ربع العشر = 1 / 40)

const ARABIC_OR_PERSIAN_DIGIT_RE = /[\u0660-\u0669\u06F0-\u06F9]/;
const VALID_ASCII_DECIMAL_RE = /^\d+(?:\.\d{0,2})?$/;

export function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Formats DZD values using Western ASCII digits and plain ASCII spaces
 * (safe for both UI rendering and 80mm/58mm thermal receipt printers).
 */
export function formatDzd(val) {
  const n = roundMoney(val);
  return n
    .toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    .replace(/[\u00a0\u202f]/g, ' ');
}

/**
 * Strict Western ASCII numeric validator for Zakat inputs:
 * - Rejects Arabic-Indic (٠-٩) and Persian (۰-۹) numerals
 * - Rejects negative numbers
 * - Rejects non-numeric characters
 */
export function validateAsciiNonNegativeAmount(raw, { required = false } = {}) {
  const str = String(raw ?? '').trim();
  if (str === '') {
    if (required) {
      return { valid: false, value: 0, errorCode: 'REQUIRED' };
    }
    return { valid: true, value: 0, errorCode: null };
  }
  if (ARABIC_OR_PERSIAN_DIGIT_RE.test(str)) {
    return { valid: false, value: 0, errorCode: 'ARABIC_NUMERALS' };
  }
  if (str.startsWith('-')) {
    return { valid: false, value: 0, errorCode: 'NEGATIVE' };
  }
  if (!VALID_ASCII_DECIMAL_RE.test(str)) {
    return { valid: false, value: 0, errorCode: 'INVALID_NUMBER' };
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, value: 0, errorCode: 'INVALID_NUMBER' };
  }
  return { valid: true, value: roundMoney(num), errorCode: null };
}

/**
 * Official MARW Business Zakat Formula:
 * (StockValue + CashAndBank + max(0, TotalCustomerCredits - DoubtfulCredits)
 *   - (DeductDebts ? UnpaidSupplierDebts + OtherDueBills : 0)) × 2.5%
 */
export function calculateBusinessZakat({
  goldPricePerGram = DEFAULT_GOLD_PRICE_PER_GRAM_DA,
  useCustomNisab = false,
  customNisabDa = DEFAULT_NISAB_DA,
  valuationMode = 'selling', // 'selling' (MARW default) | 'buying'
  stockSellingValue = 0,
  stockBuyingValue = 0,
  cashAndBank = 0,
  totalCustomerCredits = 0,
  doubtfulCredits = 0,
  unpaidSupplierDebts = 0,
  otherDueBills = 0,
  deductDebtsEnabled = true,
} = {}) {
  const safeGoldRate = Math.max(0, roundMoney(goldPricePerGram));
  const computedNisab = roundMoney(NISAB_GOLD_GRAMS * safeGoldRate);
  const nisabThreshold =
    useCustomNisab && Number(customNisabDa) > 0 ? roundMoney(customNisabDa) : computedNisab;

  const mode = valuationMode === 'buying' ? 'buying' : 'selling';
  const stockValue = Math.max(0, roundMoney(mode === 'buying' ? stockBuyingValue : stockSellingValue));
  const safeCash = Math.max(0, roundMoney(cashAndBank));
  const safeCredits = Math.max(0, roundMoney(totalCustomerCredits));
  const safeDoubtful = Math.max(0, roundMoney(doubtfulCredits));
  const collectableCredits = roundMoney(Math.max(0, safeCredits - safeDoubtful));

  const grossBusinessAssets = roundMoney(stockValue + safeCash + collectableCredits);

  const safeSupplierDebts = Math.max(0, roundMoney(unpaidSupplierDebts));
  const safeOtherBills = Math.max(0, roundMoney(otherDueBills));
  const totalDeductions = deductDebtsEnabled ? roundMoney(safeSupplierDebts + safeOtherBills) : 0;

  const netZakatableWealth = roundMoney(Math.max(0, grossBusinessAssets - totalDeductions));
  const isAboveNisab = nisabThreshold > 0 && netZakatableWealth >= nisabThreshold;
  const remainingToNisab = isAboveNisab ? 0 : roundMoney(Math.max(0, nisabThreshold - netZakatableWealth));
  const progressPercent =
    nisabThreshold > 0 ? Math.min(100, Math.round((netZakatableWealth / nisabThreshold) * 100)) : 0;
  const zakatDue = isAboveNisab ? roundMoney(netZakatableWealth * ZAKAT_RATE) : 0;

  return {
    nisabGoldGrams: NISAB_GOLD_GRAMS,
    goldPricePerGram: safeGoldRate,
    nisabThreshold,
    useCustomNisab: Boolean(useCustomNisab),
    valuationMode: mode,
    stockValue,
    cashAndBank: safeCash,
    totalCustomerCredits: safeCredits,
    doubtfulCredits: safeDoubtful,
    collectableCredits,
    grossBusinessAssets,
    unpaidSupplierDebts: safeSupplierDebts,
    otherDueBills: safeOtherBills,
    deductDebtsEnabled: Boolean(deductDebtsEnabled),
    totalDeductions,
    netZakatableWealth,
    isAboveNisab,
    remainingToNisab,
    progressPercent,
    zakatRate: ZAKAT_RATE,
    zakatDue,
  };
}
