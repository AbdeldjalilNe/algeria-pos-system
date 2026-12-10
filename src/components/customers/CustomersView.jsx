import { useState, useEffect, useMemo } from 'react';
import { Users, CreditCard, Search, HandCoins, Plus, Trash2, Pencil, Printer, Receipt, ShoppingBag } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';
import Modal from '../ui/Modal';

function extractSaleIdFromNote(note) {
  if (!note) return null;
  const m = /#(\d+)/.exec(String(note));
  return m ? parseInt(m[1], 10) : null;
}

export default function CustomersView() {
  const { t, tr, currency, locale, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [showTransactionModal, setShowTransactionModal] = useState(false);
  const [transactionType, setTransactionType] = useState('DEBT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [printAfterPayment, setPrintAfterPayment] = useState(false);
  const [viewingSale, setViewingSale] = useState(null);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', customerNumber: '' });
  const [usedNumbers, setUsedNumbers] = useState([]);
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false, title: '', message: '', type: 'INFO', onConfirm: null });

  const loadCustomers = async () => {
    try {
      const data = await window.electronAPI.getCustomers();
      const used = await window.electronAPI.getUsedCustomerNumbers();
      setCustomers(data);
      setUsedNumbers(used);

      if (!newCustomer.customerNumber) {
        let next = 1;
        while (used.includes(next)) next++;
        setNewCustomer((prev) => ({ ...prev, customerNumber: next }));
      }
      if (selectedCustomer) {
        setSelectedCustomer(data.find((c) => c.id === selectedCustomer.id) || null);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadCustomers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCustomerModal = (customerToEdit = null) => {
    if (customerToEdit) {
      setEditingCustomer(customerToEdit);
      setNewCustomer({
        name: customerToEdit.name || '',
        phone: customerToEdit.phone || '',
        customerNumber: customerToEdit.customerNumber ? String(customerToEdit.customerNumber) : '',
      });
    } else {
      setEditingCustomer(null);
      let next = 1;
      while (usedNumbers.includes(next)) next++;
      setNewCustomer({ name: '', phone: '', customerNumber: String(next) });
    }
    setShowAddCustomer(true);
  };

  const handleAddCustomer = async (e) => {
    if (e) e.preventDefault();

    if (newCustomer.phone && !validateAlgerianPhone(newCustomer.phone)) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: t('invalid_phone'),
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false }),
      });
      return;
    }

    if (window.electronAPI) {
      try {
        if (editingCustomer && window.electronAPI.updateCustomer) {
          await window.electronAPI.updateCustomer({
            id: editingCustomer.id,
            name: newCustomer.name.trim(),
            phone: newCustomer.phone.trim() || null,
            customerNumber: newCustomer.customerNumber ? parseInt(newCustomer.customerNumber, 10) : undefined,
          });
        } else {
          await window.electronAPI.createCustomer({
            name: newCustomer.name.trim(),
            phone: newCustomer.phone.trim() || null,
            customerNumber: parseInt(newCustomer.customerNumber, 10),
          });
        }
        setShowAddCustomer(false);
        setEditingCustomer(null);
        setNewCustomer({ name: '', phone: '', customerNumber: '' });
        loadCustomers();
      } catch (err) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: err.message,
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false }),
        });
      }
    }
  };

  const handlePrintCreditReceipt = (customer, lastPaymentAmount = 0, paymentNote = '') => {
    if (!customer) return;
    const remainingDebt = Math.max(
      0,
      Math.round(((Number(customer.totalDebt) || 0) - Number(lastPaymentAmount || 0)) * 100) / 100
    );
    window.dispatchEvent(
      new CustomEvent('trigger-credit-receipt', {
        detail: {
          data: {
            id: `CR-${customer.customerNumber || customer.id}`,
            createdAt: new Date().toISOString(),
            creditStatement: {
              title:
                lastPaymentAmount > 0
                  ? tr('وصل تسديد دفعة (كريدي)', 'REÇU DE VERSEMENT', 'PAYMENT RECEIPT')
                  : tr('كشف رصيد الكريدي', 'RELEVÉ DE CRÉDIT', 'CREDIT STATEMENT'),
              customerName: customer.name,
              customerNumber: customer.customerNumber || customer.id,
              customerPhone: customer.phone || '',
              lastPaymentAmount,
              remainingDebt,
              note: paymentNote,
            },
          },
        },
      })
    );
  };

  const handleOpenLinkedSale = async (saleId) => {
    if (!saleId || !window.electronAPI?.getSaleById) return;
    try {
      const sale = await window.electronAPI.getSaleById(saleId);
      if (sale) {
        setViewingSale(sale);
      } else {
        setDialogConfig({
          isOpen: true,
          title: tr('تنبيه', 'Information', 'Notice'),
          message: tr(`الفاتورة #${saleId} محذوفة أو غير موجودة`, `La vente #${saleId} n’existe plus`, `Sale #${saleId} no longer exists`),
          type: 'INFO',
          onConfirm: null,
        });
      }
    } catch (err) {
      console.error('Failed to load linked sale:', err);
    }
  };

  const handleTransaction = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI && selectedCustomer) {
      const amt = parseFloat(amount);
      if (!Number.isFinite(amt) || amt <= 0) return;

      if (transactionType === 'PAYMENT' && amt > selectedCustomer.totalDebt) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: t('payment_exceeds_debt'),
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false }),
        });
        return;
      }

      try {
        const finalNote = note || (transactionType === 'DEBT' ? tr('دين معلق', 'Crédit', 'Credit') : tr('تسديد دفعة', 'Versement', 'Payment'));
        await window.electronAPI.addCreditTransaction({
          customerId: selectedCustomer.id,
          amount: amt,
          type: transactionType,
          note: finalNote,
        });
        if (transactionType === 'PAYMENT' && printAfterPayment) {
          handlePrintCreditReceipt(selectedCustomer, amt, finalNote);
        }
        setShowTransactionModal(false);
        setAmount('');
        setNote('');
        setPrintAfterPayment(false);
        loadCustomers();
        window.dispatchEvent(new CustomEvent('sales-updated'));
      } catch (err) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: err.message,
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false }),
        });
      }
    }
  };

  const handleDeleteCustomer = () => {
    if (!selectedCustomer) return;
    setDialogConfig({
      isOpen: true,
      title: tr('حذف زبون', 'Supprimer le client', 'Delete Customer'),
      message: tr(
        `هل أنت متأكد من حذف الزبون "${selectedCustomer.name}"؟`,
        `Voulez-vous vraiment supprimer le client « ${selectedCustomer.name} » ?`,
        `Are you sure you want to delete customer "${selectedCustomer.name}"?`
      ),
      type: 'DANGER',
      showCheckbox: true,
      checkboxLabel: tr(
        'حذف قسري (سيتم مسح جميع ديون ومبيعات هذا الزبون)',
        'Suppression forcée (efface tout l’historique de crédit du client)',
        'Force Delete (Will erase all sales and debt history for this customer)'
      ),
      onConfirm: async (isForced) => {
        if (window.electronAPI) {
          try {
            await window.electronAPI.deleteCustomer({ id: selectedCustomer.id, force: isForced, userId: user.id });
            setSelectedCustomer(null);
            loadCustomers();
            window.dispatchEvent(new CustomEvent('sales-updated'));
          } catch (err) {
            setDialogConfig({
              isOpen: true,
              title: tr('تنبيه', 'Information', 'Alert'),
              message: err.message,
              type: 'INFO',
              onConfirm: null,
            });
          }
        }
      },
    });
  };

  const filtered = useMemo(() => {
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.phone && c.phone.includes(searchTerm)) ||
        (c.customerNumber && c.customerNumber.toString() === searchTerm)
    );
  }, [customers, searchTerm]);

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Users className="w-6 h-6 text-brand-500" />
            {t('customers')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            {tr('إدارة الزبائن وتسجيل الكريدي والدفعات', 'Gestion des clients, crédits et versements', 'Manage customers, credit and payments')}
          </p>
        </div>
        <button
          onClick={() => openCustomerModal(null)}
          className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl font-medium shadow-md transition-colors flex items-center gap-2"
        >
          <Plus className="w-5 h-5" />
          {t('new_customer')}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Customers List */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-4">
            <div className="relative flex-1">
              <Search className="w-5 h-5 absolute start-3 top-2.5 text-slate-400" />
              <input
                type="text"
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg ps-10 p-2.5 outline-none focus:border-brand-500 transition-colors"
                placeholder={t('search_customer')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto p-2 space-y-2">
            {filtered.map((customer) => (
              <div
                key={customer.id}
                onClick={() => setSelectedCustomer(customer)}
                className={`p-4 rounded-xl border cursor-pointer transition-colors flex justify-between items-center ${
                  selectedCustomer?.id === customer.id
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10'
                    : 'border-slate-100 dark:border-slate-700 hover:border-brand-300 dark:hover:border-slate-600'
                }`}
              >
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 text-lg flex items-center gap-2">
                    <span className="text-brand-500 font-mono text-sm">#{customer.customerNumber || customer.id}</span>
                    {customer.name}
                  </h3>
                  <p className="text-sm text-slate-500">{customer.phone || tr('بدون رقم', 'Sans téléphone', 'No phone')}</p>
                </div>
                <div className="text-end">
                  <p className="text-sm text-slate-500 mb-1">{t('total_debt')}</p>
                  <p className={`font-bold text-lg ${customer.totalDebt > 0 ? 'text-red-500' : 'text-green-500 dark:text-green-400'}`}>
                    {customer.totalDebt} {currency}
                  </p>
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="p-8 text-center text-slate-400">
                {tr('لم يتم إيجاد زبائن.', 'Aucun client trouvé.', 'No customers found.')}
              </div>
            )}
          </div>
        </div>

        {/* Selected Customer Panel */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 flex flex-col overflow-hidden">
          {selectedCustomer ? (
            <>
              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-slate-100 dark:border-slate-700 shrink-0">
                <div className="w-12 h-12 bg-brand-100 dark:bg-brand-500/20 text-brand-600 rounded-xl flex items-center justify-center shrink-0">
                  <Users className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-800 dark:text-white truncate">{selectedCustomer.name}</h2>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePrintCreditReceipt(selectedCustomer, 0, '')}
                        title={tr('طباعة كشف الرصيد (80 مم)', 'Imprimer relevé de crédit (80mm)', 'Print balance receipt')}
                        className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 rounded-lg transition-all"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openCustomerModal(selectedCustomer)}
                        title={tr('تعديل بيانات الزبون', 'Modifier le client', 'Edit customer')}
                        className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-all"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteCustomer}
                        className="p-1.5 text-red-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('total_debt')}:</span>
                    <span className={`font-black text-xl ${selectedCustomer.totalDebt > 0 ? 'text-red-500' : 'text-green-500'}`}>
                      {selectedCustomer.totalDebt} <span className="text-xs">{currency}</span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 mb-4 shrink-0">
                <button
                  onClick={() => {
                    setTransactionType('DEBT');
                    setShowTransactionModal(true);
                  }}
                  className="bg-red-500 hover:bg-red-600 text-white rounded-xl py-3 px-2 font-bold flex flex-col justify-center items-center gap-1 shadow-sm transition-all active:scale-[0.98]"
                >
                  <CreditCard className="w-5 h-5" />
                  <span className="text-[11px] text-center leading-tight">{t('add_debt')}</span>
                </button>
                <button
                  onClick={() => {
                    setTransactionType('PAYMENT');
                    setShowTransactionModal(true);
                  }}
                  className="bg-green-500 hover:bg-green-600 text-white rounded-xl py-3 px-2 font-bold flex flex-col justify-center items-center gap-1 shadow-sm transition-all active:scale-[0.98]"
                >
                  <HandCoins className="w-5 h-5" />
                  <span className="text-[11px] text-center leading-tight">{t('versement')}</span>
                </button>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 uppercase tracking-widest">
                  {tr('سجل المعاملات', 'Historique des transactions', 'Transaction History')}
                </h4>
                <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar pe-1">
                  {selectedCustomer.debts?.map((d) => {
                    const linkedSaleId = extractSaleIdFromNote(d.note);
                    return (
                      <div key={d.id} className="flex justify-between items-center text-sm border-b border-slate-100 dark:border-slate-700 pb-2.5 gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={d.type === 'DEBT' ? 'text-red-500 font-bold' : 'text-green-500 font-bold'}>
                              {d.type === 'DEBT' ? tr('كريدي', 'Crédit', 'Debt') : tr('تسديد', 'Versement', 'Payment')}
                            </span>
                            {d.createdAt && (
                              <span className="text-[11px] text-slate-400 font-mono">
                                {new Date(d.createdAt).toLocaleString(locale, {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <p className="text-xs text-slate-500 dark:text-slate-400">{d.note}</p>
                            {linkedSaleId && (
                              <button
                                type="button"
                                onClick={() => handleOpenLinkedSale(linkedSaleId)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-50 dark:bg-brand-500/15 hover:bg-brand-500 hover:text-white text-brand-600 dark:text-brand-400 text-[10px] font-black transition-colors"
                              >
                                <Receipt className="w-3 h-3" />
                                {tr(`عرض فاتورة #${linkedSaleId}`, `Voir Facture #${linkedSaleId}`, `View Sale #${linkedSaleId}`)}
                              </button>
                            )}
                          </div>
                        </div>
                        <span className="text-slate-700 dark:text-slate-200 font-mono font-bold shrink-0">
                          {Number(d.amount).toLocaleString()} {currency}
                        </span>
                      </div>
                    );
                  })}
                  {(!selectedCustomer.debts || selectedCustomer.debts.length === 0) && (
                    <p className="text-slate-400 text-xs text-center">
                      {tr('لا توجد عمليات مسجلة', 'Aucune opération enregistrée', 'No history found')}
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col justify-center items-center text-slate-400 text-center">
              <Users className="w-16 h-16 opacity-30 mb-4" />
              <p>
                {tr(
                  'يرجى اختيار زبون من القائمة لعرض تفاصيله وإدارة حساباته.',
                  'Sélectionnez un client dans la liste pour gérer ses crédits et versements.',
                  'Please select a customer from the list to view details and manage accounts.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      <Modal
        isOpen={showAddCustomer}
        onClose={() => {
          setShowAddCustomer(false);
          setEditingCustomer(null);
        }}
        title={editingCustomer ? tr('تعديل بيانات الزبون', 'Modifier le client', 'Edit Customer') : t('new_customer')}
        size="sm"
        footer={
          <button
            onClick={handleAddCustomer}
            className="w-full bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl shadow-lg active:scale-95 transition-all"
          >
            {editingCustomer ? tr('حفظ التعديلات', 'Enregistrer', 'Save Changes') : t('save')}
          </button>
        }
      >
        <form onSubmit={handleAddCustomer} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-500 mb-1 block uppercase tracking-wider">
              {tr('رقم الزبون الرقمي', 'N° Client', 'Customer Number')}
            </label>
            <input
              type="number"
              className={`w-full bg-slate-50/50 dark:bg-slate-900/50 border ${
                usedNumbers.includes(parseInt(newCustomer.customerNumber, 10)) &&
                parseInt(newCustomer.customerNumber, 10) !== editingCustomer?.customerNumber
                  ? 'border-red-500'
                  : 'border-slate-200 dark:border-slate-700'
              } rounded-2xl p-3 outline-none focus:border-brand-500 font-bold`}
              value={newCustomer.customerNumber}
              onChange={(e) => setNewCustomer({ ...newCustomer, customerNumber: e.target.value })}
              placeholder="1, 2, 3..."
            />
            {usedNumbers.includes(parseInt(newCustomer.customerNumber, 10)) &&
              parseInt(newCustomer.customerNumber, 10) !== editingCustomer?.customerNumber && (
                <p className="text-[10px] text-red-500 mt-1 font-bold">
                  {tr('هذا الرقم مستخدم لزبون آخر', 'Ce numéro est déjà utilisé', 'This number is already assigned')}
                </p>
              )}
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 mb-1 block uppercase tracking-wider">{t('customer_name')}</label>
            <input
              required
              type="text"
              placeholder={t('customer_name')}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500 font-medium"
              value={newCustomer.name}
              onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 mb-1 block uppercase tracking-wider">{t('phone')}</label>
            <input
              type="text"
              placeholder={t('phone')}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500"
              value={newCustomer.phone}
              onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Transaction Modal */}
      <Modal
        isOpen={showTransactionModal}
        onClose={() => setShowTransactionModal(false)}
        title={transactionType === 'DEBT' ? t('add_debt') : t('versement')}
        size="sm"
        footer={
          <button
            onClick={handleTransaction}
            className={`w-full text-white font-bold py-3 rounded-xl shadow-lg active:scale-95 transition-all ${
              transactionType === 'DEBT' ? 'bg-red-500 hover:bg-red-600' : 'bg-green-500 hover:bg-green-600'
            }`}
          >
            {t('confirm')}
          </button>
        }
      >
        <form onSubmit={handleTransaction} className="space-y-4">
          <div className="text-center p-3 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl mb-2">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">
              {tr('الزبون المختار', 'Client sélectionné', 'Current Customer')}
            </p>
            <h4 className="font-bold text-slate-800 dark:text-white text-lg">{selectedCustomer?.name}</h4>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                {tr('المبلغ', 'Montant', 'Amount')} ({currency})
              </label>
              {transactionType === 'PAYMENT' && selectedCustomer?.totalDebt > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(selectedCustomer.totalDebt))}
                  className="px-2.5 py-1 rounded-lg bg-green-50 dark:bg-green-500/15 hover:bg-green-500 hover:text-white text-green-700 dark:text-green-300 text-[11px] font-black transition-colors"
                >
                  {tr(`تسديد الكل (${selectedCustomer.totalDebt.toLocaleString()})`, `Tout solder (${selectedCustomer.totalDebt.toLocaleString()})`, `Pay Full (${selectedCustomer.totalDebt.toLocaleString()})`)}
                </button>
              )}
            </div>
            <input
              required
              type="number"
              autoFocus
              placeholder="0.00"
              className={`w-full text-center text-3xl font-bold bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none transition-all ${
                transactionType === 'DEBT' ? 'focus:border-red-500 text-red-500' : 'focus:border-green-500 text-green-500'
              }`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
              {tr('ملاحظة (اختياري)', 'Remarque (optionnel)', 'Note (Optional)')}
            </label>
            <input
              type="text"
              placeholder="..."
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          {transactionType === 'PAYMENT' && (
            <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printAfterPayment}
                onChange={(e) => setPrintAfterPayment(e.target.checked)}
                className="w-4 h-4 accent-green-500"
              />
              <Printer className="w-4 h-4 text-green-600" />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {tr('طباعة وصل التسديد تلقائياً (80 مم)', 'Imprimer le reçu de versement (80mm)', 'Print payment receipt (80mm)')}
              </span>
            </label>
          )}
        </form>
      </Modal>

      {/* Linked Sale Details Modal (Click Facture #N directly from Customer Debt History!) */}
      <Modal
        isOpen={!!viewingSale}
        onClose={() => setViewingSale(null)}
        title={
          viewingSale ? (
            <span className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-brand-500" />
              {t('sale_id')} #{viewingSale.id}
            </span>
          ) : (
            ''
          )
        }
        size="md"
        footer={
          viewingSale && (
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('trigger-print', { detail: { data: viewingSale } }))
              }
              className="w-full bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl shadow-md flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4" />
              {tr('إعادة طباعة التذكرة', 'Réimprimer le ticket', 'Reprint Receipt')}
            </button>
          )
        }
      >
        {viewingSale && (
          <div className="space-y-3">
            <p className="text-xs text-slate-400 font-mono">
              {new Date(viewingSale.createdAt).toLocaleString(locale)}
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar">
              {(viewingSale.items || []).map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="flex justify-between items-center p-2.5 rounded-xl border border-slate-100 dark:border-slate-700 text-sm"
                >
                  <div>
                    <p className="font-bold text-slate-800 dark:text-white">
                      {item.product?.name || item.productName || tr('منتج', 'Article', 'Item')}
                    </p>
                    <p className="text-xs text-slate-400 font-mono">
                      {item.quantity} × {Number(item.unitPrice).toLocaleString()} {currency}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-brand-600 dark:text-brand-400">
                    {Number(item.subtotal).toLocaleString()} {currency}
                  </span>
                </div>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center font-black text-lg">
              <span>{t('total')}</span>
              <span className="font-mono text-brand-600 dark:text-brand-400">
                {Number(viewingSale.totalAmount).toLocaleString()} {currency}
              </span>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={dialogConfig.isOpen}
        onClose={() => setDialogConfig({ ...dialogConfig, isOpen: false })}
        onConfirm={dialogConfig.onConfirm}
        title={dialogConfig.title}
        message={dialogConfig.message}
        type={dialogConfig.type}
        showCheckbox={dialogConfig.showCheckbox}
        checkboxLabel={dialogConfig.checkboxLabel}
      />
    </div>
  );
}
