import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  PackageOpen,
  AlertTriangle,
  Plus,
  Search,
  Edit,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Pin,
  Check,
  X,
  Layers,
  Zap,
  Printer,
  Scale,
  Percent,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import AddProductModal from './AddProductModal';
import ConfirmDialog from '../ui/ConfirmDialog';
import Modal from '../ui/Modal';
import ProductThumb from '../ui/ProductThumb';
import { normalizeScannedBarcode, normalizeLiveBarcodeInput } from '../../utils/barcode';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { playBeep } from '../../utils/sound';
import { formatDzd } from '../../utils/zakat';
import { normalizeRemise, hasProductRemise, getEffectiveSellingPrice, formatRemiseBadge } from '../../utils/pricing';

const PAGE_SIZE = 50;

export default function InventoryView() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, tr, currency, user } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'pinned' | 'priced' | 'in_stock' | 'low_stock'
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalCatalog, setTotalCatalog] = useState(0);
  const [pricedCount, setPricedCount] = useState(0);
  const [pinnedCount, setPinnedCount] = useState(0);
  const [discountedCount, setDiscountedCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [inventorySummary, setInventorySummary] = useState(null);

  // Feature 4: Inline quick-edit state for scanned / selected product row (Admin only)
  const [activeRowId, setActiveRowId] = useState(null);
  const [inlineDraft, setInlineDraft] = useState({
    costPrice: '',
    sellingPrice: '',
    stock: '',
    discountType: 'PERCENT',
    discountValue: '',
  });
  const [inlineSaving, setInlineSaving] = useState(false);
  const [savedFlashId, setSavedFlashId] = useState(null);
  const [statusToast, setStatusToast] = useState('');
  const [unknownBarcode, setUnknownBarcode] = useState('');
  const [createInitialBarcode, setCreateInitialBarcode] = useState('');
  const [previewProduct, setPreviewProduct] = useState(null);
  const [batchModalProduct, setBatchModalProduct] = useState(null);
  const [batchActionBusy, setBatchActionBusy] = useState(false);
  const [pendingBatchConfirm, setPendingBatchConfirm] = useState(null); // { batchId, type: 'promote' | 'delete' }

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [confirmConfig, setConfirmConfig] = useState({ isOpen: false, productId: null });
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false, title: '', message: '', type: 'INFO', onConfirm: null });

  const searchInputRef = useRef(null);
  const inlineCostRef = useRef(null);
  const inlineSellRef = useRef(null);
  const inlineStockRef = useRef(null);
  const inlineDiscountRef = useRef(null);
  const inlineFieldPreRef = useRef({ field: null, value: '' });
  const toastTimerRef = useRef(null);

  const isAdmin = user?.role === 'ADMIN';

  const showToast = useCallback((msg) => {
    setStatusToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setStatusToast(''), 2500);
  }, []);

  const focusScanBar = useCallback((select = true) => {
    setTimeout(() => {
      const el = searchInputRef.current;
      if (el) {
        el.focus();
        if (select) el.select();
      }
    }, 30);
  }, []);

  // Auto-focus search/scan bar immediately when entering Inventory
  useEffect(() => {
    focusScanBar(false);
  }, [focusScanBar]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(normalizeScannedBarcode(searchTerm, { minLengthForSearch: 4 }));
      setPage(1);
    }, 140);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadSummary = useCallback(async () => {
    if (!window.electronAPI?.getInventorySummary) return;
    try {
      const sum = await window.electronAPI.getInventorySummary();
      if (sum) setInventorySummary(sum);
    } catch (err) {
      console.error('Failed to load inventory summary:', err);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    if (!window.electronAPI?.getProductsPaginated) return;
    setLoading(true);
    try {
      const [res] = await Promise.all([
        window.electronAPI.getProductsPaginated({
          search: debouncedSearch,
          page,
          pageSize: PAGE_SIZE,
          filter,
        }),
        loadSummary(),
      ]);
      setProducts(res.items || []);
      setTotal(res.total || 0);
      setTotalCatalog(res.totalCatalog || 0);
      setPricedCount(res.pricedCount || 0);
      setPinnedCount(res.pinnedCount || 0);
      setDiscountedCount(res.discountedCount || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      console.error('Failed to load products:', err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, page, filter, loadSummary]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  // Activate inline quick-edit on a product row (Buying Price, Selling Price, Quantity, Remise)
  const activateInlineEdit = useCallback(
    (product, focusField = 'costPrice') => {
      if (!isAdmin || !product) return;
      const hasDisc = hasProductRemise(product);
      setActiveRowId(product.id);
      setInlineDraft({
        costPrice: String(product.costPrice ?? 0),
        sellingPrice: String(product.sellingPrice ?? 0),
        stock: String(product.stock ?? 0),
        discountType: hasDisc ? product.discountType : 'PERCENT',
        discountValue: hasDisc ? String(product.discountValue) : '',
      });
      setTimeout(() => {
        const refMap = {
          costPrice: inlineCostRef.current,
          sellingPrice: inlineSellRef.current,
          stock: inlineStockRef.current,
          discountValue: inlineDiscountRef.current,
        };
        const target = refMap[focusField] || inlineCostRef.current;
        if (target) {
          target.focus();
          target.select();
        }
      }, 40);
    },
    [isAdmin]
  );

  const cancelInlineEdit = useCallback(
    (refocusScan = true) => {
      setActiveRowId(null);
      setInlineDraft({ costPrice: '', sellingPrice: '', stock: '', discountType: 'PERCENT', discountValue: '' });
      if (refocusScan) focusScanBar(true);
    },
    [focusScanBar]
  );

  const saveInlineEdit = useCallback(
    async (overrideDraft = null, { refocusScan = true } = {}) => {
      if (!isAdmin || !activeRowId || inlineSaving || !window.electronAPI?.updateProduct) return false;
      const draft = overrideDraft || inlineDraft;
      const costPrice = parseFloat(draft.costPrice);
      const sellingPrice = parseFloat(draft.sellingPrice);
      const stock = parseFloat(draft.stock);
      const cleanDiscount = normalizeRemise(draft.discountType, draft.discountValue);

      if (!Number.isFinite(costPrice) || costPrice < 0 || !Number.isFinite(sellingPrice) || sellingPrice < 0 || !Number.isFinite(stock)) {
        showToast(tr('يرجى إدخال أرقام صحيحة', 'Veuillez saisir des valeurs numériques valides', 'Please enter valid numbers'));
        return false;
      }

      const prevItem = products.find((p) => p.id === activeRowId);
      const hadDiscountBefore = hasProductRemise(prevItem);

      setInlineSaving(true);
      try {
        const updated = await window.electronAPI.updateProduct({
          id: activeRowId,
          costPrice,
          sellingPrice,
          stock,
          discountType: cleanDiscount.discountType,
          discountValue: cleanDiscount.discountValue,
        });
        const hasDiscountAfter = hasProductRemise(updated);
        setProducts((prev) => {
          if (filter === 'discounted' && !hasDiscountAfter) {
            return prev.filter((p) => p.id !== updated.id);
          }
          return prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p));
        });
        if (hadDiscountBefore !== hasDiscountAfter) {
          setDiscountedCount((c) => Math.max(0, c + (hasDiscountAfter ? 1 : -1)));
        }
        loadSummary();
        setSavedFlashId(updated.id);
        setTimeout(() => setSavedFlashId((cur) => (cur === updated.id ? null : cur)), 1600);
        setActiveRowId(null);
        showToast(
          tr(
            `تم حفظ "${updated.name}" بنجاح ✓`,
            `« ${updated.name} » mis à jour ✓`,
            `Saved "${updated.name}" ✓`
          )
        );
        window.dispatchEvent(new CustomEvent('sales-updated'));
        if (refocusScan) focusScanBar(true);
        return true;
      } catch (err) {
        showToast(err.message || t('error'));
        return false;
      } finally {
        setInlineSaving(false);
      }
    },
    [isAdmin, activeRowId, inlineSaving, inlineDraft, products, filter, showToast, tr, t, focusScanBar, loadSummary]
  );

  // Surface a scanned barcode immediately at the top & activate inline edit (Admin)
  const handleBarcodeLookup = useCallback(
    async (rawCode) => {
      const code = normalizeScannedBarcode(rawCode, { minLengthForSearch: 1 });
      if (!code || !window.electronAPI?.getProductByBarcode) return;
      setFilter('all');
      setSearchTerm(code);
      setDebouncedSearch(code);
      setPage(1);

      const exact = await window.electronAPI.getProductByBarcode(code);
      if (exact) {
        setUnknownBarcode('');
        playBeep('ok');
        setProducts((prev) => {
          const rest = prev.filter((p) => p.id !== exact.id);
          return [exact, ...rest];
        });
        if (isAdmin) {
          activateInlineEdit(exact, 'costPrice');
        }
      } else {
        setActiveRowId(null);
        setUnknownBarcode(code);
        playBeep('error');
        showToast(
          tr(
            `الباركود "${code}" غير موجود — يمكنك إنشاؤه بضغطة واحدة أعلاه`,
            `Code-barres "${code}" introuvable — créez-le en 1 clic ci-dessus`,
            `Barcode "${code}" not found — create it in 1 click above`
          )
        );
        focusScanBar(true);
      }
    },
    [isAdmin, activateInlineEdit, showToast, tr, focusScanBar]
  );

  // Deep-link from Header Low-Stock Bell dropdown: jump straight to the clicked product & open inline edit
  useEffect(() => {
    const st = location.state;
    if (!st || (!st.focusProductId && !st.focusQuery && !st.focusBarcode)) return;
    let cancelled = false;
    (async () => {
      setFilter('all');
      setUnknownBarcode('');
      const q = st.focusBarcode || st.focusQuery || '';
      if (q) {
        setSearchTerm(q);
        setDebouncedSearch(q);
        setPage(1);
      }
      if (st.focusProductId && window.electronAPI?.getProductById) {
        const prod = await window.electronAPI.getProductById(st.focusProductId);
        if (!cancelled && prod) {
          setProducts((prev) => [prod, ...prev.filter((p) => p.id !== prod.id)]);
          if (isAdmin) activateInlineEdit(prod, 'stock');
        }
      }
      if (!cancelled) {
        navigate('/inventory', { replace: true, state: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [location.state, isAdmin, activateInlineEdit, navigate]);

  const handlePrintBarcodeSticker = (e, prod) => {
    if (e) e.stopPropagation();
    if (!prod?.barcode) {
      showToast(tr('هذا المنتج لا يملك باركود للطباعة', 'Cet article n’a pas de code-barres', 'Product has no barcode'));
      return;
    }
    window.dispatchEvent(
      new CustomEvent('trigger-barcode-print', {
        detail: { data: { ...prod, sellingPrice: getEffectiveSellingPrice(prod) }, copies: 1 },
      })
    );
  };

  // Global capture-phase HID barcode scanner + Layer-3 burst rescue inside inline numeric inputs
  const anyModalOpen = Boolean(isModalOpen || confirmConfig.isOpen || dialogConfig.isOpen || previewProduct || batchModalProduct);
  useBarcodeScanner({
    enabled: !anyModalOpen,
    onScan: (code) => {
      handleBarcodeLookup(code);
    },
    onBurstRescue: (code) => {
      // Revert burst garbage in the active inline field, then jump cleanly to the newly scanned item
      const savedField = inlineFieldPreRef.current;
      if (savedField.field) {
        setInlineDraft((prev) => ({ ...prev, [savedField.field]: savedField.value }));
      }
      setActiveRowId(null);
      handleBarcodeLookup(code);
    },
  });

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (anyModalOpen) return;
      if (e.key === 'F4') {
        e.preventDefault();
        setActiveRowId(null);
        setSearchTerm('');
        focusScanBar(false);
        return;
      }
      if (e.key === 'Escape') {
        if (activeRowId) {
          e.preventDefault();
          cancelInlineEdit(true);
        } else if (searchTerm) {
          e.preventDefault();
          setSearchTerm('');
          focusScanBar(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [anyModalOpen, activeRowId, cancelInlineEdit, searchTerm, focusScanBar]);

  const handleDelete = (id) => {
    if (!isAdmin) return;
    setConfirmConfig({ isOpen: true, productId: id });
  };

  const handleEdit = (product) => {
    if (!isAdmin) return;
    setActiveRowId(null);
    setEditingProduct(product);
    setIsModalOpen(true);
  };

  const handleTogglePin = async (e, product) => {
    e.stopPropagation();
    if (!isAdmin || !window.electronAPI?.togglePinProduct) return;
    try {
      const updated = await window.electronAPI.togglePinProduct({
        id: product.id,
        isPinned: !product.isPinned,
      });
      setProducts((prev) => {
        if (filter === 'pinned' && !updated.isPinned) {
          return prev.filter((p) => p.id !== updated.id);
        }
        return prev.map((p) => (p.id === updated.id ? { ...p, isPinned: updated.isPinned } : p));
      });
      setPinnedCount((c) => Math.max(0, c + (updated.isPinned ? 1 : -1)));
      showToast(
        updated.isPinned
          ? tr(`تم تثبيت "${updated.name}" في شاشة الكاسة 📌`, `« ${updated.name} » épinglé en Caisse 📌`, `Pinned "${updated.name}" to POS 📌`)
          : tr(`تم إلغاء تثبيت "${updated.name}"`, `« ${updated.name} » désépinglé`, `Unpinned "${updated.name}"`)
      );
    } catch (err) {
      showToast(err.message || t('error'));
    }
  };

  const handlePromoteBatchNow = async (batchId) => {
    if (!isAdmin || !window.electronAPI?.promoteStockBatch || batchActionBusy) return;
    setBatchActionBusy(true);
    try {
      const updated = await window.electronAPI.promoteStockBatch({ batchId, userId: user?.id || null });
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
      setPendingBatchConfirm(null);
      setBatchModalProduct(updated.batches?.length > 0 ? updated : null);
      loadSummary();
      showToast(
        tr(
          `تم تفعيل الدفعة لـ "${updated.name}" (${updated.sellingPrice} ${currency}) ✓`,
          `Lot activé pour « ${updated.name} » (${updated.sellingPrice} ${currency}) ✓`,
          `Activated FIFO batch for "${updated.name}" (${updated.sellingPrice} ${currency}) ✓`
        )
      );
      window.dispatchEvent(new CustomEvent('sales-updated'));
    } catch (err) {
      showToast(err.message || t('error'));
    } finally {
      setBatchActionBusy(false);
    }
  };

  const handleDeleteBatch = async (productId, batchId) => {
    if (!isAdmin || !window.electronAPI?.deleteStockBatch || batchActionBusy) return;
    setBatchActionBusy(true);
    try {
      await window.electronAPI.deleteStockBatch({ batchId, userId: user?.id || null });
      setPendingBatchConfirm(null);
      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId ? { ...p, batches: (p.batches || []).filter((b) => b.id !== batchId) } : p
        )
      );
      setBatchModalProduct((cur) => {
        if (!cur || cur.id !== productId) return cur;
        const nextBatches = (cur.batches || []).filter((b) => b.id !== batchId);
        return nextBatches.length > 0 ? { ...cur, batches: nextBatches } : null;
      });
      loadSummary();
      showToast(tr('تم حذف الدفعة المعلقة', 'Lot en attente supprimé', 'Queued batch deleted'));
    } catch (err) {
      showToast(err.message || t('error'));
    } finally {
      setBatchActionBusy(false);
    }
  };

  const handleBarcodeEnter = async (e) => {
    if (e.key !== 'Enter') return;
    const raw = searchTerm.trim();
    if (!raw) return;
    e.preventDefault();
    await handleBarcodeLookup(raw);
  };

  const handleInlineKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      saveInlineEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelInlineEdit(true);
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

      if (activeRowId === targetId) setActiveRowId(null);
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
    { id: 'pinned', label: tr('📌 المثبتة', '📌 Favoris', '📌 Pinned'), count: pinnedCount },
    { id: 'discounted', label: tr('% في التخفيض', '% En remise', '% Promo'), count: discountedCount },
    { id: 'priced', label: tr('بها سعر', 'Avec prix', 'Priced'), count: pricedCount },
    { id: 'in_stock', label: tr('متوفرة', 'En stock', 'In Stock') },
    { id: 'low_stock', label: tr('مخزون منخفض', 'Stock bas', 'Low Stock') },
  ];

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex justify-between items-center mb-4 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <PackageOpen className="w-6 h-6 text-brand-500" />
            {t('inventory')}
            <span className="text-xs font-black px-2.5 py-1 rounded-full bg-brand-500/10 text-brand-600 dark:text-brand-400">
              {totalCatalog.toLocaleString()} {tr('منتج', 'articles', 'items')}
            </span>
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm">
            {isAdmin
              ? tr(
                  'امسح الباركود أو اضغط على أي سطر لتعديل سعر الشراء والبيع والكمية مباشرة (Tab للتنقل · Enter للحفظ)',
                  'Scannez un code-barres ou cliquez sur une ligne pour modifier Achat / Vente / Stock en direct (Tab · Entrée)',
                  'Scan a barcode or click a row to inline-edit Buying, Selling & Stock (Tab to move · Enter to save)'
                )
              : tr(
                  'عرض المنتجات والأسعار والمخزون — امسح الباركود للبحث الفوري',
                  'Consultation du stock et des prix — scannez un code-barres pour rechercher',
                  'Browse stock & prices — scan a barcode for instant lookup'
                )}
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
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

      {unknownBarcode && isAdmin && (
        <div className="mb-3 px-4 py-2.5 rounded-2xl bg-red-50 dark:bg-red-500/15 border-2 border-red-300 dark:border-red-500/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {tr('الباركود غير موجود في المخزون:', 'Code-barres introuvable :', 'Barcode not in inventory:')}{' '}
              <strong className="font-mono px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/50">{unknownBarcode}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setCreateInitialBarcode(unknownBarcode);
                setUnknownBarcode('');
                setIsModalOpen(true);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              {tr(`إنشاء « ${unknownBarcode} » الآن`, `Créer « ${unknownBarcode} » maintenant`, `Create "${unknownBarcode}" now`)}
            </button>
            <button
              type="button"
              onClick={() => setUnknownBarcode('')}
              className="p-1 text-red-500 hover:bg-red-100 dark:hover:bg-red-500/20 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {statusToast && (
        <div className="mb-3 px-4 py-2.5 rounded-xl bg-brand-50 dark:bg-brand-500/15 border border-brand-200 dark:border-brand-500/30 text-brand-700 dark:text-brand-300 text-xs font-bold shrink-0">
          {statusToast}
        </div>
      )}

      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex-1 flex flex-col overflow-hidden min-h-0">
        {/* Search + Filter Bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-5 h-5 absolute start-3 top-2.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg ps-10 pe-12 p-2.5 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition-all"
              placeholder={t('search_product')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(normalizeLiveBarcodeInput(e.target.value))}
              onKeyDown={handleBarcodeEnter}
            />
            <kbd className="absolute end-2.5 top-3 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500">
              F4
            </kbd>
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
        <div className="flex-1 overflow-auto custom-scrollbar">
          <table className="w-full text-start">
            <thead className="bg-slate-50 dark:bg-slate-900/50 sticky top-0 border-b border-slate-200 dark:border-slate-700 z-10">
              <tr className="text-slate-500 dark:text-slate-400 text-xs font-bold uppercase tracking-wider">
                <th className="p-3.5 text-start">{t('barcode')}</th>
                <th className="p-3.5 text-start">{t('product_name')}</th>
                <th className="p-3.5 text-start">{t('buying_price')}</th>
                <th className="p-3.5 text-start">{t('selling_price')}</th>
                <th className="p-3.5 text-start">{t('stock_qty')}</th>
                <th className="p-3.5 text-center">{tr('التخفيض', 'Remise', 'Discount')}</th>
                {isAdmin && <th className="p-3.5 text-center">{t('actions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="p-10 text-center text-slate-400 font-bold">
                    {t('loading')}
                  </td>
                </tr>
              ) : (
                products.map((p) => {
                  const isInlineActive = isAdmin && activeRowId === p.id;
                  const justSaved = savedFlashId === p.id;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => {
                        if (isAdmin && !isInlineActive) activateInlineEdit(p, 'costPrice');
                      }}
                      className={`transition-all ${
                        isInlineActive
                          ? 'bg-brand-50 dark:bg-brand-500/15 ring-2 ring-inset ring-brand-500 shadow-sm'
                          : justSaved
                          ? 'bg-emerald-50/70 dark:bg-emerald-500/10'
                          : isAdmin
                          ? 'hover:bg-brand-50/45 dark:hover:bg-brand-500/10 cursor-pointer'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-700/20'
                      }`}
                    >
                      <td className="p-3.5 font-mono text-xs text-slate-600 dark:text-slate-300">{p.barcode || '---'}</td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (p.imagePath) setPreviewProduct(p);
                            }}
                            title={p.imagePath ? tr('معاينة الصورة', 'Agrandir la photo', 'Preview photo') : ''}
                            className={p.imagePath ? 'cursor-zoom-in transition-transform hover:scale-105' : 'cursor-default'}
                          >
                            <ProductThumb imagePath={p.imagePath} name={p.name} size="sm" />
                          </button>
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800 dark:text-slate-100 text-sm flex items-center gap-1.5">
                              <span className="truncate">{p.name}</span>
                              {p.isPinned && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-brand-500/15 text-brand-600 dark:text-brand-400 text-[10px] font-black shrink-0">
                                  <Pin className="w-2.5 h-2.5 me-0.5" />
                                  POS
                                </span>
                              )}
                              {justSaved && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-brand-500 text-white text-[10px] font-black shrink-0">
                                  ✓
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Buying Price (Inline Editable on Active Row) */}
                      <td className="p-3 font-mono text-sm" onClick={(e) => isInlineActive && e.stopPropagation()}>
                        {isInlineActive ? (
                          <input
                            ref={inlineCostRef}
                            data-scanner-guard="true"
                            type="number"
                            step="any"
                            min="0"
                            value={inlineDraft.costPrice}
                            onFocus={(e) => {
                              inlineFieldPreRef.current = { field: 'costPrice', value: inlineDraft.costPrice };
                              e.target.select();
                            }}
                            onChange={(e) => setInlineDraft((d) => ({ ...d, costPrice: e.target.value }))}
                            onKeyDown={handleInlineKeyDown}
                            className="w-24 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-brand-500 text-slate-800 dark:text-white font-black text-sm outline-none shadow-xs"
                          />
                        ) : (
                          <span className="text-slate-600 dark:text-slate-400">
                            {p.costPrice} <span className="text-[10px]">{currency}</span>
                          </span>
                        )}
                      </td>

                      {/* Selling Price (Inline Editable on Active Row) */}
                      <td className="p-3 font-bold font-mono text-sm" onClick={(e) => isInlineActive && e.stopPropagation()}>
                        {isInlineActive ? (
                          <input
                            ref={inlineSellRef}
                            data-scanner-guard="true"
                            type="number"
                            step="any"
                            min="0"
                            value={inlineDraft.sellingPrice}
                            onFocus={(e) => {
                              inlineFieldPreRef.current = { field: 'sellingPrice', value: inlineDraft.sellingPrice };
                              e.target.select();
                            }}
                            onChange={(e) => setInlineDraft((d) => ({ ...d, sellingPrice: e.target.value }))}
                            onKeyDown={handleInlineKeyDown}
                            className="w-24 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-brand-500 text-brand-600 dark:text-brand-400 font-black text-sm outline-none shadow-xs"
                          />
                        ) : p.sellingPrice > 0 ? (
                          hasProductRemise(p) ? (
                            <div className="flex flex-col leading-tight">
                              <span className="text-[11px] line-through text-slate-400">
                                {p.sellingPrice} {currency}
                              </span>
                              <span className="text-amber-600 dark:text-amber-400 font-black">
                                {getEffectiveSellingPrice(p)} <span className="text-[10px]">{currency}</span>
                              </span>
                            </div>
                          ) : (
                            <span className="text-brand-600 dark:text-brand-400">
                              {p.sellingPrice} <span className="text-[10px]">{currency}</span>
                            </span>
                          )
                        ) : (
                          <span className="text-amber-500 text-xs font-sans">
                            {tr('غير محدد', 'Non défini', 'Not set')}
                          </span>
                        )}
                      </td>

                      {/* Stock Quantity (Inline Editable on Active Row + Queued FIFO Batch Badge) */}
                      <td className="p-3 text-sm font-mono" onClick={(e) => isInlineActive && e.stopPropagation()}>
                        {isInlineActive ? (
                          <input
                            ref={inlineStockRef}
                            data-scanner-guard="true"
                            type="number"
                            step="any"
                            value={inlineDraft.stock}
                            onFocus={(e) => {
                              inlineFieldPreRef.current = { field: 'stock', value: inlineDraft.stock };
                              e.target.select();
                            }}
                            onChange={(e) => setInlineDraft((d) => ({ ...d, stock: e.target.value }))}
                            onKeyDown={handleInlineKeyDown}
                            className="w-20 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-brand-500 text-slate-800 dark:text-white font-black text-sm outline-none shadow-xs"
                          />
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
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
                            {Array.isArray(p.batches) && p.batches.length > 0 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPendingBatchConfirm(null);
                                  setBatchModalProduct(p);
                                }}
                                title={tr('عرض وإدارة الدفعات المعلقة (FIFO)', 'Voir / gérer les lots FIFO en attente', 'View / manage queued FIFO batches')}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/20 hover:bg-blue-200 dark:hover:bg-blue-500/30 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-500/40 text-[10px] font-black font-sans transition-colors"
                              >
                                <Layers className="w-3 h-3" />
                                +{p.batches.reduce((s, b) => s + Number(b.remainingQty || 0), 0)}{' '}
                                {tr('في الانتظار', 'en attente', 'queued')} ({p.batches[0].sellingPrice} {currency})
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Persistent Product Remise / Promo Column (Inline Quick-Edit) */}
                      <td className="p-3 text-center" onClick={(e) => e.stopPropagation()}>
                        {isInlineActive ? (
                          <div className="inline-flex flex-col items-center gap-1">
                            <div className="inline-flex items-center gap-1">
                              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[10px] font-black">
                                <button
                                  type="button"
                                  onClick={() => setInlineDraft((d) => ({ ...d, discountType: 'PERCENT' }))}
                                  className={`px-1.5 py-0.5 rounded-md ${
                                    inlineDraft.discountType === 'PERCENT' ? 'bg-amber-500 text-white' : 'text-slate-500'
                                  }`}
                                >
                                  %
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInlineDraft((d) => ({ ...d, discountType: 'AMOUNT' }))}
                                  className={`px-1.5 py-0.5 rounded-md ${
                                    inlineDraft.discountType === 'AMOUNT' ? 'bg-amber-500 text-white' : 'text-slate-500'
                                  }`}
                                >
                                  {currency}
                                </button>
                              </div>
                              <input
                                ref={inlineDiscountRef}
                                data-scanner-guard="true"
                                type="number"
                                step="any"
                                min="0"
                                max={inlineDraft.discountType === 'PERCENT' ? '100' : undefined}
                                placeholder="0"
                                value={inlineDraft.discountValue}
                                onFocus={(e) => {
                                  inlineFieldPreRef.current = { field: 'discountValue', value: inlineDraft.discountValue };
                                  e.target.select();
                                }}
                                onChange={(e) => setInlineDraft((d) => ({ ...d, discountValue: e.target.value }))}
                                onKeyDown={handleInlineKeyDown}
                                className="w-16 text-center px-2 py-1 rounded-xl bg-white dark:bg-slate-900 border-2 border-amber-400 text-amber-700 dark:text-amber-300 font-mono font-black text-xs outline-none"
                              />
                              {Number(inlineDraft.discountValue) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setInlineDraft((d) => ({ ...d, discountValue: '' }))}
                                  title={tr('إلغاء التخفيض', 'Retirer la remise', 'Clear discount')}
                                  className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/15 rounded-lg"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            {Number(inlineDraft.discountValue) > 0 && Number(inlineDraft.sellingPrice) > 0 && (
                              <span className="text-[10px] font-mono font-black text-amber-600 dark:text-amber-400">
                                → {getEffectiveSellingPrice({
                                  sellingPrice: Number(inlineDraft.sellingPrice),
                                  discountType: inlineDraft.discountType,
                                  discountValue: Number(inlineDraft.discountValue),
                                })}{' '}
                                {currency}
                              </span>
                            )}
                          </div>
                        ) : hasProductRemise(p) ? (
                          <button
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => isAdmin && activateInlineEdit(p, 'discountValue')}
                            title={
                              isAdmin
                                ? tr('اضغط لتعديل أو إلغاء التخفيض', 'Cliquer pour modifier ou retirer la remise', 'Click to edit or clear discount')
                                : ''
                            }
                            className={`inline-flex flex-col items-center px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 transition-colors ${
                              isAdmin ? 'hover:bg-amber-200 dark:hover:bg-amber-500/30 cursor-pointer' : 'cursor-default'
                            }`}
                          >
                            <span className="text-[11px] font-black font-mono flex items-center gap-0.5">
                              <Percent className="w-3 h-3" />
                              {formatRemiseBadge(p, currency)}
                            </span>
                            <span className="text-[10px] font-mono font-bold text-amber-700 dark:text-amber-400">
                              → {getEffectiveSellingPrice(p)} {currency}
                            </span>
                          </button>
                        ) : isAdmin ? (
                          <button
                            type="button"
                            onClick={() => activateInlineEdit(p, 'discountValue')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition-colors shadow-2xs"
                          >
                            <Percent className="w-3 h-3" />
                            <span>{tr('تخفيض', 'Remise', 'Promo')}</span>
                          </button>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-600 text-xs">—</span>
                        )}
                      </td>

                      {isAdmin && (
                        <td className="p-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1.5">
                            {isInlineActive ? (
                              <>
                                <button
                                  type="button"
                                  disabled={inlineSaving}
                                  onClick={() => saveInlineEdit()}
                                  className="px-2.5 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs flex items-center gap-1 shadow-sm"
                                  title={tr('حفظ (Enter)', 'Enregistrer (Entrée)', 'Save (Enter)')}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => cancelInlineEdit(true)}
                                  className="p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                                  title={tr('إلغاء (Echap)', 'Annuler (Echap)', 'Cancel (Esc)')}
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => handleTogglePin(e, p)}
                                className={`p-1.5 rounded-lg transition-colors ${
                                  p.isPinned
                                    ? 'bg-brand-500 text-white shadow-xs hover:bg-brand-600'
                                    : 'text-slate-400 hover:text-brand-500 hover:bg-brand-50 dark:hover:bg-brand-500/10'
                                }`}
                                title={
                                  p.isPinned
                                    ? tr('إلغاء التثبيت من الكاسة', 'Retirer des favoris POS', 'Unpin from POS')
                                    : tr('تثبيت في شاشة الكاسة (وصول سريع)', 'Épingler en Caisse (accès rapide)', 'Pin to POS Quick-Access')
                                }
                              >
                                <Pin className="w-4 h-4" />
                              </button>
                            )}
                            {p.barcode && (
                              <button
                                type="button"
                                onClick={(e) => handlePrintBarcodeSticker(e, p)}
                                className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 rounded-lg transition-colors"
                                title={tr('طباعة ملصق باركود (40×30 مم)', 'Imprimer étiquette 40×30 mm', 'Print 40×30mm barcode label')}
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleEdit(p)}
                              className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-colors"
                              title={tr('تعديل كامل (الاسم، الصورة...)', 'Modification complète', 'Full Edit')}
                            >
                              <Edit className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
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
                  );
                })
              )}
              {!loading && products.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="p-10 text-center text-slate-400">
                    {t('no_products')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination + Global Totals & Zakat Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 dark:bg-slate-900/50 text-xs font-bold text-slate-500">
          <span className="shrink-0">
            {tr(
              `عرض ${products.length} من أصل ${total.toLocaleString()} — صفحة ${page} / ${totalPages.toLocaleString()}`,
              `Affichage ${products.length} sur ${total.toLocaleString()} — Page ${page} / ${totalPages.toLocaleString()}`,
              `Showing ${products.length} of ${total.toLocaleString()} — Page ${page} / ${totalPages.toLocaleString()}`
            )}
          </span>

          {/* Middle Global Totals Strip (Admin sees Buying, Selling, Qty & Zakat; Cashier sees Qty only) */}
          {inventorySummary && (
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {isAdmin && (
                <>
                  <div
                    title={
                      inventorySummary.queuedQty > 0
                        ? tr(
                            `المعروض: ${formatDzd(inventorySummary.activeBuying)} + دفعات FIFO: ${formatDzd(inventorySummary.queuedBuying)} ${currency}`,
                            `Rayon : ${formatDzd(inventorySummary.activeBuying)} + Lots FIFO : ${formatDzd(inventorySummary.queuedBuying)} ${currency}`,
                            `Active: ${formatDzd(inventorySummary.activeBuying)} + FIFO batches: ${formatDzd(inventorySummary.queuedBuying)} ${currency}`
                          )
                        : tr('إجمالي قيمة المخزون بسعر الشراء (الكمية > 0)', 'Valeur totale du stock au prix d’achat (Qté > 0)', 'Total stock buying value (Qty > 0)')
                    }
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5"
                  >
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      {tr('إجمالي الشراء:', 'Total Achat :', 'Buying:')}
                    </span>
                    <span className="font-mono font-black text-slate-700 dark:text-slate-200">
                      {formatDzd(inventorySummary.totalBuying)} {currency}
                    </span>
                  </div>

                  <div
                    title={
                      inventorySummary.queuedQty > 0
                        ? tr(
                            `المعروض: ${formatDzd(inventorySummary.activeSelling)} + دفعات FIFO: ${formatDzd(inventorySummary.queuedSelling)} ${currency}`,
                            `Rayon : ${formatDzd(inventorySummary.activeSelling)} + Lots FIFO : ${formatDzd(inventorySummary.queuedSelling)} ${currency}`,
                            `Active: ${formatDzd(inventorySummary.activeSelling)} + FIFO batches: ${formatDzd(inventorySummary.queuedSelling)} ${currency}`
                          )
                        : tr('إجمالي قيمة المخزون بسعر البيع (الكمية > 0)', 'Valeur totale du stock au prix de vente (Qté > 0)', 'Total stock selling value (Qty > 0)')
                    }
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-center gap-1.5"
                  >
                    <span className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      {tr('إجمالي البيع:', 'Total Vente :', 'Selling:')}
                    </span>
                    <span className="font-mono font-black text-emerald-700 dark:text-emerald-300">
                      {formatDzd(inventorySummary.totalSelling)} {currency}
                    </span>
                  </div>
                </>
              )}

              <div
                title={
                  inventorySummary.queuedQty > 0
                    ? tr(
                        `المعروض: ${formatDzd(inventorySummary.activeQty)} + دفعات FIFO: ${formatDzd(inventorySummary.queuedQty)}`,
                        `Rayon : ${formatDzd(inventorySummary.activeQty)} + Lots FIFO : ${formatDzd(inventorySummary.queuedQty)}`,
                        `Active: ${formatDzd(inventorySummary.activeQty)} + FIFO batches: ${formatDzd(inventorySummary.queuedQty)}`
                      )
                    : tr('مجموع الكميات المتوفرة في المخزون', 'Quantité totale en stock (inclut lots FIFO)', 'Total units in stock (incl. FIFO batches)')
                }
                className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 flex items-center gap-1.5"
              >
                <span className="text-[10px] uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  {tr('إجمالي الكمية:', 'Qté Totale :', 'Total Qty:')}
                </span>
                <span className="font-mono font-black text-blue-700 dark:text-blue-300">
                  {formatDzd(inventorySummary.totalQty)}
                </span>
              </div>

              {isAdmin && inventorySummary.zakatPreview && (
                <button
                  type="button"
                  onClick={() => navigate('/zakat')}
                  title={tr(
                    `تقدير الزكاة السنوية (منهج وزارة الشؤون الدينية — نصاب 85غ = ${formatDzd(inventorySummary.zakatPreview.nisabThreshold)} ${currency}). اضغط لفتح حاسبة الزكاة الكاملة.`,
                    `Estimation Zakat annuelle MARW (Nisab 85g = ${formatDzd(inventorySummary.zakatPreview.nisabThreshold)} ${currency}). Cliquez pour ouvrir le calculateur complet.`,
                    `Estimated annual MARW Zakat (85g Nisab = ${formatDzd(inventorySummary.zakatPreview.nisabThreshold)} ${currency}). Click to open full Zakat Calculator.`
                  )}
                  className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-all hover:scale-[1.02] cursor-pointer ${
                    inventorySummary.zakatPreview.isAboveNisab
                      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-300'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-400'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-[10px] uppercase tracking-wider">
                    {tr('الزكاة (2.5%):', 'Zakat (2,5%) :', 'Zakat (2.5%):')}
                  </span>
                  <span className="font-mono font-black">
                    {inventorySummary.zakatPreview.isAboveNisab
                      ? `${formatDzd(inventorySummary.zakatPreview.zakatDue)} ${currency}`
                      : `0 ${currency} (< Nisab)`}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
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

      {/* Queued FIFO Stock Batches Management Modal */}
      <Modal
        isOpen={!!batchModalProduct}
        onClose={() => {
          setBatchModalProduct(null);
          setPendingBatchConfirm(null);
        }}
        title={
          <span className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-500" />
            {tr('الدفعات المعلقة (نظام FIFO)', 'Lots FIFO en attente', 'Queued FIFO Stock Batches')}
          </span>
        }
        size="lg"
      >
        {batchModalProduct && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-black text-slate-800 dark:text-white">{batchModalProduct.name}</p>
                <p className="text-[11px] font-mono text-slate-400">{batchModalProduct.barcode || '---'}</p>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono">
                <div>
                  <span className="block text-[10px] text-slate-400 font-sans">{tr('المخزون الحالي', 'Stock actif', 'Active Stock')}</span>
                  <span className="font-black text-slate-800 dark:text-white text-sm">{batchModalProduct.stock} u</span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400 font-sans">{tr('س. الشراء الحالي', 'Achat actif', 'Active Cost')}</span>
                  <span className="font-bold text-slate-600 dark:text-slate-300">{batchModalProduct.costPrice} {currency}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400 font-sans">{tr('س. البيع الحالي', 'Vente active', 'Active Sell')}</span>
                  <span className="font-black text-brand-600 dark:text-brand-400 text-sm">{batchModalProduct.sellingPrice} {currency}</span>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
              {tr(
                'عندما ينفد المخزون الحالي (يصل إلى 0)، سيقوم البرنامج تلقائياً بتفعيل أول دفعة في الطابور وتحديث الأسعار.',
                'Dès que le stock actif atteint 0, le logiciel active automatiquement le premier lot de la file et met à jour les prix.',
                'As soon as active stock reaches 0, the app automatically activates the oldest queued batch and switches prices.'
              )}
            </p>

            <div className="space-y-2.5">
              {(batchModalProduct.batches || []).map((batch, idx) => {
                const isConfirmingPromote =
                  pendingBatchConfirm?.batchId === batch.id && pendingBatchConfirm?.type === 'promote';
                const isConfirmingDelete =
                  pendingBatchConfirm?.batchId === batch.id && pendingBatchConfirm?.type === 'delete';
                const activeStockNum = Math.max(0, Number(batchModalProduct.stock || 0));
                const batchQtyNum = Number(batch.remainingQty || 0);
                const mergedStock = Math.round((activeStockNum + batchQtyNum) * 100) / 100;

                return (
                  <div
                    key={batch.id}
                    className={`p-3.5 rounded-2xl border transition-all space-y-3 ${
                      isConfirmingPromote
                        ? 'bg-amber-50/90 dark:bg-amber-500/10 border-amber-400 dark:border-amber-500/60 shadow-sm'
                        : isConfirmingDelete
                        ? 'bg-red-50/90 dark:bg-red-500/10 border-red-400 dark:border-red-500/60 shadow-sm'
                        : 'bg-blue-50/70 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-black font-mono">
                            #{idx + 1}
                          </span>
                          <span className="font-black font-mono text-sm text-slate-800 dark:text-white">
                            +{batch.remainingQty} {tr('وحدة', 'unités', 'units')}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(batch.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs font-mono">
                          <span className="text-slate-600 dark:text-slate-300">
                            {tr('شراء:', 'Achat :', 'Cost:')} <strong>{batch.costPrice} {currency}</strong>
                          </span>
                          <span className="text-brand-600 dark:text-brand-400">
                            {tr('بيع:', 'Vente :', 'Sell:')} <strong>{batch.sellingPrice} {currency}</strong>
                          </span>
                        </div>
                      </div>

                      {isAdmin && !isConfirmingPromote && !isConfirmingDelete && (
                        <div className="flex items-center gap-2">
                          {batchModalProduct.barcode && (
                            <button
                              type="button"
                              onClick={(e) =>
                                handlePrintBarcodeSticker(e, {
                                  ...batchModalProduct,
                                  sellingPrice: batch.sellingPrice,
                                  discountType: null,
                                  discountValue: 0,
                                })
                              }
                              className="p-2 rounded-xl text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors"
                              title={tr('طباعة ملصق بالسعر الجديد', 'Imprimer étiquette nouveau prix', 'Print label with new price')}
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={batchActionBusy}
                            onClick={() => setPendingBatchConfirm({ batchId: batch.id, type: 'promote' })}
                            className="px-3 py-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1 shadow-xs"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            {tr('تفعيل الآن', 'Activer maintenant', 'Activate Now')}
                          </button>
                          <button
                            type="button"
                            disabled={batchActionBusy}
                            onClick={() => setPendingBatchConfirm({ batchId: batch.id, type: 'delete' })}
                            className="p-2 rounded-xl text-red-500 hover:bg-red-100 dark:hover:bg-red-500/20 transition-colors"
                            title={t('delete')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isAdmin && isConfirmingPromote && (
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 space-y-2.5">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs font-black text-amber-800 dark:text-amber-300">
                              {tr(
                                `هل أنت متأكد من تفعيل الدفعة #${idx + 1} الآن؟`,
                                `Confirmer l’activation immédiate du lot #${idx + 1} ?`,
                                `Are you sure you want to activate batch #${idx + 1} now?`
                              )}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                              {tr(
                                `سيتم دمج ${activeStockNum} وحدة متبقية مع ${batchQtyNum} وحدة بالسعر الجديد فوراً (لا يمكن التراجع تلقائياً).`,
                                `Les ${activeStockNum} u en stock seront fusionnées avec les +${batchQtyNum} u au nouveau prix immédiatement (action irréversible).`,
                                `The ${activeStockNum} active units will merge with +${batchQtyNum} units at the new price immediately (cannot be undone).`
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] font-mono">
                          <div>
                            <span className="block text-[10px] font-sans text-slate-400">{tr('المخزون', 'Stock', 'Stock')}</span>
                            <span className="font-black text-slate-800 dark:text-white">
                              {activeStockNum} → {mergedStock} u
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-sans text-slate-400">{tr('الشراء', 'Achat', 'Cost')}</span>
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                              {batchModalProduct.costPrice} → {batch.costPrice} {currency}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-sans text-slate-400">{tr('البيع', 'Vente', 'Sell')}</span>
                            <span className="font-black text-brand-600 dark:text-brand-400">
                              {batchModalProduct.sellingPrice} → {batch.sellingPrice} {currency}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={batchActionBusy}
                            onClick={() => setPendingBatchConfirm(null)}
                            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                          >
                            {t('cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={batchActionBusy}
                            onClick={() => handlePromoteBatchNow(batch.id)}
                            className="px-3.5 py-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-xs"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {tr(
                              `نعم، تفعيل (${batch.sellingPrice} ${currency})`,
                              `Oui, activer (${batch.sellingPrice} ${currency})`,
                              `Yes, activate (${batch.sellingPrice} ${currency})`
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {isAdmin && isConfirmingDelete && (
                      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-red-300 dark:border-red-500/40 space-y-2.5">
                        <div className="flex items-start gap-2">
                          <Trash2 className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs font-black text-red-700 dark:text-red-400">
                              {tr(
                                `حذف الدفعة المعلقة #${idx + 1} (+${batch.remainingQty} وحدة)؟`,
                                `Supprimer le lot en attente #${idx + 1} (+${batch.remainingQty} u) ?`,
                                `Delete queued batch #${idx + 1} (+${batch.remainingQty} units)?`
                              )}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                              {tr(
                                'لن تُضاف هذه الوحدات تلقائياً إلى المخزون وتبقى الأسعار الحالية دون تغيير (إجراء نهائي).',
                                'Ces unités ne seront plus ajoutées automatiquement au stock et les prix actuels resteront inchangés (action irréversible).',
                                'These queued units will no longer auto-add to stock and current prices stay unchanged (cannot be undone).'
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={batchActionBusy}
                            onClick={() => setPendingBatchConfirm(null)}
                            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                          >
                            {t('cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={batchActionBusy}
                            onClick={() => handleDeleteBatch(batchModalProduct.id, batch.id)}
                            className="px-3.5 py-1.5 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shadow-xs"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {tr('نعم، حذف الدفعة', 'Oui, supprimer', 'Yes, delete batch')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      {/* Photo Preview Lightbox Modal */}
      <Modal
        isOpen={!!previewProduct}
        onClose={() => setPreviewProduct(null)}
        title={previewProduct?.name || ''}
        size="sm"
      >
        {previewProduct && (
          <div className="flex flex-col items-center gap-4">
            <div className="w-full max-w-xs aspect-square rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <img
                src={`pos-img://${encodeURIComponent(previewProduct.imagePath)}`}
                alt={previewProduct.name}
                className="w-full h-full object-contain"
              />
            </div>
            <div className="w-full flex items-center justify-between px-2 text-sm font-bold">
              <span className="text-slate-400 font-mono text-xs">{previewProduct.barcode || '---'}</span>
              <span className="text-brand-600 dark:text-brand-400 font-black font-mono text-lg">
                {previewProduct.sellingPrice} {currency}
              </span>
            </div>
          </div>
        )}
      </Modal>

      <AddProductModal
        isOpen={isModalOpen}
        editingProduct={editingProduct}
        initialBarcode={createInitialBarcode}
        allowSaveAndNext={!editingProduct}
        onClose={() => {
          setIsModalOpen(false);
          setEditingProduct(null);
          setCreateInitialBarcode('');
          focusScanBar(true);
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
