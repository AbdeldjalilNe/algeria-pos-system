import { Moon, Sun, Languages, Bell, AlertTriangle, XCircle, Keyboard, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Volume2, VolumeX } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppContext } from '../../context/AppProvider';
import { isSoundMuted, setSoundMuted, playBeep } from '../../utils/sound';

const LANG_OPTIONS = [
  { code: 'ar', label: 'AR' },
  { code: 'fr', label: 'FR' },
  { code: 'en', label: 'EN' },
];

export default function Header({ onOpenShortcuts }) {
  const navigate = useNavigate();
  const { lang, setLang, theme, toggleTheme, storeSettings, t, tr, sidebarCollapsed, toggleSidebar } = useAppContext();
  const [alertState, setAlertState] = useState({ totalCount: 0, outOfStock: [], lowStock: [] });
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const dropdownRef = useRef(null);

  const handleToggleSound = () => {
    const nextMuted = !muted;
    setSoundMuted(nextMuted);
    setMuted(nextMuted);
    if (!nextMuted) {
      playBeep('ok');
    }
  };

  const fetchLowStock = async () => {
    if (window.electronAPI?.getLowStockAlerts) {
      try {
        const res = await window.electronAPI.getLowStockAlerts();
        if (res) setAlertState(res);
      } catch (err) {
        console.error('Failed to fetch low stock alerts:', err);
      }
    }
  };

  useEffect(() => {
    fetchLowStock();
    const interval = setInterval(fetchLowStock, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const jumpToInventoryProduct = (prod) => {
    setIsDropdownOpen(false);
    navigate('/inventory', {
      state: {
        focusProductId: prod.id,
        focusBarcode: prod.barcode || '',
        focusQuery: prod.barcode || prod.name || '',
      },
    });
  };

  const { totalCount, outOfStock, lowStock } = alertState;

  return (
    <header className="h-16 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between px-4 lg:px-6 shadow-sm z-50 transition-colors no-print">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={
            sidebarCollapsed
              ? tr('إظهار القائمة الجانبية', 'Afficher la barre latérale', 'Show Sidebar')
              : tr('إخفاء القائمة الجانبية', 'Masquer la barre latérale', 'Hide Sidebar')
          }
          title={
            sidebarCollapsed
              ? tr('إظهار القائمة الجانبية', 'Afficher la barre latérale', 'Show Sidebar')
              : tr('إخفاء القائمة الجانبية', 'Masquer la barre latérale', 'Hide Sidebar')
          }
          className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0"
        >
          {lang === 'ar' ? (
            sidebarCollapsed ? <PanelRightOpen className="w-5 h-5 text-brand-500" /> : <PanelRightClose className="w-5 h-5" />
          ) : sidebarCollapsed ? (
            <PanelLeftOpen className="w-5 h-5 text-brand-500" />
          ) : (
            <PanelLeftClose className="w-5 h-5" />
          )}
        </button>
        <h2 className="text-brand-600 dark:text-brand-400 font-bold text-lg lg:text-xl truncate max-w-[200px] lg:max-w-md">
          {storeSettings?.storeName || 'Dz POS Pro'}
        </h2>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleToggleSound}
          title={
            muted
              ? tr('تشغيل أصوات المسح والكاسة', 'Activer les sons de scan', 'Unmute scan sounds')
              : tr('كتم أصوات المسح والكاسة', 'Couper les sons de scan', 'Mute scan sounds')
          }
          aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
          className={`p-2 rounded-xl border transition-colors ${
            muted
              ? 'text-red-500 bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 hover:bg-red-100'
              : 'text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400'
          }`}
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => (onOpenShortcuts ? onOpenShortcuts() : window.dispatchEvent(new CustomEvent('open-shortcuts-help')))}
          title={tr('اختصارات لوحة المفاتيح (F10)', 'Raccourcis clavier (F10)', 'Keyboard shortcuts (F10)')}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-brand-500 text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400 transition-colors text-xs font-bold"
        >
          <Keyboard className="w-4 h-4" />
          <kbd className="text-[10px] font-mono font-black opacity-75">F10</kbd>
        </button>

        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className={`relative flex items-center justify-center p-2 rounded-xl border transition-all ${
              totalCount > 0
                ? 'text-red-500 bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/20 hover:bg-red-100'
                : 'text-slate-400 border-slate-200 dark:border-slate-700'
            }`}
            title={t('low_stock')}
          >
            <Bell className={`w-5 h-5 ${totalCount > 0 ? 'animate-pulse' : ''}`} />
            {totalCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-black min-w-4 h-4 px-1 flex items-center justify-center rounded-full border-2 border-white dark:border-slate-800">
                {totalCount > 99 ? '99+' : totalCount}
              </span>
            )}
          </button>

          {isDropdownOpen && (
            <div
              className={`absolute top-full mt-2 w-72 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-100 dark:border-slate-700 overflow-hidden z-50 ${
                lang === 'ar' ? 'left-0' : 'right-0'
              }`}
            >
              <div className="p-3 bg-slate-50 dark:bg-slate-700/50 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <span className="font-bold text-sm text-slate-800 dark:text-white">{t('low_stock')}</span>
                <span className="px-2 py-0.5 bg-red-500 text-white text-[10px] font-bold rounded-lg">{totalCount}</span>
              </div>

              <div className="max-h-80 overflow-y-auto">
                {outOfStock.length > 0 && (
                  <div className="p-2 space-y-1">
                    <p className="px-2 py-1 text-[10px] font-black text-red-500 uppercase tracking-widest">
                      {tr('نفذت من المخزون', 'Rupture de stock', 'Out of Stock')}
                    </p>
                    {outOfStock.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => jumpToInventoryProduct(p)}
                        className="w-full text-start flex items-center gap-3 p-2 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-red-100 dark:bg-red-500/20 flex items-center justify-center shrink-0">
                          <XCircle className="w-4 h-4 text-red-600" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{p.name}</p>
                          <p className="text-[10px] text-red-500 font-bold">
                            {tr('غير متوفر — اضغط للتعديل', 'Rupture — cliquer pour réappro', 'Unavailable — click to restock')}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {lowStock.length > 0 && (
                  <div className="p-2 space-y-1 border-t border-slate-50 dark:border-slate-700/50">
                    <p className="px-2 py-1 text-[10px] font-black text-amber-500 uppercase tracking-widest">
                      {tr('مخزون منخفض', 'Stock faible', 'Low Stock Warning')}
                    </p>
                    {lowStock.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => jumpToInventoryProduct(p)}
                        className="w-full text-start flex items-center gap-3 p-2 hover:bg-amber-50 dark:hover:bg-amber-500/10 rounded-xl transition-colors cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center shrink-0">
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{p.name}</p>
                          <p className="text-[10px] text-amber-600 font-bold">
                            {tr('الكمية:', 'Stock :', 'Stock:')} {p.stock} · {tr('تعديل ↗', 'Modifier ↗', 'Edit ↗')}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {totalCount === 0 && (
                  <div className="p-10 text-center text-slate-400 font-bold text-xs italic">
                    {tr('لا توجد تنبيهات مخزون', 'Aucune alerte de stock', 'No stock warnings')}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 3-Language Selector: AR | FR | EN */}
        <div
          className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          title={tr('تغيير اللغة', 'Changer la langue', 'Change Language')}
        >
          <Languages className="w-4 h-4 text-brand-500 mx-1.5" />
          {LANG_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => setLang(opt.code)}
              className={`px-2 py-1 rounded-lg text-xs font-black transition-all ${
                lang === opt.code
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          onClick={toggleTheme}
          className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors border border-slate-200 dark:border-slate-700"
          title={tr('تغيير المظهر', 'Changer le thème', 'Toggle Theme')}
        >
          {theme === 'light' ? <Moon className="w-5 h-5 text-brand-500" /> : <Sun className="w-5 h-5 text-yellow-500" />}
        </button>
      </div>
    </header>
  );
}
