import { useState, useEffect, useCallback } from 'react';
import {
  Database,
  FolderOpen,
  HardDriveDownload,
  RotateCcw,
  Trash2,
  AlertTriangle,
  Clock,
  CheckCircle2,
  RefreshCw,
  FileUp,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ConfirmDialog from '../ui/ConfirmDialog';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 Ko';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function cleanIpcError(err) {
  const msg = String(err?.message || err || '');
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim() || msg;
}

export default function DataManagementPanel({
  autoBackupPath,
  setAutoBackupPath,
  backupIntervalMinutes,
  setBackupIntervalMinutes,
  lastBackupDate,
  setLastBackupDate,
  onSaveBackupConfig,
}) {
  const { t, tr, locale, user } = useAppContext();

  const [catalogStats, setCatalogStats] = useState(null);
  const [backups, setBackups] = useState({ latest: null, history: [], totalFolderBytes: 0, imagesCount: 0 });
  const [busyAction, setBusyAction] = useState('');
  const [statusBanner, setStatusBanner] = useState(null);

  // Restore confirmation state
  const [restoreTarget, setRestoreTarget] = useState(null);

  // Catalog reset modals
  const [showClearUnpricedConfirm, setShowClearUnpricedConfirm] = useState(false);
  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [wipeConfirmText, setWipeConfirmText] = useState('');
  const [forceWipeSales, setForceWipeSales] = useState(false);

  const loadStatsAndBackups = useCallback(
    async (folderOverride) => {
      if (!window.electronAPI) return;
      try {
        const [stats, backupList] = await Promise.all([
          window.electronAPI.getCatalogStats(),
          window.electronAPI.listBackups(folderOverride !== undefined ? folderOverride : autoBackupPath),
        ]);
        if (stats) setCatalogStats(stats);
        if (backupList) setBackups(backupList);
      } catch (err) {
        console.error('Failed to load data management stats:', err);
      }
    },
    [autoBackupPath]
  );

  useEffect(() => {
    loadStatsAndBackups();
  }, [loadStatsAndBackups]);

  const handleBrowseFolder = async () => {
    if (!window.electronAPI?.selectBackupFolder) return;
    const folder = await window.electronAPI.selectBackupFolder();
    if (folder) {
      setAutoBackupPath(folder);
      if (onSaveBackupConfig) {
        await onSaveBackupConfig(folder, backupIntervalMinutes);
      }
      await loadStatsAndBackups(folder);
    }
  };

  const handleIntervalChange = async (nextMinutes) => {
    const mins = parseInt(nextMinutes, 10) || 60;
    setBackupIntervalMinutes(mins);
    if (onSaveBackupConfig && autoBackupPath) {
      await onSaveBackupConfig(autoBackupPath, mins);
    }
  };

  const handleClearFolder = async () => {
    setAutoBackupPath('');
    if (onSaveBackupConfig) {
      await onSaveBackupConfig('', backupIntervalMinutes);
    }
    setBackups({ latest: null, history: [], totalFolderBytes: 0, imagesCount: 0 });
  };

  const handleBackupNow = async () => {
    if (!autoBackupPath || !window.electronAPI?.backupNow) return;
    setBusyAction('backup');
    setStatusBanner(null);
    try {
      const res = await window.electronAPI.backupNow(autoBackupPath);
      if (res?.lastBackupDate) setLastBackupDate(res.lastBackupDate);
      await loadStatsAndBackups(autoBackupPath);
      setStatusBanner({
        type: 'success',
        text: tr(
          'تم إنشاء النسخة الاحتياطية بنجاح (قاعدة البيانات + الصور).',
          'Sauvegarde effectuée avec succès (base de données + photos).',
          'Backup completed successfully (database + product photos).'
        ),
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: cleanIpcError(err) });
    } finally {
      setBusyAction('');
    }
  };

  const handlePickExternalBackupFile = async () => {
    if (!window.electronAPI?.selectBackupFile) return;
    const filePath = await window.electronAPI.selectBackupFile();
    if (filePath) {
      setRestoreTarget({
        name: filePath.split(/[/\\]/).pop(),
        fullPath: filePath,
      });
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget?.fullPath || !window.electronAPI?.restoreBackup) return;
    setBusyAction('restore');
    setStatusBanner(null);
    try {
      await window.electronAPI.restoreBackup({ filePath: restoreTarget.fullPath });
      setStatusBanner({
        type: 'success',
        text: tr(
          'تمت الاستعادة بنجاح — جاري إعادة تشغيل البرنامج...',
          'Restauration réussie — redémarrage de l’application...',
          'Restore successful — restarting application...'
        ),
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: cleanIpcError(err) });
      setBusyAction('');
    } finally {
      setRestoreTarget(null);
    }
  };

  const handleConfirmClearUnpriced = async () => {
    if (!window.electronAPI?.clearUnpricedCatalog) return;
    setBusyAction('clear-unpriced');
    setStatusBanner(null);
    try {
      const res = await window.electronAPI.clearUnpricedCatalog({ userId: user?.id });
      await loadStatsAndBackups();
      setStatusBanner({
        type: 'success',
        text: tr(
          `تم حذف ${res.deletedCount.toLocaleString()} منتج بدون سعر. المتبقي: ${res.remainingCount.toLocaleString()} منتج.`,
          `${res.deletedCount.toLocaleString()} articles sans prix supprimés. Restants : ${res.remainingCount.toLocaleString()}.`,
          `Removed ${res.deletedCount.toLocaleString()} unpriced articles. Remaining: ${res.remainingCount.toLocaleString()}.`
        ),
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: cleanIpcError(err) });
    } finally {
      setBusyAction('');
    }
  };

  const wipeWordValid = ['SUPPRIMER', 'DELETE', 'حذف'].includes(wipeConfirmText.trim().toUpperCase());

  const handleConfirmClearAll = async (e) => {
    if (e) e.preventDefault();
    if (!wipeWordValid || !window.electronAPI?.clearAllProducts) return;
    setBusyAction('clear-all');
    setStatusBanner(null);
    try {
      const res = await window.electronAPI.clearAllProducts({ force: forceWipeSales, userId: user?.id });
      setShowClearAllModal(false);
      setWipeConfirmText('');
      setForceWipeSales(false);
      await loadStatsAndBackups();
      setStatusBanner({
        type: 'success',
        text: tr(
          `تم حذف ${res.deletedCount.toLocaleString()} منتج. المتبقي: ${res.remainingCount.toLocaleString()} (حجم القاعدة: ${formatBytes(res.dbSizeBytes)}).`,
          `${res.deletedCount.toLocaleString()} articles supprimés. Restants : ${res.remainingCount.toLocaleString()} (BDD : ${formatBytes(res.dbSizeBytes)}).`,
          `Deleted ${res.deletedCount.toLocaleString()} products. Remaining: ${res.remainingCount.toLocaleString()} (DB size: ${formatBytes(res.dbSizeBytes)}).`
        ),
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: cleanIpcError(err) });
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 max-w-2xl mt-8 space-y-6">
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
        <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
          <Database className="w-5 h-5 text-brand-500" />
          {t('data_management')}
        </h3>
        <button
          type="button"
          onClick={() => loadStatsAndBackups()}
          className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 flex items-center gap-1"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {tr('تحديث', 'Actualiser', 'Refresh')}
        </button>
      </div>

      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/20'
              : 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/20'
          }`}
        >
          {statusBanner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* 1. Hourly Auto-Save Backup Card */}
      <div className="p-5 bg-blue-50/70 dark:bg-blue-500/5 rounded-2xl border border-blue-100 dark:border-blue-500/20 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-bold text-blue-900 dark:text-blue-300 flex items-center gap-2">
              <Clock className="w-4 h-4" />
              {tr('النسخ الاحتياطي التلقائي الدوري', 'Sauvegarde Automatique Périodique', 'Scheduled Auto-Save Backup')}
            </p>
            <p className="text-xs text-blue-700/80 dark:text-blue-400 mt-1 leading-relaxed">
              {tr(
                'كل عملية بيع تُحفظ فورياً في الجهاز. بالإضافة إلى ذلك، يحفظ البرنامج نسخة آمنة تلقائياً في المجلد المختار (نسخة حالية + آخر 7 أيام، حجم أقصى ~65 ميغابايت لا يملأ القرص أبداً).',
                'Chaque vente est déjà enregistrée instantanément. En plus, ce dossier conserve automatiquement 1 copie à jour + les 7 derniers jours (max ~65 Mo, ne remplit jamais le disque/USB).',
                'Every sale is already saved instantaneously locally. Additionally, this folder keeps 1 live snapshot + last 7 daily copies (capped at ~65 MB max, never fills your disk/USB).'
              )}
            </p>
          </div>
        </div>

        {/* Folder picker */}
        <div className="flex gap-2 items-center">
          <input
            type="text"
            readOnly
            value={autoBackupPath}
            placeholder={tr('اختر مجلد الحفظ (مثلاً قرص D أو فلاش USB)...', 'Choisir un dossier (ex. Disque D ou clé USB)...', 'Select backup folder (e.g. Drive D or USB)...')}
            className="flex-1 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl px-3 py-2.5 text-xs text-slate-700 dark:text-slate-300 outline-none font-mono"
          />
          <button
            type="button"
            onClick={handleBrowseFolder}
            className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0"
          >
            <FolderOpen className="w-4 h-4" />
            {tr('تحديد مجلد', 'Parcourir', 'Browse')}
          </button>
          {autoBackupPath && (
            <button
              type="button"
              onClick={handleClearFolder}
              className="bg-red-100 hover:bg-red-200 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors shrink-0"
            >
              {tr('إلغاء', 'Effacer', 'Clear')}
            </button>
          )}
        </div>

        {/* Frequency & Backup Now */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {tr('التكرار التلقائي:', 'Fréquence :', 'Frequency:')}
            </label>
            <select
              value={backupIntervalMinutes}
              onChange={(e) => handleIntervalChange(e.target.value)}
              className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-blue-500"
            >
              <option value={30}>{tr('كل 30 دقيقة', 'Toutes les 30 min', 'Every 30 min')}</option>
              <option value={60}>{tr('كل ساعة (مستحسن)', 'Chaque 1 heure (recommandé)', 'Every 1 hour (recommended)')}</option>
              <option value={1440}>{tr('مرة في اليوم', '1 fois par jour', 'Once daily')}</option>
            </select>
          </div>

          <button
            type="button"
            disabled={!autoBackupPath || busyAction === 'backup'}
            onClick={handleBackupNow}
            className="bg-brand-500 hover:bg-brand-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <HardDriveDownload className="w-4 h-4" />
            {busyAction === 'backup'
              ? tr('جاري الحفظ...', 'Sauvegarde...', 'Backing up...')
              : t('backup_now')}
          </button>
        </div>

        {lastBackupDate && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-blue-100 dark:border-blue-500/20">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {tr('آخر نسخة:', 'Dernière sauvegarde :', 'Last backup:')}{' '}
              {new Date(lastBackupDate).toLocaleString(locale)}
            </span>
            {backups.totalFolderBytes > 0 && (
              <span className="text-blue-700 dark:text-blue-300">
                {tr('حجم المجلد:', 'Taille dossier :', 'Folder size:')} {formatBytes(backups.totalFolderBytes)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* 2. Import / Restore Backup Card */}
      <div className="p-5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-brand-500" />
              {tr('استيراد واستعادة البيانات المحفوظة', 'Importer / Restaurer une sauvegarde', 'Import / Restore Saved Data')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tr(
                'استرجع بياناتك والصور من المجلد المختار أو من ملف .db على فلاش USB.',
                'Récupérez toutes vos données et photos depuis ce dossier ou un fichier .db (clé USB).',
                'Restore your database and product photos from this folder or any .db file on USB.'
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction === 'restore'}
            onClick={handlePickExternalBackupFile}
            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-brand-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 shadow-sm"
          >
            <FileUp className="w-4 h-4 text-brand-500" />
            {tr('استيراد ملف .db', 'Importer un fichier .db', 'Import .db file')}
          </button>
        </div>

        {/* Detected backups in folder */}
        {autoBackupPath && (backups.latest || backups.history.length > 0) ? (
          <div className="space-y-2 max-h-52 overflow-y-auto pe-1">
            {backups.latest && (
              <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20">
                <div className="min-w-0">
                  <p className="text-xs font-black text-emerald-800 dark:text-emerald-300">
                    {tr('أحدث نسخة تلقائية', 'Dernière sauvegarde auto', 'Latest Auto-Save')} ({backups.latest.name})
                  </p>
                  <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                    {new Date(backups.latest.modifiedAt).toLocaleString(locale)} — {formatBytes(backups.latest.sizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRestoreTarget(backups.latest)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0"
                >
                  {tr('استعادة', 'Restaurer', 'Restore')}
                </button>
              </div>
            )}

            {backups.history.map((item) => (
              <div
                key={item.fullPath}
                className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200 font-mono truncate">{item.name}</p>
                  <p className="text-[11px] text-slate-400">
                    {new Date(item.modifiedAt).toLocaleString(locale)} — {formatBytes(item.sizeBytes)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRestoreTarget(item)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-brand-500 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors shrink-0"
                >
                  {tr('استعادة', 'Restaurer', 'Restore')}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400 italic">
            {tr(
              'لا توجد نسخ محفوظة بعد في المجلد المختار — اضغط على «حفظ نسخة الآن» أو استورد ملف .db.',
              'Aucune sauvegarde trouvée dans ce dossier — cliquez sur « Sauvegarder maintenant » ou importez un fichier .db.',
              'No backups in this folder yet — click "Backup Now" or import an external .db file.'
            )}
          </p>
        )}
      </div>

      {/* 3. Protected 42k Catalog Reset Card */}
      <div className="p-5 bg-red-50/50 dark:bg-red-500/5 rounded-2xl border border-red-200/70 dark:border-red-500/20 space-y-4">
        <div>
          <p className="font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            {tr('إدارة وحذف قاعدة المنتجات (42 ألف منتج)', 'Gestion & Suppression du Catalogue (42k articles)', 'Catalog Reset (42k Dataset)')}
          </p>
          {catalogStats && (
            <div className="flex flex-wrap gap-2 mt-2 text-[11px] font-bold">
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                {tr('الكل:', 'Total :', 'Total:')} {catalogStats.totalProducts.toLocaleString()}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-amber-600">
                {tr('بدون سعر (0 دج):', 'Sans prix (0 DA) :', 'Unpriced (0 DA):')}{' '}
                {catalogStats.unpricedProducts.toLocaleString()}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-emerald-600">
                {tr('بها سعر:', 'Avec prix :', 'Priced:')} {catalogStats.pricedProducts.toLocaleString()}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500">
                {tr('حجم BDD:', 'Taille BDD :', 'DB Size:')} {formatBytes(catalogStats.dbSizeBytes)}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busyAction !== '' || !catalogStats?.unpricedProducts}
            onClick={() => setShowClearUnpricedConfirm(true)}
            className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/10 disabled:opacity-40 text-amber-700 dark:text-amber-400 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            {tr('حذف المنتجات بدون سعر (0 دج)', 'Supprimer les articles sans prix (0 DA)', 'Delete Unpriced (0 DA) Articles')}
          </button>

          <button
            type="button"
            disabled={busyAction !== '' || !catalogStats?.totalProducts}
            onClick={() => {
              setWipeConfirmText('');
              setForceWipeSales(false);
              setShowClearAllModal(true);
            }}
            className="p-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            {tr('حذف كل قاعدة المنتجات نهائياً', 'Vider TOUS les articles (42k)', 'Delete ALL Products')}
          </button>
        </div>
      </div>

      {/* Confirm Restore Dialog */}
      <ConfirmDialog
        isOpen={!!restoreTarget}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
        title={tr('تأكيد استعادة النسخة الاحتياطية', 'Confirmer la restauration', 'Confirm Backup Restore')}
        message={tr(
          `سيتم استبدال قاعدة البيانات الحالية بالملف "${restoreTarget?.name}" واسترجاع الصور المرافقة، ثم إعادة تشغيل البرنامج تلقائياً. (سيتم حفظ نسخة أمان من بياناتك الحالية أولاً).`,
          `La base actuelle sera remplacée par « ${restoreTarget?.name} » (avec les photos) et l’application redémarrera automatiquement. Une copie de sécurité de vos données actuelles sera créée avant.`,
          `Your current database will be replaced with "${restoreTarget?.name}" (including photos) and the app will restart automatically. A safety copy of current data is saved first.`
        )}
        type="DANGER"
      />

      {/* Confirm Clear Unpriced Dialog */}
      <ConfirmDialog
        isOpen={showClearUnpricedConfirm}
        onClose={() => setShowClearUnpricedConfirm(false)}
        onConfirm={handleConfirmClearUnpriced}
        title={tr('حذف المنتجات غير المسعرة (0 دج)', 'Supprimer les articles sans prix', 'Delete Unpriced Catalog')}
        message={tr(
          `سيتم حذف ${(catalogStats?.unpricedProducts || 0).toLocaleString()} منتج سعره 0 دج ولم يُبع من قبل. جميع المنتجات التي حددت سعرها ستبقى محفوظة!`,
          `${(catalogStats?.unpricedProducts || 0).toLocaleString()} articles à 0 DA (sans ventes) seront supprimés. Tous vos articles déjà tarifés seront conservés !`,
          `${(catalogStats?.unpricedProducts || 0).toLocaleString()} articles at 0 DA (with no sales) will be deleted. All products you already priced will stay safe!`
        )}
        type="DANGER"
      />

      {/* Extra Typed-Confirmation Modal for Full Wipe */}
      <Modal
        isOpen={showClearAllModal}
        onClose={() => setShowClearAllModal(false)}
        title={tr('تأكيد نهائي: حذف كل المنتجات', 'Confirmation stricte : Vider le catalogue', 'Strict Confirmation: Delete All Products')}
        size="sm"
      >
        <form onSubmit={handleConfirmClearAll} className="space-y-4">
          <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-xs text-red-700 dark:text-red-300 leading-relaxed">
            <p className="font-black mb-1">
              {tr(
                `تحذير: أنت على وشك حذف ${(catalogStats?.totalProducts || 0).toLocaleString()} منتج!`,
                `Attention : vous allez supprimer ${(catalogStats?.totalProducts || 0).toLocaleString()} articles !`,
                `Warning: you are about to delete ${(catalogStats?.totalProducts || 0).toLocaleString()} products!`
              )}
            </p>
            <p>
              {tr(
                'هذا الإجراء يفرغ المخزون لتبدأ من الصفر وإضافة منتجاتك يدوياً.',
                'Cette action vide complètement le catalogue pour repartir à zéro.',
                'This wipes the entire catalog so the client can start completely empty.'
              )}
            </p>
          </div>

          {(catalogStats?.linkedToSalesProducts || 0) > 0 && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={forceWipeSales}
                onChange={(e) => setForceWipeSales(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-red-600"
              />
              <span className="text-slate-700 dark:text-slate-300">
                {tr(
                  `حذف قسري يشمل ${catalogStats.linkedToSalesProducts} منتج مرتبط بمبيعات سابقة`,
                  `Inclure les ${catalogStats.linkedToSalesProducts} articles déjà liés à des ventes`,
                  `Force delete including ${catalogStats.linkedToSalesProducts} products linked to past sales`
                )}
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
              {tr(
                'للتأكيد، اكتب كلمة «حذف» أو «SUPPRIMER»:',
                'Pour confirmer, tapez « SUPPRIMER » :',
                'To confirm, type "DELETE" or "SUPPRIMER":'
              )}
            </label>
            <input
              type="text"
              autoFocus
              value={wipeConfirmText}
              onChange={(e) => setWipeConfirmText(e.target.value)}
              placeholder={tr('حذف / SUPPRIMER', 'SUPPRIMER', 'DELETE')}
              className="w-full bg-slate-50 dark:bg-slate-900 border-2 border-red-300 dark:border-red-500/40 rounded-xl px-4 py-3 text-center font-black tracking-widest outline-none focus:border-red-600"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowClearAllModal(false)}
              className="flex-1 py-3 rounded-xl bg-slate-100 dark:bg-slate-700 font-bold text-sm"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={!wipeWordValid || busyAction === 'clear-all'}
              className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-black text-sm transition-colors"
            >
              {busyAction === 'clear-all' ? t('loading') : tr('تأكيد الحذف', 'Tout supprimer', 'Delete All')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
