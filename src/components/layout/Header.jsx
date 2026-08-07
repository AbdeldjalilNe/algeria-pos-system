import { Moon, Sun, Languages, Bell, AlertTriangle, XCircle } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useAppContext } from '../../context/AppProvider';

export default function Header() {
  const { lang, toggleLang, theme, toggleTheme, storeSettings, t } = useAppContext();
  const [lowStockProducts, setLowStockProducts] = useState([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  const fetchLowStock = async () => {
    if (window.electronAPI) {
      const prods = await window.electronAPI.getProducts();
      const problematic = prods.filter(p => p.stock <= p.alertStock);
      setLowStockProducts(problematic);
    }
  };

  useEffect(() => {
    fetchLowStock();
    const interval = setInterval(fetchLowStock, 10000);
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

  const outOfStock = lowStockProducts.filter(p => p.stock <= 0);
  const lowStock = lowStockProducts.filter(p => p.stock > 0 && p.stock <= p.alertStock);

  return (
    <header className="h-16 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between px-4 lg:px-6 shadow-sm z-50 transition-colors">
      <div className="flex items-center">
        <h2 className="text-brand-600 dark:text-brand-400 font-bold text-lg lg:text-xl truncate max-w-[200px] lg:max-w-md">
          {storeSettings?.storeName || 'Dz POS Pro'}
        </h2>
      </div>

      <div className="flex items-center gap-3">
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className={`relative flex items-center justify-center p-2 rounded-xl border transition-all ${
              lowStockProducts.length > 0 
                ? 'text-red-500 bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/20 hover:bg-red-100' 
                : 'text-slate-400 border-slate-200 dark:border-slate-700'
            }`}
          >
             <Bell className={`w-5 h-5 ${lowStockProducts.length > 0 ? 'animate-pulse' : ''}`} />
             {lowStockProducts.length > 0 && (
               <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-black w-4 h-4 flex items-center justify-center rounded-full border-2 border-white dark:border-slate-800">
                  {lowStockProducts.length}
               </span>
             )}
          </button>

          {isDropdownOpen && (
            <div className={`absolute top-full mt-2 w-72 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-100 dark:border-slate-700 overflow-hidden z-50 ${lang === 'ar' ? 'left-0' : 'right-0'}`}>
              <div className="p-3 bg-slate-50 dark:bg-slate-700/50 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                <span className="font-bold text-sm text-slate-800 dark:text-white">{t('low_stock')}</span>
                <span className="px-2 py-0.5 bg-red-500 text-white text-[10px] font-bold rounded-lg">{lowStockProducts.length}</span>
              </div>

              <div className="max-h-80 overflow-y-auto">
                {outOfStock.length > 0 && (
                  <div className="p-2 space-y-1">
                    <p className="px-2 py-1 text-[10px] font-black text-red-500 uppercase tracking-widest">{lang === 'ar' ? 'نفذت من المخزون' : 'Out of Stock'}</p>
                    {outOfStock.map(p => (
                      <div key={p.id} className="flex items-center gap-3 p-2 hover:bg-red-50 dark:hover:bg-red-500/5 rounded-xl transition-colors group">
                        <div className="w-8 h-8 rounded-lg bg-red-100 dark:bg-red-500/20 flex items-center justify-center shrink-0">
                          <XCircle className="w-4 h-4 text-red-600" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{p.name}</p>
                          <p className="text-[10px] text-red-500 font-bold">{lang === 'ar' ? 'غير متوفر' : 'Unavailable'}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {lowStock.length > 0 && (
                  <div className="p-2 space-y-1 border-t border-slate-50 dark:border-slate-700/50">
                    <p className="px-2 py-1 text-[10px] font-black text-amber-500 uppercase tracking-widest">{lang === 'ar' ? 'مخزون منخفض' : 'Low Stock Warning'}</p>
                    {lowStock.map(p => (
                      <div key={p.id} className="flex items-center gap-3 p-2 hover:bg-amber-50 dark:hover:bg-amber-500/5 rounded-xl transition-colors group">
                        <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-500/20 flex items-center justify-center shrink-0">
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{p.name}</p>
                          <p className="text-[10px] text-amber-600 font-bold">{lang === 'ar' ? 'الكمية:' : 'Stock:'} {p.stock}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {lowStockProducts.length === 0 && (
                  <div className="p-10 text-center text-slate-400 font-bold text-xs italic">
                    {lang === 'ar' ? 'كل المنتجات متوفرة' : 'No stock warnings'}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={toggleLang}
          className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors flex items-center gap-2 border border-slate-200 dark:border-slate-700"
          title="تغيير اللغة / Change Language"
        >
          <Languages className="w-5 h-5 text-brand-500" />
          <span className="text-sm font-bold uppercase">{lang}</span>
        </button>

        <button
          onClick={toggleTheme}
          className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors border border-slate-200 dark:border-slate-700"
          title="تغيير المظهر / Toggle Theme"
        >
          {theme === 'light' ? <Moon className="w-5 h-5 text-brand-500" /> : <Sun className="w-5 h-5 text-yellow-500" />}
        </button>
      </div>
    </header>
  );
}
