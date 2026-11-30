import { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  Printer,
  Store,
  Save,
  FileText,
  Percent,
  Database,
  Image,
  Users,
  Trash2,
  Lock,
  RefreshCw,
  Barcode,
  ReceiptText,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function SettingsView() {
  const { t, tr, locale, user, refreshSettings } = useAppContext();

  // Store Settings (DB Backed)
  const [storeName, setStoreName] = useState('Dz POS Pro');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [footerNote, setFooterNote] = useState('');
  const [tva, setTva] = useState(19);
  const [enableTva, setEnableTva] = useState(false);
  const [printerType, setPrinterType] = useState('80mm');
  const [receiptPrinter, setReceiptPrinter] = useState('');
  const [barcodePrinter, setBarcodePrinter] = useState('');
  const [storeLogo, setStoreLogo] = useState('');
  const [autoBackupPath, setAutoBackupPath] = useState('');
  const [lastBackupDate, setLastBackupDate] = useState(null);

  // Installed OS Printers
  const [printers, setPrinters] = useState([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);

  // UI State
  const [showSuccess, setShowSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [users, setUsers] = useState([]);
  const [newPassword, setNewPassword] = useState('');
  const [passSuccess, setPassSuccess] = useState(false);

  // Staff Creation State
  const [staffUser, setStaffUser] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [staffRole, setStaffRole] = useState('CASHIER');

  const loadPrinters = useCallback(async () => {
    if (!window.electronAPI?.getPrinters) return;
    setLoadingPrinters(true);
    try {
      const list = await window.electronAPI.getPrinters();
      setPrinters(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('Failed to load printers:', err);
    } finally {
      setLoadingPrinters(false);
    }
  }, []);

  const loadSettings = async () => {
    if (window.electronAPI) {
      try {
        const data = await window.electronAPI.getStoreSettings();
        if (data) {
          setStoreName(data.storeName || 'Dz POS Pro');
          setStorePhone(data.storePhone || '');
          setStoreAddress(data.storeAddress || '');
          setFooterNote(data.footerNote || '');
          setTva(data.tva ?? 19);
          setEnableTva(!!data.enableTva);
          setPrinterType(data.printerType || '80mm');
          setReceiptPrinter(data.receiptPrinter || '');
          setBarcodePrinter(data.barcodePrinter || '');
          setStoreLogo(data.storeLogo || '');
          setAutoBackupPath(data.autoBackupPath || '');
          setLastBackupDate(data.lastBackupDate || null);
        }
      } catch (err) {
        console.error('Load Settings Error:', err);
      }
    }
  };

  const fetchUsers = async () => {
    if (window.electronAPI) {
      const list = await window.electronAPI.getUsers();
      setUsers(list);
    }
  };

  useEffect(() => {
    loadSettings();
    fetchUsers();
    loadPrinters();
  }, [loadPrinters]);

  const handleLogoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setStoreLogo(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI) {
      setIsSaving(true);
      try {
        const tvaValue = parseFloat(tva);
        await window.electronAPI.updateStoreSettings({
          storeName,
          storePhone,
          storeAddress,
          footerNote,
          tva: isNaN(tvaValue) ? 0 : tvaValue,
          enableTva,
          printerType,
          receiptPrinter,
          barcodePrinter,
          storeLogo,
          autoBackupPath,
        });
        await refreshSettings();
        setShowSuccess(true);
      } catch (err) {
        console.error('Save Settings Error:', err);
        alert(
          tr(
            'فشل حفظ الإعدادات: ' + err.message,
            'Échec de l’enregistrement : ' + err.message,
            'Failed to save settings: ' + err.message
          )
        );
      } finally {
        setIsSaving(false);
      }
    }
  };

  const handleTestReceiptPrint = () => {
    window.dispatchEvent(
      new CustomEvent('trigger-print', {
        detail: {
          deviceName: receiptPrinter,
          data: {
            id: 'TEST',
            createdAt: new Date().toISOString(),
            paymentType: 'CASH',
            totalAmount: 250,
            receivedAmount: 500,
            changeAmount: 250,
            items: [
              { product: { name: 'Article Test 1' }, quantity: 2, unitPrice: 100, subtotal: 200 },
              { product: { name: 'Article Test 2' }, quantity: 1, unitPrice: 50, subtotal: 50 },
            ],
          },
        },
      })
    );
  };

  const handleTestBarcodePrint = () => {
    window.dispatchEvent(
      new CustomEvent('trigger-barcode-print', {
        detail: {
          deviceName: barcodePrinter,
          copies: 1,
          data: {
            name: 'TEST BARCODE 40x30',
            barcode: '6130640000727',
            sellingPrice: 120,
          },
        },
      })
    );
  };

  const handleUpdatePassword = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI && newPassword) {
      await window.electronAPI.updateUserPassword({ id: user.id, password: newPassword });
      setNewPassword('');
      setPassSuccess(true);
      setTimeout(() => setPassSuccess(false), 3000);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 overflow-y-auto">
      <div className="mb-6 select-none">
        <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
          <Settings className="w-6 h-6 text-brand-500" />
          {t('settings')}
        </h1>
        <p className="text-slate-500 dark:text-slate-400">
          {tr(
            'تخصيص معلومات المحل وتفضيلات الطابعات (محفوظة في النظام)',
            'Personnaliser le magasin et configurer les deux imprimantes',
            'Customize store info and dual-printer settings'
          )}
        </p>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl">
        <form onSubmit={handleSave} className="space-y-6">
          {/* Store Info */}
          <div className="space-y-4">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
              <Store className="w-5 h-5 text-brand-500" />
              {tr('معلومات المتجر', 'Informations du magasin', 'Store Information')}
            </h3>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t('store_name')}</label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{t('phone')}</label>
              <input
                type="text"
                value={storePhone}
                onChange={(e) => setStorePhone(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {tr('عنوان المحل', 'Adresse du magasin', 'Shop Address')}
              </label>
              <input
                type="text"
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {tr('شعار المتجر (Logo)', 'Logo du magasin', 'Store Logo')}
              </label>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden">
                  {storeLogo ? (
                    <img src={storeLogo} alt="Logo" className="w-full h-full object-contain" />
                  ) : (
                    <Image className="w-8 h-8 text-slate-300" />
                  )}
                </div>
                <label className="px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl cursor-pointer transition-colors text-sm font-bold">
                  {tr('تغيير الشعار', 'Changer le logo', 'Change Logo')}
                  <input type="file" accept="image/*" onChange={handleLogoChange} className="hidden" />
                </label>
                {storeLogo && (
                  <button
                    type="button"
                    onClick={() => setStoreLogo('')}
                    className="text-red-500 text-xs font-bold hover:underline"
                  >
                    {tr('حذف الشعار', 'Supprimer', 'Remove')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Receipt Customization */}
          <div className="space-y-4 pt-4">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
              <FileText className="w-5 h-5 text-brand-500" />
              {tr('تخصيص التذكرة والضريبة', 'Personnalisation du ticket & TVA', 'Receipt & Tax Customization')}
            </h3>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {tr('ملاحظة أسفل التذكرة', 'Message de pied de ticket', 'Footer Note')}
              </label>
              <textarea
                rows="2"
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>

            <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
              <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300">
                  {tr('تفعيل نظام الضرائب (TVA)', 'Activer la TVA', 'Enable Tax System (VAT)')}
                </label>
                <p className="text-xs text-slate-400">
                  {tr(
                    'إضافة نسبة الضريبة تلقائياً لكل المبيعات',
                    'Ajouter automatiquement la TVA sur les ventes',
                    'Automatically add VAT percentage to all sales'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnableTva(!enableTva)}
                className={`w-12 h-6 rounded-full transition-colors relative ${
                  enableTva ? 'bg-brand-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <div
                  className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${
                    enableTva ? 'end-1' : 'start-1'
                  }`}
                />
              </button>
            </div>

            <div className={`max-w-[200px] transition-opacity ${enableTva ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Percent className="w-4 h-4" />
                {tr('نسبة الضريبة (TVA %)', 'Taux de TVA (%)', 'Tax %')}
              </label>
              <input
                type="number"
                value={tva}
                onChange={(e) => setTva(e.target.value)}
                disabled={!enableTva}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {/* Dual Printers Settings */}
          <div className="space-y-4 pt-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-2">
              <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
                <Printer className="w-5 h-5 text-brand-500" />
                {tr('إعدادات الطابعات (تذاكر + باركود)', 'Configuration des Imprimantes (Tickets + Code-barres)', 'Dual Printer Configuration')}
              </h3>
              <button
                type="button"
                onClick={loadPrinters}
                disabled={loadingPrinters}
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPrinters ? 'animate-spin' : ''}`} />
                {tr('تحديث الطابعات', 'Actualiser', 'Refresh')}
              </button>
            </div>

            {/* 1. Receipt Printer Card */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-white">
                  <ReceiptText className="w-5 h-5 text-brand-500" />
                  <span>{t('receipt_printer')}</span>
                </div>
                <button
                  type="button"
                  onClick={handleTestReceiptPrint}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400 hover:bg-brand-500/20 transition-colors"
                >
                  {tr('طباعة تجريبية', 'Test Ticket', 'Test Print')}
                </button>
              </div>

              <div>
                <select
                  value={receiptPrinter}
                  onChange={(e) => setReceiptPrinter(e.target.value)}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-brand-500"
                >
                  <option value="">
                    {tr('الطابعة الافتراضية للنظام (Windows)', 'Imprimante par défaut (Système)', 'System Default Printer')}
                  </option>
                  {printers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName || p.name} {p.isDefault ? `(${tr('افتراضية', 'Par défaut', 'Default')})` : ''}
                    </option>
                  ))}
                  {receiptPrinter && !printers.some((p) => p.name === receiptPrinter) && (
                    <option value={receiptPrinter}>
                      {receiptPrinter} ({tr('غير متصلة حالياً', 'Hors ligne', 'Offline')})
                    </option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  {t('printer_type')}
                </label>
                <div className="flex gap-3">
                  <label
                    className={`flex-1 p-3 rounded-xl border-2 cursor-pointer flex justify-center items-center font-bold text-sm ${
                      printerType === '80mm'
                        ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10 text-brand-600'
                        : 'border-slate-200 dark:border-slate-700 hover:border-brand-300 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="radio"
                      value="80mm"
                      checked={printerType === '80mm'}
                      onChange={(e) => setPrinterType(e.target.value)}
                      className="hidden"
                    />
                    80mm
                  </label>
                  <label
                    className={`flex-1 p-3 rounded-xl border-2 cursor-pointer flex justify-center items-center font-bold text-sm ${
                      printerType === '58mm'
                        ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10 text-brand-600'
                        : 'border-slate-200 dark:border-slate-700 hover:border-brand-300 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <input
                      type="radio"
                      value="58mm"
                      checked={printerType === '58mm'}
                      onChange={(e) => setPrinterType(e.target.value)}
                      className="hidden"
                    />
                    58mm
                  </label>
                </div>
              </div>
            </div>

            {/* 2. Barcode Label Printer Card */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-white">
                  <Barcode className="w-5 h-5 text-brand-500" />
                  <span>{t('barcode_printer')}</span>
                </div>
                <button
                  type="button"
                  onClick={handleTestBarcodePrint}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400 hover:bg-brand-500/20 transition-colors"
                >
                  {tr('طباعة ملصق تجريبي', 'Test Étiquette', 'Test Label')}
                </button>
              </div>

              <select
                value={barcodePrinter}
                onChange={(e) => setBarcodePrinter(e.target.value)}
                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-brand-500"
              >
                <option value="">
                  {tr('الطابعة الافتراضية للنظام (Windows)', 'Imprimante par défaut (Système)', 'System Default Printer')}
                </option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name} {p.isDefault ? `(${tr('افتراضية', 'Par défaut', 'Default')})` : ''}
                  </option>
                ))}
                {barcodePrinter && !printers.some((p) => p.name === barcodePrinter) && (
                  <option value={barcodePrinter}>
                    {barcodePrinter} ({tr('غير متصلة حالياً', 'Hors ligne', 'Offline')})
                  </option>
                )}
              </select>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  'حجم الملصق الحراري: 40×30 مم — تعمل الطابعتان بشكل مستقل في نفس الوقت دون تغيير الإعدادات.',
                  'Format étiquette thermique : 40×30 mm — Les deux imprimantes fonctionnent simultanément et indépendamment.',
                  'Thermal sticker format: 40×30mm — Both receipt and barcode printers work simultaneously and independently.'
                )}
              </p>
            </div>
          </div>

          <div className="pt-4">
            <button
              type="submit"
              disabled={isSaving}
              className={`w-full ${
                isSaving ? 'bg-slate-400 cursor-not-allowed' : 'bg-brand-500 hover:bg-brand-600'
              } text-white py-4 rounded-xl font-bold text-lg flex items-center justify-center gap-2 transition-transform active:scale-95`}
            >
              {isSaving ? (
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" />
              ) : (
                <Save className="w-5 h-5" />
              )}
              {isSaving ? tr('جاري الحفظ...', 'Enregistrement...', 'Saving...') : t('save_settings')}
            </button>
          </div>
        </form>
      </div>

      {/* Auto Backup */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl mt-8">
        <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2 mb-4">
          <Database className="w-5 h-5 text-brand-500" />
          {t('data_management')}
        </h3>

        <div className="space-y-6">
          <div className="p-5 bg-blue-50 dark:bg-blue-500/5 rounded-xl border border-blue-100 dark:border-blue-500/20 space-y-4">
            <div>
              <p className="font-bold text-blue-800 dark:text-blue-300">
                {tr('النسخ الاحتياطي التلقائي (محلي / USB)', 'Sauvegarde automatique (Locale / Clé USB)', 'Automated Backup')}
              </p>
              <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                {tr(
                  'اختر مجلداً (مثل فلاش ديسك أو قرص D) ليقوم النظام بحفظ نسخة يومية تلقائياً.',
                  'Sélectionnez un dossier (ex. clé USB ou disque D) pour une sauvegarde quotidienne automatique.',
                  'Select a folder (like USB drive or Google Drive folder) for daily auto-backups.'
                )}
              </p>
            </div>

            <div className="flex gap-2 items-center">
              <input
                type="text"
                readOnly
                value={autoBackupPath}
                placeholder={tr('لم يتم تحديد مسار...', 'Aucun dossier sélectionné...', 'No path selected...')}
                className="flex-1 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-2.5 text-sm text-slate-700 dark:text-slate-300 outline-none font-mono"
              />
              <button
                type="button"
                onClick={async () => {
                  const folder = await window.electronAPI.selectBackupFolder();
                  if (folder) setAutoBackupPath(folder);
                }}
                className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2.5 rounded-lg text-sm font-bold transition-colors"
              >
                {tr('تحديد مجلد', 'Parcourir', 'Browse')}
              </button>
              {autoBackupPath && (
                <button
                  type="button"
                  onClick={() => setAutoBackupPath('')}
                  className="bg-red-100 hover:bg-red-200 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-3 py-2.5 rounded-lg text-sm font-bold transition-colors"
                >
                  {tr('إلغاء', 'Effacer', 'Clear')}
                </button>
              )}
            </div>

            {lastBackupDate && (
              <p className="text-xs font-bold text-green-600 dark:text-green-400 flex items-center gap-1">
                <Database className="w-3 h-3" />
                {tr('آخر نسخة تلقائية:', 'Dernière sauvegarde :', 'Last auto-backup at:')}{' '}
                {new Date(lastBackupDate).toLocaleString(locale)}
              </p>
            )}

            {autoBackupPath && (
              <p className="text-xs text-orange-500 dark:text-orange-400">
                *{' '}
                {tr(
                  'تأكد من الضغط على زر (حفظ الإعدادات) في الأعلى لتطبيق هذا المسار.',
                  'N’oubliez pas de cliquer sur « Enregistrer les paramètres » ci-dessus.',
                  "Don't forget to Save Settings above to apply this path."
                )}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Password Change */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl mt-8">
        <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2 mb-4">
          <Lock className="w-5 h-5 text-brand-500" />
          {tr('تغيير كلمة السر', 'Sécurité & Mot de passe', 'Security & Password')}
        </h3>
        <form onSubmit={handleUpdatePassword} className="space-y-4">
          <div className="flex gap-4">
            <input
              type="password"
              placeholder={tr('كلمة السر الجديدة', 'Nouveau mot de passe', 'New Password')}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 outline-none focus:border-brand-500"
            />
            <button type="submit" className="bg-brand-500 text-white px-6 py-2 rounded-xl font-bold">
              {t('save')}
            </button>
          </div>
          {passSuccess && (
            <p className="text-sm font-bold text-green-500">
              {tr('تم التحديث بنجاح', 'Mot de passe mis à jour', 'Updated successfully')}
            </p>
          )}
        </form>
      </div>

      {/* Staff Management */}
      {user?.role === 'ADMIN' && (
        <div className="space-y-8 mt-8 mb-10">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2 mb-6">
              <Users className="w-5 h-5 text-brand-500" />
              {tr('إدارة المستخدمين', 'Gestion des utilisateurs', 'Staff Accounts')}
            </h3>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (staffUser && staffPass && window.electronAPI) {
                  try {
                    await window.electronAPI.createUser({ username: staffUser, password: staffPass, role: staffRole });
                    setStaffUser('');
                    setStaffPass('');
                    fetchUsers();
                  } catch (err) {
                    alert(err.message);
                  }
                }
              }}
              className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700"
            >
              <input
                value={staffUser}
                onChange={(e) => setStaffUser(e.target.value)}
                placeholder={t('username')}
                required
                className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm"
              />
              <input
                value={staffPass}
                onChange={(e) => setStaffPass(e.target.value)}
                placeholder={t('password')}
                type="password"
                required
                className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value)}
                  className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 flex-1 text-sm"
                >
                  <option value="CASHIER">{tr('بائع / كاشير', 'Caissier', 'Cashier')}</option>
                  <option value="ADMIN">{tr('مدير', 'Admin', 'Admin')}</option>
                </select>
                <button type="submit" className="bg-brand-500 text-white px-4 py-2 rounded-lg font-bold">
                  +
                </button>
              </div>
            </form>

            <div className="space-y-3">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between p-3 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-xl"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center font-bold text-slate-500 text-xs">
                      {u.username[0].toUpperCase()}
                    </div>
                    <div>
                      <div className="font-bold text-slate-700 dark:text-slate-200 text-sm">{u.username}</div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase">
                        {u.role === 'ADMIN' ? tr('مدير', 'Admin', 'Admin') : tr('كاشير', 'Caissier', 'Cashier')}
                      </div>
                    </div>
                  </div>
                  {u.username !== 'admin' && (
                    <button
                      onClick={async () => {
                        if (confirm(tr('حذف هذا المستخدم؟', 'Supprimer cet utilisateur ?', 'Remove this user?'))) {
                          await window.electronAPI.deleteUser(u.id);
                          fetchUsers();
                        }
                      }}
                      className="p-2 text-red-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showSuccess}
        onClose={() => setShowSuccess(false)}
        title={tr('تم الحفظ', 'Enregistré', 'Saved')}
        message={tr(
          'تم تحديث إعدادات المتجر والطابعات بنجاح.',
          'Les paramètres du magasin et des imprimantes ont été enregistrés.',
          'Store and printer settings saved to database.'
        )}
        type="SUCCESS"
      />
    </div>
  );
}
