import { useState, useEffect, useMemo } from 'react';
import { Truck, PackagePlus, Search, Plus, HandCoins, Trash2 } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';
import Modal from '../ui/Modal';

export default function SuppliersView() {
  const { t, tr, currency, locale, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);

  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [showVersementModal, setShowVersementModal] = useState(false);

  const [amount, setAmount] = useState('');
  const [versementAmount, setVersementAmount] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paidStatus, setPaidStatus] = useState('UNPAID');
  const [paidAmount, setPaidAmount] = useState('');

  const [newSupplier, setNewSupplier] = useState({ name: '', phone: '' });
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false, title: '', message: '', type: 'INFO', onConfirm: null });

  const loadSuppliers = async () => {
    if (window.electronAPI) {
      try {
        const data = await window.electronAPI.getSuppliers();
        const enriched = data.map((s) => {
          const totalUnpaid = s.purchases.reduce((sum, p) => sum + (p.totalAmount - p.paidAmount), 0);
          return { ...s, totalUnpaid };
        });
        setSuppliers(enriched);
        if (selectedSupplier) {
          setSelectedSupplier(enriched.find((s) => s.id === selectedSupplier.id) || null);
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  useEffect(() => {
    loadSuppliers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddSupplier = async (e) => {
    if (e) e.preventDefault();

    if (newSupplier.phone && !validateAlgerianPhone(newSupplier.phone)) {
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
        await window.electronAPI.createSupplier({
          name: newSupplier.name,
          phone: newSupplier.phone || null,
        });
        setShowAddSupplier(false);
        setNewSupplier({ name: '', phone: '' });
        loadSuppliers();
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

  const handleAddPurchase = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI && selectedSupplier) {
      const total = parseFloat(amount);
      let paid = 0;
      if (paidStatus === 'PAID') paid = total;
      else if (paidStatus === 'PARTIAL') paid = parseFloat(paidAmount);

      await window.electronAPI.addPurchase({
        supplierId: parseInt(selectedSupplier.id, 10),
        totalAmount: total,
        paidAmount: paid,
        status: paidStatus,
        invoiceNumber: invoiceNumber || null,
      });

      setShowPurchaseModal(false);
      setAmount('');
      setPaidAmount('');
      setPaidStatus('UNPAID');
      setInvoiceNumber('');
      loadSuppliers();
    }
  };

  const handleSubmitVersement = async () => {
    const amt = parseFloat(versementAmount);
    if (!versementAmount || isNaN(amt) || amt <= 0) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: tr('يرجى إدخال مبلغ صحيح', 'Veuillez saisir un montant valide', 'Please enter a valid amount'),
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false }),
      });
      return;
    }

    if (amt > selectedSupplier.totalUnpaid) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: tr(
          `المبلغ المدفوع (${amt} دج) يتجاوز إجمالي مستحقات المورد (${selectedSupplier.totalUnpaid} دج)`,
          `Le montant (${amt} DA) dépasse le reste à payer (${selectedSupplier.totalUnpaid} DA)`,
          `Payment (${amt} DZD) exceeds supplier's total unpaid (${selectedSupplier.totalUnpaid} DZD)`
        ),
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false }),
      });
      return;
    }

    if (window.electronAPI && selectedSupplier) {
      try {
        await window.electronAPI.addPurchase({
          supplierId: parseInt(selectedSupplier.id, 10),
          totalAmount: 0,
          paidAmount: amt,
          status: 'PAYMENT',
        });

        setShowVersementModal(false);
        setVersementAmount('');
        loadSuppliers();

        setDialogConfig({
          isOpen: true,
          title: t('success'),
          message: tr(
            'تم تسجيل التسديد بنجاح وتحديث حساب المورد.',
            'Versement enregistré et compte fournisseur mis à jour.',
            'Payment recorded and supplier account updated.'
          ),
          type: 'SUCCESS',
          onConfirm: null,
        });
      } catch {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: tr(
            'حدث خطأ أثناء التسديد.',
            'Une erreur est survenue lors du versement.',
            'An error occurred during payment.'
          ),
          type: 'DANGER',
          onConfirm: null,
        });
      }
    }
  };

  const handleDeleteSupplier = () => {
    if (!selectedSupplier) return;
    setDialogConfig({
      isOpen: true,
      title: tr('حذف مورد', 'Supprimer le fournisseur', 'Delete Supplier'),
      message: tr(
        `هل أنت متأكد من حذف المورد "${selectedSupplier.name}"؟`,
        `Voulez-vous vraiment supprimer le fournisseur « ${selectedSupplier.name} » ?`,
        `Are you sure you want to delete supplier "${selectedSupplier.name}"?`
      ),
      type: 'DANGER',
      showCheckbox: true,
      checkboxLabel: tr(
        'حذف قسري (سيتم مسح جميع فواتير هذا المورد)',
        'Suppression forcée (efface tout l’historique des achats)',
        'Force Delete (Will erase all purchase history for this supplier)'
      ),
      onConfirm: async (isForced) => {
        if (window.electronAPI) {
          try {
            await window.electronAPI.deleteSupplier({ id: selectedSupplier.id, force: isForced, userId: user.id });
            setSelectedSupplier(null);
            loadSuppliers();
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
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (s.phone && s.phone.includes(searchTerm))
    );
  }, [suppliers, searchTerm]);

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Truck className="w-6 h-6 text-brand-500" />
            {t('suppliers')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            {tr(
              'إدارة الموردين وتسجيل فواتير المشتريات (Bons de Livraison)',
              'Gestion des fournisseurs et bons de livraison (BL)',
              'Manage suppliers and purchase invoices (Bons de Livraison)'
            )}
          </p>
        </div>
        <button
          onClick={() => setShowAddSupplier(true)}
          className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl font-medium shadow-md transition-colors flex items-center gap-2"
        >
          <Plus className="w-5 h-5" />
          {t('new_supplier')}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Suppliers List */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-4">
            <div className="relative flex-1">
              <Search className="w-5 h-5 absolute start-3 top-2.5 text-slate-400" />
              <input
                type="text"
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg ps-10 p-2.5 outline-none focus:border-brand-500 transition-colors"
                placeholder={tr('ابحث عن مورد بالاسم...', 'Rechercher un fournisseur...', 'Search for a supplier...')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto p-2 space-y-2">
            {filtered.map((supplier) => (
              <div
                key={supplier.id}
                onClick={() => setSelectedSupplier(supplier)}
                className={`p-4 rounded-xl border cursor-pointer transition-colors flex justify-between items-center ${
                  selectedSupplier?.id === supplier.id
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10'
                    : 'border-slate-100 dark:border-slate-700 hover:border-brand-300 dark:hover:border-slate-600'
                }`}
              >
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 text-lg">{supplier.name}</h3>
                  <p className="text-sm text-slate-500">{supplier.phone || tr('بدون رقم', 'Sans téléphone', 'No phone')}</p>
                </div>
                <div className="text-end">
                  <p className="text-sm text-slate-500 mb-1">{t('unpaid_purchases')}</p>
                  <p className={`font-bold text-lg ${supplier.totalUnpaid > 0 ? 'text-red-500' : 'text-green-500 dark:text-green-400'}`}>
                    {supplier.totalUnpaid} {currency}
                  </p>
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="p-8 text-center text-slate-400">
                {tr('لم يتم إيجاد موردين.', 'Aucun fournisseur trouvé.', 'No suppliers found.')}
              </div>
            )}
          </div>
        </div>

        {/* Selected Supplier Panel */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 flex flex-col overflow-hidden">
          {selectedSupplier ? (
            <>
              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-slate-100 dark:border-slate-700 shrink-0">
                <div className="w-12 h-12 bg-brand-100 dark:bg-brand-500/20 text-brand-600 rounded-xl flex items-center justify-center shrink-0">
                  <Truck className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-center">
                    <h2 className="text-lg font-bold text-slate-800 dark:text-white truncate">{selectedSupplier.name}</h2>
                    <button
                      onClick={handleDeleteSupplier}
                      className="p-1.5 text-red-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('unpaid_purchases')}:</span>
                    <span className="text-red-500 font-black text-xl">
                      {selectedSupplier.totalUnpaid} <span className="text-xs">{currency}</span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 mb-4 shrink-0">
                <button
                  onClick={() => {
                    const randomBL = 'BL-' + Math.random().toString(36).substring(2, 8).toUpperCase();
                    setInvoiceNumber(randomBL);
                    setShowPurchaseModal(true);
                  }}
                  className="bg-brand-500 hover:bg-brand-600 text-white rounded-xl py-3 px-2 font-bold flex flex-col justify-center items-center gap-1 shadow-sm transition-all active:scale-[0.98]"
                >
                  <PackagePlus className="w-5 h-5" />
                  <span className="text-[11px] text-center leading-tight">{t('new_purchase')}</span>
                </button>
                <button
                  onClick={() => setShowVersementModal(true)}
                  className="bg-green-500 hover:bg-green-600 text-white rounded-xl py-3 px-2 font-bold flex flex-col justify-center items-center gap-1 shadow-sm transition-all active:scale-[0.98]"
                >
                  <HandCoins className="w-5 h-5" />
                  <span className="text-[11px] text-center leading-tight">{t('payment_to_supplier')}</span>
                </button>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 uppercase tracking-widest">
                  {tr('سجل المعاملات', 'Historique des achats', 'Transaction History')}
                </h4>
                <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar pe-1">
                  {selectedSupplier.purchases?.map((p) => (
                    <div key={p.id} className="flex justify-between items-center text-sm border-b border-slate-100 dark:border-slate-700 pb-2">
                      {p.status === 'PAYMENT' ? (
                        <span className="text-green-500 font-bold">
                          {tr('تسديد دفعة (Versement)', 'Versement fournisseur', 'Versement Payment')}
                        </span>
                      ) : (
                        <div>
                          <span className="text-slate-800 dark:text-white font-bold">
                            {tr(
                              `فاتورة بقيمة ${p.totalAmount} دج`,
                              `Facture : ${p.totalAmount} DA`,
                              `Invoice: ${p.totalAmount} DZD`
                            )}
                          </span>
                          {p.invoiceNumber && <div className="text-xs text-brand-500 font-mono mt-0.5">BL: {p.invoiceNumber}</div>}
                          <div className="flex gap-2 text-xs mt-1">
                            {p.status === 'PAID' && (
                              <span className="text-green-500">{tr('مدفوعة كلياً', 'Payée', 'Fully Paid')}</span>
                            )}
                            {p.status === 'UNPAID' && (
                              <span className="text-red-500">{tr('غير مدفوعة (كريدي)', 'Impayée (Crédit)', 'Unpaid (Credit)')}</span>
                            )}
                            {p.status === 'PARTIAL' && (
                              <span className="text-orange-500">
                                {tr(
                                  `مدفوع جزئياً: ${p.paidAmount} دج`,
                                  `Partiel : ${p.paidAmount} DA`,
                                  `Partial: ${p.paidAmount} DZD`
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      <span className="text-slate-400 text-xs text-end">
                        {p.status === 'PAYMENT' ? (
                          <span className="text-green-500 ms-3 font-bold">
                            {p.paidAmount} {currency}
                          </span>
                        ) : (
                          <span className="ms-2">{new Date(p.createdAt).toLocaleDateString(locale)}</span>
                        )}
                      </span>
                    </div>
                  ))}
                  {(!selectedSupplier.purchases || selectedSupplier.purchases.length === 0) && (
                    <p className="text-slate-400 text-xs text-center">
                      {tr('لا توجد عمليات شراء مع هذا المورد', 'Aucun achat enregistré', 'No purchase history')}
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col justify-center items-center text-slate-400 text-center space-y-4">
              <Truck className="w-16 h-16 opacity-30" />
              <p>
                {tr(
                  'يرجى اختيار مورد من القائمة لعرض السجل وإضافة فاتورة شراء.',
                  'Sélectionnez un fournisseur dans la liste pour consulter ses BL et versements.',
                  'Please select a supplier from the list to view history and add purchases.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Versement Modal */}
      <Modal
        isOpen={showVersementModal}
        onClose={() => setShowVersementModal(false)}
        title={t('payment_to_supplier')}
        size="sm"
        footer={
          <button
            onClick={handleSubmitVersement}
            className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-4 rounded-xl shadow-lg transition-all active:scale-95 flex justify-center items-center gap-2"
          >
            <HandCoins className="w-5 h-5" />
            {t('confirm')}
          </button>
        }
      >
        <div className="space-y-4">
          <div className="text-center p-3 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl mb-2">
            <p className="text-xs font-bold text-slate-400 tracking-widest uppercase mb-1">
              {tr('المورد المختار', 'Fournisseur sélectionné', 'Current Supplier')}
            </p>
            <h4 className="font-bold text-slate-800 dark:text-white text-lg">{selectedSupplier?.name}</h4>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
              {tr('المبلغ المدفوع', 'Montant versé', 'Amount Paid')} ({currency})
            </label>
            <input
              autoFocus
              type="number"
              className="w-full text-center text-3xl font-bold bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-green-500 text-green-500"
              value={versementAmount}
              onChange={(e) => setVersementAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSubmitVersement();
              }}
            />
          </div>
        </div>
      </Modal>

      {/* Add Supplier Modal */}
      <Modal
        isOpen={showAddSupplier}
        onClose={() => setShowAddSupplier(false)}
        title={t('new_supplier')}
        size="sm"
        footer={
          <button
            onClick={handleAddSupplier}
            className="w-full bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl shadow-lg active:scale-95 transition-all"
          >
            {t('save')}
          </button>
        }
      >
        <form onSubmit={handleAddSupplier} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-500 mb-1 block uppercase tracking-wider">{t('supplier_name')}</label>
            <input
              required
              type="text"
              placeholder={t('supplier_name')}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500 font-medium"
              value={newSupplier.name}
              onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 mb-1 block uppercase tracking-wider">{t('phone')}</label>
            <input
              type="text"
              placeholder={t('phone')}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500"
              value={newSupplier.phone}
              onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Purchase Modal */}
      <Modal
        isOpen={showPurchaseModal}
        onClose={() => setShowPurchaseModal(false)}
        title={tr('تسجيل فاتورة شراء', 'Nouvelle facture d’achat (BL)', 'New Purchase Invoice')}
        size="md"
        footer={
          <button
            onClick={handleAddPurchase}
            className="w-full bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl shadow-lg active:scale-95 transition-all"
          >
            {t('confirm')}
          </button>
        }
      >
        <form onSubmit={handleAddPurchase} className="space-y-4 text-start">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
              {tr('رقم الفاتورة (Bon de Livraison)', 'Numéro de facture (BL)', 'Invoice Number (BL)')}
            </label>
            <input
              type="text"
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500 font-mono"
              placeholder="BL-001"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
              {tr('مجموع الفاتورة الكلي', 'Montant total', 'Total Amount')} ({currency})
            </label>
            <input
              required
              type="number"
              className="w-full text-center text-2xl font-bold bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
              {tr('حالة الدفع', 'Statut du paiement', 'Payment Status')}
            </label>
            <div className="flex gap-2">
              <label
                className={`flex-1 text-center py-3 rounded-xl cursor-pointer border-2 font-bold text-sm transition-all ${
                  paidStatus === 'PAID'
                    ? 'bg-green-50/50 border-green-500 text-green-600 dark:bg-green-500/10 dark:text-green-400'
                    : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-brand-300'
                }`}
              >
                <input type="radio" value="PAID" checked={paidStatus === 'PAID'} onChange={() => setPaidStatus('PAID')} className="hidden" />
                {tr('خالصة', 'Payée', 'Paid')}
              </label>
              <label
                className={`flex-1 text-center py-3 rounded-xl cursor-pointer border-2 font-bold text-sm transition-all ${
                  paidStatus === 'UNPAID'
                    ? 'bg-red-50/50 border-red-500 text-red-600 dark:bg-red-500/10 dark:text-red-400'
                    : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-brand-300'
                }`}
              >
                <input type="radio" value="UNPAID" checked={paidStatus === 'UNPAID'} onChange={() => setPaidStatus('UNPAID')} className="hidden" />
                {tr('كريدي', 'Crédit', 'Credit')}
              </label>
              <label
                className={`flex-1 text-center py-3 rounded-xl cursor-pointer border-2 font-bold text-sm transition-all ${
                  paidStatus === 'PARTIAL'
                    ? 'bg-orange-50/50 border-orange-500 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400'
                    : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-brand-300'
                }`}
              >
                <input type="radio" value="PARTIAL" checked={paidStatus === 'PARTIAL'} onChange={() => setPaidStatus('PARTIAL')} className="hidden" />
                {tr('جزء', 'Partiel', 'Partial')}
              </label>
            </div>
          </div>

          {paidStatus === 'PARTIAL' && (
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">
                {tr('المبلغ المدفوع حالياً', 'Montant versé', 'Current Payment')} ({currency})
              </label>
              <input
                required
                type="number"
                className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 outline-none focus:border-brand-500 font-bold"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
              />
            </div>
          )}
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
