import { useState, useEffect, useCallback, useRef } from 'react';
import { PackageOpen, AlertTriangle, Plus, Search, Edit, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import AddProductModal from './AddProductModal';
import ConfirmDialog from '../ui/ConfirmDialog';
import ProductThumb from '../ui/ProductThumb';
import { normalizeScannedBarcode } from '../../utils/barcode';

const PAGE_SIZE = 50;

export default function InventoryView() {
  const { t, tr, currency, user } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'priced' | 'in_stock' | 'low_stock'
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalCatalog, setTotalCatalog] = useState(0);
  const [pricedCount, setPricedCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [confirmConfig, setConfirmConfig] = useState({ isOpen: false, productId: null });
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false, title: '', message: '', type: 'INFO', onConfirm: null });
  const searchInputRef = useRef(null);

  const isAdmin = user?.role === 'ADMIN';

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(normalizeScannedBarcode(searchTerm, { minLengthForSearch: 4 }));
      setPage(1);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadProducts = useCallback(async () => {
    if (!window.electronAPI?.getProductsPaginated) return;
    setLoading(true);
    try {
      const res = await window.electronAPI.getProductsPaginated({
        search: debouncedSearch,
        page,
        pageSize: PAGE_SIZE,
        filter,
      });
      setProducts(res.items || []);
      setTotal(res.total || 0);
      setTotalCatalog(res.totalCatalog || 0);
      setPricedCount(res.pricedCount || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      console.error('Failed to load products:', err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, page, filter]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'F4') {
        e.preventDefault();
        setSearchTerm('');
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleDelete = (id) => {
    if (!isAdmin) return;
    setConfirmConfig({ isOpen: true, productId: id });
  };

  const handleEdit = (product) => {
    if (!isAdmin) return;
    setEditingProduct(product);
    setIsModalOpen(true);
  };

  const handleBarcodeEnter = async (e) => {
    if (e.key !== 'Enter') return;
    const code = normalizeScannedBarcode(searchTerm);
    if (!code || !window.electronAPI?.getProductByBarcode) return;
    if (code !== searchTerm.trim()) {
      setSearchTerm(code);
    }
    const exact = await window.electronAPI.getProductByBarcode(code);
    if (exact && isAdmin) {
      setEditingProduct(exact);
      setIsModalOpen(true);
    }
  };

  const confirmDelete = async (isForced) => {
    const targetId = confirmConfig.productId;
    if (!targetId || !window.electronAPI) return;
    try {
      const res = await window.electronAPI.deleteProduct({
        id: targetId,
        force: !!isForced,
        userId: user.id,
      });

      if (res && res.requiresForce) {
        setDialogConfig({
          isOpen: true,
          title: tr('المنتج مرتبط بمبيعات سابقة', 'Article lié à des ventes', 'Product Linked to Past Sales'),
          message: tr(
            `المنتج "${res.productName || ''}" مرتبط بـ ${res.linkedSalesCount || 1} عملية بيع. هل تريد تأكيد الحذف القسري؟ (سيبقى سجل المبيعات والأرباح محفوظاً بدقة)`,
            `L’article « ${res.productName || ''} » est lié à ${res.linkedSalesCount || 1} vente(s). Confirmer la suppression forcée ? (L’historique des ventes et bénéfices reste intact)`,
            `Product "${res.productName || ''}" is linked to ${res.linkedSalesCount || 1} sale record(s). Confirm Force Delete? (Historical sales and profits remain intact)`
          ),
          confirmText: tr('حذف قسري', 'Supprimer de force', 'Force Delete'),
          type: 'DANGER',
          onConfirm: async () => {
            try {
              const forcedRes = await window.electronAPI.deleteProduct({
                id: targetId,
                force: true,
                userId: user.id,
              });
              if (forcedRes && forcedRes.success === false) {
                setDialogConfig({
                  isOpen: true,
                  title: t('error'),
                  message: forcedRes.message || tr('فشل الحذف القسري', 'Échec de la suppression forcée', 'Force delete failed'),
                  type: 'DANGER',
                  onConfirm: null,
                });
                return;
              }
              loadProducts();
              window.dispatchEvent(new CustomEvent('sales-updated'));
            } catch (forceErr) {
              setDialogConfig({
                isOpen: true,
                title: t('error'),
                message: forceErr.message,
                type: 'DANGER',
                onConfirm: null,
              });
            }
          },
        });
        return;
      }

      if (res && res.success === false) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: res.message || tr('فشل حذف المنتج', 'Échec de la suppression', 'Failed to delete product'),
          type: 'DANGER',
          onConfirm: null,
        });
        return;
      }

      loadProducts();
      window.dispatchEvent(new CustomEvent('sales-updated'));
    } catch (err) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: err.message,
        type: 'DANGER',
        onConfirm: null,
      });
    }
  };

  const filterTabs = [
    { id: 'all', label: tr('الكل', 'Tous', 'All'), count: totalCatalog },
    { id: 'priced', label: tr('بها سعر', 'Avec prix', 'Priced'), count: pricedCount },
    { id: 'in_stock', label: tr('متوفرة', 'En stock', 'In Stock') },
    { id: 'low_stock', label: tr('مخزون منخفض', 'Stock bas', 'Low Stock') },
  ];

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex justify-between items-center mb-5 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <PackageOpen className="w-6 h-6 text-brand-500" />
            {t('inventory')}
            <span className="text-xs font-black px-2.5 py-1 rounded-full bg-brand-500/10 text-brand-600 dark:text-brand-400">
              {totalCatalog.toLocaleString()} {tr('منتج', 'articles', 'items')}
            </span>
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm">
            {tr(
              'إدارة المنتجات، تعديل الأسعار والكميات — امسح الباركود للتعديل السريع',
              'Gestion des articles et prix — scannez un code-barres + Entrée pour modifier son prix',
              'Product & price management — scan a barcode + Enter for quick price edit'
            )}
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => {
              setEditingProduct(null);
              setIsModalOpen(true);
            }}
            className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2.5 rounded-xl font-bold shadow-md transition-colors flex items-center gap-2"
          >
            <Plus className="w-5 h-5" />
            {t('add_product')}
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex-1 flex flex-col overflow-hidden min-h-0">
        {/* Search + Filter Bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-5 h-5 absolute start-3 top-2.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg ps-10 pe-3 p-2.5 outline-none focus:border-brand-500 transition-colors"
              placeholder={t('search_product')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={handleBarcodeEnter}
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  filter === tab.id
                    ? 'bg-brand-500 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
                {tab.count !== undefined ? ` (${tab.count.toLocaleString()})` : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-start">
            <thead className="bg-slate-50 dark:bg-slate-900/50 sticky top-0 border-b border-slate-200 dark:border-slate-700 z-10">
              <tr className="text-slate-500 dark:text-slate-400 text-xs font-bold uppercase tracking-wider">
                <th className="p-3.5 text-start">{t('barcode')}</th>
                <th className="p-3.5 text-start">{t('product_name')}</th>
                <th className="p-3.5 text-start">{t('buying_price')}</th>
                <th className="p-3.5 text-start">{t('selling_price')}</th>
                <th className="p-3.5 text-start">{t('stock_qty')}</th>
                {isAdmin && <th className="p-3.5 text-center">{t('actions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="p-10 text-center text-slate-400 font-bold">
                    {t('loading')}
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/20 transition-colors">
                    <td className="p-3.5 font-mono text-xs text-slate-600 dark:text-slate-300">{p.barcode || '---'}</td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-3">
                        <ProductThumb imagePath={p.imagePath} name={p.name} size="sm" />
                        <span className="font-semibold text-slate-800 dark:text-slate-100 text-sm">{p.name}</span>
                      </div>
                    </td>
                    <td className="p-3.5 text-slate-600 dark:text-slate-400 font-mono text-sm">
                      {p.costPrice} <span className="text-[10px]">{currency}</span>
                    </td>
                    <td className="p-3.5 font-bold font-mono text-sm">
                      {p.sellingPrice > 0 ? (
                        <span className="text-brand-600 dark:text-brand-400">
                          {p.sellingPrice} <span className="text-[10px]">{currency}</span>
                        </span>
                      ) : (
                        <span className="text-amber-500 text-xs font-sans">
                          {tr('غير محدد', 'Non défini', 'Not set')}
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-sm">
                      <span
                        className={`font-bold ${
                          p.sellingPrice > 0 && p.stock <= p.alertStock
                            ? 'text-red-600 dark:text-red-400 flex items-center gap-1'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {p.stock}
                        {p.sellingPrice > 0 && p.stock <= p.alertStock && <AlertTriangle className="w-3 h-3" />}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="p-3.5">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => handleEdit(p)}
                            className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-colors"
                            title={tr('تعديل', 'Modifier', 'Edit')}
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(p.id)}
                            className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                            title={t('delete')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
              {!loading && products.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="p-10 text-center text-slate-400">
                    {t('no_products')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between bg-slate-50 dark:bg-slate-900/50 text-xs font-bold text-slate-500">
          <span>
            {tr(
              `عرض ${products.length} من أصل ${total.toLocaleString()} — صفحة ${page} / ${totalPages.toLocaleString()}`,
              `Affichage ${products.length} sur ${total.toLocaleString()} — Page ${page} / ${totalPages.toLocaleString()}`,
              `Showing ${products.length} of ${total.toLocaleString()} — Page ${page} / ${totalPages.toLocaleString()}`
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-brand-500 flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              {tr('السابق', 'Précédent', 'Prev')}
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-brand-500 flex items-center gap-1"
            >
              {tr('التالي', 'Suivant', 'Next')}
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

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
        message={tr(
          'هل أنت متأكد من حذف هذا المنتج نهائياً من المخزون؟',
          'Voulez-vous vraiment supprimer cet article du stock ?',
          'Are you sure you want to delete this product from inventory?'
        )}
        type="DANGER"
        showCheckbox={true}
        checkboxLabel={tr(
          'حذف قسري (سيتم حذف المنتج حتى لو كان مرتبطاً بمبيعات سابقة)',
          'Suppression forcée (supprime même s’il est lié à d’anciennes ventes)',
          'Force Delete (deletes even if linked to past sales)'
        )}
      />

      <ConfirmDialog
        isOpen={dialogConfig.isOpen}
        onClose={() => setDialogConfig({ ...dialogConfig, isOpen: false })}
        onConfirm={dialogConfig.onConfirm}
        title={dialogConfig.title}
        message={dialogConfig.message}
        confirmText={dialogConfig.confirmText}
        type={dialogConfig.type}
      />
    </div>
  );
}
