import { useState, useEffect } from 'react';
import { Settings, Printer, Store, Save, FileText, Percent, Database, Image, Users, Trash2, Lock, Key } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function SettingsView() {
  const { lang, t, user, refreshSettings } = useAppContext();
  
  // Store Settings (DB Backed)
  const [storeName, setStoreName] = useState('Dz POS Pro');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [footerNote, setFooterNote] = useState('');
  const [tva, setTva] = useState(19);
  const [enableTva, setEnableTva] = useState(false);
  const [printerType, setPrinterType] = useState('80mm');
  const [storeLogo, setStoreLogo] = useState('');
  const [autoBackupPath, setAutoBackupPath] = useState('');
  const [lastBackupDate, setLastBackupDate] = useState(null);

  // UI State
  const [showSuccess, setShowSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [users, setUsers] = useState([]);
  const [newPassword, setNewPassword] = useState('');
  const [passSuccess, setPassSuccess] = useState(false);
  
  // Staff Creation State (FIXED: Controlled)
  const [staffUser, setStaffUser] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [staffRole, setStaffRole] = useState('CASHIER');

  const loadSettings = async () => {
    if (window.electronAPI) {
      try {
        const data = await window.electronAPI.getStoreSettings();
        if (data) {
          setStoreName(data.storeName);
          setStorePhone(data.storePhone);
          setStoreAddress(data.storeAddress);
          setFooterNote(data.footerNote);
          setTva(data.tva);
          setEnableTva(data.enableTva);
          setPrinterType(data.printerType);
          setStoreLogo(data.storeLogo || '');
          setAutoBackupPath(data.autoBackupPath || '');
          setLastBackupDate(data.lastBackupDate || null);
        }
      } catch (err) {
        console.error("Load Settings Error:", err);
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
  }, []);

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
                storeLogo, 
                autoBackupPath
            });
            await refreshSettings();
            setShowSuccess(true);
        } catch (err) {
            console.error('Save Settings Error:', err);
            alert(lang === 'ar' ? 'فشل حفظ الإعدادات: ' + err.message : 'Failed to save settings: ' + err.message);
        } finally {
            setIsSaving(false);
        }
    }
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
        <p className="text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'تخصيص معلومات المحل وتفضيلات الطباعة (محفوظة في النظام)' : 'Customize store info (persisted in DB)'}</p>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl">
        <form onSubmit={handleSave} className="space-y-6">
          
          <div className="space-y-4">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
              <Store className="w-5 h-5 text-brand-500" />
              {lang === 'ar' ? 'معلومات المتجر' : 'Store Information'}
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
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{lang === 'ar' ? 'عنوان المحل' : 'Shop Address'}</label>
              <input 
                type="text" 
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">{lang === 'ar' ? 'شعار المتجر (Logo)' : 'Store Logo'}</label>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden">
                    {storeLogo ? (
                        <img src={storeLogo} alt="Logo" className="w-full h-full object-contain" />
                    ) : (
                        <Image className="w-8 h-8 text-slate-300" />
                    )}
                </div>
                <label className="px-4 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl cursor-pointer transition-colors text-sm font-bold">
                    {lang === 'ar' ? 'تغيير الشعار' : 'Change Logo'}
                    <input type="file" accept="image/*" onChange={handleLogoChange} className="hidden" />
                </label>
                {storeLogo && (
                    <button type="button" onClick={() => setStoreLogo('')} className="text-red-500 text-xs font-bold hover:underline">
                        {lang === 'ar' ? 'حذف الشعار' : 'Remove'}
                    </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-4">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
              <FileText className="w-5 h-5 text-brand-500" />
              {lang === 'ar' ? 'تخصيص الفاتورة' : 'Receipt Customization'}
            </h3>

            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">{lang === 'ar' ? 'ملاحظة أسفل الفاتورة' : 'Footer Note'}</label>
              <textarea 
                rows="2"
                value={footerNote}
                onChange={(e) => setFooterNote(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-xl px-4 py-3 outline-none focus:border-brand-500"
              />
            </div>

            <div className="flex items-center justify-between p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
              <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-300">{lang === 'ar' ? 'تفعيل نظام الضرائب' : 'Enable Tax System'}</label>
                <p className="text-xs text-slate-400">{lang === 'ar' ? 'إضافة نسبة الضريبة تلقائياً لكل المبيعات' : 'VAT management'}</p>
              </div>
              <button 
                type="button"
                onClick={() => setEnableTva(!enableTva)}
                className={`w-12 h-6 rounded-full transition-colors relative ${enableTva ? 'bg-brand-500' : 'bg-slate-300 dark:bg-slate-700'}`}
              >
                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${enableTva ? 'right-1' : 'right-7'}`} />
              </button>
            </div>

            <div className={`max-w-[200px] transition-opacity ${enableTva ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Percent className="w-4 h-4" />
                {lang === 'ar' ? 'نسبة الضريبة (TVA %)' : 'Tax %'}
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

          <div className="space-y-4 pt-4">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
              <Printer className="w-5 h-5 text-brand-500" />
              {lang === 'ar' ? 'إعدادات الطباعة' : 'Printing Settings'}
            </h3>
            
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">{t('printer_type')}</label>
              <div className="flex gap-4">
                <label className={`flex-1 p-4 rounded-xl border-2 cursor-pointer flex justify-center items-center font-bold ${printerType === '80mm' ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10 text-brand-600' : 'border-slate-200 dark:border-slate-700 hover:border-brand-300 text-slate-600 dark:text-slate-400'}`}>
                  <input type="radio" value="80mm" checked={printerType === '80mm'} onChange={(e) => setPrinterType(e.target.value)} className="hidden" />
                  80mm
                </label>
                <label className={`flex-1 p-4 rounded-xl border-2 cursor-pointer flex justify-center items-center font-bold ${printerType === '58mm' ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10 text-brand-600' : 'border-slate-200 dark:border-slate-700 hover:border-brand-300 text-slate-600 dark:text-slate-400'}`}>
                  <input type="radio" value="58mm" checked={printerType === '58mm'} onChange={(e) => setPrinterType(e.target.value)} className="hidden" />
                  58mm
                </label>
              </div>
            </div>
          </div>

          <div className="pt-6">
            <button 
              type="submit"
              disabled={isSaving}
              className={`w-full ${isSaving ? 'bg-slate-400 cursor-not-allowed' : 'bg-brand-500 hover:bg-brand-600'} text-white py-4 rounded-xl font-bold text-lg flex items-center justify-center gap-2 transition-transform active:scale-95`}
            >
              {isSaving ? (
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" />
              ) : (
                <Save className="w-5 h-5" />
              )}
              {isSaving ? (lang === 'ar' ? 'جاري الحفظ...' : 'Saving...') : t('save_settings')}
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl mt-8">
        <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2 mb-4">
          <Database className="w-5 h-5 text-brand-500" />
          {t('data_management')}
        </h3>
        
        <div className="space-y-6">
            <div className="p-5 bg-blue-50 dark:bg-blue-500/5 rounded-xl border border-blue-100 dark:border-blue-500/20 space-y-4">
                <div className="flex items-start justify-between">
                    <div>
                        <p className="font-bold text-blue-800 dark:text-blue-300">
                          {lang === 'ar' ? 'النسخ الاحتياطي التلقائي (محلي / متزامن سحابياً)' : 'Automated Backup'}
                        </p>
                        <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                          {lang === 'ar' 
                            ? 'اختر مجلداً (مثل مجلد Google Drive أو فلاش ديسك) ليقوم النظام بأخذ مسودة يومية فيه.'
                            : 'Select a folder (like Google Drive sync folder or USB) for daily auto-backups.'}
                        </p>
                    </div>
                </div>
                
                <div className="flex gap-2 items-center">
                    <input 
                        type="text" 
                        readOnly 
                        value={autoBackupPath}
                        placeholder={lang === 'ar' ? 'لم يتم تحديد مسار...' : 'No path selected...'}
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
                        {lang === 'ar' ? 'تحديد مجلد' : 'Browse'}
                    </button>
                    {autoBackupPath && (
                        <button
                            type="button"
                            onClick={() => setAutoBackupPath('')}
                            className="bg-red-100 hover:bg-red-200 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-3 py-2.5 rounded-lg text-sm font-bold transition-colors"
                        >
                            {lang === 'ar' ? 'إلغاء' : 'Clear'}
                        </button>
                    )}
                </div>
                
                {lastBackupDate && (
                    <p className="text-xs font-bold text-green-600 dark:text-green-400 flex items-center gap-1">
                        <Database className="w-3 h-3" />
                        {lang === 'ar' ? 'آخر مسودة تلقائية ناجحة كانت في:' : 'Last auto-backup at:'} {new Date(lastBackupDate).toLocaleString(lang === 'ar' ? 'ar-DZ' : 'en-US')}
                    </p>
                )}
                
                {autoBackupPath && (
                    <p className="text-xs text-orange-500 dark:text-orange-400">
                        * {lang === 'ar' ? 'ملاحظة: تأكد من الضغط على زر (حفظ الإعدادات) في الأعلى لتطبيق هذا المسار.' : 'Don\'t forget to Save Settings to apply this path.'}
                    </p>
                )}
            </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl mt-8">
        <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2 mb-4">
          <Lock className="w-5 h-5 text-brand-500" />
          {lang === 'ar' ? 'تغيير كلمة السر' : 'Security'}
        </h3>
        <form onSubmit={handleUpdatePassword} className="space-y-4">
            <div className="flex gap-4">
                <input 
                    type="password"
                    placeholder="New Password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 outline-none focus:border-brand-500"
                />
                <button type="submit" className="bg-brand-500 text-white px-6 py-2 rounded-xl font-bold">{t('save')}</button>
            </div>
            {passSuccess && <p className="text-sm font-bold text-green-500">{lang === 'ar' ? 'تم التحديث ✅' : 'Updated ✅'}</p>}
        </form>
      </div>

      {user?.role === 'ADMIN' && (
        <div className="space-y-8 mt-8 mb-10">
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl">
                <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2 mb-6">
                    <Users className="w-5 h-5 text-brand-500" />
                    {lang === 'ar' ? 'إدارة الموظفين' : 'Staff'}
                </h3>
                
                <form onSubmit={async (e) => {
                    e.preventDefault();
                    if (staffUser && staffPass && window.electronAPI) {
                        try {
                            await window.electronAPI.createUser({ username: staffUser, password: staffPass, role: staffRole });
                            setStaffUser('');
                            setStaffPass('');
                            fetchUsers();
                        } catch(err) { alert(err.message); }
                    }
                }} className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                    <input 
                        value={staffUser}
                        onChange={(e) => setStaffUser(e.target.value)}
                        placeholder="Username" required 
                        className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm" 
                    />
                    <input 
                        value={staffPass}
                        onChange={(e) => setStaffPass(e.target.value)}
                        placeholder="Password" type="password" required 
                        className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm" 
                    />
                    <div className="flex gap-2">
                        <select value={staffRole} onChange={(e) => setStaffRole(e.target.value)} className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 flex-1 text-sm">
                            <option value="CASHIER">Cashier</option>
                            <option value="ADMIN">Admin</option>
                        </select>
                        <button type="submit" className="bg-brand-500 text-white px-4 py-2 rounded-lg font-bold">+</button>
                    </div>
                </form>

                <div className="space-y-3">
                    {users.map((u) => (
                        <div key={u.id} className="flex items-center justify-between p-3 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-xl">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center font-bold text-slate-500 text-xs">{u.username[0].toUpperCase()}</div>
                                <div>
                                    <div className="font-bold text-slate-700 dark:text-slate-200 text-sm">{u.username}</div>
                                    <div className="text-[10px] font-bold text-slate-400 uppercase">{u.role}</div>
                                </div>
                            </div>
                            {u.username !== 'admin' && (
                                <button onClick={async () => { if (confirm('Remove?')) { await window.electronAPI.deleteUser(u.id); fetchUsers(); } }} className="p-2 text-red-500"><Trash2 className="w-4 h-4" /></button>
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
        title={lang === 'ar' ? 'تم الحفظ' : 'Saved'}
        message={lang === 'ar' ? 'تم تحديث إعدادات المتجر في قاعدة البيانات بنجاح.' : 'Settings saved to database.'}
        type="SUCCESS"
      />
    </div>
  );
}
