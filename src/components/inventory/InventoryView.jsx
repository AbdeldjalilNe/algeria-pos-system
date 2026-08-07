import { useState, useEffect, useMemo, useRef } from 'react';
import { PackageOpen, AlertTriangle, Plus, Search, Edit, Trash2 } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import AddProductModal from './AddProductModal';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function InventoryView() {
  const { lang, t, user } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [products, setProducts] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [confirmConfig, setConfirmConfig] = useState({ isOpen: false, productId: null });
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false, title: '', message: '', type: 'INFO', onConfirm: null });
  const searchInputRef = useRef(null);

  const isAdmin = user?.role === 'ADMIN';

  const loadProducts = async () => {
    if (window.electronAPI) {
      try {
        const data = await window.electronAPI.getProducts();
        setProducts(data);
      } catch (err) {
        console.error('Failed to load products:', err);
      }
    } else {
      // Mock fallback if running in pure browser for design
      setProducts([
        { id: 1, name: 'حليب كانديا 1 لتر', barcode: '123456789', costPrice: 100, sellingPrice: 110, stock: 15, alertStock: 5 },
        { id: 2, name: 'قهوة فاكتو 250غ', barcode: '987654321', costPrice: 230, sellingPrice: 250, stock: 3, alertStock: 5 },
      ]);
    }
  };

  const handleDelete = (id) => {
    if (!isAdmin) return;
    setConfirmConfig({ isOpen: true, productId: id });
  };

  const handleEdit = (product) => {
    if (!isAdmin) return;
    setEditingProduct(product);
    setIsModalOpen(true);
  };

  const confirmDelete = async (isForced) => {
    if (confirmConfig.productId && window.electronAPI) {
      try {
        await window.electronAPI.deleteProduct({ id: confirmConfig.productId, force: isForced, userId: user.id });
        loadProducts();
      } catch (err) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: err.message,
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false })
        });
      }
    }
  };

  useEffect(() => {
    loadProducts();

    const handleKeyDown = (e) => {
      if (e.key === 'F4') {
        e.preventDefault();
        setSearchTerm('');
        if (searchInputRef.current) searchInputRef.current.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filtered = useMemo(() => {
    return products.filter(
        (p) => p.name.toLowerCase().includes(searchTerm.toLowerCase()) || p.barcode?.includes(searchTerm)
    );
  }, [products, searchTerm]);

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <PackageOpen className="w-6 h-6 text-brand-500" />
            {t('inventory')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'إدارة المنتجات، التنبيهات والأسعار' : 'Product management, alerts and pricing'}</p>
        </div>
        {isAdmin && (
          <button 
            onClick={() => setIsModalOpen(true)}
            className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2 rounded-xl font-medium shadow-md transition-colors flex items-center gap-2"
          >
            <Plus className="w-5 h-5" />
            {t('add_product')}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex-1 flex flex-col overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-700">
          <div className="relative max-w-md">
            <Search className="w-5 h-5 absolute start-3 top-2.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg ps-10 p-2.5 outline-none focus:border-brand-500 transition-colors"
              placeholder={t('search_product')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-start">
            <thead className="bg-slate-50 dark:bg-slate-900/50 sticky top-0 border-b border-slate-200 dark:border-slate-700 z-10">
              <tr className="text-slate-500 dark:text-slate-400 text-sm font-medium uppercase tracking-wider">
                <th className="p-4 text-start">{t('barcode')}</th>
                <th className="p-4 text-start">{t('product_name')}</th>
                <th className="p-4 text-start">{t('buying_price')}</th>
                <th className="p-4 text-start">{t('selling_price')}</th>
                <th className="p-4 text-start">{t('stock_qty')}</th>
                {isAdmin && <th className="p-4 text-center">{t('actions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/20 transition-colors">
                  <td className="p-4 font-mono text-sm text-slate-600 dark:text-slate-300">{p.barcode || '---'}</td>
                  <td className="p-4 font-semibold text-slate-800 dark:text-slate-100 italic">
                    {p.name}
                  </td>
                  <td className="p-4 text-slate-600 dark:text-slate-400 font-mono">
                    {p.costPrice} <span className="text-[10px]">{lang === 'ar' ? 'دج' : 'دج'}</span>
                  </td>
                  <td className="p-4 font-bold text-brand-600 dark:text-brand-400 font-mono">
                    {p.sellingPrice} <span className="text-[10px]">{lang === 'ar' ? 'دج' : 'دج'}</span>
                  </td>
                  <td className="p-4">
                    <span className={`font-bold ${p.stock <= p.alertStock ? 'text-red-600 dark:text-red-400 flex items-center gap-1' : 'text-slate-700 dark:text-slate-300'}`}>
                      {p.stock}
                      {p.stock <= p.alertStock && <AlertTriangle className="w-3 h-3" />}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="p-4">
                      <div className="flex items-center justify-center gap-2">
                        <button 
                          onClick={() => handleEdit(p)}
                          className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-colors" title="تعديل"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => handleDelete(p.id)}
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors" title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-slate-400">
                    {t('no_products')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal for adding products */}
      <AddProductModal 
        isOpen={isModalOpen} 
        editingProduct={editingProduct}
        onClose={() => {
          setIsModalOpen(false);
          setEditingProduct(null);
        }} 
        onAdd={loadProducts}
      />

      <ConfirmDialog 
        isOpen={confirmConfig.isOpen}
        onClose={() => setConfirmConfig({ ...confirmConfig, isOpen: false })}
        onConfirm={confirmDelete}
        title={t('delete')}
        message={lang === 'ar' ? 'هل أنت متأكد من حذف هذا المنتج نهائياً من المخزون؟' : 'Are you sure you want to delete this product from inventory?'}
        type="DANGER"
        confirmText={t('delete')}
        cancelText={t('cancel')}
        showCheckbox={true}
        checkboxLabel={lang === 'ar' ? 'حذف قسري (سيتم مسح سجل مبيعات هذا المنتج من النظام)' : 'Force Delete (Will erase sales history for this product)'}
      />
      <ConfirmDialog 
        isOpen={dialogConfig.isOpen}
        onClose={() => setDialogConfig({ ...dialogConfig, isOpen: false })}
        onConfirm={dialogConfig.onConfirm}
        title={dialogConfig.title}
        message={dialogConfig.message}
        type={dialogConfig.type}
      />
    </div>
  );
}
