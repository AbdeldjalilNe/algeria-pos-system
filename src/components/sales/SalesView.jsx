import React, { useState, useEffect, useMemo } from 'react';
import {
  History,
  Search,
  Eye,
  User,
  UserPlus,
  CreditCard,
  Banknote,
  ArrowLeftRight,
  ShoppingBag,
  X,
  Trash2,
  CheckCircle2,
  RotateCcw,
  Printer,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function SalesView() {
  const { t, tr, currency, locale, user, validateAlgerianPhone } = useAppContext();
  const [sales, setSales] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all'); // 'today' | 'week' | 'all'
  const [paymentFilter, setPaymentFilter] = useState('all'); // 'all' | 'CASH' | 'CREDIT'
  const [selectedSale, setSelectedSale] = useState(null);
  const [loading, setLoading] = useState(true);
  const [printingZ, setPrintingZ] = useState(false);
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false });

  // Partial Return mode inside Sale Details modal
  const [showReturnPanel, setShowReturnPanel] = useState(false);
  const [returnMap, setReturnMap] = useState({}); // { [saleItemId]: { qty, restock } }
  const [isReturning, setIsReturning] = useState(false);

  // Retroactive Cash <-> Credit toggle state inside View Details modal
  const [showCreditAssign, setShowCreditAssign] = useState(false);
  const [creditAssignMode, setCreditAssignMode] = useState('existing'); // 'existing' | 'new'
  const [creditCustomerSearch, setCreditCustomerSearch] = useState('');
  const [creditSelectedCustomerId, setCreditSelectedCustomerId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerNumber, setNewCustomerNumber] = useState('');
  const [isUpdatingPayment, setIsUpdatingPayment] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState(null); // { type: 'success' | 'error', text }

  const loadSales = async () => {
    if (window.electronAPI) {
      try {
        const data = await window.electronAPI.getSales();
        setSales(data || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
  };

  const loadCustomers = async () => {
    if (!window.electronAPI) return;
    try {
      const [list, used] = await Promise.all([
        window.electronAPI.getCustomers(),
        window.electronAPI.getUsedCustomerNumbers(),
      ]);
      setCustomers(list || []);
      let next = 1;
      while ((used || []).includes(next)) next++;
      setNewCustomerNumber(next.toString());
    } catch (err) {
      console.error('Failed to load customers:', err);
    }
  };

  useEffect(() => {
    loadSales();
    loadCustomers();
  }, []);

  const openSaleDetails = (sale) => {
    setSelectedSale(sale);
    setShowCreditAssign(false);
    setShowReturnPanel(false);
    setReturnMap({});
    setCreditAssignMode('existing');
    setCreditCustomerSearch('');
    setCreditSelectedCustomerId(sale.customerId ? String(sale.customerId) : '');
    setNewCustomerName('');
    setNewCustomerPhone('');
    setPaymentFeedback(null);
    loadCustomers();
  };

  const closeSaleDetails = () => {
    setSelectedSale(null);
    setShowCreditAssign(false);
    setShowReturnPanel(false);
    setReturnMap({});
    setPaymentFeedback(null);
  };

  const toggleReturnPanel = () => {
    if (!showReturnPanel && selectedSale) {
      const init = {};
      for (const it of selectedSale.items || []) {
        init[it.id] = { qty: 0, restock: true };
      }
      setReturnMap(init);
      setShowCreditAssign(false);
      setPaymentFeedback(null);
    }
    setShowReturnPanel((v) => !v);
  };

  const returnPreviewTotal = useMemo(() => {
    if (!selectedSale || !showReturnPanel) return 0;
    let sum = 0;
    for (const it of selectedSale.items || []) {
      const q = Math.min(Number(it.quantity || 0), Math.max(0, Number(returnMap[it.id]?.qty || 0)));
      if (q > 0) sum += q * Number(it.unitPrice || 0);
    }
    return Math.round((Math.min(Number(selectedSale.totalAmount || 0), sum) + Number.EPSILON) * 100) / 100;
  }, [selectedSale, showReturnPanel, returnMap]);

  const handleConfirmPartialReturn = async () => {
    if (!selectedSale || !window.electronAPI?.partialReturnSale || isReturning || returnPreviewTotal <= 0) return;
    const payloadItems = (selectedSale.items || [])
      .map((it) => ({
        saleItemId: it.id,
        returnQty: Math.min(Number(it.quantity || 0), Math.max(0, Number(returnMap[it.id]?.qty || 0))),
        restock: returnMap[it.id]?.restock !== false,
      }))
      .filter((x) => x.returnQty > 0);
    if (payloadItems.length === 0) return;

    setIsReturning(true);
    setPaymentFeedback(null);
    try {
      const res = await window.electronAPI.partialReturnSale({
        saleId: selectedSale.id,
        items: payloadItems,
        userId: user?.id || null,
      });
      if (!res?.success) {
        setPaymentFeedback({ type: 'error', text: res?.message || tr('فشل الإرجاع', 'Échec du retour', 'Return failed') });
        return;
      }
      await loadSales();
      await loadCustomers();
      window.dispatchEvent(new CustomEvent('sales-updated'));

      if (res.saleDeleted) {
        closeSaleDetails();
      } else if (res.sale) {
        setSelectedSale(res.sale);
        setShowReturnPanel(false);
        setReturnMap({});
        setPaymentFeedback({
          type: 'success',
          text: tr(
            `تم الإرجاع بنجاح (${res.returnTotal.toLocaleString()} ${currency}) — نقداً: ${res.cashRefund.toLocaleString()} · تخفيض كريدي: ${res.creditReduction.toLocaleString()}`,
            `Retour validé (${res.returnTotal.toLocaleString()} ${currency}) — Espèces : ${res.cashRefund.toLocaleString()} · Crédit réduit : ${res.creditReduction.toLocaleString()}`,
            `Return completed (${res.returnTotal.toLocaleString()} ${currency}) — Cash: ${res.cashRefund.toLocaleString()} · Credit reduced: ${res.creditReduction.toLocaleString()}`
          ),
        });
      }
    } catch (err) {
      setPaymentFeedback({ type: 'error', text: err.message });
    } finally {
      setIsReturning(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = creditCustomerSearch.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.includes(q)) ||
        (c.customerNumber && c.customerNumber.toString() === q)
    );
  }, [customers, creditCustomerSearch]);

  const applyPaymentFlip = async ({ paymentType, customerId = null }) => {
    if (!selectedSale || !window.electronAPI?.updateSalePayment || isUpdatingPayment) return;
    setIsUpdatingPayment(true);
    setPaymentFeedback(null);
    try {
      const res = await window.electronAPI.updateSalePayment({
        saleId: selectedSale.id,
        paymentType,
        customerId,
        userId: user?.id || null,
      });
      if (!res?.success || !res.sale) {
        setPaymentFeedback({
          type: 'error',
          text:
            res?.message ||
            tr('فشل تحديث حالة الدفع', 'Échec du changement de paiement', 'Failed to update payment status'),
        });
        return;
      }

      setSelectedSale(res.sale);
      setSales((prev) => prev.map((s) => (s.id === res.sale.id ? res.sale : s)));
      setShowCreditAssign(false);
      setCreditCustomerSearch('');
      setNewCustomerName('');
      setNewCustomerPhone('');
      setPaymentFeedback({
        type: 'success',
        text:
          paymentType === 'CREDIT'
            ? tr(
                `تم تحويل الفاتورة إلى كريدي (${res.sale.customer?.name || ''}) وتحديث التقارير`,
                `Vente convertie en Crédit (${res.sale.customer?.name || ''}) — tableaux mis à jour`,
                `Sale converted to Credit (${res.sale.customer?.name || ''}) — stats updated`
              )
            : tr(
                'تم تحديد الفاتورة كمدفوعة (نقداً) وتعديل رصيد الزبون والتقارير',
                'Vente marquée comme payée (Espèces) — crédit client et rapports mis à jour',
                'Sale marked as Paid (Cash) — customer debt and stats updated'
              ),
      });
      await loadCustomers();
      window.dispatchEvent(new CustomEvent('sales-updated'));
    } catch (err) {
      setPaymentFeedback({ type: 'error', text: err.message });
    } finally {
      setIsUpdatingPayment(false);
    }
  };

  const handleConfirmConvertToCredit = async (e) => {
    if (e) e.preventDefault();
    if (!selectedSale || !window.electronAPI) return;

    if (creditAssignMode === 'new') {
      const cleanName = newCustomerName.trim();
      if (!cleanName) {
        setPaymentFeedback({
          type: 'error',
          text: tr('يرجى إدخال اسم الزبون', 'Veuillez saisir le nom du client', 'Please enter customer name'),
        });
        return;
      }
      if (newCustomerPhone && !validateAlgerianPhone(newCustomerPhone)) {
        setPaymentFeedback({ type: 'error', text: t('invalid_phone') });
        return;
      }
      setIsUpdatingPayment(true);
      setPaymentFeedback(null);
      try {
        const created = await window.electronAPI.createCustomer({
          name: cleanName,
          phone: newCustomerPhone.trim() || null,
          customerNumber: parseInt(newCustomerNumber, 10) || undefined,
        });
        setIsUpdatingPayment(false);
        await applyPaymentFlip({ paymentType: 'CREDIT', customerId: created.id });
      } catch (err) {
        setIsUpdatingPayment(false);
        setPaymentFeedback({ type: 'error', text: err.message });
      }
      return;
    }

    if (!creditSelectedCustomerId) {
      setPaymentFeedback({
        type: 'error',
        text: tr('يرجى اختيار زبون أولاً', 'Veuillez sélectionner un client', 'Please select a customer first'),
      });
      return;
    }
    await applyPaymentFlip({
      paymentType: 'CREDIT',
      customerId: parseInt(creditSelectedCustomerId, 10),
    });
  };

  const handleDeleteSale = (sale) => {
    const opts = [
      {
        id: 'restoreStock',
        label: tr('إعادة السلع للمخزون', 'Remettre les articles en stock', 'Restore items to stock'),
        defaultChecked: true,
      },
    ];
    if (sale.paymentType === 'CREDIT') {
      opts.push({
        id: 'fixDebt',
        label: tr('تصحيح الديون (حذف الدين المسجل)', 'Corriger le crédit (supprimer la dette)', 'Correct debts (remove recorded debt)'),
        defaultChecked: true,
      });
    }

    setDialogConfig({
      isOpen: true,
      title: tr('حذف الفاتورة', 'Supprimer la vente', 'Delete Sale'),
      message: tr(
        `أنت بصدد حذف الفاتورة رقم #${sale.id}. حدد الإجراءات الإضافية:`,
        `Vous allez supprimer la vente #${sale.id}. Sélectionnez les actions :`,
        `You are about to delete sale #${sale.id}. Select additional actions:`
      ),
      type: 'DANGER',
      options: opts,
      onConfirm: async (selectedOptions) => {
        try {
          await window.electronAPI.deleteSale({
            saleId: sale.id,
            userId: user.id,
            options: {
              restoreStock: !!selectedOptions.restoreStock,
              fixDebt: !!selectedOptions.fixDebt,
            },
          });
          if (selectedSale?.id === sale.id) {
            closeSaleDetails();
          }
          loadSales();
          loadCustomers();
          window.dispatchEvent(new CustomEvent('sales-updated'));
        } catch (err) {
          console.error(err);
          setDialogConfig({
            isOpen: true,
            title: t('error'),
            message: err?.message || tr('خطأ في الحذف', 'Erreur lors de la suppression', 'Delete error'),
            type: 'DANGER',
          });
        }
      },
    });
  };

  const filteredSales = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = todayStart - 6 * 24 * 60 * 60 * 1000;
    const q = searchTerm.trim().toLowerCase();

    return sales.filter((s) => {
      if (paymentFilter !== 'all' && s.paymentType !== paymentFilter) return false;
      if (dateFilter !== 'all') {
        const ts = new Date(s.createdAt).getTime();
        if (dateFilter === 'today' && ts < todayStart) return false;
        if (dateFilter === 'week' && ts < weekStart) return false;
      }
      if (!q) return true;
      return (
        s.id.toString().includes(q) ||
        (s.customer && s.customer.name.toLowerCase().includes(q))
      );
    });
  }, [sales, searchTerm, dateFilter, paymentFilter]);

  const filteredTotalSum = useMemo(
    () => Math.round((filteredSales.reduce((acc, s) => acc + Number(s.totalAmount || 0), 0) + Number.EPSILON) * 100) / 100,
    [filteredSales]
  );

  const formatDate = (dateStr) => {
    const date = new Date(dateStr);
    return date.toLocaleString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handlePrintZReport = async () => {
    if (!window.electronAPI?.getDailyZReport || printingZ) return;
    setPrintingZ(true);
    try {
      const report = await window.electronAPI.getDailyZReport({
        logAudit: true,
        userId: user?.id || null,
      });
      if (report) {
        window.dispatchEvent(
          new CustomEvent('trigger-z-report', {
            detail: {
              data: {
                id: `Z-${report.dateKey}`,
                createdAt: report.generatedAt,
                zReport: {
                  ...report,
                  printedBy: user?.username || '',
                  showProfit: user?.role === 'ADMIN',
                },
              },
            },
          })
        );
      }
    } catch (err) {
      console.error('Z-Report print failed:', err);
    } finally {
      setPrintingZ(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <History className="w-6 h-6 text-brand-500" />
            {t('sales_history')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            {tr(
              'سجل جميع العمليات المالية والمبيعات',
              'Historique complet des ventes et tickets',
              'Record of all financial transactions and sales'
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={printingZ}
          onClick={handlePrintZReport}
          className="flex items-center gap-2 text-sm font-black text-white bg-brand-500 hover:bg-brand-600 disabled:opacity-50 px-4 py-2.5 rounded-xl transition-colors shadow-md active:scale-95"
        >
          <Printer className="w-4 h-4" />
          {tr('طباعة إغلاق اليوم (Z)', 'Clôture du jour (Z)', 'Print Daily Z-Report')}
        </button>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden flex-1 min-h-0">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-3 justify-between">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
            <input
              type="text"
              placeholder={tr('ابحث برقم الفاتورة أو اسم الزبون...', 'Rechercher par N° ou client...', 'Search by ID or customer...')}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl py-2 ps-10 pe-4 outline-none focus:border-brand-500 transition-colors"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Range Pills */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold">
              {[
                { id: 'today', label: tr('اليوم', 'Aujourd’hui', 'Today') },
                { id: 'week', label: tr('7 أيام', '7 jours', '7 Days') },
                { id: 'all', label: tr('الكل', 'Tout', 'All') },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDateFilter(d.id)}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    dateFilter === d.id
                      ? 'bg-brand-500 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            {/* Payment Method Filter Pills */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold">
              {[
                { id: 'all', label: tr('الكل', 'Tous', 'All') },
                { id: 'CASH', label: t('cash') },
                { id: 'CREDIT', label: t('credit') },
              ].map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentFilter(pm.id)}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    paymentFilter === pm.id
                      ? 'bg-brand-500 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            <div className="px-3 py-1.5 rounded-xl bg-brand-50 dark:bg-brand-500/10 border border-brand-200 dark:border-brand-500/20 text-xs font-black text-brand-700 dark:text-brand-300 font-mono">
              {filteredSales.length} · {filteredTotalSum.toLocaleString()} {currency}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center p-20 text-slate-400">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-500 me-3" />
              {t('loading')}
            </div>
          ) : filteredSales.length === 0 ? (
            <div className="p-20 text-center text-slate-400">
              <ShoppingBag className="w-12 h-12 mx-auto mb-4 opacity-20" />
              {tr('لا توجد مبيعات مسجلة', 'Aucune vente enregistrée', 'No sales recorded')}
            </div>
          ) : (
            <table className="w-full text-start border-collapse">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-slate-500 text-xs uppercase font-bold z-10">
                <tr>
                  <th className="px-6 py-4 text-start">{t('sale_id')}</th>
                  <th className="px-6 py-4 text-start">{t('date')}</th>
                  <th className="px-6 py-4 text-start">{t('customer')}</th>
                  <th className="px-6 py-4 text-start">{t('payment_method')}</th>
                  <th className="px-6 py-4 text-start">{t('total')}</th>
                  <th className="px-6 py-4 text-center">{t('actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filteredSales.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors">
                    <td className="px-6 py-4 font-mono font-bold text-brand-600 dark:text-brand-400">#{sale.id}</td>
                    <td className="px-6 py-4 text-sm text-slate-700 dark:text-slate-200">{formatDate(sale.createdAt)}</td>
                    <td className="px-6 py-4">
                      {sale.customer ? (
                        <div className="flex items-center gap-2">
                          <User className="w-4 h-4 text-brand-500" />
                          <span className="font-medium">{sale.customer.name}</span>
                        </div>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 w-fit ${
                          sale.paymentType === 'CASH'
                            ? 'bg-green-100 text-green-600 dark:bg-green-500/10'
                            : Number(sale.paidAmount || 0) > 0
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                            : 'bg-red-100 text-red-600 dark:bg-red-500/10'
                        }`}
                      >
                        <CreditCard className="w-3 h-3" />
                        {sale.paymentType === 'CASH'
                          ? t('cash')
                          : Number(sale.paidAmount || 0) > 0
                          ? tr(
                              `جزئي (${Number(sale.paidAmount).toLocaleString()} + كريدي)`,
                              `Mixte (${Number(sale.paidAmount).toLocaleString()} + Crédit)`,
                              `Split (${Number(sale.paidAmount).toLocaleString()} + Credit)`
                            )
                          : t('credit')}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-bold text-slate-800 dark:text-white">
                      {sale.totalAmount.toLocaleString()} <span className="text-[10px] text-slate-400">{currency}</span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => openSaleDetails(sale)}
                          className="text-brand-500 hover:text-brand-600 p-2 hover:bg-brand-50 dark:hover:bg-brand-500/10 rounded-lg transition-colors"
                          title={tr('عرض التفاصيل', 'Voir les détails', 'View Details')}
                        >
                          <Eye className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => handleDeleteSale(sale)}
                          className="text-red-500 hover:text-red-600 p-2 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                          title={t('delete')}
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {selectedSale && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50 shrink-0">
              <div>
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <ShoppingBag className="w-6 h-6 text-brand-500" />
                  {t('sale_id')} #{selectedSale.id}
                </h2>
                <p className="text-sm text-slate-500">{formatDate(selectedSale.createdAt)}</p>
              </div>
              <button
                onClick={closeSaleDetails}
                className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs text-slate-400 block mb-1">{t('payment_method')}</span>
                    <span
                      className={`font-bold flex items-center gap-2 ${
                        selectedSale.paymentType === 'CASH'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {selectedSale.paymentType === 'CASH' ? (
                        <Banknote className="w-4 h-4" />
                      ) : (
                        <CreditCard className="w-4 h-4" />
                      )}
                      {selectedSale.paymentType === 'CASH' ? t('cash') : t('credit')}
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700">
                  <span className="text-xs text-slate-400 block mb-1">{t('customer')}</span>
                  <span className="font-bold flex items-center gap-2">
                    <User className="w-4 h-4 text-brand-500" />
                    {selectedSale.customer
                      ? selectedSale.customer.name
                      : tr('زبون عابر', 'Client de passage', 'Walk-in Customer')}
                  </span>
                </div>
              </div>

              {/* Payment Status Feedback Banner */}
              {paymentFeedback && (
                <div
                  className={`mb-4 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 border ${
                    paymentFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                      : 'bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/30'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{paymentFeedback.text}</span>
                </div>
              )}

              {/* Retroactive Cash <-> Credit Toggle & Partial Return Action Bar */}
              <div className="mb-5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {selectedSale.paymentType === 'CASH' ? (
                    <button
                      type="button"
                      disabled={isUpdatingPayment}
                      onClick={() => {
                        setShowCreditAssign((prev) => !prev);
                        setShowReturnPanel(false);
                        setPaymentFeedback(null);
                      }}
                      className="w-full py-2.5 px-4 rounded-xl border-2 border-red-200 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 font-bold text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      {tr('تحويل الفاتورة إلى كريدي', 'Convertir en Crédit', 'Convert to Credit')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isUpdatingPayment}
                      onClick={() => applyPaymentFlip({ paymentType: 'CASH' })}
                      className="w-full py-2.5 px-4 rounded-xl border-2 border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      <Banknote className="w-4 h-4" />
                      {tr('تحديد كمدفوع (نقداً)', 'Marquer Payé (Espèces)', 'Mark as Paid / Cash')}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleReturnPanel}
                    className={`w-full py-2.5 px-4 rounded-xl border-2 font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                      showReturnPanel
                        ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                        : 'border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 hover:bg-amber-100 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <RotateCcw className="w-4 h-4" />
                    {tr('إرجاع جزئي لمنتج (Retour)', 'Retour partiel d’article(s)', 'Partial Item Return')}
                  </button>
                </div>

                {showReturnPanel && (
                  <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-3">
                    <p className="text-xs font-black text-amber-800 dark:text-amber-300">
                      {tr(
                        'حدد الكمية المرتجعة لكل منتج (سيتم إرجاعها للمخزون وتصحيح الصندوق أو الكريدي تلقائياً):',
                        'Choisissez les quantités retournées (remise en stock + ajustement caisse/crédit automatique) :',
                        'Select returned quantities per item (restock + automatic cash/credit adjustment):'
                      )}
                    </p>
                    <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar">
                      {(selectedSale.items || []).map((it) => {
                        const entry = returnMap[it.id] || { qty: 0, restock: true };
                        return (
                          <div
                            key={it.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-800 dark:text-white truncate">
                                {it.product?.name || it.productName || tr('منتج', 'Article', 'Item')}
                              </p>
                              <p className="text-[11px] font-mono text-slate-400">
                                {tr('المباع:', 'Vendu :', 'Sold:')} {it.quantity} × {Number(it.unitPrice).toLocaleString()} {currency}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="flex items-center gap-1 text-[10px] font-bold text-slate-500 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={entry.restock !== false}
                                  onChange={(e) =>
                                    setReturnMap((m) => ({
                                      ...m,
                                      [it.id]: { ...entry, restock: e.target.checked },
                                    }))
                                  }
                                  className="w-3.5 h-3.5 accent-brand-500"
                                />
                                {tr('للمخزون', 'Stock', 'Restock')}
                              </label>
                              <input
                                type="number"
                                min="0"
                                max={it.quantity}
                                step="any"
                                value={entry.qty}
                                onChange={(e) => {
                                  const v = Math.min(Number(it.quantity), Math.max(0, Number(e.target.value) || 0));
                                  setReturnMap((m) => ({ ...m, [it.id]: { ...entry, qty: v } }));
                                }}
                                className="w-16 text-center py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-mono font-black outline-none focus:border-amber-500"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setReturnMap((m) => ({ ...m, [it.id]: { ...entry, qty: Number(it.quantity) } }))
                                }
                                className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-black"
                              >
                                {tr('الكل', 'Max', 'All')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-xs font-black text-amber-900 dark:text-amber-200">
                        {tr('قيمة الإرجاع:', 'Montant retour :', 'Return value:')}{' '}
                        <span className="font-mono text-base">{returnPreviewTotal.toLocaleString()} {currency}</span>
                      </span>
                      <button
                        type="button"
                        disabled={isReturning || returnPreviewTotal <= 0}
                        onClick={handleConfirmPartialReturn}
                        className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white text-xs font-black shadow-sm"
                      >
                        {tr('تأكيد الإرجاع', 'Valider le Retour', 'Confirm Return')}
                      </button>
                    </div>
                  </div>
                )}

                {selectedSale.paymentType === 'CASH' && showCreditAssign && (
                  <form
                    onSubmit={handleConfirmConvertToCredit}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3"
                  >
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setCreditAssignMode('existing')}
                            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                              creditAssignMode === 'existing'
                                ? 'bg-brand-500 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <User className="w-3.5 h-3.5" />
                            {tr('زبون موجود', 'Client existant', 'Existing Customer')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCreditAssignMode('new');
                              if (!newCustomerName && creditCustomerSearch.trim()) {
                                setNewCustomerName(creditCustomerSearch.trim());
                              }
                            }}
                            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                              creditAssignMode === 'new'
                                ? 'bg-brand-500 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            {tr('+ زبون جديد', '+ Nouveau client', '+ New Customer')}
                          </button>
                        </div>

                        {creditAssignMode === 'existing' ? (
                          <div className="space-y-2">
                            <div className="relative">
                              <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
                              <input
                                type="text"
                                placeholder={t('search_customer')}
                                value={creditCustomerSearch}
                                onChange={(e) => setCreditCustomerSearch(e.target.value)}
                                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl ps-9 pe-3 py-2 text-sm outline-none focus:border-brand-500"
                              />
                            </div>
                            <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 divide-y divide-slate-100 dark:divide-slate-700">
                              {filteredCustomers.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => setCreditSelectedCustomerId(String(c.id))}
                                  className={`w-full px-3 py-2 text-start flex items-center justify-between text-xs transition-colors ${
                                    creditSelectedCustomerId === String(c.id)
                                      ? 'bg-brand-50 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 font-bold'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-800 dark:text-white">
                                      #{c.customerNumber || c.id} {c.name}
                                    </span>
                                    {c.phone && <span className="ms-2 text-slate-400">{c.phone}</span>}
                                  </div>
                                  <span className={`font-mono font-bold shrink-0 ${c.totalDebt > 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                                    {c.totalDebt.toLocaleString()} {currency}
                                  </span>
                                </button>
                              ))}
                              {filteredCustomers.length === 0 && (
                                <div className="p-3 text-center text-xs text-slate-400">
                                  {tr('لا يوجد زبون مطابق', 'Aucun client trouvé', 'No matching customer')}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              required
                              placeholder={`${t('customer_name')} *`}
                              value={newCustomerName}
                              onChange={(e) => setNewCustomerName(e.target.value)}
                              className="sm:col-span-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-bold outline-none focus:border-brand-500"
                            />
                            <input
                              type="number"
                              placeholder={tr('رقم الزبون', 'N° Client', 'ID')}
                              value={newCustomerNumber}
                              onChange={(e) => setNewCustomerNumber(e.target.value)}
                              className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-bold outline-none focus:border-brand-500"
                            />
                            <input
                              type="text"
                              placeholder={`${t('phone')} (${tr('اختياري', 'optionnel', 'optional')})`}
                              value={newCustomerPhone}
                              onChange={(e) => setNewCustomerPhone(e.target.value)}
                              className="sm:col-span-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm outline-none focus:border-brand-500"
                            />
                          </div>
                        )}

                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setShowCreditAssign(false)}
                            className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                          >
                            {t('cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={isUpdatingPayment}
                            className="flex-1 py-2 px-4 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white text-xs font-black shadow-sm transition-all"
                          >
                            {creditAssignMode === 'new'
                              ? tr('إنشاء وتحويل إلى كريدي', 'Créer & Passer en Crédit', 'Create & Convert to Credit')
                              : tr('تأكيد التحويل إلى كريدي', 'Confirmer en Crédit', 'Confirm Credit')}
                          </button>
                        </div>
                      </form>
                    )}
              </div>

              <div className="mb-3 font-bold text-slate-500 uppercase text-xs">
                {tr('المنتجات المباعة', 'Articles vendus', 'Sold Items')}
              </div>
              <div className="space-y-3 max-h-[260px] overflow-y-auto pe-2 custom-scrollbar">
                {selectedSale.items.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className="flex justify-between items-center p-3 border border-slate-100 dark:border-slate-700 rounded-xl"
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        {item.product?.name || item.productName || tr('منتج محذوف', 'Article supprimé', 'Deleted product')}
                      </div>
                      <div className="text-xs text-slate-500">
                        {item.quantity} × {item.unitPrice.toLocaleString()} {currency}
                      </div>
                    </div>
                    <div className="font-bold text-brand-600 dark:text-brand-400">
                      {item.subtotal.toLocaleString()} {currency}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center">
                <div className="text-slate-500 font-medium">{t('total')}</div>
                <div className="text-3xl font-black text-brand-500">
                  {selectedSale.totalAmount.toLocaleString()}{' '}
                  <span className="text-sm font-normal text-slate-400">{currency}</span>
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-700 flex gap-4 shrink-0">
              <button
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('trigger-print', { detail: { data: selectedSale } }));
                }}
                className="flex-1 bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl shadow-lg transition-transform active:scale-95 flex items-center justify-center gap-2"
              >
                <ShoppingBag className="w-5 h-5" />
                {tr('إعادة طباعة التذكرة', 'Réimprimer le ticket', 'Reprint Receipt')}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={dialogConfig.isOpen}
        onClose={() => setDialogConfig({ ...dialogConfig, isOpen: false })}
        onConfirm={dialogConfig.onConfirm}
        title={dialogConfig.title}
        message={dialogConfig.message}
        type={dialogConfig.type}
        options={dialogConfig.options}
      />
    </div>
  );
}
