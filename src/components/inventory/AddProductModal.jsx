import { useState, useEffect } from 'react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';

export default function AddProductModal({ isOpen, onClose, onAdd, editingProduct }) {
  const { lang, t } = useAppContext();
  const [formData, setFormData] = useState({
    name: '',
    barcode: '',
    costPrice: '',
    sellingPrice: '',
    stock: '',
    alertStock: '5',
  });

  useEffect(() => {
    if (editingProduct) {
      setFormData({
        name: editingProduct.name || '',
        barcode: editingProduct.barcode || '',
        costPrice: editingProduct.costPrice?.toString() || '',
        sellingPrice: editingProduct.sellingPrice?.toString() || '',
        stock: editingProduct.stock?.toString() || '',
        alertStock: editingProduct.alertStock?.toString() || '5',
      });
    } else {
      setFormData({
        name: '', barcode: '', costPrice: '', sellingPrice: '', stock: '', alertStock: '5'
      });
    }
  }, [editingProduct, isOpen]);

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    const data = {
      name: formData.name,
      barcode: formData.barcode || null,
      costPrice: parseFloat(formData.costPrice) || 0,
      sellingPrice: parseFloat(formData.sellingPrice) || 0,
      stock: parseFloat(formData.stock) || 0,
      alertStock: parseFloat(formData.alertStock) || 5,
    };

    // Strict Validation: Compile Logic
    if (data.sellingPrice < 0 || data.costPrice < 0 || data.stock < -9999) { // minimal safety check
        return; 
    }
    
    if (window.electronAPI) {
        try {
            if (editingProduct) {
                await window.electronAPI.updateProduct({ id: editingProduct.id, ...data });
            } else {
                await window.electronAPI.createProduct(data);
            }
            onAdd();
            onClose();
        } catch (err) {
            console.error(err);
        }
    }
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const footer = (
    <>
      <button 
        type="button" 
        onClick={onClose}
        className="flex-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 px-4 py-3 rounded-xl font-bold transition-all"
      >
        {t('cancel')}
      </button>
      <button 
        type="button" 
        onClick={handleSubmit}
        className="flex-1 bg-brand-500 hover:bg-brand-600 text-white px-4 py-3 rounded-xl font-bold transition-all shadow-lg shadow-brand-500/20 active:scale-[0.98]"
      >
        {t('save')}
      </button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editingProduct ? (lang === 'ar' ? 'تعديل منتج' : 'Edit Product') : t('add_product')}
      footer={footer}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">{t('barcode')}</label>
          <input 
            type="text" 
            name="barcode"
            autoFocus
            value={formData.barcode}
            onChange={handleChange}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                document.getElementById('product-name-input').focus();
              }
            }}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-mono text-lg transition-all"
            placeholder={lang === 'ar' ? 'مرر الباركود هنا...' : 'Scan barcode here...'}
          />
        </div>
        
        <div>
          <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">{t('product_name')} *</label>
          <input 
            id="product-name-input"
            type="text" 
            name="name"
            required
            value={formData.name}
            onChange={handleChange}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 text-lg transition-all"
            placeholder={lang === 'ar' ? 'مثال: حليب كانديا 1 لتر' : 'Example: Candia Milk 1L'}
          />
        </div>
        
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">{t('buying_price')} ({lang === 'ar' ? 'دج' : 'DZD'})</label>
            <input 
              type="number" 
              name="costPrice"
              value={formData.costPrice}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">{t('selling_price')} ({lang === 'ar' ? 'دج' : 'DZD'}) *</label>
            <input 
              type="number" 
              name="sellingPrice"
              required
              value={formData.sellingPrice}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold text-brand-600 text-xl"
            />
          </div>
        </div>
        
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">{t('stock_qty')}</label>
            <input 
              type="number" 
              name="stock"
              value={formData.stock}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wider">{t('alert_limit')}</label>
            <input 
              type="number" 
              name="alertStock"
              value={formData.alertStock}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold"
            />
          </div>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

