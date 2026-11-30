import { useState, useEffect } from 'react';
import { Activity, Search } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';

export default function AuditLogsView() {
  const { t, tr, locale } = useAppContext();
  const [logs, setLogs] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const loadLogs = async () => {
      if (window.electronAPI?.getAuditLogs) {
        try {
          const data = await window.electronAPI.getAuditLogs();
          setLogs(Array.isArray(data) ? data : []);
        } catch (err) {
          console.error('Failed to load audit logs:', err);
        }
      }
    };
    loadLogs();
  }, []);

  const filtered = logs.filter((log) => {
    const q = searchTerm.toLowerCase();
    return (
      !q ||
      (log.action && log.action.toLowerCase().includes(q)) ||
      (log.details && log.details.toLowerCase().includes(q)) ||
      (log.user?.username && log.user.username.toLowerCase().includes(q))
    );
  });

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 overflow-hidden">
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Activity className="w-6 h-6 text-brand-500" />
            {t('audit_logs')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            {tr('سجل العمليات والتعديلات داخل النظام', 'Historique des actions et suppressions', 'System activity and action history')}
          </p>
        </div>
      </div>

      <div className="flex-1 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col min-h-0">
        <div className="p-4 border-b border-slate-100 dark:border-slate-700">
          <div className="relative max-w-md">
            <Search className="w-5 h-5 absolute start-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={tr('بحث في السجل...', 'Rechercher dans le journal...', 'Search logs...')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl ps-12 pe-4 py-2.5 outline-none focus:border-brand-500 text-slate-800 dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 sticky top-0">
              <tr>
                <th className="text-start px-4 py-3 font-bold">{t('date')}</th>
                <th className="text-start px-4 py-3 font-bold">{t('username')}</th>
                <th className="text-start px-4 py-3 font-bold">{tr('العملية', 'Action', 'Action')}</th>
                <th className="text-start px-4 py-3 font-bold">{tr('التفاصيل', 'Détails', 'Details')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="text-center py-12 text-slate-400">
                    {tr('لا توجد سجلات بعد', 'Aucune activité enregistrée', 'No audit logs yet')}
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString(locale)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800 dark:text-white">
                      {log.user?.username || '-'}
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{log.details || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
