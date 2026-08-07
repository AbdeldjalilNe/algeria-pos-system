import { useState, useEffect } from 'react';
import { BarChart3, TrendingUp, DollarSign, Activity, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAppContext } from '../../context/AppProvider';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
  Tooltip as ReTooltip,
  Legend
} from 'recharts';

export default function ReportsView() {
  const { lang, theme, t } = useAppContext();
  const [stats, setStats] = useState({ totalRevenue: 0, totalProfit: 0, totalUnpaidCredit: 0 });
  const [weeklyStats, setWeeklyStats] = useState([]);
  const [extendedStats, setExtendedStats] = useState({ topProducts: [], paymentMethods: [] });
  const [loading, setLoading] = useState(true);

  const fetchData = async () => {
    if (window.electronAPI) {
      try {
        const [daily, weekly, extended] = await Promise.all([
          window.electronAPI.getDailyStats(),
          window.electronAPI.getWeeklyStats(),
          window.electronAPI.getExtendedReports()
        ]);
        setStats(daily);
        setWeeklyStats(weekly);
        setExtendedStats(extended);
      } catch (err) {
        console.error('Failed to fetch stats:', err);
      } finally {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const chartColor = theme === 'dark' ? '#22c55e' : '#16a34a';
  const gridColor = theme === 'dark' ? '#334155' : '#e2e8f0';
  const textColor = theme === 'dark' ? '#94a3b8' : '#64748b';

  const exportToExcel = () => {
    try {
        const ws = XLSX.utils.json_to_sheet(weeklyStats);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "WeeklyStats");
        XLSX.writeFile(wb, `dzpos_reports_${new Date().toISOString().split('T')[0]}.xlsx`);
    } catch (err) {
        console.error('Export failed:', err);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 overflow-y-auto">
      <div className="mb-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-brand-500" />
            {t('reports')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'إحصائيات اليوم والأرباح والتوجهات' : "Daily stats, profits, and revenue trends"}</p>
        </div>
        <div className="flex gap-3">
            <button 
                onClick={exportToExcel}
                className="flex items-center gap-2 text-sm font-medium text-slate-600 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-4 py-2 rounded-xl hover:bg-slate-50 transition-colors shadow-sm"
            >
                <Download className="w-4 h-4 text-brand-500" />
                {lang === 'ar' ? 'تصدير Excel' : 'Export Excel'}
            </button>
            <button 
                onClick={fetchData}
                className="text-sm font-medium text-brand-600 bg-brand-50 dark:bg-brand-500/10 px-4 py-2 rounded-xl hover:bg-brand-100 transition-colors"
            >
                {lang === 'ar' ? 'تحديث البيانات' : 'Refresh Data'}
            </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 mb-8">
        <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow-sm border border-slate-200 dark:border-slate-700 hover:shadow-md transition-shadow">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 dark:text-slate-400 font-medium text-sm">{lang === 'ar' ? 'مبيعات اليوم (الصندوق)' : "Today's Sales"}</p>
              <h3 className="text-2xl font-bold text-slate-800 dark:text-white mt-2">
                {stats.totalRevenue.toLocaleString()} {lang === 'ar' ? 'دج' : 'DZD'}
              </h3>
            </div>
            <div className="p-3 bg-brand-50 dark:bg-brand-500/10 rounded-xl text-brand-600 dark:text-brand-400">
              <DollarSign className="w-6 h-6" />
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow-sm border border-slate-200 dark:border-slate-700 hover:shadow-md transition-shadow">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 dark:text-slate-400 font-medium text-sm">{lang === 'ar' ? 'الربح الصافي اليوم' : "Today's Profit"}</p>
              <h3 className="text-2xl font-bold text-slate-800 dark:text-white mt-2">
                {stats.totalProfit.toLocaleString()} {lang === 'ar' ? 'دج' : 'DZD'}
              </h3>
            </div>
            <div className="p-3 bg-green-50 dark:bg-green-500/10 rounded-xl text-green-600 dark:text-green-400">
              <TrendingUp className="w-6 h-6" />
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl p-6 shadow-sm border border-slate-200 dark:border-slate-700 hover:shadow-md transition-shadow">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-slate-500 dark:text-slate-400 font-medium text-sm">{lang === 'ar' ? 'إجمالي الكريدي (الديون)' : 'Total Unpaid Debt'}</p>
              <h3 className="text-2xl font-bold text-slate-800 dark:text-white mt-2">
                {stats.totalUnpaidCredit.toLocaleString()} {lang === 'ar' ? 'دج' : 'DZD'}
              </h3>
            </div>
            <div className="p-3 bg-red-50 dark:bg-red-500/10 rounded-xl text-red-600 dark:text-red-400">
              <Activity className="w-6 h-6" />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 flex-1">
        {/* Revenue Trend Chart */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex flex-col min-h-[400px]">
            <div className="mb-6">
                <h3 className="text-lg font-bold text-slate-800 dark:text-white">
                    {lang === 'ar' ? 'توجه المبيعات (آخر 7 أيام)' : 'Revenue Trend (Last 7 Days)'}
                </h3>
                <p className="text-sm text-slate-400">{lang === 'ar' ? 'إجمالي المبيعات اليومية بالدينار' : 'Total daily revenue in DZD'}</p>
            </div>
            
            <div className="flex-1 w-full">
            {!loading ? (
                <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyStats} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis 
                    dataKey="name" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: textColor, fontSize: 12 }} 
                    dy={10}
                />
                <YAxis 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: textColor, fontSize: 12 }} 
                />
                <Tooltip 
                    cursor={{ fill: theme === 'dark' ? '#1e293b' : '#f1f5f9' }}
                    contentStyle={{ 
                    backgroundColor: theme === 'dark' ? '#1e293b' : '#ffffff',
                    borderColor: theme === 'dark' ? '#334155' : '#e2e8f0',
                    borderRadius: '12px',
                    color: theme === 'dark' ? '#f8fafc' : '#1e293b',
                    boxShadow: '0 10px 15px -3px rgba(0, 0,0, 0.1)'
                    }}
                    itemStyle={{ color: chartColor, fontWeight: 'bold' }}
                    labelStyle={{ marginBottom: '4px', fontWeight: 'bold' }}
                    formatter={(value) => [`${value.toLocaleString()} DZD`, lang === 'ar' ? 'المبيعات' : 'Revenue']}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} barSize={40}>
                    {weeklyStats.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={index === weeklyStats.length - 1 ? '#22c55e' : chartColor} fillOpacity={index === weeklyStats.length - 1 ? 1 : 0.6} />
                    ))}
                </Bar>
                </BarChart>
            </ResponsiveContainer>
            ) : (
                <div className="h-full flex items-center justify-center text-slate-400">
                <div className="animate-pulse">{t('loading')}</div>
                </div>
            )}
            </div>
        </div>

        {/* Payment Methods & Top Products */}
        <div className="flex flex-col gap-6">
            {/* Payment Method Pie Chart */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex flex-col h-[280px]">
                <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-4">
                    {t('payment_analysis')}
                </h3>
                <div className="flex-1">
                    {!loading && (
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie
                                    data={extendedStats.paymentMethods}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={50}
                                    outerRadius={80}
                                    paddingAngle={5}
                                    dataKey="value"
                                >
                                    <Cell fill="#22c55e" />
                                    <Cell fill="#ef4444" />
                                </Pie>
                                <ReTooltip />
                                <Legend />
                            </PieChart>
                        </ResponsiveContainer>
                    )}
                </div>
            </div>

            {/* Top Products */}
            <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex-1">
                <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-4">
                    {t('top_selling')}
                </h3>
                <div className="space-y-4">
                    {extendedStats.topProducts.map((p, idx) => (
                        <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-900 rounded-xl">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-brand-500/10 text-brand-500 flex items-center justify-center font-bold text-sm">
                                    {idx + 1}
                                </div>
                                <span className="font-medium text-slate-700 dark:text-slate-200">{p.name}</span>
                            </div>
                            <span className="font-bold text-brand-600">{p.value} {lang === 'ar' ? 'قطعة' : 'pcs'}</span>
                        </div>
                    ))}
                    {extendedStats.topProducts.length === 0 && !loading && (
                        <p className="text-center text-slate-400 py-10">{lang === 'ar' ? 'لا توجد بيانات كافية' : 'Not enough data'}</p>
                    )}
                </div>
            </div>
        </div>
      </div>
    </div>
  );
}
