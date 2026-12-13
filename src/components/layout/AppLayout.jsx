import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import ShortcutsHelpModal from '../ui/ShortcutsHelpModal';
import { useAppContext } from '../../context/AppProvider';

export default function AppLayout() {
  const navigate = useNavigate();
  const { user } = useAppContext();
  const [showShortcuts, setShowShortcuts] = useState(false);

  // App-wide AZERTY + Arabic-safe navigation shortcuts (uses physical event.code) + F10 cheat sheet
  useEffect(() => {
    const isAdmin = user?.role === 'ADMIN';
    const handleGlobalKeys = (e) => {
      if (e.key === 'F10') {
        e.preventDefault();
        setShowShortcuts((prev) => !prev);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const routeMap = {
          Digit1: '/',
          Digit2: '/inventory',
          Digit3: '/customers',
          Digit4: isAdmin ? '/suppliers' : null,
          Digit5: '/sales',
          Digit6: '/barcodes',
          Digit7: isAdmin ? '/reports' : null,
          Digit8: isAdmin ? '/zakat' : null,
        };
        const target = routeMap[e.code];
        if (target) {
          e.preventDefault();
          setShowShortcuts(false);
          navigate(target);
        }
      }
    };

    const handleOpenShortcutsEvent = () => setShowShortcuts(true);
    window.addEventListener('keydown', handleGlobalKeys);
    window.addEventListener('open-shortcuts-help', handleOpenShortcutsEvent);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeys);
      window.removeEventListener('open-shortcuts-help', handleOpenShortcutsEvent);
    };
  }, [navigate, user]);

  return (
    <div className="flex h-screen w-full bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 overflow-hidden font-body">
      <Sidebar />
      <div className="flex flex-col flex-1 min-w-0">
        <Header onOpenShortcuts={() => setShowShortcuts(true)} />
        <main className="flex-1 overflow-hidden relative">
          <Outlet />
        </main>
      </div>
      <ShortcutsHelpModal isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
    </div>
  );
}
