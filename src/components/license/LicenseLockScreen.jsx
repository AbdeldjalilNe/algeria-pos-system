import { useState } from 'react';
import { Lock, KeyRound, Copy, Check, AlertTriangle, ShieldCheck } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';

const LANG_OPTIONS = [
  { code: 'ar', label: 'AR' },
  { code: 'fr', label: 'FR' },
  { code: 'en', label: 'EN' },
];

function formatActivationInput(raw) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 20);
  const groups = [];
  for (let i = 0; i < clean.length; i += 4) {
    groups.push(clean.slice(i, i + 4));
  }
  return groups.join('-');
}

export default function LicenseLockScreen() {
  const { lang, setLang, tr, locale, licenseStatus, activateLicense } = useAppContext();
  const [tokenInput, setTokenInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const tampered = licenseStatus?.state === 'TAMPERED';
  const reason = licenseStatus?.reason;
  const trialH = licenseStatus?.trialHours || 24;

  const reasonText =
    reason === 'machine-mismatch'
      ? tr(
          'هذه النسخة مرتبطة بحاسوب مختلف. أرسل معرف الجهاز أدناه للمطور للحصول على مفتاح تفعيل لهذا الحاسوب.',
          'Cette copie est liée à un autre ordinateur. Envoyez l’identifiant machine ci-dessous au développeur pour activer ce PC.',
          'This copy is bound to a different computer. Send the Machine ID below to the developer to activate this PC.'
        )
      : reason === 'clock-rollback'
      ? tr(
          'تم تعديل ساعة النظام للخلف. يرجى إدخال مفتاح التفعيل لفتح النسخة الكاملة.',
          'L’horloge du système a été reculée. Saisissez votre clé d’activation pour débloquer la version complète.',
          'The system clock was moved backwards. Enter your activation key to unlock the full version.'
        )
      : tr(
          `انتهت فترة التجربة (${trialH} ساعة). يرجى إدخال مفتاح التفعيل لمواصلة العمل دون فقدان أي بيانات.`,
          `La période d’évaluation (${trialH} heures) est terminée. Saisissez votre clé d’activation pour continuer sans perdre aucune donnée.`,
          `The ${trialH}-hour evaluation period has ended. Enter your activation key to continue with all your data intact.`
        );

  const fmtDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const handleCopyMachineId = async () => {
    if (!licenseStatus?.machineId) return;
    try {
      await navigator.clipboard.writeText(licenseStatus.machineId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleActivate = async (e) => {
    e.preventDefault();
    if (!tokenInput.trim() || submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await activateLicense(tokenInput);
      if (!res?.success) {
        setErrorMsg(
          tr(
            'مفتاح التفعيل غير صحيح لهذا الحاسوب. تحقق من الأحرف وأعد المحاولة.',
            'Clé d’activation invalide pour cet ordinateur. Vérifiez les caractères et réessayez.',
            'Invalid activation key for this computer. Check the characters and try again.'
          )
        );
      }
    } catch (err) {
      setErrorMsg(err?.message || tr('فشل التفعيل', 'Échec de l’activation', 'Activation failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[9999] bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center p-6 overflow-y-auto"
    >
      {/* Top-right 3-way language switcher */}
      <div className="fixed top-5 end-5 flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm">
        {LANG_OPTIONS.map((opt) => (
          <button
            key={opt.code}
            type="button"
            onClick={() => setLang(opt.code)}
            className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all ${
              lang === opt.code
                ? 'bg-brand-500 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-7 space-y-5">
        <div className="text-center">
          <div className="mx-auto mb-4 w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center text-amber-500">
            <Lock className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-black text-slate-800 dark:text-white">
            {tampered
              ? tr('النسخة مقفلة — يلزم التفعيل', 'Activation requise', 'Activation Required')
              : tr('انتهت فترة التجربة', 'Période d’évaluation terminée', 'Evaluation Period Ended')}
          </h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{reasonText}</p>
        </div>

        {/* Machine ID Box */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {tr('معرف الجهاز (Machine ID)', 'Identifiant Machine (ID)', 'Machine ID')}
            </span>
            <button
              type="button"
              onClick={handleCopyMachineId}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:border-brand-500 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? tr('تم النسخ', 'Copié', 'Copied') : tr('نسخ', 'Copier', 'Copy')}
            </button>
          </div>
          <div className="font-mono text-lg font-black text-brand-600 dark:text-brand-400 tracking-wider select-all text-center py-1">
            {licenseStatus?.machineId || '—'}
          </div>
          {licenseStatus?.trialStartedAt && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex justify-between text-[11px] text-slate-400">
              <span>
                {tr('البداية:', 'Début :', 'Start:')} {fmtDate(licenseStatus.trialStartedAt)}
              </span>
              <span>
                {tr('النهاية:', 'Fin :', 'End:')} {fmtDate(licenseStatus.trialEndsAt)}
              </span>
            </div>
          )}
        </div>

        {/* Activation Token Input Form */}
        <form onSubmit={handleActivate} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-brand-500" />
              {tr('مفتاح التفعيل الدائم (20 حرفاً)', 'Clé d’activation permanente (20 caractères)', 'Permanent Activation Key (20 chars)')}
            </label>
            <input
              type="text"
              autoFocus
              dir="ltr"
              spellCheck={false}
              autoComplete="off"
              placeholder="DZP1-XXXX-XXXX-XXXX-XXXX"
              value={tokenInput}
              onChange={(e) => {
                setTokenInput(formatActivationInput(e.target.value));
                if (errorMsg) setErrorMsg('');
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 focus:border-brand-500 rounded-xl px-4 py-3 font-mono text-center text-base font-black tracking-widest uppercase outline-none text-slate-800 dark:text-white"
            />
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-bold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || tokenInput.replace(/-/g, '').length < 20}
            className="w-full py-3.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white font-black shadow-lg shadow-brand-500/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-5 h-5" />
            {submitting
              ? tr('جاري التحقق...', 'Vérification...', 'Verifying...')
              : tr('تفعيل النسخة الكاملة', 'Valider et Activer', 'Validate & Activate')}
          </button>
        </form>

        <p className="text-[11px] text-center text-slate-400 leading-relaxed">
          {tr(
            'جميع منتجاتك ومبيعاتك وديون الزبائن محفوظة بالكامل وسيتم فتحها فور إدخال المفتاح.',
            'Tous vos articles, ventes et crédits clients sont sauvegardés et immédiatement accessibles après activation.',
            'All your products, sales, and customer records are safely preserved and restored immediately upon activation.'
          )}
        </p>
      </div>
    </div>
  );
}
