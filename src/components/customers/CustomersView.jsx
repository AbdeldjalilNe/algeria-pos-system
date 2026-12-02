import { useState, useEffect, useMemo } from 'react';
import { Users, CreditCard, Search, HandCoins, Plus, Trash2 } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';
import Modal from '../ui/Modal';

export default function CustomersView() {
  const { t, tr, currency, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [showTransactionModal, setShowTransactionModal] = useState(false);
  const [transactionType, setTransactionType] = useState('DEBT');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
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
        await window.electronAPI.createCustomer({
          name: newCustomer.name,
          phone: newCustomer.phone || null,
          customerNumber: parseInt(newCustomer.customerNumber, 10),
        });
        setShowAddCustomer(false);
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

  const handleTransaction = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI && selectedCustomer) {
      const amt = parseFloat(amount);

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
        await window.electronAPI.addCreditTransaction({
          customerId: selectedCustomer.id,
          amount: amt,
          type: transactionType,
          note: note || (transactionType === 'DEBT' ? tr('دين معلق', 'Crédit', 'Credit') : tr('تسديد دفعة', 'Versement', 'Payment')),
        });
        setShowTransactionModal(false);
        setAmount('');
        setNote('');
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
          onClick={() => setShowAddCustomer(true)}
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
                  <div className="flex justify-between items-center">
                    <h2 className="text-lg font-bold text-slate-800 dark:text-white truncate">{selectedCustomer.name}</h2>
                    <button
                      onClick={handleDeleteCustomer}
                      className="p-1.5 text-red-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
                  {selectedCustomer.debts?.map((d) => (
                    <div key={d.id} className="flex justify-between items-center text-sm border-b border-slate-100 dark:border-slate-700 pb-2">
                      <div>
                        <span className={d.type === 'DEBT' ? 'text-red-500 font-bold' : 'text-green-500 font-bold'}>
                          {d.type === 'DEBT' ? tr('كريدي', 'Crédit', 'Debt') : tr('تسديد', 'Versement', 'Payment')}
                        </span>
                        <p className="text-xs text-slate-400">{d.note}</p>
                      </div>
                      <span className="text-slate-600 dark:text-slate-300 font-mono">
                        {d.amount} {currency}
                      </span>
                    </div>
                  ))}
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

      {/* Add Customer Modal */}
      <Modal
        isOpen={showAddCustomer}
        onClose={() => setShowAddCustomer(false)}
        title={t('new_customer')}
        size="sm"
        footer={
          <button
            onClick={handleAddCustomer}
            className="w-full bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl shadow-lg active:scale-95 transition-all"
          >
            {t('save')}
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
                usedNumbers.includes(parseInt(newCustomer.customerNumber, 10))
                  ? 'border-red-500'
                  : 'border-slate-200 dark:border-slate-700'
              } rounded-2xl p-3 outline-none focus:border-brand-500 font-bold`}
              value={newCustomer.customerNumber}
              onChange={(e) => setNewCustomer({ ...newCustomer, customerNumber: e.target.value })}
              placeholder="1, 2, 3..."
            />
            {usedNumbers.includes(parseInt(newCustomer.customerNumber, 10)) && (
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
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
              {tr('المبلغ', 'Montant', 'Amount')} ({currency})
            </label>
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
        </form>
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
