import { useState, useEffect, useRef } from 'react';
import { ImagePlus, Trash2, CheckCircle2, RotateCcw, Pin, PlusCircle, Wand2 } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ProductThumb from '../ui/ProductThumb';
import { normalizeScannedBarcode } from '../../utils/barcode';

export default function AddProductModal({
  isOpen,
  onClose,
  onAdd,
  onSaved,
  editingProduct,
  initialBarcode = '',
  initialName = '',
  allowSaveAndNext = false,
  stockHint = '',
}) {
  const { t, tr, currency } = useAppContext();
  const [errorMsg, setErrorMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [matchedExisting, setMatchedExisting] = useState(null);
  const [tempUploadedImage, setTempUploadedImage] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingBarcode, setIsGeneratingBarcode] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    barcode: '',
    costPrice: '',
    sellingPrice: '',
    stock: '',
    alertStock: '5',
    imagePath: '',
    isPinned: false,
  });

  const nameInputRef = useRef(null);
  const sellingPriceRef = useRef(null);
  const barcodeInputRef = useRef(null);

  const activeTarget = editingProduct || matchedExisting;

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setSavedNotice('');
    setMatchedExisting(null);
    setTempUploadedImage(null);
    if (editingProduct) {
      setFormData({
        name: editingProduct.name || '',
        barcode: editingProduct.barcode || '',
        costPrice: editingProduct.costPrice?.toString() || '',
        sellingPrice: editingProduct.sellingPrice?.toString() || '',
        stock: editingProduct.stock?.toString() || '',
        alertStock: editingProduct.alertStock?.toString() || '5',
        imagePath: editingProduct.imagePath || '',
        isPinned: Boolean(editingProduct.isPinned),
      });
    } else {
      const cleanInitBarcode = normalizeScannedBarcode(initialBarcode || '');
      setFormData({
        name: initialName || '',
        barcode: cleanInitBarcode,
        costPrice: '',
        sellingPrice: '',
        stock: '',
        alertStock: '5',
        imagePath: '',
        isPinned: false,
      });
      if (cleanInitBarcode) {
        setTimeout(() => nameInputRef.current?.focus(), 60);
      }
    }
  }, [editingProduct, isOpen, initialBarcode, initialName]);

  const loadExistingIntoForm = (found) => {
    setMatchedExisting(found);
    setErrorMsg('');
    setFormData((prev) => ({
      name: found.name || prev.name,
      barcode: found.barcode || prev.barcode,
      costPrice: found.costPrice ? found.costPrice.toString() : prev.costPrice,
      sellingPrice: found.sellingPrice > 0 ? found.sellingPrice.toString() : prev.sellingPrice,
      stock: found.stock ? found.stock.toString() : prev.stock,
      alertStock: found.alertStock?.toString() || '5',
      imagePath: prev.imagePath || found.imagePath || '',
      isPinned: Boolean(found.isPinned),
    }));
    setTimeout(() => sellingPriceRef.current?.focus(), 60);
  };

  // Automatic 1ms barcode check when adding a new product (AZERTY & Arabic-digit safe)
  const checkExistingBarcode = async (rawCode) => {
    const code = normalizeScannedBarcode(rawCode);
    if (code && code !== (rawCode || '').trim()) {
      setFormData((prev) => ({ ...prev, barcode: code }));
    }
    if (editingProduct) return null;
    if (code.length < 3 || !window.electronAPI?.getProductByBarcode) return null;
    try {
      const found = await window.electronAPI.getProductByBarcode(code);
      if (found) {
        loadExistingIntoForm(found);
        return found;
      }
    } catch (err) {
      console.error('Barcode lookup error:', err);
    }
    return null;
  };

  // Debounced auto-detect when typing/pasting a barcode in Add mode
  useEffect(() => {
    if (!isOpen || editingProduct || matchedExisting) return;
    const code = formData.barcode.trim();
    if (code.length < 4) return;
    const timer = setTimeout(() => {
      checkExistingBarcode(code);
    }, 280);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.barcode, isOpen, editingProduct, matchedExisting]);

  const handleCloseClean = async () => {
    // Delete unsaved temp image if user cancelled without saving
    if (tempUploadedImage && window.electronAPI?.deleteProductImage) {
      await window.electronAPI.deleteProductImage(tempUploadedImage).catch(() => {});
    }
    setTempUploadedImage(null);
    setMatchedExisting(null);
    onClose();
  };

  const handlePickImage = async () => {
    if (!window.electronAPI?.selectProductImage) return;
    try {
      const res = await window.electronAPI.selectProductImage();
      if (res?.filename) {
        if (tempUploadedImage && tempUploadedImage !== res.filename && window.electronAPI?.deleteProductImage) {
          await window.electronAPI.deleteProductImage(tempUploadedImage).catch(() => {});
        }
        setTempUploadedImage(res.filename);
        setFormData((prev) => ({ ...prev, imagePath: res.filename }));
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRemoveImage = async () => {
    if (tempUploadedImage && tempUploadedImage === formData.imagePath && window.electronAPI?.deleteProductImage) {
      await window.electronAPI.deleteProductImage(tempUploadedImage).catch(() => {});
      setTempUploadedImage(null);
    }
    setFormData((prev) => ({ ...prev, imagePath: '' }));
  };

  const handleResetMatch = () => {
    setMatchedExisting(null);
    setErrorMsg('');
    setFormData({
      name: '',
      barcode: '',
      costPrice: '',
      sellingPrice: '',
      stock: '',
      alertStock: '5',
      imagePath: '',
      isPinned: false,
    });
    setTimeout(() => barcodeInputRef.current?.focus(), 40);
  };

  const applyMarginPreset = (pct) => {
    const cost = parseFloat(formData.costPrice);
    if (!Number.isFinite(cost) || cost <= 0) return;
    const raw = cost * (1 + pct / 100);
    // Clean Algerian pricing: round up to nearest 5 DA if >= 20 DA, otherwise integer
    const rounded = raw >= 20 ? Math.ceil(raw / 5) * 5 : Math.ceil(raw);
    setFormData((prev) => ({ ...prev, sellingPrice: String(rounded) }));
  };

  const handleGenerateBarcode = async () => {
    if (!window.electronAPI?.generateUniqueBarcode || isGeneratingBarcode) return;
    setIsGeneratingBarcode(true);
    setErrorMsg('');
    try {
      const res = await window.electronAPI.generateUniqueBarcode();
      if (res?.barcode) {
        if (matchedExisting) setMatchedExisting(null);
        setFormData((prev) => ({ ...prev, barcode: res.barcode }));
        if (!formData.name.trim()) {
          setTimeout(() => nameInputRef.current?.focus(), 40);
        }
      }
    } catch (err) {
      console.error('Barcode generation failed:', err);
      setErrorMsg(
        tr(
          'تعذر توليد باركود جديد',
          'Impossible de générer un code-barres unique',
          'Failed to generate a unique barcode'
        )
      );
    } finally {
      setIsGeneratingBarcode(false);
    }
  };

  const handleSubmit = async (e, { keepOpen = false } = {}) => {
    if (e) e.preventDefault();
    setErrorMsg('');
    setSavedNotice('');
    const normalizedBarcode = normalizeScannedBarcode(formData.barcode);
    const data = {
      name: formData.name.trim(),
      barcode: normalizedBarcode || null,
      costPrice: parseFloat(formData.costPrice) || 0,
      sellingPrice: parseFloat(formData.sellingPrice) || 0,
      stock: parseFloat(formData.stock) || 0,
      alertStock: parseFloat(formData.alertStock) || 5,
      imagePath: formData.imagePath || null,
      isPinned: Boolean(formData.isPinned),
    };

    if (!data.name) {
      setErrorMsg(tr('يرجى إدخال اسم المنتج', 'Veuillez saisir le nom de l’article', 'Please enter a product name'));
      return;
    }
    if (data.sellingPrice < 0 || data.costPrice < 0 || data.stock < -9999) {
      return;
    }

    if (window.electronAPI) {
      setIsSaving(true);
      try {
        let res;
        if (activeTarget) {
          res = await window.electronAPI.updateProduct({ id: activeTarget.id, ...data });
        } else {
          res = await window.electronAPI.createProduct(data);
        }

        // Double safety net: if barcode already exists in the 42k DB, seamlessly switch to edit it
        if (res?._duplicate && res.existing) {
          if (editingProduct) {
            setErrorMsg(
              tr(
                `هذا الباركود مستخدم بالفعل للمنتج: ${res.existing.name}`,
                `Ce code-barres appartient déjà à : ${res.existing.name}`,
                `This barcode already belongs to: ${res.existing.name}`
              )
            );
          } else {
            loadExistingIntoForm(res.existing);
          }
          return;
        }

        setTempUploadedImage(null);
        if (typeof onSaved === 'function') onSaved(res);
        if (typeof onAdd === 'function') onAdd(res);
        if (keepOpen && !editingProduct) {
          setMatchedExisting(null);
          setSavedNotice(
            tr(
              `تم حفظ « ${res?.name || data.name} » ✓ — جاهز للمنتج التالي`,
              `« ${res?.name || data.name} » enregistré ✓ — prêt pour le suivant`,
              `Saved "${res?.name || data.name}" ✓ — ready for next item`
            )
          );
          setFormData({
            name: '',
            barcode: '',
            costPrice: '',
            sellingPrice: '',
            stock: '',
            alertStock: '5',
            imagePath: '',
            isPinned: false,
          });
          setTimeout(() => barcodeInputRef.current?.focus(), 40);
        } else {
          onClose();
        }
      } catch (err) {
        console.error(err);
        setErrorMsg(
          tr(
            'فشل حفظ المنتج: ' + err.message,
            'Échec de l’enregistrement : ' + err.message,
            'Failed to save product: ' + err.message
          )
        );
      } finally {
        setIsSaving(false);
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
        onClick={handleCloseClean}
        className="px-4 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 rounded-xl font-bold transition-all"
      >
        {t('cancel')}
      </button>
      {allowSaveAndNext && !editingProduct && (
        <button
          type="button"
          disabled={isSaving}
          onClick={() => handleSubmit(null, { keepOpen: true })}
          className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-3 rounded-xl font-bold transition-all shadow-md active:scale-[0.98] flex items-center justify-center gap-1.5 text-sm"
        >
          <PlusCircle className="w-4 h-4" />
          {tr('حفظ وإضافة التالي', 'Enregistrer & Suivant', 'Save & Next')}
        </button>
      )}
      <button
        type="button"
        disabled={isSaving}
        onClick={(e) => handleSubmit(e, { keepOpen: false })}
        className="flex-1 bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white px-4 py-3 rounded-xl font-bold transition-all shadow-lg shadow-brand-500/20 active:scale-[0.98]"
      >
        {activeTarget ? tr('تحديث المنتج', 'Mettre à jour', 'Update Product') : t('save')}
      </button>
    </>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleCloseClean}
      title={
        editingProduct
          ? tr('تعديل منتج', 'Modifier l’article', 'Edit Product')
          : matchedExisting
          ? tr('تعديل منتج موجود في القاعدة', 'Article existant détecté', 'Existing Catalog Article')
          : t('add_product')
      }
      footer={footer}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Existing 42k catalog article auto-detected banner */}
        {matchedExisting && !editingProduct && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-emerald-800 dark:text-emerald-300">
                  {tr(
                    'هذا المنتج موجود بالفعل في القاعدة (42 ألف منتج)!',
                    'Article déjà présent dans le catalogue !',
                    'This article is already in the catalog!'
                  )}
                </p>
                <p className="text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {tr(
                    'عدّل سعر البيع أو الاسم أو أضف صورة ثم اضغط على «تحديث المنتج».',
                    'Modifiez simplement le prix, le nom ou ajoutez une photo puis cliquez sur « Mettre à jour ».',
                    'Simply update the selling price, name, or add a photo and click Update.'
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetMatch}
              className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 shrink-0 flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tr('جديد', 'Autre', 'New')}
            </button>
          </div>
        )}

        {savedNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-bold">
            {errorMsg}
          </div>
        )}

        {/* Product Image Picker Row */}
        <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700">
          <ProductThumb imagePath={formData.imagePath} name={formData.name} size="lg" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {tr('صورة المنتج (اختياري)', 'Photo de l’article (optionnel)', 'Product Photo (Optional)')}
            </p>
            <p className="text-[11px] text-slate-400 mb-2.5">
              {tr(
                'أضف صورة من حاسوبك لسهولة التعرف على المنتج في الكاشير.',
                'Importez une image (JPG/PNG/WebP) pour reconnaître facilement l’article en caisse.',
                'Import a local image (JPG/PNG/WebP) for easy recognition at checkout.'
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePickImage}
                className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-brand-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <ImagePlus className="w-4 h-4 text-brand-500" />
                {formData.imagePath
                  ? tr('تغيير الصورة', 'Changer la photo', 'Change Photo')
                  : tr('اختيار صورة', 'Choisir une photo', 'Import Photo')}
              </button>
              {formData.imagePath && (
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-500/10 hover:bg-red-100 text-red-600 dark:text-red-400 text-xs font-bold flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('delete')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">{t('barcode')}</label>
          <div className="flex items-stretch gap-2">
            <input
              ref={barcodeInputRef}
              type="text"
              name="barcode"
              autoFocus={!editingProduct}
              value={formData.barcode}
              onChange={(e) => {
                if (matchedExisting) setMatchedExisting(null);
                handleChange(e);
              }}
              onBlur={() => {
                const cleaned = normalizeScannedBarcode(formData.barcode);
                if (cleaned && cleaned !== formData.barcode.trim()) {
                  setFormData((prev) => ({ ...prev, barcode: cleaned }));
                }
                if (!editingProduct && !matchedExisting) checkExistingBarcode(cleaned);
              }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const found = await checkExistingBarcode(formData.barcode);
                  if (!found) {
                    document.getElementById('product-name-input')?.focus();
                  }
                }
              }}
              className="flex-1 min-w-0 bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-mono text-lg transition-all"
              placeholder={tr('مرر الباركود هنا...', 'Scanner le code-barres ici...', 'Scan barcode here...')}
            />
            <button
              type="button"
              disabled={isGeneratingBarcode}
              onClick={handleGenerateBarcode}
              title={tr(
                'توليد باركود داخلي فريد تلقائياً للمنتجات بدون باركود',
                'Générer automatiquement un code-barres interne EAN-13 unique',
                'Auto-generate a unique internal EAN-13 barcode'
              )}
              className="px-4 py-3 rounded-2xl bg-brand-50 dark:bg-brand-500/15 hover:bg-brand-100 dark:hover:bg-brand-500/25 border border-brand-200 dark:border-brand-500/30 text-brand-700 dark:text-brand-300 font-bold text-xs flex items-center gap-1.5 shrink-0 transition-all active:scale-[0.98] disabled:opacity-50"
            >
              <Wand2 className="w-4 h-4 shrink-0" />
              <span>{tr('توليد', 'Générer', 'Generate')}</span>
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">
            {t('product_name')} *
          </label>
          <input
            ref={nameInputRef}
            id="product-name-input"
            type="text"
            name="name"
            required
            value={formData.name}
            onChange={handleChange}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 text-base font-bold transition-all"
            placeholder={tr('مثال: حليب كانديا 1 لتر', 'Ex. : Lait Candia 1L', 'Example: Candia Milk 1L')}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">
              {t('buying_price')} ({currency})
            </label>
            <input
              type="number"
              step="any"
              name="costPrice"
              value={formData.costPrice}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                {t('selling_price')} ({currency}) *
              </label>
              {parseFloat(formData.costPrice) > 0 && (
                <div className="flex items-center gap-1">
                  {[15, 20, 25, 30].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyMarginPreset(pct)}
                      className="px-1.5 py-0.5 rounded-md bg-brand-50 dark:bg-brand-500/15 hover:bg-brand-500 hover:text-white text-brand-700 dark:text-brand-300 text-[10px] font-black transition-colors"
                    >
                      +{pct}%
                    </button>
                  ))}
                </div>
              )}
            </div>
            <input
              ref={sellingPriceRef}
              type="number"
              step="any"
              name="sellingPrice"
              autoFocus={!!editingProduct}
              required
              value={formData.sellingPrice}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold text-brand-600 text-xl"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">{t('stock_qty')}</label>
            <input
              type="number"
              step="any"
              name="stock"
              value={formData.stock}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold"
            />
            {stockHint && <p className="text-[10px] text-slate-400 mt-1 font-semibold">{stockHint}</p>}
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">{t('alert_limit')}</label>
            <input
              type="number"
              step="any"
              name="alertStock"
              value={formData.alertStock}
              onChange={handleChange}
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 outline-none focus:border-brand-500 font-bold"
            />
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
          <span className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Pin className="w-4 h-4 text-brand-500" />
            {tr(
              'تثبيت المنتج في شاشة الكاسة (وصول سريع)',
              'Épingler cet article dans les favoris de la Caisse (POS)',
              'Pin product to POS Quick-Access Favorites'
            )}
          </span>
          <input
            type="checkbox"
            checked={Boolean(formData.isPinned)}
            onChange={(e) => setFormData((prev) => ({ ...prev, isPinned: e.target.checked }))}
            className="w-4 h-4 accent-brand-500 cursor-pointer"
          />
        </label>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
