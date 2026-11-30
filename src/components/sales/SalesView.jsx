import React, { useState, useEffect } from 'react';
import { History, Search, Eye, User, CreditCard, ShoppingBag, X, Trash2 } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function SalesView() {
  const { t, tr, currency, locale, user } = useAppContext();
  const [sales, setSales] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSale, setSelectedSale] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false });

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

  useEffect(() => {
    loadSales();
  }, []);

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
          loadSales();
        } catch (err) {
          console.error(err);
          alert(tr('خطأ في الحذف', 'Erreur lors de la suppression', 'Delete error'));
        }
      },
    });
  };

  const filteredSales = sales.filter(
    (s) =>
      s.id.toString().includes(searchTerm) ||
      (s.customer && s.customer.name.toLowerCase().includes(searchTerm.toLowerCase()))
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

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex justify-between items-center mb-6">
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
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden flex-1 min-h-0">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
            <input
              type="text"
              placeholder={tr('ابحث برقم الفاتورة أو اسم الزبون...', 'Rechercher par N° ou client...', 'Search by ID or customer...')}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl py-2 ps-10 pe-4 outline-none focus:border-brand-500 transition-colors"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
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
                      {sale.paymentType === 'CREDIT' && sale.customer ? (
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
                            : 'bg-red-100 text-red-600 dark:bg-red-500/10'
                        }`}
                      >
                        <CreditCard className="w-3 h-3" />
                        {sale.paymentType === 'CASH' ? t('cash') : t('credit')}
                      </span>
                    </td>
                    <td className="px-6 py-4 font-bold text-slate-800 dark:text-white">
                      {sale.totalAmount.toLocaleString()} <span className="text-[10px] text-slate-400">{currency}</span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => setSelectedSale(sale)}
                          className="text-brand-500 hover:text-brand-600 p-2 hover:bg-brand-50 dark:hover:bg-brand-500/10 rounded-lg transition-colors"
                        >
                          <Eye className="w-5 h-5" />
                        </button>
                        <button
                          onClick={() => handleDeleteSale(sale)}
                          className="text-red-500 hover:text-red-600 p-2 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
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
          <div className="bg-white dark:bg-slate-800 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
              <div>
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <ShoppingBag className="w-6 h-6 text-brand-500" />
                  {t('sale_id')} #{selectedSale.id}
                </h2>
                <p className="text-sm text-slate-500">{formatDate(selectedSale.createdAt)}</p>
              </div>
              <button
                onClick={() => setSelectedSale(null)}
                className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="p-6">
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700">
                  <span className="text-xs text-slate-400 block mb-1">{t('payment_method')}</span>
                  <span className="font-bold flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-brand-500" />
                    {selectedSale.paymentType === 'CASH' ? t('cash') : t('credit')}
                  </span>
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

              <div className="mb-4 font-bold text-slate-500 uppercase text-xs">
                {tr('المنتجات المباعة', 'Articles vendus', 'Sold Items')}
              </div>
              <div className="space-y-3 max-h-[300px] overflow-y-auto pe-2 custom-scrollbar">
                {selectedSale.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex justify-between items-center p-3 border border-slate-100 dark:border-slate-700 rounded-xl"
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-100">{item.product?.name}</div>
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

              <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center">
                <div className="text-slate-500 font-medium">{t('total')}</div>
                <div className="text-3xl font-black text-brand-500">
                  {selectedSale.totalAmount.toLocaleString()}{' '}
                  <span className="text-sm font-normal text-slate-400">{currency}</span>
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-700 flex gap-4">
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
