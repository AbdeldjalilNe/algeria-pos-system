import { useEffect } from 'react';
import { CheckCircle2, Printer, ArrowRight, User } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';

/**
 * Post-Sale Change & Confirmation Overlay (inspired by dzbuild-pos SaleDoneDialog):
 * Displays Change Due in giant green text so the cashier never loses track while handing back coins.
 * Auto-dismisses immediately when pressing Enter/Escape OR scanning the next customer's barcode!
 */
export default function SaleDoneOverlay({ summary, onDismiss, onReprint }) {
  const { tr, currency } = useAppContext();

  useEffect(() => {
    if (!summary) return;
    const onKey = (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [summary, onDismiss]);

  if (!summary) return null;

  const isSplit = summary.paymentType === 'CREDIT' && Number(summary.paidAmount || 0) > 0;
  const hasChange = summary.changeAmount !== null && summary.changeAmount !== undefined && summary.changeAmount > 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onDismiss}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-5 animate-modal-content"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-lg text-slate-800 dark:text-white">
                {tr('تمت عملية البيع بنجاح', 'Vente enregistrée !', 'Sale Completed!')}
              </h3>
              <p className="text-xs font-mono text-slate-400">
                {tr('تذكرة رقم', 'Ticket N°', 'Receipt #')} #{summary.sale?.id}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReprint}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            {tr('إعادة الطباعة', 'Réimprimer', 'Reprint')}
          </button>
        </div>

        {/* Giant Change Banner */}
        {hasChange ? (
          <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border-2 border-emerald-400 dark:border-emerald-500/40 flex items-baseline justify-between gap-3">
            <span className="text-sm font-black uppercase text-emerald-700 dark:text-emerald-300">
              {tr('الباقي للزبون', 'MONNAIE À RENDRE', 'CHANGE DUE')}
            </span>
            <span className="text-5xl font-black font-mono text-emerald-600 dark:text-emerald-400 leading-none">
              {Number(summary.changeAmount).toLocaleString()} <span className="text-lg">{currency}</span>
            </span>
          </div>
        ) : isSplit ? (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border-2 border-amber-300 dark:border-amber-500/40 space-y-2">
            <div className="flex justify-between text-sm font-bold text-slate-700 dark:text-slate-200">
              <span>{tr('المدفوع نقداً:', 'Payé en espèces :', 'Paid Cash:')}</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400">
                {Number(summary.paidAmount).toLocaleString()} {currency}
              </span>
            </div>
            <div className="flex justify-between text-base font-black text-red-600 dark:text-red-400">
              <span>{tr('المتبقي كريدي:', 'Ajouté au crédit :', 'Added to Credit:')}</span>
              <span className="font-mono">
                {Number(summary.creditDue || 0).toLocaleString()} {currency}
              </span>
            </div>
          </div>
        ) : null}

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-1.5 text-sm">
          <div className="flex justify-between font-bold text-slate-700 dark:text-slate-200">
            <span>{tr('الإجمالي:', 'Total :', 'Total:')}</span>
            <span className="font-mono">
              {Number(summary.totalAmount || 0).toLocaleString()} {currency}
            </span>
          </div>
          {Number(summary.receivedAmount || 0) > 0 && (
            <div className="flex justify-between text-slate-500 font-semibold">
              <span>{tr('المبلغ المستلم:', 'Montant reçu :', 'Cash Received:')}</span>
              <span className="font-mono">
                {Number(summary.receivedAmount).toLocaleString()} {currency}
              </span>
            </div>
          )}
          {summary.customerName && (
            <div className="flex justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 text-xs font-bold">
              <span className="flex items-center gap-1 text-slate-500">
                <User className="w-3.5 h-3.5 text-brand-500" />
                {summary.customerName}
              </span>
              {summary.customerNewDebt !== null && summary.customerNewDebt !== undefined && (
                <span className={summary.customerNewDebt > 0 ? 'text-red-500 font-mono' : 'text-emerald-600 font-mono'}>
                  {tr('إجمالي الدين:', 'Nouveau solde :', 'New debt:')}{' '}
                  {Number(summary.customerNewDebt).toLocaleString()} {currency}
                </span>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          autoFocus
          onClick={onDismiss}
          className="w-full py-4 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-black text-base shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
        >
          <span>{tr('عملية بيع جديدة (Enter أو امسح التالي)', 'Nouvelle vente (Entrée ou scannez le suivant)', 'New Sale (Enter or scan next item)')}</span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
