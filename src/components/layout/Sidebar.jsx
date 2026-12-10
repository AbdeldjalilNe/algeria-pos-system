import { NavLink, useNavigate } from 'react-router-dom';
import { 
  BarChart3, 
  ShoppingCart, 
  Package, 
  Users, 
  Truck, 
  History, 
  Settings as SettingsIcon,
  LogOut,
  Barcode,
  Activity,
  Scale
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import logo from '../../assets/logo.png';

export default function Sidebar() {
  const { t, tr, logout, user, sidebarCollapsed } = useAppContext();
  const navigate = useNavigate();

  const navItems = [
    { name: t('pos'), path: '/', icon: <ShoppingCart className="w-5 h-5" />, roles: ['ADMIN', 'CASHIER'] },
    { name: t('inventory'), path: '/inventory', icon: <Package className="w-5 h-5" />, roles: ['ADMIN', 'CASHIER'] },
    { name: t('customers'), path: '/customers', icon: <Users className="w-5 h-5" />, roles: ['ADMIN', 'CASHIER'] },
    { name: t('suppliers'), path: '/suppliers', icon: <Truck className="w-5 h-5" />, roles: ['ADMIN'] },
    { name: t('sales_history'), path: '/sales', icon: <History className="w-5 h-5" />, roles: ['ADMIN', 'CASHIER'] },
    { name: t('reports'), path: '/reports', icon: <BarChart3 className="w-5 h-5" />, roles: ['ADMIN'] },
    { name: t('zakat'), path: '/zakat', icon: <Scale className="w-5 h-5" />, roles: ['ADMIN'] },
    { name: t('barcodes'), path: '/barcodes', icon: <Barcode className="w-5 h-5" />, roles: ['ADMIN', 'CASHIER'] },
    { name: t('audit_logs'), path: '/logs', icon: <Activity className="w-5 h-5" />, roles: ['ADMIN'] },
    { name: t('settings'), path: '/settings', icon: <SettingsIcon className="w-5 h-5" />, roles: ['ADMIN'] },
  ];

  const allowedItems = navItems.filter(item => item.roles.includes(user?.role));

  return (
    <aside
      aria-hidden={sidebarCollapsed}
      className={`${
        sidebarCollapsed
          ? 'w-0 opacity-0 border-0 pointer-events-none'
          : 'w-64 opacity-100 border-e border-slate-100 dark:border-slate-800'
      } bg-white dark:bg-slate-900 flex flex-col h-screen shrink-0 overflow-hidden transition-all duration-200 ease-in-out no-print`}
    >
      <div className="w-64 flex flex-col h-full">
      <div className="p-6">
        <h2 className="text-xl font-black text-brand-600 dark:text-brand-500 tracking-tighter flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0">
                <img src={logo} alt="Logo" className="w-full h-full object-cover" />
            </div>
            Dz POS <span className="text-slate-400 dark:text-slate-600">PRO</span>
        </h2>
      </div>

      <nav className="flex-1 px-4 overflow-y-auto custom-scrollbar">
        <div className="space-y-1">
          {allowedItems.map((item) => (
            <NavLink 
              key={item.path}
              to={item.path}
              className={({ isActive }) => 
                `flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-bold text-sm ${
                  isActive 
                    ? 'bg-brand-500 text-white shadow-lg shadow-brand-500/25' 
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`
              }
            >
              {item.icon}
              {item.name}
            </NavLink>
          ))}
        </div>
      </nav>

      <div className="p-4 border-t border-slate-100 dark:border-slate-800">
        <div className="mb-4 flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
            <div className="w-10 h-10 rounded-full bg-brand-500 flex items-center justify-center font-bold text-white uppercase">
                {user?.username?.[0] || 'U'}
            </div>
            <div className="overflow-hidden">
                <div className="font-bold text-slate-800 dark:text-white truncate">{user?.username}</div>
                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                  {user?.role === 'ADMIN' ? tr('مدير', 'Administrateur', 'Admin') : tr('كاشير', 'Caissier', 'Cashier')}
                </div>
            </div>
        </div>

        <button 
          onClick={() => {
            logout();
            navigate('/');
          }}
          className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-all font-bold text-sm"
        >
          <LogOut className="w-5 h-5" />
          {t('logout')}
        </button>
      </div>
      </div>
    </aside>
  );
}
