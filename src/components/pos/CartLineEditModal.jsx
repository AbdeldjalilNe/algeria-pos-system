import { useState, useEffect, useRef } from 'react';
import { Pencil, Percent, Tag, ExternalLink } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ProductThumb from '../ui/ProductThumb';

function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Cart Line Edit Dialog (inspired by dzbuild-pos LineEditDialog):
 * Double-click or click Pencil on any cart item to override unit price
 * (for this sale only OR save permanently to catalog!), apply a % or DA discount,
 * adjust quantity, or open the full product card (Name, Photo, Alert Threshold).
 */
export default function CartLineEditModal({
  item,
  isOpen,
  onClose,
  onApply,
  onOpenFullProductEdit,
  isAdmin,
}) {
  const { tr, currency } = useAppContext();
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [discountKind, setDiscountKind] = useState('percent'); // 'percent' | 'amount'
  const [discountVal, setDiscountVal] = useState('');
  const [savePriceToCatalog, setSavePriceToCatalog] = useState(false);
  const [saving, setSaving] = useState(false);
  const priceRef = useRef(null);

  const isOpenItem = Boolean(item?.product?.isOpenItem || String(item?.product?.id || '').startsWith('open_'));

  useEffect(() => {
    if (!isOpen || !item) return;
    setQty(String(item.qty || 1));
    setUnitPrice(String(item.product?.sellingPrice ?? 0));
    setDiscountKind('percent');
    setDiscountVal('');
    setSavePriceToCatalog(false);
    setTimeout(() => {
      priceRef.current?.focus();
      priceRef.current?.select();
    }, 40);
  }, [isOpen, item]);

  if (!item) return null;

  const basePrice = Math.max(0, Number(unitPrice) || 0);
  const parsedDisc = Math.max(0, Number(discountVal) || 0);
  const effectivePrice =
    parsedDisc > 0
      ? discountKind === 'percent'
        ? Math.max(0, roundMoney(basePrice * (1 - Math.min(100, parsedDisc) / 100)))
        : Math.max(0, roundMoney(basePrice - parsedDisc))
      : roundMoney(basePrice);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const safeQty = Math.max(1, Math.floor(Number(qty) || 1));
    if (!Number.isFinite(effectivePrice) || effectivePrice < 0) return;

    setSaving(true);
    try {
      let updatedProduct = { ...item.product, sellingPrice: effectivePrice };
      if (savePriceToCatalog && isAdmin && !isOpenItem && window.electronAPI?.updateProduct) {
        const dbUpdated = await window.electronAPI.updateProduct({
          id: item.product.id,
          sellingPrice: effectivePrice,
        });
        if (dbUpdated && !dbUpdated._duplicate) {
          updatedProduct = { ...item.product, ...dbUpdated };
        }
      }
      onApply({ product: updatedProduct, qty: safeQty });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Pencil className="w-5 h-5 text-brand-500" />
          {tr('تعديل السطر / السعر / تخفيض', 'Modifier la ligne / Prix / Remise', 'Edit Line / Price / Discount')}
        </span>
      }
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ProductThumb imagePath={item.product?.imagePath} name={item.product?.name} size="md" />
            <div className="min-w-0">
              <p className="font-black text-slate-800 dark:text-white text-sm truncate">{item.product?.name}</p>
              <p className="text-[11px] font-mono text-slate-400">{item.product?.barcode || tr('بدون باركود', 'Sans code-barres', 'No barcode')}</p>
            </div>
          </div>
          {isAdmin && !isOpenItem && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullProductEdit?.(item.product);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-[11px] font-black flex items-center gap-1 shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {tr('الاسم / الصورة', 'Nom / Photo', 'Full Card')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">
              {tr('سعر الوحدة', 'Prix unitaire', 'Unit Price')} ({currency})
            </label>
            <input
              ref={priceRef}
              type="number"
              step="any"
              min="0"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className="w-full text-center text-2xl font-black font-mono bg-slate-50 dark:bg-slate-900 border-2 border-brand-500 rounded-xl p-2.5 outline-none text-brand-600 dark:text-brand-400"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">
              {tr('الكمية', 'Quantité', 'Quantity')}
            </label>
            <input
              type="number"
              min="1"
              max="99999"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full text-center text-2xl font-black font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:border-brand-500 rounded-xl p-2.5 outline-none"
            />
          </div>
        </div>

        {/* Optional Line Discount (% or DA) */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5 text-brand-500" />
              {tr('تخفيض على هذا المنتج (اختياري)', 'Remise sur cet article (optionnel)', 'Line Discount (Optional)')}
            </span>
            <div className="inline-flex rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px] font-black">
              <button
                type="button"
                onClick={() => setDiscountKind('percent')}
                className={`px-2 py-0.5 rounded-md ${discountKind === 'percent' ? 'bg-brand-500 text-white' : 'text-slate-500'}`}
              >
                %
              </button>
              <button
                type="button"
                onClick={() => setDiscountKind('amount')}
                className={`px-2 py-0.5 rounded-md ${discountKind === 'amount' ? 'bg-brand-500 text-white' : 'text-slate-500'}`}
              >
                {currency}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="any"
              min="0"
              placeholder={discountKind === 'percent' ? '10' : '20'}
              value={discountVal}
              onChange={(e) => setDiscountVal(e.target.value)}
              className="flex-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-bold outline-none focus:border-brand-500"
            />
            {discountKind === 'percent' &&
              [5, 10, 15, 20].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setDiscountVal(String(pct))}
                  className="px-2 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-brand-500 text-xs font-black text-slate-600 dark:text-slate-300"
                >
                  -{pct}%
                </button>
              ))}
          </div>
          {parsedDisc > 0 && (
            <div className="text-xs font-black text-emerald-600 dark:text-emerald-400 flex items-center justify-between pt-1">
              <span>{tr('السعر بعد التخفيض:', 'Prix net appliqué :', 'Net unit price:')}</span>
              <span className="font-mono">
                {effectivePrice.toLocaleString()} {currency}
              </span>
            </div>
          )}
        </div>

        {isAdmin && !isOpenItem && (
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={savePriceToCatalog}
              onChange={(e) => setSavePriceToCatalog(e.target.checked)}
              className="w-4 h-4 accent-brand-500"
            />
            <Tag className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
              {tr(
                'حفظ هذا السعر الجديد نهائياً في المخزون للمبيعات القادمة',
                'Enregistrer définitivement ce nouveau prix dans le Stock',
                'Permanently update this selling price in Inventory'
              )}
            </span>
          </label>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-3 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-sm"
          >
            {tr('إلغاء', 'Annuler', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-black text-sm shadow-lg"
          >
            {tr('تطبيق التعديلات (Enter)', 'Appliquer (Entrée)', 'Apply Changes (Enter)')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
