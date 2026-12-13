import { useState, useEffect, useRef } from 'react';
import { ScanLine, Printer, Edit, ShoppingCart, Layers, AlertTriangle, Plus } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ProductThumb from '../ui/ProductThumb';
import { normalizeScannedBarcode, normalizeLiveBarcodeInput } from '../../utils/barcode';
import { playBeep } from '../../utils/sound';
import { hasProductRemise, getEffectiveSellingPrice, formatRemiseBadge } from '../../utils/pricing';

/**
 * Dedicated Price Check ("Bchhal hada?") modal (F11):
 * Scans any barcode to display big Name, Photo, Selling Price, Stock & FIFO batches
 * WITHOUT adding anything to or disturbing the active customer's cart.
 */
export default function PriceCheckModal({ isOpen, onClose, onAddToCart, onEditProduct, onCreateProduct, isAdmin }) {
  const { tr, currency } = useAppContext();
  const [query, setQuery] = useState('');
  const [product, setProduct] = useState(null);
  const [notFoundCode, setNotFoundCode] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setProduct(null);
    setNotFoundCode('');
    setTimeout(() => inputRef.current?.focus(), 40);
  }, [isOpen]);

  const lookup = async (raw) => {
    const code = normalizeScannedBarcode(raw, { minLengthForSearch: 1 });
    if (!code || !window.electronAPI?.getProductByBarcode) return;
    setLoading(true);
    setNotFoundCode('');
    try {
      const exact = await window.electronAPI.getProductByBarcode(code);
      if (exact) {
        setProduct(exact);
        setQuery('');
        playBeep('ok');
      } else {
        setProduct(null);
        setNotFoundCode(code);
        setQuery('');
        playBeep('error');
      }
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    lookup(query);
  };

  const handlePrintSticker = () => {
    if (!product?.barcode) return;
    window.dispatchEvent(
      new CustomEvent('trigger-barcode-print', {
        detail: {
          data: { ...product, sellingPrice: getEffectiveSellingPrice(product) },
          copies: 1,
        },
      })
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-brand-500" />
          {tr('التحقق من السعر (بشحال هذا؟)', 'Vérification Prix (F11)', 'Price Check (F11)')}
        </span>
      }
      size="md"
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
          {tr(
            'امسح أي باركود لمعرفة السعر والمخزون فوراً دون إضافته إلى سلة الزبون الحالي.',
            'Scannez un code-barres pour voir le prix et le stock sans toucher au panier en cours.',
            'Scan any barcode to inspect price & stock without adding to the active cart.'
          )}
        </p>

        <form onSubmit={handleSubmit}>
          <div className="relative">
            <ScanLine className="w-5 h-5 absolute start-3.5 top-3.5 text-brand-500" />
            <input
              ref={inputRef}
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(normalizeLiveBarcodeInput(e.target.value))}
              placeholder={tr('امسح الباركود هنا واضغط Enter...', 'Scannez le code-barres ici...', 'Scan barcode here...')}
              className="w-full bg-slate-50 dark:bg-slate-900 border-2 border-brand-500 rounded-2xl ps-11 pe-4 py-3 text-base font-mono font-bold outline-none"
            />
          </div>
        </form>

        {loading && (
          <div className="py-6 text-center text-sm font-bold text-slate-400">
            {tr('جاري البحث...', 'Recherche...', 'Looking up...')}
          </div>
        )}

        {!loading && notFoundCode && (
          <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 text-sm font-bold flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>
                {tr(`الباركود "${notFoundCode}" غير موجود في قاعدة البيانات`, `Code-barres "${notFoundCode}" introuvable`, `Barcode "${notFoundCode}" not found`)}
              </span>
            </div>
            {isAdmin && onCreateProduct && (
              <button
                type="button"
                onClick={() => {
                  const code = notFoundCode;
                  onClose();
                  onCreateProduct(code);
                }}
                className="px-3.5 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-black flex items-center gap-1.5 shadow-sm shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
                {tr('إنشاء هذا المنتج', 'Créer cet article', 'Create Product')}
              </button>
            )}
          </div>
        )}

        {!loading && product && (
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-4">
            <div className="flex items-center gap-4">
              <ProductThumb imagePath={product.imagePath} name={product.name} size="xl" />
              <div className="min-w-0 flex-1">
                <p className="text-lg font-black text-slate-800 dark:text-white leading-snug">{product.name}</p>
                <p className="text-xs font-mono text-slate-400 mt-0.5">{product.barcode || '---'}</p>
                <div className="mt-2 flex flex-wrap items-baseline gap-2">
                  {hasProductRemise(product) && (
                    <>
                      <span className="text-base font-bold font-mono line-through text-slate-400">
                        {Number(product.sellingPrice || 0).toLocaleString()} {currency}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500 text-white text-xs font-black font-mono">
                        {formatRemiseBadge(product, currency)}
                      </span>
                    </>
                  )}
                  <span
                    className={`text-3xl font-black font-mono ${
                      hasProductRemise(product)
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-brand-600 dark:text-brand-400'
                    }`}
                  >
                    {getEffectiveSellingPrice(product).toLocaleString()}
                  </span>
                  <span className="text-sm font-bold text-slate-400">{currency}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <span className="block text-[10px] font-black uppercase text-slate-400">
                  {tr('المخزون المتوفر', 'Stock disponible', 'Stock on hand')}
                </span>
                <span
                  className={`text-lg font-black font-mono ${
                    product.stock <= (product.alertStock ?? 5)
                      ? 'text-red-500'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {product.stock}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                <span className="block text-[10px] font-black uppercase text-slate-400">
                  {tr('حد التنبيه', 'Seuil d’alerte', 'Alert limit')}
                </span>
                <span className="text-lg font-black font-mono text-slate-700 dark:text-slate-200">
                  {product.alertStock ?? 5}
                </span>
              </div>
            </div>

            {Array.isArray(product.batches) && product.batches.length > 0 && (
              <div className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center gap-2">
                <Layers className="w-4 h-4 shrink-0" />
                <span>
                  {tr(
                    `دفعة FIFO قادمة: +${product.batches[0].remainingQty} بسعر ${product.batches[0].sellingPrice} ${currency}`,
                    `Prochain lot FIFO : +${product.batches[0].remainingQty} à ${product.batches[0].sellingPrice} ${currency}`,
                    `Next FIFO batch: +${product.batches[0].remainingQty} @ ${product.batches[0].sellingPrice} ${currency}`
                  )}
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onAddToCart?.(product);
                  onClose();
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm"
              >
                <ShoppingCart className="w-4 h-4" />
                {tr('إضافة للسلة', 'Ajouter au panier', 'Add to Cart')}
              </button>
              {product.barcode && (
                <button
                  type="button"
                  onClick={handlePrintSticker}
                  className="py-2.5 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 text-xs font-black flex items-center gap-1.5 border border-emerald-200 dark:border-emerald-500/30"
                >
                  <Printer className="w-4 h-4" />
                  {tr('ملصق', 'Étiquette', 'Label')}
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditProduct?.(product);
                  }}
                  className="py-2.5 px-3 rounded-xl bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 text-blue-700 dark:text-blue-300 text-xs font-black flex items-center gap-1.5 border border-blue-200 dark:border-blue-500/30"
                >
                  <Edit className="w-4 h-4" />
                  {tr('تعديل', 'Modifier', 'Edit')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
