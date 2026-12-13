import { useState, useEffect, useCallback } from 'react';
import {
  Settings,
  Printer,
  Store,
  Save,
  FileText,
  Percent,
  Image,
  Users,
  Trash2,
  Lock,
  RefreshCw,
  Barcode,
  ReceiptText,
  KeyRound,
  ShieldCheck,
  Copy,
  Check,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';
import DataManagementPanel from './DataManagementPanel';

function formatLicenseKeyInput(raw) {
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

export default function SettingsView() {
  const { t, tr, user, refreshSettings, licenseStatus, refreshLicenseStatus, activateLicense } = useAppContext();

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
  const [backupIntervalMinutes, setBackupIntervalMinutes] = useState(60);
  const [lastBackupDate, setLastBackupDate] = useState(null);

  // Installed OS Printers
  const [printers, setPrinters] = useState([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);

  // UI State
  const [showSuccess, setShowSuccess] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [users, setUsers] = useState([]);
  const [newPassword, setNewPassword] = useState('');
  const [passSuccess, setPassSuccess] = useState(false);

  // Staff Creation State
  const [staffUser, setStaffUser] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [staffRole, setStaffRole] = useState('CASHIER');
  const [staffError, setStaffError] = useState('');

  // Offline License Activation State (Bottom Card)
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [licenseSubmitting, setLicenseSubmitting] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState(null); // { type: 'success' | 'error', text }
  const [copiedMachineId, setCopiedMachineId] = useState(false);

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
          setBackupIntervalMinutes(data.backupIntervalMinutes || 60);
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
    refreshLicenseStatus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setSettingsError('');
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
          backupIntervalMinutes: parseInt(backupIntervalMinutes, 10) || 60,
        });
        await refreshSettings();
        setShowSuccess(true);
      } catch (err) {
        console.error('Save Settings Error:', err);
        setSettingsError(
          tr(
            'فشل حفظ الإعدادات: ' + (err?.message || ''),
            'Échec de l’enregistrement : ' + (err?.message || ''),
            'Failed to save settings: ' + (err?.message || '')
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
          notifyOnSuccess: true,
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

          <div className="pt-4 space-y-3">
            {settingsError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-bold">
                {settingsError}
              </div>
            )}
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

      {/* Auto-Save Backup, Import/Restore & 42k Catalog Reset */}
      <DataManagementPanel
        autoBackupPath={autoBackupPath}
        setAutoBackupPath={setAutoBackupPath}
        backupIntervalMinutes={backupIntervalMinutes}
        setBackupIntervalMinutes={setBackupIntervalMinutes}
        lastBackupDate={lastBackupDate}
        setLastBackupDate={setLastBackupDate}
        onSaveBackupConfig={async (nextFolder, nextInterval) => {
          if (window.electronAPI?.updateStoreSettings) {
            await window.electronAPI.updateStoreSettings({
              autoBackupPath: nextFolder,
              backupIntervalMinutes: parseInt(nextInterval, 10) || 60,
            });
            await refreshSettings();
          }
        }}
      />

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
                setStaffError('');
                if (staffUser && staffPass && window.electronAPI) {
                  try {
                    await window.electronAPI.createUser({ username: staffUser, password: staffPass, role: staffRole });
                    setStaffUser('');
                    setStaffPass('');
                    fetchUsers();
                  } catch (err) {
                    setStaffError(
                      err?.message ||
                        tr('تعذر إنشاء الحساب', 'Impossible de créer le compte', 'Failed to create account')
                    );
                  }
                }
              }}
              className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700"
            >
              <input
                value={staffUser}
                onChange={(e) => {
                  setStaffUser(e.target.value);
                  if (staffError) setStaffError('');
                }}
                placeholder={t('username')}
                required
                className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm"
              />
              <input
                value={staffPass}
                onChange={(e) => {
                  setStaffPass(e.target.value);
                  if (staffError) setStaffError('');
                }}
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

            {staffError && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-bold">
                {staffError}
              </div>
            )}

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

      {/* License & Offline Activation (Bottom of Settings) */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl mt-8 mb-10">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-700 pb-3 mb-5">
          <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-brand-500" />
            {tr('الترخيص والتفعيل', 'Licence & Activation', 'License & Activation')}
          </h3>
          {licenseStatus?.activated ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
              <ShieldCheck className="w-4 h-4" />
              {tr('مفعّلة مدى الحياة', 'Activée à vie', 'Activated Forever')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {tr(
                `نسخة تجريبية — متبقي ${licenseStatus?.hoursRemaining ?? 0} سا ${licenseStatus?.minutesRemaining ?? 0} د`,
                `Évaluation — ${licenseStatus?.hoursRemaining ?? 0}h ${licenseStatus?.minutesRemaining ?? 0}m restantes`,
                `Evaluation — ${licenseStatus?.hoursRemaining ?? 0}h ${licenseStatus?.minutesRemaining ?? 0}m left`
              )}
            </span>
          )}
        </div>

        {/* Machine ID Row */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {tr('معرف هذا الحاسوب (Machine ID)', 'Identifiant Machine (Machine ID)', 'Machine ID')}
            </p>
            <p className="font-mono text-base font-black text-brand-600 dark:text-brand-400 tracking-wider select-all mt-0.5">
              {licenseStatus?.machineId || '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              if (!licenseStatus?.machineId) return;
              try {
                await navigator.clipboard.writeText(licenseStatus.machineId);
                setCopiedMachineId(true);
                setTimeout(() => setCopiedMachineId(false), 2000);
              } catch {
                // ignore clipboard failure
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-brand-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            {copiedMachineId ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
            {copiedMachineId ? tr('تم النسخ', 'Copié', 'Copied') : tr('نسخ المعرف', 'Copier ID', 'Copy ID')}
          </button>
        </div>

        {!licenseStatus?.activated ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!licenseKeyInput.trim() || licenseSubmitting) return;
              setLicenseSubmitting(true);
              setLicenseFeedback(null);
              try {
                const res = await activateLicense(licenseKeyInput);
                if (res?.success) {
                  setLicenseKeyInput('');
                  setLicenseFeedback({
                    type: 'success',
                    text: tr(
                      'تم تفعيل النسخة الدائمة بنجاح! تم إلغاء الحد الزمني نهائياً.',
                      `Licence activée avec succès ! La limite de ${licenseStatus?.trialHours || 24} heures est définitivement désactivée.`,
                      `Permanent license activated! The ${licenseStatus?.trialHours || 24}-hour limit is permanently disabled.`
                    ),
                  });
                } else {
                  setLicenseFeedback({
                    type: 'error',
                    text: tr(
                      'مفتاح التفعيل غير صحيح لهذا الحاسوب. تحقق من الأحرف وأعد المحاولة.',
                      'Clé invalide pour cet ordinateur. Vérifiez les caractères et réessayez.',
                      'Invalid activation key for this PC. Double-check the characters and try again.'
                    ),
                  });
                }
              } catch (err) {
                setLicenseFeedback({
                  type: 'error',
                  text: err?.message || tr('فشل التفعيل', 'Échec de l’activation', 'Activation failed'),
                });
              } finally {
                setLicenseSubmitting(false);
              }
            }}
            className="space-y-3"
          >
            <label className="block text-xs font-bold text-slate-500 dark:text-slate-400">
              {tr('أدخل مفتاح التفعيل (20 حرفاً)', 'Saisir le token d’activation (20 caractères)', 'Enter Activation Token (20 chars)')}
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                dir="ltr"
                spellCheck={false}
                autoComplete="off"
                placeholder="DZP1-XXXX-XXXX-XXXX-XXXX"
                value={licenseKeyInput}
                onChange={(e) => {
                  setLicenseKeyInput(formatLicenseKeyInput(e.target.value));
                  if (licenseFeedback) setLicenseFeedback(null);
                }}
                className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:border-brand-500 rounded-xl px-4 py-3 font-mono text-sm font-black tracking-widest uppercase outline-none text-slate-800 dark:text-white"
              />
              <button
                type="submit"
                disabled={licenseSubmitting || licenseKeyInput.replace(/-/g, '').length < 20}
                className="bg-brand-500 hover:bg-brand-600 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white px-6 py-3 rounded-xl font-black text-sm shadow-sm transition-all active:scale-95 flex items-center justify-center gap-2 shrink-0"
              >
                <ShieldCheck className="w-4 h-4" />
                {licenseSubmitting ? tr('تحقق...', 'Vérification...', 'Checking...') : tr('تفعيل', 'Valider', 'Validate')}
              </button>
            </div>
            {licenseFeedback && (
              <p
                className={`text-xs font-bold ${
                  licenseFeedback.type === 'success' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                }`}
              >
                {licenseFeedback.text}
              </p>
            )}
          </form>
        ) : (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 shrink-0" />
            <span>
              {tr(
                'هذا الحاسوب مفعّل بنسخة Dz POS Pro الدائمة دون أي حدود زمنية.',
                'Cet ordinateur dispose d’une licence Dz POS Pro permanente sans aucune limite de temps.',
                'This PC has a permanent Dz POS Pro license with no time limits.'
              )}
            </span>
          </div>
        )}
      </div>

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
