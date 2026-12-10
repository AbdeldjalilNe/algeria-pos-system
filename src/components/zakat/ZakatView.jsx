import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Scale,
  RefreshCw,
  Printer,
  Save,
  CheckCircle2,
  AlertCircle,
  Info,
  Trash2,
  Calendar,
  Coins,
  Package,
  Users,
  Truck,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';
import {
  NISAB_GOLD_GRAMS,
  DEFAULT_GOLD_PRICE_PER_GRAM_DA,
  DEFAULT_NISAB_DA,
  formatDzd,
  validateAsciiNonNegativeAmount,
  calculateBusinessZakat,
} from '../../utils/zakat';

function getCurrentHijriYearLabel() {
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic', { year: 'numeric' });
    const digits = fmt.format(new Date()).replace(/[^\d]/g, '');
    if (digits && digits.length >= 4) return `${digits} H`;
  } catch {
    // Fallback offline if ICU Islamic calendar is unavailable
  }
  return '1447 H';
}

export default function ZakatView() {
  const { tr, currency, user, locale } = useAppContext();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [toast, setToast] = useState(null);

  // Persisted MARW settings state (raw strings for strict Western ASCII validation)
  const [goldPriceInput, setGoldPriceInput] = useState(String(DEFAULT_GOLD_PRICE_PER_GRAM_DA));
  const [useCustomNisab, setUseCustomNisab] = useState(false);
  const [customNisabInput, setCustomNisabInput] = useState(String(DEFAULT_NISAB_DA));
  const [valuationMode, setValuationMode] = useState('selling'); // 'selling' (MARW default) | 'buying'
  const [deductDebts, setDeductDebts] = useState(true);
  const [hawlDate, setHawlDate] = useState('');

  // Live SQLite snapshot of business assets & debts
  const [liveAssets, setLiveAssets] = useState({
    activeQty: 0,
    activeBuying: 0,
    activeSelling: 0,
    activeItemCount: 0,
    queuedQty: 0,
    queuedBuying: 0,
    queuedSelling: 0,
    queuedBatchCount: 0,
    totalQty: 0,
    totalBuying: 0,
    totalSelling: 0,
    customerCredits: 0,
    customerDebtorsCount: 0,
    supplierDebts: 0,
    supplierCreditorsCount: 0,
  });

  // Manual annual inputs (Western ASCII numeric strings, default '0')
  const [cashAndBankInput, setCashAndBankInput] = useState('0');
  const [doubtfulCreditsInput, setDoubtfulCreditsInput] = useState('0');
  const [otherDueBillsInput, setOtherDueBillsInput] = useState('0');

  // Snapshot save metadata
  const [hijriYearInput, setHijriYearInput] = useState(() => getCurrentHijriYearLabel());
  const [snapshotNote, setSnapshotNote] = useState('');
  const [snapshots, setSnapshots] = useState([]);
  const [deleteConfirm, setDeleteConfirm] = useState({ isOpen: false, snapshotId: null });

  const showToast = useCallback((type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast((cur) => (cur?.message === message ? null : cur)), 3200);
  }, []);

  const loadZakatData = useCallback(async ({ silent = false } = {}) => {
    if (!window.electronAPI?.getZakatData) {
      setLoading(false);
      return;
    }
    if (!silent) setRefreshing(true);
    try {
      const res = await window.electronAPI.getZakatData();
      if (res?.settings) {
        setGoldPriceInput(String(res.settings.goldPricePerGram ?? DEFAULT_GOLD_PRICE_PER_GRAM_DA));
        setUseCustomNisab(Boolean(res.settings.useCustomNisab));
        setCustomNisabInput(String(res.settings.nisabDa ?? DEFAULT_NISAB_DA));
        setValuationMode(res.settings.valuationMode === 'buying' ? 'buying' : 'selling');
        setDeductDebts(res.settings.deductDebts !== false);
        setHawlDate(res.settings.hawlDate || '');
      }
      if (res?.liveAssets) setLiveAssets(res.liveAssets);
      if (Array.isArray(res?.snapshots)) setSnapshots(res.snapshots);
    } catch (err) {
      console.error('Failed to load Zakat data:', err);
      showToast('error', err.message || tr('فشل تحميل بيانات الزكاة', 'Échec du chargement des données Zakat', 'Failed to load Zakat data'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast, tr]);

  useEffect(() => {
    loadZakatData({ silent: true });
  }, [loadZakatData]);

  // Strict Western ASCII numeric validation across all editable amount inputs
  const validations = useMemo(() => ({
    goldPrice: validateAsciiNonNegativeAmount(goldPriceInput, { required: true }),
    customNisab: useCustomNisab
      ? validateAsciiNonNegativeAmount(customNisabInput, { required: true })
      : { valid: true, value: DEFAULT_NISAB_DA, errorCode: null },
    cashAndBank: validateAsciiNonNegativeAmount(cashAndBankInput),
    doubtfulCredits: validateAsciiNonNegativeAmount(doubtfulCreditsInput),
    otherDueBills: validateAsciiNonNegativeAmount(otherDueBillsInput),
  }), [goldPriceInput, useCustomNisab, customNisabInput, cashAndBankInput, doubtfulCreditsInput, otherDueBillsInput]);

  const hasValidationError =
    !validations.goldPrice.valid ||
    validations.goldPrice.value <= 0 ||
    (useCustomNisab && (!validations.customNisab.valid || validations.customNisab.value <= 0)) ||
    !validations.cashAndBank.valid ||
    !validations.doubtfulCredits.valid ||
    !validations.otherDueBills.valid;

  const getValidationMessage = (res, mustBePositive = false) => {
    if (!res.valid) {
      if (res.errorCode === 'ARABIC_NUMERALS') {
        return tr(
          'يرجى كتابة الأرقام الغربية فقط (0-9) وعدم استخدام الأرقام العربية ٠-٩',
          'Utilisez uniquement les chiffres occidentaux (0-9), pas ٠-٩',
          'Use Western ASCII digits (0-9) only — Arabic-Indic numerals are not allowed'
        );
      }
      if (res.errorCode === 'NEGATIVE') {
        return tr('القيم السالبة غير مسموح بها', 'Les valeurs négatives sont interdites', 'Negative values are not allowed');
      }
      if (res.errorCode === 'REQUIRED') {
        return tr('هذا الحقل مطلوب', 'Ce champ est requis', 'This field is required');
      }
      return tr('يرجى إدخال رقم صحيح (0-9 فقط)', 'Veuillez saisir un nombre valide (0-9 uniquement)', 'Enter a valid number (0-9 only)');
    }
    if (mustBePositive && res.value <= 0) {
      return tr('يجب أن تكون القيمة أكبر من 0', 'La valeur doit être supérieure à 0', 'Value must be greater than 0');
    }
    return '';
  };

  // Live MARW calculation
  const result = useMemo(
    () =>
      calculateBusinessZakat({
        goldPricePerGram: validations.goldPrice.valid ? validations.goldPrice.value : DEFAULT_GOLD_PRICE_PER_GRAM_DA,
        useCustomNisab,
        customNisabDa: validations.customNisab.valid ? validations.customNisab.value : DEFAULT_NISAB_DA,
        valuationMode,
        stockSellingValue: liveAssets.totalSelling,
        stockBuyingValue: liveAssets.totalBuying,
        cashAndBank: validations.cashAndBank.valid ? validations.cashAndBank.value : 0,
        totalCustomerCredits: liveAssets.customerCredits,
        doubtfulCredits: validations.doubtfulCredits.valid ? validations.doubtfulCredits.value : 0,
        unpaidSupplierDebts: liveAssets.supplierDebts,
        otherDueBills: validations.otherDueBills.valid ? validations.otherDueBills.value : 0,
        deductDebtsEnabled: deductDebts,
      }),
    [validations, useCustomNisab, valuationMode, liveAssets, deductDebts]
  );

  const handleSaveSettings = async () => {
    if (hasValidationError || !window.electronAPI?.saveZakatSettings) return;
    setSavingSettings(true);
    try {
      const saved = await window.electronAPI.saveZakatSettings({
        goldPricePerGram: validations.goldPrice.value,
        useCustomNisab,
        nisabDa: useCustomNisab ? validations.customNisab.value : NISAB_GOLD_GRAMS * validations.goldPrice.value,
        valuationMode,
        deductDebts,
        hawlDate: hawlDate.trim() || null,
      });
      if (saved) {
        setGoldPriceInput(String(saved.goldPricePerGram));
        setCustomNisabInput(String(saved.nisabDa));
      }
      showToast(
        'success',
        tr(
          'تم حفظ إعدادات النصاب والزكاة بنجاح ✓',
          'Paramètres du Nisab et de la Zakat enregistrés ✓',
          'Nisab & Zakat settings saved ✓'
        )
      );
    } catch (err) {
      showToast('error', err.message || tr('فشل الحفظ', 'Échec de l’enregistrement', 'Save failed'));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleResetDefaultMarw = () => {
    setGoldPriceInput(String(DEFAULT_GOLD_PRICE_PER_GRAM_DA));
    setUseCustomNisab(false);
    setCustomNisabInput(String(DEFAULT_NISAB_DA));
    setValuationMode('selling');
    setDeductDebts(true);
  };

  const handleSaveSnapshot = async () => {
    if (hasValidationError || !window.electronAPI?.saveZakatSnapshot) return;
    setSavingSnapshot(true);
    try {
      const created = await window.electronAPI.saveZakatSnapshot({
        hijriYear: hijriYearInput.trim() || getCurrentHijriYearLabel(),
        gregorianYear: new Date().getFullYear(),
        goldPricePerGram: result.goldPricePerGram,
        useCustomNisab,
        nisabDa: result.nisabThreshold,
        valuationMode: result.valuationMode,
        stockSellingValue: liveAssets.totalSelling,
        stockBuyingValue: liveAssets.totalBuying,
        cashAndBank: result.cashAndBank,
        customerCredits: liveAssets.customerCredits,
        doubtfulCredits: result.doubtfulCredits,
        supplierDebts: liveAssets.supplierDebts,
        otherDueBills: result.otherDueBills,
        deductDebts: result.deductDebtsEnabled,
        note: snapshotNote.trim() || null,
        userId: user?.id || null,
      });
      if (created) {
        setSnapshots((prev) => [created, ...prev]);
        setSnapshotNote('');
        showToast(
          'success',
          tr(
            'تم حفظ الحول/السجل السنوي للزكاة بنجاح ✓',
            'Bilan annuel de Zakat enregistré dans l’historique ✓',
            'Annual Zakat snapshot saved ✓'
          )
        );
      }
    } catch (err) {
      showToast('error', err.message || tr('فشل حفظ السجل', 'Échec de l’enregistrement du bilan', 'Failed to save snapshot'));
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleToggleSnapshotPaid = async (snap) => {
    if (!window.electronAPI?.toggleZakatSnapshotPaid) return;
    try {
      const updated = await window.electronAPI.toggleZakatSnapshotPaid({
        id: snap.id,
        isPaid: !snap.isPaid,
        userId: user?.id || null,
      });
      if (updated) {
        setSnapshots((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      }
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleDeleteSnapshot = async () => {
    if (!deleteConfirm.snapshotId || !window.electronAPI?.deleteZakatSnapshot) return;
    try {
      await window.electronAPI.deleteZakatSnapshot({
        id: deleteConfirm.snapshotId,
        userId: user?.id || null,
      });
      setSnapshots((prev) => prev.filter((s) => s.id !== deleteConfirm.snapshotId));
      setDeleteConfirm({ isOpen: false, snapshotId: null });
      showToast('success', tr('تم حذف السجل ✓', 'Bilan supprimé ✓', 'Snapshot deleted ✓'));
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handlePrintSlip = (snapshotOverride = null) => {
    const payload = snapshotOverride
      ? {
          id: `ZKT-${snapshotOverride.id}`,
          createdAt: snapshotOverride.snapshotDate || snapshotOverride.createdAt || new Date(),
          zakatSummary: {
            hijriYear: snapshotOverride.hijriYear,
            gregorianYear: snapshotOverride.gregorianYear,
            goldPricePerGram: snapshotOverride.goldPricePerGram,
            nisabThreshold: snapshotOverride.nisabDa,
            useCustomNisab: Math.abs(snapshotOverride.nisabDa - NISAB_GOLD_GRAMS * snapshotOverride.goldPricePerGram) > 1,
            valuationMode: snapshotOverride.valuationMode,
            stockValue: snapshotOverride.stockValue,
            cashAndBank: snapshotOverride.cashAndBank,
            collectableCredits: snapshotOverride.collectableCredits,
            doubtfulCredits: snapshotOverride.doubtfulCredits,
            deductDebtsEnabled: snapshotOverride.deductDebts,
            totalDeductions: snapshotOverride.totalDeductions,
            netZakatableWealth: snapshotOverride.netWealth,
            isAboveNisab: snapshotOverride.isAboveNisab,
            zakatDue: snapshotOverride.zakatDue,
          },
        }
      : {
          id: `ZKT-${new Date().getFullYear()}`,
          createdAt: new Date(),
          zakatSummary: {
            hijriYear: hijriYearInput.trim() || getCurrentHijriYearLabel(),
            gregorianYear: new Date().getFullYear(),
            goldPricePerGram: result.goldPricePerGram,
            nisabThreshold: result.nisabThreshold,
            useCustomNisab: result.useCustomNisab,
            valuationMode: result.valuationMode,
            stockValue: result.stockValue,
            cashAndBank: result.cashAndBank,
            collectableCredits: result.collectableCredits,
            doubtfulCredits: result.doubtfulCredits,
            deductDebtsEnabled: result.deductDebtsEnabled,
            totalDeductions: result.totalDeductions,
            netZakatableWealth: result.netZakatableWealth,
            isAboveNisab: result.isAboveNisab,
            zakatDue: result.zakatDue,
          },
        };

    window.dispatchEvent(new CustomEvent('trigger-zakat-receipt', { detail: { data: payload } }));
  };

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-slate-400 font-bold">
        {tr('جاري تحميل حاسبة الزكاة...', 'Chargement du calculateur de Zakat...', 'Loading Zakat calculator...')}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col gap-5 overflow-y-auto custom-scrollbar pb-6">
      {toast && (
        <div
          className={`fixed bottom-5 end-5 z-50 px-4 py-3 rounded-2xl shadow-2xl border text-xs font-bold flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-500'
              : 'bg-emerald-600 text-white border-emerald-500'
          }`}
        >
          {toast.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Scale className="w-7 h-7 text-amber-500" />
              {tr('حاسبة زكاة عروض التجارة (زكاة المال)', 'Calculateur de Zakat (Commerce)', 'Business Zakat Calculator')}
            </h1>
            <span className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-xs font-black flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              MARW Algérie • {NISAB_GOLD_GRAMS}g Or • 2.5%
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
            {tr(
              'حساب سنوي مستقل (حول كامل — 354 يوماً) انطلاقاً من المخزون والديون الحالية دون أي تأثير على مبيعات الكاشير.',
              'Calcul annuel autonome (Hawl — 354 jours) depuis le stock, crédits clients et dettes fournisseurs, sans modifier la caisse POS.',
              'Standalone annual calculation (1 lunar year / 354 days) from live inventory, kridi, and supplier debts — zero impact on POS checkout.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadZakatData()}
            className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-brand-500 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            {tr('تحديث من القاعدة', 'Actualiser BDD', 'Refresh DB')}
          </button>

          <button
            type="button"
            disabled={hasValidationError}
            onClick={() => handlePrintSlip(null)}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm"
          >
            <Printer className="w-4 h-4" />
            {tr('طباعة تذكرة 80mm', 'Imprimer ticket 80mm', 'Print 80mm Slip')}
          </button>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Nisab Settings + Live Assets + Deductions */}
        <div className="xl:col-span-7 space-y-5">
          {/* Card 1: Official MARW Nisab & Gold Rate */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Coins className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-black text-slate-800 dark:text-white text-sm">
                    {tr('مرجع النصاب الرسمي (85 غرام ذهب)', 'Référence Officielle du Nisab (85g d’or)', 'Official Algeria Nisab Standard (85g Gold)')}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {tr(
                      'بلاغ وزارة الشؤون الدينية والأوقاف 1447 هـ / 2026: 27,000 دج/غ (عيار 18 — AGENOR) = 2,295,000 دج',
                      'Communiqué MARW 1447 H / 2026 : 27 000 DA/g (Or 18k AGENOR) × 85g = 2 295 000 DA',
                      'MARW 1447 H / 2026 Official Rate: 27,000 DA/g (18k AGENOR) × 85g = 2,295,000 DA'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleResetDefaultMarw}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-600 dark:text-slate-300 text-[11px] font-bold flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {tr('الافتراضي 2026', 'Défaut MARW 2026', 'MARW 2026 Default')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  {tr('سعر غرام الذهب عيار 18 (دج / غ)', 'Prix du gramme d’or 18k (DA/g)', '18k Gold Rate (DA / g)')}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={goldPriceInput}
                  onChange={(e) => setGoldPriceInput(e.target.value)}
                  className={`w-full bg-slate-50 dark:bg-slate-900 border rounded-xl px-3.5 py-2.5 font-mono font-bold text-sm outline-none transition-all ${
                    getValidationMessage(validations.goldPrice, true)
                      ? 'border-red-500 focus:ring-2 focus:ring-red-500/20'
                      : 'border-slate-200 dark:border-slate-700 focus:border-amber-500'
                  }`}
                />
                {getValidationMessage(validations.goldPrice, true) ? (
                  <p className="text-[11px] text-red-500 font-bold mt-1">{getValidationMessage(validations.goldPrice, true)}</p>
                ) : (
                  <p className="text-[11px] text-slate-400 mt-1 font-mono">
                    {NISAB_GOLD_GRAMS}g × {formatDzd(validations.goldPrice.value)} ={' '}
                    <strong className="text-amber-600 dark:text-amber-400">
                      {formatDzd(NISAB_GOLD_GRAMS * validations.goldPrice.value)} {currency}
                    </strong>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5 flex items-center justify-between">
                  <span>{tr('تاريخ الحول السنوي (اختياري)', 'Date anniversaire du Hawl (optionnel)', 'Annual Hawl Reminder (Optional)')}</span>
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                </label>
                <input
                  type="text"
                  value={hawlDate}
                  onChange={(e) => setHawlDate(e.target.value)}
                  placeholder={tr('مثال: 1 محرم 1448 أو 2026-06-18', 'Ex. : 1er Muharram / 2026-06-18', 'e.g. 1 Muharram / 2026-06-18')}
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/60">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useCustomNisab}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setUseCustomNisab(next);
                      if (next && (!customNisabInput || Number(customNisabInput) <= 0)) {
                        setCustomNisabInput(String(NISAB_GOLD_GRAMS * (validations.goldPrice.value || DEFAULT_GOLD_PRICE_PER_GRAM_DA)));
                      }
                    }}
                    className="w-4 h-4 rounded accent-amber-500"
                  />
                  {tr('إدخال مبلغ النصاب مباشرة (تجاوز يدوي)', 'Saisir le seuil du Nisab manuellement', 'Direct Nisab override')}
                </label>

                {useCustomNisab && (
                  <div className="flex flex-col">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={customNisabInput}
                      onChange={(e) => setCustomNisabInput(e.target.value)}
                      className={`w-44 bg-slate-50 dark:bg-slate-900 border rounded-xl px-3 py-1.5 font-mono font-bold text-sm outline-none ${
                        getValidationMessage(validations.customNisab, true)
                          ? 'border-red-500'
                          : 'border-amber-300 dark:border-amber-500/40 focus:border-amber-500'
                      }`}
                    />
                    {getValidationMessage(validations.customNisab, true) && (
                      <span className="text-[10px] text-red-500 font-bold mt-0.5">
                        {getValidationMessage(validations.customNisab, true)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={savingSettings || hasValidationError}
                onClick={handleSaveSettings}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-xs font-black flex items-center gap-1.5 transition-all shadow-sm"
              >
                <Save className="w-3.5 h-3.5" />
                {savingSettings
                  ? tr('جاري الحفظ...', 'Enregistrement...', 'Saving...')
                  : tr('حفظ الإعدادات', 'Sauvegarder paramètres', 'Save Settings')}
              </button>
            </div>
          </div>

          {/* Card 2: Zakatable Business Assets */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
            <h2 className="font-black text-slate-800 dark:text-white text-sm flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-500" />
              {tr('1. الأصول التجارية الخاضعة للزكاة', '1. Actifs Commerciaux Zakatables', '1. Zakatable Business Assets')}
            </h2>

            {/* Stock Valuation Block (Auto from SQLite) */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                    {tr('قيمة البضاعة في المخزون (تلقائي من القاعدة)', 'Valeur du Stock Marchandises (Auto BDD)', 'Merchandise Stock Value (Auto SQLite)')}
                  </span>
                  <p className="text-[11px] text-slate-400">
                    {tr(
                      `${formatDzd(liveAssets.totalQty)} وحدة (الكمية > 0 فقط${liveAssets.queuedQty > 0 ? ` — يشمل ${formatDzd(liveAssets.queuedQty)} في دفعات FIFO` : ''}) • يستثني الأصول الثابتة (الحاسوب، الرفوف، الثلاجات)`,
                      `${formatDzd(liveAssets.totalQty)} unités (Qté > 0 uniquement${liveAssets.queuedQty > 0 ? ` — inclut ${formatDzd(liveAssets.queuedQty)} en lots FIFO` : ''}) • Exclut les équipements (PC, rayons, frigos)`,
                      `${formatDzd(liveAssets.totalQty)} units (Qty > 0 only${liveAssets.queuedQty > 0 ? ` — includes ${formatDzd(liveAssets.queuedQty)} in FIFO batches` : ''}) • Excludes fixed assets (PC, shelves, fridges)`
                    )}
                  </p>
                </div>
                <span className="text-xl font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {formatDzd(result.stockValue)} <span className="text-xs">{currency}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setValuationMode('selling')}
                  className={`p-3 rounded-xl border text-start transition-all ${
                    valuationMode === 'selling'
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-400 dark:border-emerald-500/50 ring-2 ring-emerald-500/20'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-black text-slate-800 dark:text-white">
                      {tr('بسعر البيع / السوق (منهج الوزارة)', 'Prix Marché / Vente (Défaut MARW)', 'Market / Selling Price (MARW Default)')}
                    </span>
                    {valuationMode === 'selling' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </div>
                  <p className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                    {formatDzd(liveAssets.totalSelling)} {currency}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setValuationMode('buying')}
                  className={`p-3 rounded-xl border text-start transition-all ${
                    valuationMode === 'buying'
                      ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-400 dark:border-blue-500/50 ring-2 ring-blue-500/20'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-black text-slate-800 dark:text-white">
                      {tr('بسعر الشراء / الجملة (خيار بديل)', 'Prix d’Achat / Gros (Option)', 'Wholesale / Buying Price (Option)')}
                    </span>
                    {valuationMode === 'buying' && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                  </div>
                  <p className="text-xs font-mono font-bold text-blue-700 dark:text-blue-300 mt-1">
                    {formatDzd(liveAssets.totalBuying)} {currency}
                  </p>
                </button>
              </div>
            </div>

            {/* Cash & Bank (Manual Input) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  {tr('النقود المدخرة / الصندوق / CCP / البنك (دج)', 'Espèces en caisse / Épargne / CCP / Banque (DA)', 'Saved Cash / Drawer / CCP / Bank (DA)')}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={cashAndBankInput}
                  onChange={(e) => setCashAndBankInput(e.target.value)}
                  className={`w-full bg-slate-50 dark:bg-slate-900 border rounded-xl px-3.5 py-2.5 font-mono font-bold text-sm outline-none ${
                    getValidationMessage(validations.cashAndBank)
                      ? 'border-red-500'
                      : 'border-slate-200 dark:border-slate-700 focus:border-brand-500'
                  }`}
                />
                {getValidationMessage(validations.cashAndBank) && (
                  <p className="text-[11px] text-red-500 font-bold mt-1">{getValidationMessage(validations.cashAndBank)}</p>
                )}
              </div>

              {/* Live Customer Credits (Kridi) */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-brand-500" />
                    {tr('ديون الزبائن — الكريدي (تلقائي)', 'Crédits Clients — Kridi (Auto)', 'Customer Credits — Kridi (Auto)')}
                  </span>
                  <span className="text-[10px] font-mono">({liveAssets.customerDebtorsCount})</span>
                </div>
                <div className="text-lg font-black font-mono text-slate-800 dark:text-white mt-1">
                  {formatDzd(liveAssets.customerCredits)} <span className="text-xs font-normal text-slate-400">{currency}</span>
                </div>
              </div>
            </div>

            {/* Doubtful Credits + MARW Note */}
            <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-bold text-amber-900 dark:text-amber-300 mb-1.5">
                    {tr('الديون المشكوك في استرجاعها (تُطرح من الكريدي)', 'Créances douteuses / irrécouvrables (à soustraire)', 'Doubtful / Uncollectable Credits (subtracted)')}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={doubtfulCreditsInput}
                    onChange={(e) => setDoubtfulCreditsInput(e.target.value)}
                    className={`w-full bg-white dark:bg-slate-900 border rounded-xl px-3.5 py-2 font-mono font-bold text-sm outline-none ${
                      getValidationMessage(validations.doubtfulCredits)
                        ? 'border-red-500'
                        : 'border-amber-300 dark:border-amber-500/40 focus:border-amber-500'
                    }`}
                  />
                  {getValidationMessage(validations.doubtfulCredits) && (
                    <p className="text-[11px] text-red-500 font-bold mt-1">{getValidationMessage(validations.doubtfulCredits)}</p>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-amber-200/80 dark:border-amber-500/20 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    {tr('الديون المرجوة المحتسبة:', 'Créances recouvrables :', 'Collectable Credits:')}
                  </span>
                  <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                    {formatDzd(result.collectableCredits)} {currency}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-amber-900/80 dark:text-amber-200/90 flex items-start gap-1.5 leading-relaxed">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {tr(
                    'ملاحظة وزارة الشؤون الدينية: الديون المشكوك في استرجاعها تُستثنى سنوياً وتُزكّى مرة واحدة بنسبة 2.5% عند قبضها فقط.',
                    'Note MARW : Les créances douteuses sont exclues annuellement et zakatées une seule fois à 2,5 % uniquement lors de leur recouvrement.',
                    'MARW Note: Doubtful debts are excluded annually and zakated once at 2.5% only upon recovery.'
                  )}
                </span>
              </p>
            </div>
          </div>

          {/* Card 3: Deductible Debts */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-black text-slate-800 dark:text-white text-sm flex items-center gap-2">
                <Truck className="w-4 h-4 text-red-500" />
                {tr('2. ما على التاجر من ديون (الخصومات)', '2. Dettes Déductibles du Commerçant', '2. Deductible Business Debts')}
              </h2>
              <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={deductDebts}
                  onChange={(e) => setDeductDebts(e.target.checked)}
                  className="w-4 h-4 rounded accent-brand-500"
                />
                {tr('خصم الديون (منهج الوزارة — مفعّل افتراضياً)', 'Déduire les dettes (MARW — activé par défaut)', 'Deduct debts (MARW default ON)')}
              </label>
            </div>

            <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 transition-opacity ${deductDebts ? 'opacity-100' : 'opacity-45'}`}>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span>{tr('مستحقات الموردين غير المدفوعة (تلقائي)', 'Dettes Fournisseurs impayées (Auto)', 'Unpaid Supplier Debts (Auto)')}</span>
                  <span className="text-[10px] font-mono">({liveAssets.supplierCreditorsCount})</span>
                </div>
                <div className="text-lg font-black font-mono text-red-600 dark:text-red-400 mt-1">
                  {formatDzd(liveAssets.supplierDebts)} <span className="text-xs font-normal text-slate-400">{currency}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  {tr('ديون ومصاريف مستحقة حالياً (كراء، كهرباء، أجور)', 'Autres charges échues (loyer, factures, salaires)', 'Other Due Short-Term Bills (rent, utilities, wages)')}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!deductDebts}
                  value={otherDueBillsInput}
                  onChange={(e) => setOtherDueBillsInput(e.target.value)}
                  className={`w-full bg-slate-50 dark:bg-slate-900 border rounded-xl px-3.5 py-2.5 font-mono font-bold text-sm outline-none disabled:cursor-not-allowed ${
                    getValidationMessage(validations.otherDueBills)
                      ? 'border-red-500'
                      : 'border-slate-200 dark:border-slate-700 focus:border-red-500'
                  }`}
                />
                {getValidationMessage(validations.otherDueBills) && (
                  <p className="text-[11px] text-red-500 font-bold mt-1">{getValidationMessage(validations.otherDueBills)}</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Nisab Status Result + Save Snapshot + History */}
        <div className="xl:col-span-5 space-y-5">
          {/* Nisab Status & Final Zakat Card */}
          <div
            className={`rounded-2xl border-2 p-5 shadow-md space-y-4 ${
              result.isAboveNisab
                ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-400 dark:border-emerald-500/50'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {tr('نتيجة حساب الزكاة (ربع العشر — 2.5%)', 'Résultat Zakat (2,5% — 1/40e)', 'Zakat Calculation Result (2.5%)')}
              </span>
              <span
                className={`px-3 py-1 rounded-full text-xs font-black ${
                  result.isAboveNisab
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {result.isAboveNisab
                  ? tr('بلغ النصاب ✓', 'Nisab atteint ✓', 'Above Nisab ✓')
                  : tr('دون النصاب', 'Sous le Nisab', 'Below Nisab')}
              </span>
            </div>

            {result.isAboveNisab ? (
              <div className="p-4 rounded-2xl bg-emerald-600 text-white shadow-lg shadow-emerald-600/20">
                <p className="text-[11px] font-bold uppercase tracking-wider opacity-85">
                  {tr('مبلغ الزكاة الواجب إخراجه (2.5%)', 'ZAKAT DUE À VERSER (2,5%)', 'ZAKAT DUE (2.5%)')}
                </p>
                <p className="text-4xl font-black font-mono mt-1 leading-none">
                  {formatDzd(result.zakatDue)} <span className="text-base font-bold opacity-90">{currency}</span>
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-bold text-slate-500">
                    {tr('الزكاة الواجبة:', 'Zakat due :', 'Zakat Due:')}
                  </span>
                  <span className="text-3xl font-black font-mono text-slate-700 dark:text-slate-200">
                    0 <span className="text-sm">{currency}</span>
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all duration-300"
                    style={{ width: `${result.progressPercent}%` }}
                  />
                </div>
                <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                  {tr(
                    `يتبقى ${formatDzd(result.remainingToNisab)} ${currency} لبلوغ نصاب ${NISAB_GOLD_GRAMS}غ (${formatDzd(result.nisabThreshold)} ${currency}).`,
                    `Il manque ${formatDzd(result.remainingToNisab)} ${currency} pour atteindre le Nisab de ${NISAB_GOLD_GRAMS}g (${formatDzd(result.nisabThreshold)} ${currency}).`,
                    `${formatDzd(result.remainingToNisab)} ${currency} below the ${NISAB_GOLD_GRAMS}g Nisab threshold (${formatDzd(result.nisabThreshold)} ${currency}).`
                  )}
                </p>
              </div>
            )}

            {/* Itemized Waterfall Breakdown */}
            <div className="p-3.5 rounded-xl bg-white/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 space-y-2 text-xs">
              <div className="flex justify-between font-semibold text-slate-600 dark:text-slate-300">
                <span>
                  + {tr('قيمة البضاعة', 'Stock marchandises', 'Merchandise Stock')} (
                  {result.valuationMode === 'buying' ? tr('شراء', 'Achat', 'Buying') : tr('سوق/بيع', 'Marché', 'Market')})
                </span>
                <span className="font-mono font-bold">{formatDzd(result.stockValue)} {currency}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-600 dark:text-slate-300">
                <span>+ {tr('النقود / CCP / البنك', 'Cash / CCP / Banque', 'Cash / CCP / Bank')}</span>
                <span className="font-mono font-bold">{formatDzd(result.cashAndBank)} {currency}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-600 dark:text-slate-300">
                <span>+ {tr('الديون المرجوة (الكريدي الصافي)', 'Créances recouvrables', 'Collectable Credits')}</span>
                <span className="font-mono font-bold">{formatDzd(result.collectableCredits)} {currency}</span>
              </div>
              <div className="flex justify-between font-bold text-slate-800 dark:text-white pt-1.5 border-t border-dashed border-slate-200 dark:border-slate-700">
                <span>= {tr('إجمالي الأصول التجارية', 'Actifs bruts', 'Gross Business Assets')}</span>
                <span className="font-mono">{formatDzd(result.grossBusinessAssets)} {currency}</span>
              </div>
              <div className="flex justify-between font-semibold text-red-600 dark:text-red-400">
                <span>
                  − {tr('الديون المخصومة', 'Dettes déduites', 'Deducted Debts')}
                  {!result.deductDebtsEnabled && ` (${tr('معطّل', 'désactivé', 'off')})`}
                </span>
                <span className="font-mono font-bold">-{formatDzd(result.totalDeductions)} {currency}</span>
              </div>
              <div className="flex justify-between font-black text-sm text-slate-900 dark:text-white pt-2 border-t border-slate-300 dark:border-slate-600">
                <span>= {tr('الوعاء الزكوي الصافي', 'Assiette Nette Zakatable', 'Net Zakatable Wealth')}</span>
                <span className="font-mono">{formatDzd(result.netZakatableWealth)} {currency}</span>
              </div>
              <div className="flex justify-between text-[11px] font-bold text-amber-700 dark:text-amber-400">
                <span>{tr(`نصاب ${NISAB_GOLD_GRAMS}غ ذهب`, `Nisab (${NISAB_GOLD_GRAMS}g d'or)`, `Nisab (${NISAB_GOLD_GRAMS}g gold)`)}</span>
                <span className="font-mono">{formatDzd(result.nisabThreshold)} {currency}</span>
              </div>
            </div>

            {/* Save Annual Snapshot Form */}
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={hijriYearInput}
                  onChange={(e) => setHijriYearInput(e.target.value)}
                  placeholder="1447 H"
                  className="col-span-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-brand-500"
                />
                <input
                  type="text"
                  value={snapshotNote}
                  onChange={(e) => setSnapshotNote(e.target.value)}
                  placeholder={tr('ملاحظة اختيارية (مثلاً: حول رمضان)...', 'Note optionnelle (ex. Hawl Ramadan)...', 'Optional note...')}
                  className="col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs outline-none focus:border-brand-500"
                />
              </div>
              <button
                type="button"
                disabled={savingSnapshot || hasValidationError}
                onClick={handleSaveSnapshot}
                className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-40 text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm transition-all"
              >
                <Save className="w-4 h-4" />
                {savingSnapshot
                  ? tr('جاري الحفظ...', 'Enregistrement...', 'Saving...')
                  : tr('حفظ هذا البيلان في السجل السنوي', 'Enregistrer ce bilan annuel', 'Save Annual Zakat Snapshot')}
              </button>
            </div>
          </div>

          {/* Saved Annual Snapshots History */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-slate-800 dark:text-white text-sm">
                {tr('سجل الزكاة السنوي المحفوظ', 'Historique des bilans Zakat', 'Saved Annual Snapshots')}
              </h3>
              <span className="text-[11px] font-mono font-bold text-slate-400">{snapshots.length}</span>
            </div>

            {snapshots.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                {tr(
                  'لا توجد سجلات محفوظة بعد. احفظ حساب كل سنة هنا لمتابعة إخراج الزكاة.',
                  'Aucun bilan enregistré. Sauvegardez chaque calcul annuel ici pour garder un suivi.',
                  'No snapshots saved yet. Save each annual calculation here for your records.'
                )}
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto custom-scrollbar pe-1">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-xs text-slate-800 dark:text-white">
                            {snap.hijriYear || snap.gregorianYear}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {new Date(snap.snapshotDate || snap.createdAt).toLocaleDateString(locale)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            {snap.valuationMode === 'buying' ? tr('شراء', 'Achat', 'Buying') : tr('سوق', 'Marché', 'Market')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                          {tr('الوعاء:', 'Net :', 'Net:')} {formatDzd(snap.netWealth)} {currency} • Nisab: {formatDzd(snap.nisabDa)}
                        </p>
                        {snap.note && <p className="text-[11px] text-slate-400 italic mt-0.5">{snap.note}</p>}
                      </div>

                      <div className="text-end shrink-0">
                        <p className={`font-mono font-black text-sm ${snap.zakatDue > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                          {formatDzd(snap.zakatDue)} {currency}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                      <button
                        type="button"
                        onClick={() => handleToggleSnapshotPaid(snap)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all ${
                          snap.isPaid
                            ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 hover:bg-amber-200'
                        }`}
                      >
                        {snap.isPaid
                          ? tr('مُخرَجة / مدفوعة ✓', 'Versée / Payée ✓', 'Paid ✓')
                          : tr('قيد الانتظار — اضغط للتأكيد', 'En attente — Marquer payée', 'Pending — Mark Paid')}
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handlePrintSlip(snap)}
                          title={tr('إعادة طباعة تذكرة 80mm', 'Réimprimer ticket 80mm', 'Reprint 80mm slip')}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-500/10"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirm({ isOpen: true, snapshotId: snap.id })}
                          title={tr('حذف', 'Supprimer', 'Delete')}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Official MARW Footer Reference Note */}
          <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-2">
            <Info className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>
              {tr(
                'طريقة الحساب مطابقة لمنهج وزارة الشؤون الدينية والأوقاف (85 غرام ذهب / 2.5%) — يرجى التحقق من أي حالة خاصة لدى إمام.',
                'Méthode de calcul conforme au Ministère des Affaires Religieuses et des Wakfs (85g d’or / 2,5%) — vérifiez tout cas particulier auprès d’un imam.',
                'Calculation method compliant with Algeria’s Ministry of Religious Affairs and Wakfs (85g gold / 2.5%) — verify any special case with an imam.'
              )}
            </span>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        onClose={() => setDeleteConfirm({ isOpen: false, snapshotId: null })}
        onConfirm={handleDeleteSnapshot}
        title={tr('حذف سجل الزكاة', 'Supprimer ce bilan Zakat', 'Delete Zakat Snapshot')}
        message={tr(
          'هل أنت متأكد من حذف هذا السجل السنوي نهائياً؟',
          'Voulez-vous vraiment supprimer définitivement ce bilan annuel ?',
          'Are you sure you want to permanently delete this annual Zakat snapshot?'
        )}
        type="DANGER"
      />
    </div>
  );
}
