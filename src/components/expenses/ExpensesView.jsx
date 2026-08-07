import { useState, useEffect } from 'react';
import { Wallet, Plus, Trash2, Calendar, FileText, Banknote } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';

export default function ExpensesView() {
  const { lang, t, user } = useAppContext();
  const [expenses, setExpenses] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  
  const isAdmin = user?.role === 'ADMIN';

  const loadExpenses = async () => {
    if (window.electronAPI) {
      try {
        const data = await window.electronAPI.getExpenses();
        setExpenses(data);
      } catch (err) {
        console.error(err);
      }
    }
  };

  useEffect(() => {
    loadExpenses();
  }, []);

  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!title || !amount) return;
    
    if (window.electronAPI) {
      await window.electronAPI.createExpense({
        title,
        amount: parseFloat(amount),
        userId: user.id
      });
      setIsModalOpen(false);
      setTitle('');
      setAmount('');
      loadExpenses();
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm(t('confirm'))) {
      if (window.electronAPI) {
        await window.electronAPI.deleteExpense({ id, userId: user.id });
        loadExpenses();
      }
    }
  };

  const totalExpenses = expenses.reduce((sum, exp) => sum + exp.amount, 0);

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 overflow-hidden">
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Wallet className="w-6 h-6 text-brand-500" />
            {t('expenses')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'ar' ? 'إدارة مصاريف المحل (كراء، كهرباء، عمال...)' : 'Manage shop expenses (rent, electricity...)'}
          </p>
        </div>
        
        {isAdmin && (
          <button 
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white px-5 py-2.5 rounded-xl font-bold transition-all shadow-lg shadow-brand-500/20"
          >
            <Plus className="w-5 h-5" />
            {lang === 'ar' ? 'إضافة مصروف' : 'Add Expense'}
          </button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6 shrink-0">
        <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center">
                <Banknote className="w-6 h-6" />
            </div>
            <div>
                <p className="text-sm font-bold text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'إجمالي المصاريف' : 'Total Expenses'}</p>
                <h3 className="text-2xl font-black text-slate-800 dark:text-white">{totalExpenses.toLocaleString('fr-DZ')} د.ج</h3>
            </div>
        </div>
      </div>

      {/* Expenses Table */}
      <div className="flex-1 overflow-auto bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <table className="w-full text-right">
          <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 font-bold sticky top-0 border-b border-slate-200 dark:border-slate-700 z-10">
            <tr>
              <th className="p-4">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
              <th className="p-4">{lang === 'ar' ? 'البيان (الوصف)' : 'Description'}</th>
              <th className="p-4">{lang === 'ar' ? 'المبلغ' : 'Amount'}</th>
              {isAdmin && <th className="p-4 w-20">{t('actions')}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {expenses.map((exp) => (
              <tr key={exp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                <td className="p-4 text-slate-500">{new Date(exp.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-DZ' : 'en-US')}</td>
                <td className="p-4 font-bold text-slate-800 dark:text-white">{exp.title}</td>
                <td className="p-4 font-bold text-red-600 dark:text-red-400">{exp.amount.toLocaleString('fr-DZ')} د.ج</td>
                {isAdmin && (
                  <td className="p-4">
                    <button onClick={() => handleDelete(exp.id)} className="w-8 h-8 rounded-lg flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {expenses.length === 0 && (
                <tr>
                    <td colSpan={isAdmin ? 4 : 3} className="p-10 text-center text-slate-400 font-bold">
                        {lang === 'ar' ? 'لا توجد مصاريف مسجلة' : 'No expenses recorded'}
                    </td>
                </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-md overflow-hidden" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800 dark:text-white">{lang === 'ar' ? 'إضافة مصروف جديد' : 'New Expense'}</h3>
            </div>
            
            <form onSubmit={handleAddExpense} className="p-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">{lang === 'ar' ? 'وصف المصروف (كراء، انترنت...)' : 'Description'}</label>
                  <div className="relative">
                    <FileText className="w-5 h-5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                      type="text" 
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 pr-10 outline-none focus:border-brand-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-2">{lang === 'ar' ? 'المبلغ (د.ج)' : 'Amount'}</label>
                  <div className="relative">
                    <Banknote className="w-5 h-5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input 
                      type="number" 
                      required min="0" step="0.01"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 pr-10 outline-none focus:border-brand-500 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 mt-8">
                <button 
                  type="submit"
                  className="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-bold py-3 rounded-xl transition-colors"
                >
                  {t('save')}
                </button>
                <button 
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold py-3 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                >
                  {t('cancel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
