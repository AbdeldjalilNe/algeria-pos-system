import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Truck,
  PackagePlus,
  Search,
  Plus,
  HandCoins,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Layers,
  Zap,
  Barcode,
  FileText,
  TrendingUp,
  TrendingDown,
  Eye,
  Pencil,
  X,
  Printer,
  Percent,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ConfirmDialog from '../ui/ConfirmDialog';
import Modal from '../ui/Modal';
import ProductThumb from '../ui/ProductThumb';
import AddProductModal from '../inventory/AddProductModal';
import { normalizeScannedBarcode, normalizeLiveBarcodeInput } from '../../utils/barcode';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { playBeep } from '../../utils/sound';
import { normalizeRemise, hasProductRemise, getEffectiveSellingPrice, formatRemiseBadge } from '../../utils/pricing';

function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export default function SuppliersView() {
  const { t, tr, currency, locale, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);

  // Modals
  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [showVersementModal, setShowVersementModal] = useState(false);
  const [viewingPurchase, setViewingPurchase] = useState(null);

  // Full Product Create / Edit modal right inside Facture Audit (Name, Photo, Alert Threshold, Pin, Prices!)
  const [productModalState, setProductModalState] = useState({
    isOpen: false,
    editingProduct: null,
    rowKey: null,
    initialBarcode: '',
    initialName: '',
  });

  // Versement & New Supplier forms
  const [versementAmount, setVersementAmount] = useState('');
  const [newSupplier, setNewSupplier] = useState({ name: '', phone: '' });
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false, title: '', message: '', type: 'INFO', onConfirm: null });

  // --- Feature 2: Supplier Facture Verification & Price Audit Workspace ---
  const [factureMode, setFactureMode] = useState(false);
  const [editingFactureId, setEditingFactureId] = useState(null);
  const [factureSupplierId, setFactureSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [paperTotal, setPaperTotal] = useState('');
  const [discount, setDiscount] = useState('0');
  const [paidStatus, setPaidStatus] = useState('PAID');
  const [paidAmount, setPaidAmount] = useState('');
  const [updateStock, setUpdateStock] = useState(true);
  const [factureItems, setFactureItems] = useState([]);
  const [savingFacture, setSavingFacture] = useState(false);

  // Facture Scan / Search Bar state
  const [factureSearch, setFactureSearch] = useState('');
  const [factureSearchResults, setFactureSearchResults] = useState([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [unknownBarcodeAlert, setUnknownBarcodeAlert] = useState('');

  const factureScanRef = useRef(null);
  const searchDropdownRef = useRef(null);

  const focusFactureScan = useCallback((select = false) => {
    setTimeout(() => {
      const el = factureScanRef.current;
      if (el) {
        el.focus();
        if (select) el.select();
      }
    }, 40);
  }, []);

  const loadSuppliers = useCallback(async (preferredSupplierId = null) => {
    if (!window.electronAPI) return;
    try {
      const data = await window.electronAPI.getSuppliers();
      const enriched = data.map((s) => {
        const totalUnpaid = roundMoney(
          (s.purchases || []).reduce((sum, p) => sum + (Number(p.totalAmount || 0) - Number(p.paidAmount || 0)), 0)
        );
        return { ...s, totalUnpaid };
      });
      setSuppliers(enriched);
      setSelectedSupplier((prev) => {
        const targetId = preferredSupplierId || prev?.id;
        return targetId ? enriched.find((s) => s.id === targetId) || null : null;
      });
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  // Debounced product lookup inside Facture Audit (shows wholesale buying price!)
  useEffect(() => {
    if (!factureMode) return;
    const q = normalizeScannedBarcode(factureSearch, { minLengthForSearch: 4 });
    if (!q.trim()) {
      setFactureSearchResults([]);
      setShowSearchDropdown(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!window.electronAPI?.getProductsPaginated) return;
      try {
        const res = await window.electronAPI.getProductsPaginated({
          search: q,
          page: 1,
          pageSize: 12,
        });
        if (!cancelled) {
          setFactureSearchResults(res.items || []);
          setShowSearchDropdown(true);
        }
      } catch (err) {
        console.error('Facture product search error:', err);
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [factureMode, factureSearch]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target)) {
        setShowSearchDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Add or increment a product in the Facture Audit table
  const addProductToFacture = useCallback((product) => {
    if (!product) return;
    setUnknownBarcodeAlert('');
    setFactureItems((prev) => {
      const idx = prev.findIndex((row) => row.productId === product.id);
      if (idx !== -1) {
        return prev.map((row, i) =>
          i === idx ? { ...row, quantity: roundMoney((Number(row.quantity) || 0) + 1) } : row
        );
      }
      const stockCost = roundMoney(Number(product.costPrice) || 0);
      const stockSell = roundMoney(Number(product.sellingPrice) || 0);
      const currentStock = Number(product.stock) || 0;
      const hasDisc = hasProductRemise(product);
      return [
        ...prev,
        {
          rowKey: `row_${product.id}_${Date.now()}`,
          productId: product.id,
          productName: product.name,
          barcode: product.barcode || '',
          imagePath: product.imagePath || '',
          alertStock: product.alertStock ?? 5,
          isPinned: Boolean(product.isPinned),
          quantity: 1,
          currentStock,
          previousCostPrice: stockCost,
          originalSellingPrice: stockSell,
          invoiceLinePrice: stockCost,
          newSellingPrice: stockSell,
          discountType: hasDisc ? product.discountType : 'PERCENT',
          discountValue: hasDisc ? String(product.discountValue) : '',
          showRemise: false,
          applyPriceUpdate: false,
          userToggledApply: false,
          priceStrategy: 'FIFO', // 'FIFO' | 'IMMEDIATE'
        },
      ];
    });
    setFactureSearch('');
    setShowSearchDropdown(false);
    focusFactureScan();
  }, [focusFactureScan]);

  // Barcode scan lookup inside Facture Workspace (with immediate Unknown Product red alert!)
  const handleFactureBarcodeLookup = useCallback(
    async (rawCode) => {
      const code = normalizeScannedBarcode(rawCode, { minLengthForSearch: 1 });
      if (!code || !window.electronAPI?.getProductByBarcode) return;

      const exact = await window.electronAPI.getProductByBarcode(code);
      if (exact) {
        playBeep('ok');
        addProductToFacture(exact);
        return;
      }

      // Unknown product alert!
      playBeep('error');
      setUnknownBarcodeAlert(code);
      setFactureSearch('');
      setShowSearchDropdown(false);
      focusFactureScan();
    },
    [addProductToFacture, focusFactureScan]
  );

  // Global capture-phase HID barcode scanner inside Facture Mode
  const modalBlockingScan = Boolean(showAddSupplier || productModalState.isOpen || dialogConfig.isOpen);
  useBarcodeScanner({
    enabled: factureMode && !modalBlockingScan,
    onScan: (code) => handleFactureBarcodeLookup(code),
    onBurstRescue: (code, activeEl) => {
      activeEl?.blur?.();
      handleFactureBarcodeLookup(code);
    },
  });

  // F4 focuses scan bar inside Facture workspace
  useEffect(() => {
    if (!factureMode || modalBlockingScan) return;
    const onKey = (e) => {
      if (e.key === 'F4') {
        e.preventDefault();
        setFactureSearch('');
        focusFactureScan();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [factureMode, modalBlockingScan, focusFactureScan]);

  const openNewFactureWorkspace = (supplier = null) => {
    const target = supplier || selectedSupplier || suppliers[0] || null;
    const randomBL = 'BL-' + Math.random().toString(36).substring(2, 7).toUpperCase();
    setEditingFactureId(null);
    setFactureSupplierId(target ? String(target.id) : '');
    setInvoiceNumber(randomBL);
    setPaperTotal('');
    setDiscount('0');
    setPaidStatus('PAID');
    setPaidAmount('');
    setUpdateStock(true);
    setFactureItems([]);
    setFactureSearch('');
    setUnknownBarcodeAlert('');
    setFactureMode(true);
    focusFactureScan();
  };

  const openEditFactureWorkspace = (purchase) => {
    if (!purchase || purchase.status === 'PAYMENT') return;
    setViewingPurchase(null);
    setEditingFactureId(purchase.id);
    setFactureSupplierId(String(purchase.supplierId || selectedSupplier?.id || ''));
    setInvoiceNumber(purchase.invoiceNumber || '');
    const initialPaper =
      purchase.paperTotal !== null && purchase.paperTotal !== undefined
        ? String(purchase.paperTotal)
        : String(roundMoney(Number(purchase.totalAmount || 0) + Number(purchase.discount || 0)));
    setPaperTotal(initialPaper);
    setDiscount(String(purchase.discount ?? 0));
    setPaidStatus(['PAID', 'PARTIAL', 'UNPAID'].includes(purchase.status) ? purchase.status : 'UNPAID');
    setPaidAmount(purchase.status === 'PARTIAL' ? String(purchase.paidAmount ?? '') : '');
    setUpdateStock(purchase.updateStock !== false);
    setFactureItems(
      (purchase.items || []).map((item, idx) => {
        const liveCost =
          item.product && Number.isFinite(Number(item.product.costPrice))
            ? roundMoney(Number(item.product.costPrice))
            : roundMoney(Number(item.previousCostPrice) || 0);
        const liveSell =
          item.product && Number.isFinite(Number(item.product.sellingPrice))
            ? roundMoney(Number(item.product.sellingPrice))
            : roundMoney(Number(item.newSellingPrice) || 0);
        const currentStock =
          item.product && Number.isFinite(Number(item.product.stock))
            ? Math.max(0, roundMoney(Number(item.product.stock) - Number(item.stockAdded || 0)))
            : 0;
        const unitQty =
          item.mode === 'PACK'
            ? roundMoney(Number(item.totalUnits) || (Number(item.quantity) || 1) * (Number(item.unitsPerPack) || 1))
            : Number(item.quantity) || 1;
        const unitCost =
          item.mode === 'PACK'
            ? roundMoney(Number(item.invoiceUnitCost) || 0)
            : roundMoney(Number(item.invoiceLinePrice) || 0);
        return {
          rowKey: `edit_${item.id || idx}_${Date.now()}`,
          productId: item.productId || null,
          productName: item.product?.name || item.productName || 'Article',
          barcode: item.product?.barcode || item.barcode || '',
          imagePath: item.product?.imagePath || '',
          alertStock: item.product?.alertStock ?? 5,
          isPinned: Boolean(item.product?.isPinned),
          quantity: unitQty,
          currentStock,
          previousCostPrice: liveCost,
          originalSellingPrice: liveSell,
          invoiceLinePrice: unitCost,
          newSellingPrice:
            item.newSellingPrice !== null && item.newSellingPrice !== undefined
              ? roundMoney(Number(item.newSellingPrice))
              : liveSell,
          discountType: hasProductRemise(item.product) ? item.product.discountType : 'PERCENT',
          discountValue: hasProductRemise(item.product) ? String(item.product.discountValue) : '',
          showRemise: false,
          applyPriceUpdate: Boolean(item.pricesApplied),
          userToggledApply: false,
          priceStrategy: item.stockAction === 'IMMEDIATE_REPRICE' ? 'IMMEDIATE' : 'FIFO',
        };
      })
    );
    setFactureSearch('');
    setUnknownBarcodeAlert('');
    setFactureMode(true);
    focusFactureScan();
  };

  const handleDeletePurchase = (purchase, e = null) => {
    if (e) e.stopPropagation();
    if (!purchase || !window.electronAPI?.deletePurchase) return;
    const isPayment = purchase.status === 'PAYMENT';
    setDialogConfig({
      isOpen: true,
      title: isPayment
        ? tr('حذف التسديد', 'Supprimer le versement', 'Delete Payment')
        : tr('حذف الفاتورة', 'Supprimer la facture', 'Delete Facture'),
      message: isPayment
        ? tr(
            `هل تريد حذف هذا التسديد بقيمة ${Number(purchase.paidAmount).toLocaleString()} دج؟ سيتم تحديث رصيد المورد تلقائياً.`,
            `Supprimer ce versement de ${Number(purchase.paidAmount).toLocaleString()} DA ? Le solde fournisseur sera recalculé.`,
            `Delete this payment of ${Number(purchase.paidAmount).toLocaleString()} DZD? Supplier balance will update.`
          )
        : tr(
            `هل أنت متأكد من حذف الفاتورة ${purchase.invoiceNumber || '#' + purchase.id} بقيمة ${Number(purchase.totalAmount).toLocaleString()} دج؟ سيتم التراجع تلقائياً عن الكميات/الدفعات المضافة منها.`,
            `Voulez-vous vraiment supprimer la facture ${purchase.invoiceNumber || '#' + purchase.id} (${Number(purchase.totalAmount).toLocaleString()} DA) ? Le stock / les lots FIFO ajoutés par cette facture seront annulés.`,
            `Delete facture ${purchase.invoiceNumber || '#' + purchase.id} (${Number(purchase.totalAmount).toLocaleString()} DZD)? Stock & queued FIFO batches from this facture will be reversed.`
          ),
      type: 'DANGER',
      onConfirm: async () => {
        try {
          await window.electronAPI.deletePurchase({ id: purchase.id, userId: user?.id || null });
          setViewingPurchase((cur) => (cur?.id === purchase.id ? null : cur));
          if (editingFactureId === purchase.id) {
            setEditingFactureId(null);
            setFactureMode(false);
          }
          await loadSuppliers(selectedSupplier?.id || purchase.supplierId);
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
      },
    });
  };

  // Update a single line in the Facture table & auto-flag applyPriceUpdate when prices change
  const updateFactureRow = (rowKey, patch) => {
    setFactureItems((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        const next = { ...row, ...patch };
        const qty = Math.max(0, Number(next.quantity) || 0);
        const unitCost = roundMoney(Math.max(0, Number(next.invoiceLinePrice) || 0));
        const newSell = Math.max(0, Number(next.newSellingPrice) || 0);
        const costChanged = Math.abs(unitCost - row.previousCostPrice) > 0.001;
        const sellChanged = Math.abs(newSell - row.originalSellingPrice) > 0.001;

        if (!next.userToggledApply) {
          next.applyPriceUpdate = costChanged || sellChanged;
        }
        next.quantity = qty >= 0 ? next.quantity : 0;
        return next;
      })
    );
  };

  const removeFactureRow = (rowKey) => {
    setFactureItems((prev) => prev.filter((r) => r.rowKey !== rowKey));
  };

  // Live audit calculations (unit-only entry — pure, no outer mutation inside .map)
  const auditSummary = useMemo(() => {
    const computedRows = factureItems.map((row) => {
      const qty = Math.max(0, Number(row.quantity) || 0);
      const totalUnits = roundMoney(qty);
      const invoiceUnitCost = roundMoney(Math.max(0, Number(row.invoiceLinePrice) || 0));
      const lineTotal = roundMoney(totalUnits * invoiceUnitCost);
      const stockLineTotal = roundMoney(totalUnits * row.previousCostPrice);
      const unitDelta = roundMoney(invoiceUnitCost - row.previousCostPrice);
      const lineDelta = roundMoney(unitDelta * totalUnits);
      const sellPrice = Math.max(0, Number(row.newSellingPrice) || 0);
      const cleanDisc = normalizeRemise(row.discountType, row.discountValue);
      const effectiveSellPrice = getEffectiveSellingPrice({
        sellingPrice: sellPrice,
        discountType: cleanDisc.discountType,
        discountValue: cleanDisc.discountValue,
      });
      const hasRemise = Boolean(cleanDisc.discountType && cleanDisc.discountValue > 0 && sellPrice > 0);
      const marginPct =
        invoiceUnitCost > 0
          ? Math.round(((effectiveSellPrice - invoiceUnitCost) / invoiceUnitCost) * 100)
          : effectiveSellPrice > 0
          ? 100
          : 0;
      const isLoss = invoiceUnitCost > 0 && effectiveSellPrice <= invoiceUnitCost;

      const priceActuallyChanged =
        Math.abs(invoiceUnitCost - row.previousCostPrice) > 0.001 ||
        Math.abs(sellPrice - row.originalSellingPrice) > 0.001;

      const curStock = Number(row.currentStock) || 0;
      const stockCase = !updateStock
        ? 'PRICE_ONLY'
        : curStock <= 0
        ? 'CASE1'
        : !priceActuallyChanged || !row.applyPriceUpdate
        ? 'CASE2'
        : 'CASE3';

      return {
        ...row,
        curStock,
        stockCase,
        totalUnits,
        invoiceUnitCost,
        lineTotal,
        stockLineTotal,
        unitDelta,
        lineDelta,
        effectiveSellPrice,
        hasRemise,
        cleanDisc,
        marginPct,
        isLoss,
        priceActuallyChanged,
      };
    });

    const linesSubtotal = roundMoney(computedRows.reduce((s, r) => s + r.lineTotal, 0));
    const stockBaselineSubtotal = roundMoney(computedRows.reduce((s, r) => s + r.stockLineTotal, 0));
    const priceHikeCount = computedRows.filter((r) => r.unitDelta > 0.001).length;
    const priceDropCount = computedRows.filter((r) => r.unitDelta < -0.001).length;
    const lossMarginCount = computedRows.filter((r) => r.isLoss).length;
    const pricesToUpdateCount = computedRows.filter((r) => r.applyPriceUpdate && r.priceActuallyChanged).length;
    const fifoBatchCount = computedRows.filter((r) => r.stockCase === 'CASE3' && r.priceStrategy !== 'IMMEDIATE').length;

    const discountNum = Math.max(0, roundMoney(Number(discount) || 0));
    const parsedPaper = paperTotal !== '' && Number.isFinite(parseFloat(paperTotal))
      ? roundMoney(Math.max(0, parseFloat(paperTotal)))
      : null;
    const netLinesTotal = roundMoney(Math.max(0, linesSubtotal - discountNum));
    const netPaperTotal = parsedPaper !== null ? roundMoney(Math.max(0, parsedPaper - discountNum)) : null;
    const paperVariance = parsedPaper !== null ? roundMoney(parsedPaper - linesSubtotal) : null;
    const costDrift = roundMoney(linesSubtotal - stockBaselineSubtotal);

    return {
      computedRows,
      linesSubtotal,
      stockBaselineSubtotal,
      discountNum,
      parsedPaper,
      netLinesTotal,
      netPaperTotal,
      paperVariance,
      costDrift,
      priceHikeCount,
      priceDropCount,
      lossMarginCount,
      pricesToUpdateCount,
      fifoBatchCount,
    };
  }, [factureItems, paperTotal, discount, updateStock]);

  const openEditRowProductModal = async (row) => {
    if (!row?.productId) return;
    let fresh = null;
    if (window.electronAPI?.getProductById) {
      fresh = await window.electronAPI.getProductById(row.productId).catch(() => null);
    }
    const targetProduct = fresh || {
      id: row.productId,
      name: row.productName,
      barcode: row.barcode,
      imagePath: row.imagePath || '',
      costPrice: row.previousCostPrice,
      sellingPrice: row.newSellingPrice,
      discountType: row.cleanDisc?.discountType || null,
      discountValue: row.cleanDisc?.discountValue || 0,
      stock: row.curStock,
      alertStock: row.alertStock ?? 5,
      isPinned: Boolean(row.isPinned),
    };
    setProductModalState({
      isOpen: true,
      editingProduct: targetProduct,
      rowKey: row.rowKey,
      initialBarcode: '',
      initialName: '',
    });
  };

  const handleFactureProductSaved = (savedProd) => {
    if (!savedProd) return;
    if (productModalState.rowKey) {
      // Updated an existing facture row's product details (Name, Photo, Barcode, Alert Stock, Pin, Prices)
      setFactureItems((prev) =>
        prev.map((row) =>
          row.rowKey === productModalState.rowKey
            ? {
                ...row,
                productName: savedProd.name || row.productName,
                barcode: savedProd.barcode || '',
                imagePath: savedProd.imagePath || '',
                alertStock: savedProd.alertStock ?? row.alertStock,
                isPinned: Boolean(savedProd.isPinned),
                currentStock: Number(savedProd.stock ?? row.currentStock),
                previousCostPrice: roundMoney(Number(savedProd.costPrice ?? row.previousCostPrice)),
                originalSellingPrice: roundMoney(Number(savedProd.sellingPrice ?? row.originalSellingPrice)),
                newSellingPrice: roundMoney(Number(savedProd.sellingPrice ?? row.newSellingPrice)),
                discountType: hasProductRemise(savedProd) ? savedProd.discountType : 'PERCENT',
                discountValue: hasProductRemise(savedProd) ? String(savedProd.discountValue) : '',
              }
            : row
        )
      );
      window.dispatchEvent(new CustomEvent('sales-updated'));
    } else {
      // Newly created product -> drop straight into the facture audit table!
      addProductToFacture(savedProd);
      setUnknownBarcodeAlert('');
      playBeep('ok');
    }
  };

  const applyRowMargin = (rowKey, invoiceUnitCost, pct) => {
    if (!Number.isFinite(invoiceUnitCost) || invoiceUnitCost <= 0) return;
    const raw = invoiceUnitCost * (1 + pct / 100);
    const rounded = raw >= 20 ? Math.ceil(raw / 5) * 5 : Math.ceil(raw);
    updateFactureRow(rowKey, { newSellingPrice: rounded });
  };

  const handleRowInputKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
      focusFactureScan();
    }
  };

  const handlePrintFactureSticker = (row) => {
    if (!row?.barcode) return;
    window.dispatchEvent(
      new CustomEvent('trigger-barcode-print', {
        detail: {
          data: {
            id: row.productId,
            name: row.productName,
            barcode: row.barcode,
            sellingPrice: Number(row.effectiveSellPrice ?? row.newSellingPrice ?? row.originalSellingPrice ?? 0),
          },
          copies: 1,
        },
      })
    );
  };

  const handleSaveFacture = async () => {
    if (!factureSupplierId) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: tr('يرجى اختيار مورد أولاً', 'Veuillez sélectionner un fournisseur', 'Please select a supplier first'),
        type: 'DANGER',
        onConfirm: null,
      });
      return;
    }

    const effectiveTotal = auditSummary.netPaperTotal !== null && auditSummary.netPaperTotal > 0
      ? auditSummary.netPaperTotal
      : auditSummary.netLinesTotal;

    if (effectiveTotal <= 0 && factureItems.length === 0) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: tr(
          'أدخل إجمالي الفاتورة الورقية أو امسح منتجاً واحداً على الأقل',
          'Saisissez le total facture papier ou scannez au moins un article',
          'Enter the paper facture total or scan at least one item'
        ),
        type: 'DANGER',
        onConfirm: null,
      });
      return;
    }

    if (paidStatus === 'PARTIAL') {
      const paidNum = parseFloat(paidAmount);
      if (!Number.isFinite(paidNum) || paidNum <= 0 || paidNum > effectiveTotal) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: tr(
            'يرجى إدخال مبلغ دفع جزئي صحيح',
            'Veuillez saisir un montant partiel valide',
            'Please enter a valid partial payment amount'
          ),
          type: 'DANGER',
          onConfirm: null,
        });
        return;
      }
    }

    const isEditing = Boolean(editingFactureId);
    if (isEditing ? !window.electronAPI?.updateSupplierFacture : !window.electronAPI?.saveSupplierFacture) return;
    setSavingFacture(true);
    try {
      const payload = {
        ...(isEditing ? { id: editingFactureId } : {}),
        supplierId: parseInt(factureSupplierId, 10),
        invoiceNumber: invoiceNumber.trim() || null,
        paperTotal: auditSummary.parsedPaper,
        discount: auditSummary.discountNum,
        status: paidStatus,
        paidAmount: paidStatus === 'PARTIAL' ? parseFloat(paidAmount) : undefined,
        updateStock,
        userId: user?.id || null,
        items: auditSummary.computedRows.map((r) => ({
          productId: r.productId,
          productName: r.productName,
          barcode: r.barcode,
          mode: 'UNIT',
          quantity: Number(r.quantity) || 1,
          unitsPerPack: 1,
          previousCostPrice: r.previousCostPrice,
          invoiceLinePrice: Number(r.invoiceLinePrice) || 0,
          newSellingPrice: Number(r.newSellingPrice) || 0,
          discountType: r.cleanDisc?.discountType || null,
          discountValue: r.cleanDisc?.discountValue || 0,
          applyPriceUpdate: Boolean(r.applyPriceUpdate),
          priceStrategy: r.priceStrategy === 'IMMEDIATE' ? 'IMMEDIATE' : 'FIFO',
        })),
      };

      const res = isEditing
        ? await window.electronAPI.updateSupplierFacture(payload)
        : await window.electronAPI.saveSupplierFacture(payload);
      await loadSuppliers(parseInt(factureSupplierId, 10));
      setEditingFactureId(null);
      setFactureMode(false);
      window.dispatchEvent(new CustomEvent('sales-updated'));

      const directCnt = res?.directStockCount || 0;
      const fifoCnt = res?.queuedBatchCount || 0;
      const priceCnt = res?.updatedPriceCount || 0;
      setDialogConfig({
        isOpen: true,
        title: t('success'),
        message: isEditing
          ? tr(
              `تم تحديث الفاتورة بنجاح! (مخزون مباشر: ${directCnt} · دفعات FIFO معلقة: ${fifoCnt} · أسعار محدثة: ${priceCnt})`,
              `Facture modifiée ! (Stock direct : ${directCnt} · Lots FIFO en attente : ${fifoCnt} · Prix MAJ : ${priceCnt})`,
              `Facture updated! (Direct stock: ${directCnt} · FIFO batches queued: ${fifoCnt} · Prices updated: ${priceCnt})`
            )
          : tr(
              `تم تسجيل الفاتورة بنجاح! (مخزون مباشر: ${directCnt} · دفعات FIFO معلقة: ${fifoCnt} · أسعار محدثة: ${priceCnt})`,
              `Facture enregistrée ! (Stock direct : ${directCnt} · Lots FIFO en attente : ${fifoCnt} · Prix MAJ : ${priceCnt})`,
              `Facture saved! (Direct stock: ${directCnt} · FIFO batches queued: ${fifoCnt} · Prices updated: ${priceCnt})`
            ),
        type: 'SUCCESS',
        onConfirm: null,
      });
    } catch (err) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: err.message,
        type: 'DANGER',
        onConfirm: null,
      });
    } finally {
      setSavingFacture(false);
    }
  };

  const openSupplierModal = (supplierToEdit = null) => {
    if (supplierToEdit) {
      setEditingSupplier(supplierToEdit);
      setNewSupplier({ name: supplierToEdit.name || '', phone: supplierToEdit.phone || '' });
    } else {
      setEditingSupplier(null);
      setNewSupplier({ name: '', phone: '' });
    }
    setShowAddSupplier(true);
  };

  const handleAddSupplier = async (e) => {
    if (e) e.preventDefault();
    if (newSupplier.phone && !validateAlgerianPhone(newSupplier.phone)) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: t('invalid_phone'),
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false }),
      });
      return;
    }

    if (window.electronAPI) {
      try {
        let saved;
        if (editingSupplier && window.electronAPI.updateSupplier) {
          saved = await window.electronAPI.updateSupplier({
            id: editingSupplier.id,
            name: newSupplier.name.trim(),
            phone: newSupplier.phone.trim() || null,
          });
        } else {
          saved = await window.electronAPI.createSupplier({
            name: newSupplier.name.trim(),
            phone: newSupplier.phone.trim() || null,
          });
        }
        setShowAddSupplier(false);
        setEditingSupplier(null);
        setNewSupplier({ name: '', phone: '' });
        await loadSuppliers(saved?.id);
        if (factureMode && saved?.id) {
          setFactureSupplierId(String(saved.id));
        }
      } catch (err) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: err.message,
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false }),
        });
      }
    }
  };

  const handleSubmitVersement = async () => {
    const amt = parseFloat(versementAmount);
    if (!versementAmount || Number.isNaN(amt) || amt <= 0) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: tr('يرجى إدخال مبلغ صحيح', 'Veuillez saisir un montant valide', 'Please enter a valid amount'),
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false }),
      });
      return;
    }

    if (amt > selectedSupplier.totalUnpaid) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: tr(
          `المبلغ المدفوع (${amt} دج) يتجاوز إجمالي مستحقات المورد (${selectedSupplier.totalUnpaid} دج)`,
          `Le montant (${amt} DA) dépasse le reste à payer (${selectedSupplier.totalUnpaid} DA)`,
          `Payment (${amt} DZD) exceeds supplier's total unpaid (${selectedSupplier.totalUnpaid} DZD)`
        ),
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false }),
      });
      return;
    }

    if (window.electronAPI && selectedSupplier) {
      try {
        await window.electronAPI.addPurchase({
          supplierId: parseInt(selectedSupplier.id, 10),
          totalAmount: 0,
          paidAmount: amt,
          status: 'PAYMENT',
        });

        setShowVersementModal(false);
        setVersementAmount('');
        loadSuppliers(selectedSupplier.id);

        setDialogConfig({
          isOpen: true,
          title: t('success'),
          message: tr(
            'تم تسجيل التسديد بنجاح وتحديث حساب المورد.',
            'Versement enregistré et compte fournisseur mis à jour.',
            'Payment recorded and supplier account updated.'
          ),
          type: 'SUCCESS',
          onConfirm: null,
        });
      } catch {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: tr(
            'حدث خطأ أثناء التسديد.',
            'Une erreur est survenue lors du versement.',
            'An error occurred during payment.'
          ),
          type: 'DANGER',
          onConfirm: null,
        });
      }
    }
  };

  const handleDeleteSupplier = () => {
    if (!selectedSupplier) return;
    setDialogConfig({
      isOpen: true,
      title: tr('حذف مورد', 'Supprimer le fournisseur', 'Delete Supplier'),
      message: tr(
        `هل أنت متأكد من حذف المورد "${selectedSupplier.name}"؟`,
        `Voulez-vous vraiment supprimer le fournisseur « ${selectedSupplier.name} » ?`,
        `Are you sure you want to delete supplier "${selectedSupplier.name}"?`
      ),
      type: 'DANGER',
      showCheckbox: true,
      checkboxLabel: tr(
        'حذف قسري (سيتم مسح جميع فواتير هذا المورد)',
        'Suppression forcée (efface tout l’historique des achats)',
        'Force Delete (Will erase all purchase history for this supplier)'
      ),
      onConfirm: async (isForced) => {
        if (window.electronAPI) {
          try {
            await window.electronAPI.deleteSupplier({ id: selectedSupplier.id, force: isForced, userId: user.id });
            setSelectedSupplier(null);
            loadSuppliers();
          } catch (err) {
            setDialogConfig({
              isOpen: true,
              title: tr('تنبيه', 'Information', 'Alert'),
              message: err.message,
              type: 'INFO',
              onConfirm: null,
            });
          }
        }
      },
    });
  };

  const filtered = useMemo(() => {
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (s.phone && s.phone.includes(searchTerm))
    );
  }, [suppliers, searchTerm]);

  const requestExitFactureMode = () => {
    const hasUnsavedWork = factureItems.length > 0 || (paperTotal !== '' && Number(paperTotal) > 0);
    if (!hasUnsavedWork) {
      setEditingFactureId(null);
      setFactureMode(false);
      return;
    }
    setDialogConfig({
      isOpen: true,
      title: tr('الخروج دون حفظ الفاتورة؟', 'Quitter sans enregistrer cette facture ?', 'Leave without saving facture?'),
      message:
        factureItems.length > 0
          ? tr(
              `لديك ${factureItems.length} منتج(ات) في جدول الفاتورة لم يتم حفظها بعد. هل تريد حقاً الخروج وفقدان التعديلات؟`,
              `Vous avez ${factureItems.length} article(s) saisi(s) dans cette facture. Quitter maintenant effacera tout le travail non enregistré.`,
              `You have ${factureItems.length} item(s) in this facture. Leaving now will discard your unsaved changes.`
            )
          : tr(
              'أدخلت بيانات لهذه الفاتورة ولم تحفظها بعد. هل تريد الخروج دون حفظ؟',
              'Vous avez commencé à saisir cette facture. Voulez-vous vraiment quitter sans enregistrer ?',
              'You started entering this facture. Leave without saving?'
            ),
      confirmText: tr('نعم، خروج دون حفظ', 'Quitter sans enregistrer', 'Discard & Leave'),
      type: 'DANGER',
      onConfirm: () => {
        setEditingFactureId(null);
        setFactureMode(false);
      },
    });
  };

  // --- FULL-WIDTH FACTURE VERIFICATION & PRICE AUDIT WORKSPACE ---
  if (factureMode) {
    return (
      <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-4 lg:p-5 overflow-hidden">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={requestExitFactureMode}
              className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-brand-500 text-slate-600 dark:text-slate-300 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-black text-slate-800 dark:text-white flex items-center gap-2 flex-wrap">
                <FileText className="w-5 h-5 text-brand-500" />
                {editingFactureId
                  ? tr(
                      `تعديل الفاتورة — ${invoiceNumber || '#' + editingFactureId}`,
                      `Modification Facture — ${invoiceNumber || '#' + editingFactureId}`,
                      `Editing Facture — ${invoiceNumber || '#' + editingFactureId}`
                    )
                  : tr('مراجعة وتدقيق فاتورة المورد', 'Vérification & Audit de Facture Fournisseur', 'Supplier Facture Verification & Price Audit')}
                {editingFactureId && (
                  <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    {tr('وضع التعديل', 'Mode Modification', 'Edit Mode')}
                  </span>
                )}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {editingFactureId
                  ? tr(
                      'يمكنك إضافة منتجات منسية، حذف أسطر، تعديل الكميات أو الأسعار ثم حفظ التعديلات',
                      'Ajoutez des articles oubliés, corrigez quantités/prix ou supprimez des lignes puis enregistrez',
                      'Add missed items, fix quantities/prices, or remove rows, then save changes'
                    )
                  : tr(
                      'امسح السلع من الفاتورة الورقية لكشف فروقات الأسعار وحماية هامش الربح',
                      'Scannez les articles du BL papier pour détecter les écarts de prix et ajuster vos marges',
                      'Scan items from the paper voucher to catch supplier price discrepancies and protect margins'
                    )}
              </p>
            </div>
          </div>

          <label className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border-2 border-brand-500/50 text-slate-800 dark:text-white text-xs font-black flex items-center gap-2.5 cursor-pointer shadow-xs select-none">
            <input
              type="checkbox"
              checked={updateStock}
              onChange={(e) => setUpdateStock(e.target.checked)}
              className="w-4 h-4 accent-brand-500 cursor-pointer"
            />
            <Layers className="w-4 h-4 text-brand-500 shrink-0" />
            <span>
              {tr(
                'تحديث المخزون تلقائياً (مع نظام الدفعات FIFO عند تغير السعر)',
                'Mettre à jour le stock automatiquement (File FIFO si prix modifié)',
                'Auto-update stock on save (FIFO batch queue when price changes)'
              )}
            </span>
          </label>
        </div>

        {/* Facture Metadata Card */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 mb-3 shrink-0 shadow-xs">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                {tr('المورد *', 'Fournisseur *', 'Supplier *')}
              </label>
              <div className="flex gap-1.5">
                <select
                  value={factureSupplierId}
                  onChange={(e) => setFactureSupplierId(e.target.value)}
                  className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-bold outline-none focus:border-brand-500"
                >
                  <option value="">{tr('-- اختر مورداً --', '-- Choisir --', '-- Select --')}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => openSupplierModal(null)}
                  title={t('new_supplier')}
                  className="px-2.5 py-2 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 hover:bg-brand-500 hover:text-white transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                {tr('رقم الفاتورة / BL', 'N° Facture / BL', 'Invoice / BL #')}
              </label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="36534"
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-bold outline-none focus:border-brand-500"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-black text-brand-600 dark:text-brand-400 uppercase tracking-wider mb-1">
                {tr('مجموع الفاتورة الورقية (المجموع دون الديون)', 'Total Facture Papier (Marchandise hors dettes)', 'Paper Facture Subtotal')} ({currency})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={paperTotal}
                onChange={(e) => setPaperTotal(e.target.value)}
                placeholder="18370"
                className="w-full bg-brand-50/40 dark:bg-brand-500/10 border-2 border-brand-500/50 rounded-xl px-3 py-1.5 text-base font-mono font-black text-slate-900 dark:text-white outline-none focus:border-brand-500"
              />
            </div>

            <div className="md:col-span-1">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                {tr('تخفيض', 'Remise', 'Disc.')}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-sm font-mono font-bold outline-none focus:border-brand-500"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">
                {tr('حالة التسديد', 'Paiement', 'Payment')}
              </label>
              <div className="flex gap-1.5 items-center">
                {[
                  { id: 'PAID', label: tr('مدفوعة', 'Payée', 'Paid') },
                  { id: 'PARTIAL', label: tr('جزئي', 'Partiel', 'Part') },
                  { id: 'UNPAID', label: tr('كريدي', 'Crédit', 'Credit') },
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setPaidStatus(st.id)}
                    className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold border transition-colors ${
                      paidStatus === st.id
                        ? 'bg-brand-500 text-white border-brand-500 shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
                {paidStatus === 'PARTIAL' && (
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder={tr('المدفوع', 'Versé', 'Paid')}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-24 bg-orange-50 dark:bg-orange-500/10 border border-orange-300 dark:border-orange-500/30 rounded-xl px-2 py-2 text-xs font-mono font-black outline-none"
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* POS-Style Scan/Search Bar + Unknown Barcode Red Alert */}
        <div className="mb-3 shrink-0 space-y-2">
          <div className="relative" ref={searchDropdownRef}>
            <Barcode className="w-5 h-5 absolute start-3.5 top-3 text-brand-500" />
            <input
              ref={factureScanRef}
              type="text"
              value={factureSearch}
              onChange={(e) => setFactureSearch(normalizeLiveBarcodeInput(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const trimmed = factureSearch.trim();
                  if (!trimmed) return;
                  if (factureSearchResults.length === 1) {
                    addProductToFacture(factureSearchResults[0]);
                  } else {
                    handleFactureBarcodeLookup(trimmed);
                  }
                } else if (e.key === 'Escape') {
                  setFactureSearch('');
                  setShowSearchDropdown(false);
                }
              }}
              placeholder={tr(
                'امسح باركود السلعة من الفاتورة أو ابحث بالاسم (يظهر سعر الشراء بالجملة)...',
                'Scannez un code-barres de la facture ou cherchez par nom (affiche le prix d’achat gros)...',
                'Scan item barcode from facture or search by name (shows wholesale buying price)...'
              )}
              className="w-full bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 focus:border-brand-500 rounded-2xl ps-11 pe-12 py-2.5 text-sm font-bold outline-none shadow-xs transition-all"
            />
            <kbd className="absolute end-3 top-3 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-100 dark:bg-slate-700 text-slate-500">
              F4
            </kbd>

            {showSearchDropdown && (
              <div className="absolute top-full start-0 end-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl z-40 max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700">
                {factureSearchResults.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => addProductToFacture(prod)}
                    className="w-full px-4 py-2.5 text-start hover:bg-brand-50 dark:hover:bg-brand-500/10 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProductThumb imagePath={prod.imagePath} name={prod.name} size="sm" />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 dark:text-white text-sm truncate">{prod.name}</p>
                        <p className="text-[11px] font-mono text-slate-400">{prod.barcode || '---'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 font-mono text-xs">
                      <div className="text-end">
                        <span className="block text-[10px] text-slate-400">{tr('سعر الشراء', 'Prix Achat', 'Buying')}</span>
                        <span className="font-black text-blue-600 dark:text-blue-400 text-sm">
                          {prod.costPrice} {currency}
                        </span>
                      </div>
                      <div className="text-end">
                        <span className="block text-[10px] text-slate-400">{tr('سعر البيع', 'Prix Vente', 'Selling')}</span>
                        <span className="font-bold text-brand-600 dark:text-brand-400">
                          {prod.sellingPrice} {currency}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
                {factureSearch.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      const raw = factureSearch.trim();
                      const isNumericCode = /^\d{4,}$/.test(normalizeScannedBarcode(raw, { minLengthForSearch: 4 }));
                      setShowSearchDropdown(false);
                      setProductModalState({
                        isOpen: true,
                        editingProduct: null,
                        rowKey: null,
                        initialBarcode: isNumericCode ? normalizeScannedBarcode(raw) : '',
                        initialName: isNumericCode ? '' : raw,
                      });
                    }}
                    className="w-full px-4 py-3 text-start bg-brand-50/70 dark:bg-brand-500/10 hover:bg-brand-100 dark:hover:bg-brand-500/20 text-brand-700 dark:text-brand-300 font-black text-xs flex items-center gap-2 transition-colors"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    {tr(
                      `إنشاء منتج جديد « ${factureSearch.trim()} » (الاسم، الصورة، التنبيه...) وإضافته للفاتورة`,
                      `Créer un nouvel article « ${factureSearch.trim()} » (nom, photo, seuil…) et l’ajouter`,
                      `Create new product "${factureSearch.trim()}" (name, photo, alert…) & add to facture`
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Immediate Unknown Product Alert + 1-Click Full Product Creation */}
          {unknownBarcodeAlert && (
            <div className="px-4 py-3 rounded-2xl bg-red-50 dark:bg-red-500/15 border-2 border-red-300 dark:border-red-500/40 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-red-700 dark:text-red-300">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <div className="text-xs font-bold">
                  <span className="font-black">
                    {tr('تنبيه: منتج غير موجود في المخزون!', 'Alerte : Article inexistant dans le stock !', 'Alert: Unknown barcode — not in stock!')}
                  </span>{' '}
                  <span className="font-mono px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50">{unknownBarcodeAlert}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setProductModalState({
                      isOpen: true,
                      editingProduct: null,
                      rowKey: null,
                      initialBarcode: unknownBarcodeAlert,
                      initialName: '',
                    });
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {tr('إنشاء المنتج (الاسم، الصورة، التنبيه...) وإضافته للفاتورة', 'Créer l’article (nom, photo, seuil…) & ajouter', 'Create product (name, photo, alert…) & add')}
                </button>
                <button
                  type="button"
                  onClick={() => setUnknownBarcodeAlert('')}
                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-500/20"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Audited Line Items Table */}
        <div className="flex-1 min-h-0 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden shadow-xs">
          <div className="flex-1 overflow-auto custom-scrollbar">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/70 sticky top-0 border-b border-slate-200 dark:border-slate-700 z-10 text-[11px] uppercase tracking-wider text-slate-500 font-black">
                <tr>
                  <th className="p-3 text-start">{tr('المنتج', 'Article', 'Product')}</th>
                  <th className="p-3 text-center">{tr('الكمية (وحدة)', 'Qté (Unités)', 'Qty (Units)')}</th>
                  <th className="p-3 text-end">{tr('س. الشراء (المخزون)', 'P. Achat Stock', 'Stock Cost')}</th>
                  <th className="p-3 text-center">{tr('س. الفاتورة (للوحدة)', 'P. Facture (Unité)', 'Facture Unit Price')}</th>
                  <th className="p-3 text-center">{tr('الفرق', 'Écart', 'Variance')}</th>
                  <th className="p-3 text-center">{tr('سعر البيع / الهامش', 'P. Vente / Marge', 'Sell / Margin')}</th>
                  <th className="p-3 text-end">{tr('المجموع', 'Total Ligne', 'Line Total')}</th>
                  <th className="p-3 text-center">{tr('حالة المخزون / FIFO', 'Action Stock / FIFO', 'Stock / FIFO')}</th>
                  <th className="p-2 text-center" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {auditSummary.computedRows.map((row) => (
                  <tr
                    key={row.rowKey}
                    className={`transition-colors ${
                      row.isLoss
                        ? 'bg-red-50/70 dark:bg-red-500/10'
                        : row.unitDelta > 0.001
                        ? 'bg-amber-50/50 dark:bg-amber-500/5'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-700/20'
                    }`}
                  >
                    <td className="p-3 max-w-[230px]">
                      <div className="flex items-center gap-2.5">
                        <ProductThumb imagePath={row.imagePath} name={row.productName} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-800 dark:text-white truncate text-xs">{row.productName}</p>
                          <p className="text-[10px] font-mono text-slate-400">
                            {row.barcode || '---'} · {tr('مخزون:', 'Stock:', 'Stock:')}{' '}
                            <strong className={row.curStock > 0 ? 'text-slate-600 dark:text-slate-300' : 'text-amber-600'}>
                              {row.curStock}
                            </strong>
                            {' · '}
                            {tr('تنبيه:', 'Seuil:', 'Min:')} {row.alertStock ?? 5}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Quantity (Unit-Only Entry) */}
                    <td className="p-2.5 text-center">
                      <input
                        data-scanner-guard="true"
                        type="number"
                        step="any"
                        min="0.01"
                        value={row.quantity}
                        onFocus={(e) => e.target.select()}
                        onKeyDown={handleRowInputKeyDown}
                        onChange={(e) => updateFactureRow(row.rowKey, { quantity: e.target.value })}
                        className="w-20 text-center py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-black outline-none focus:border-brand-500"
                      />
                    </td>

                    {/* Stock Cost Reference */}
                    <td className="p-2.5 text-end font-mono">
                      <span className="font-bold text-slate-600 dark:text-slate-300">
                        {row.previousCostPrice} {currency}
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        / {tr('وحدة', 'unité', 'unit')}
                      </span>
                    </td>

                    {/* Invoice Price Input (Unit) */}
                    <td className="p-2.5 text-center">
                      <div className="inline-flex flex-col items-center">
                        <input
                          data-scanner-guard="true"
                          type="number"
                          step="any"
                          min="0"
                          value={row.invoiceLinePrice}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={handleRowInputKeyDown}
                          onChange={(e) => updateFactureRow(row.rowKey, { invoiceLinePrice: e.target.value })}
                          className={`w-24 text-center py-1.5 rounded-xl border-2 font-mono font-black outline-none ${
                            row.unitDelta > 0.001
                              ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-400 text-amber-800 dark:text-amber-300'
                              : row.unitDelta < -0.001
                              ? 'bg-blue-50 dark:bg-blue-500/15 border-blue-400 text-blue-700 dark:text-blue-300'
                              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 focus:border-brand-500'
                          }`}
                        />
                      </div>
                    </td>

                    {/* Price Variance Pill */}
                    <td className="p-2.5 text-center font-mono">
                      {Math.abs(row.unitDelta) <= 0.001 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-black">
                          ✓ OK
                        </span>
                      ) : row.unitDelta > 0 ? (
                        <div className="inline-flex flex-col items-center">
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 text-[10px] font-black">
                            <TrendingUp className="w-3 h-3" />+{row.unitDelta}/u
                          </span>
                          <span className="text-[10px] text-red-500 font-bold">
                            (+{row.lineDelta.toLocaleString()} {currency})
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-center">
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 text-[10px] font-black">
                            <TrendingDown className="w-3 h-3" />
                            {row.unitDelta}/u
                          </span>
                          <span className="text-[10px] text-blue-500 font-bold">
                            ({row.lineDelta.toLocaleString()} {currency})
                          </span>
                        </div>
                      )}
                    </td>

                    {/* Inline Selling Price + Margin Guardrail & Quick Presets */}
                    <td className="p-2.5 text-center">
                      <div className="inline-flex flex-col items-center">
                        <input
                          data-scanner-guard="true"
                          type="number"
                          step="any"
                          min="0"
                          value={row.newSellingPrice}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={handleRowInputKeyDown}
                          onChange={(e) => updateFactureRow(row.rowKey, { newSellingPrice: e.target.value })}
                          className={`w-24 text-center py-1.5 rounded-xl border-2 font-mono font-black outline-none ${
                            row.isLoss
                              ? 'bg-red-50 dark:bg-red-500/20 border-red-500 text-red-700 dark:text-red-300'
                              : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-brand-600 dark:text-brand-400 focus:border-brand-500'
                          }`}
                        />
                        <span
                          className={`text-[10px] font-black mt-0.5 ${
                            row.isLoss
                              ? 'text-red-600 dark:text-red-400'
                              : row.marginPct < 10
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {row.isLoss
                            ? tr('⚠ خسارة!', '⚠ Perte !', '⚠ Loss!')
                            : `${tr('هامش', 'Marge', 'Margin')} +${row.marginPct}%`}
                        </span>
                        {row.invoiceUnitCost > 0 && (
                          <div className="flex items-center gap-0.5 mt-1">
                            {[15, 20, 25].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => applyRowMargin(row.rowKey, row.invoiceUnitCost, pct)}
                                className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-700 hover:bg-brand-500 hover:text-white text-[9px] font-black text-slate-500 dark:text-slate-300 transition-colors"
                              >
                                +{pct}%
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="mt-1 flex flex-col items-center gap-1">
                          <button
                            type="button"
                            onClick={() => updateFactureRow(row.rowKey, { showRemise: !row.showRemise })}
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-black flex items-center gap-1 border transition-colors ${
                              row.hasRemise
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-300 hover:border-amber-400 hover:text-amber-600'
                            }`}
                          >
                            <Percent className="w-2.5 h-2.5" />
                            {row.hasRemise
                              ? `${formatRemiseBadge({ sellingPrice: row.newSellingPrice, ...row.cleanDisc }, currency)} → ${row.effectiveSellPrice}`
                              : tr('تخفيض', 'Remise', 'Promo')}
                          </button>
                          {row.showRemise && (
                            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/40">
                              <div className="inline-flex rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[9px] font-black">
                                <button
                                  type="button"
                                  onClick={() => updateFactureRow(row.rowKey, { discountType: 'PERCENT' })}
                                  className={`px-1 py-0.5 rounded ${row.discountType === 'PERCENT' ? 'bg-amber-500 text-white' : 'text-slate-500'}`}
                                >
                                  %
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateFactureRow(row.rowKey, { discountType: 'AMOUNT' })}
                                  className={`px-1 py-0.5 rounded ${row.discountType === 'AMOUNT' ? 'bg-amber-500 text-white' : 'text-slate-500'}`}
                                >
                                  {currency}
                                </button>
                              </div>
                              <input
                                data-scanner-guard="true"
                                type="number"
                                step="any"
                                min="0"
                                max={row.discountType === 'PERCENT' ? '100' : undefined}
                                placeholder="0"
                                value={row.discountValue}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={handleRowInputKeyDown}
                                onChange={(e) => updateFactureRow(row.rowKey, { discountValue: e.target.value })}
                                className="w-12 text-center py-0.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 font-mono font-black text-[11px] outline-none"
                              />
                              {Number(row.discountValue) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => updateFactureRow(row.rowKey, { discountValue: '', showRemise: false })}
                                  className="p-0.5 text-red-500 hover:bg-red-100 rounded"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Line Total */}
                    <td className="p-3 text-end font-mono font-black text-slate-800 dark:text-white text-sm">
                      {row.lineTotal.toLocaleString()} <span className="text-[10px] text-slate-400">{currency}</span>
                    </td>

                    {/* Live 3-Case Stock / FIFO Batch Action Column */}
                    <td className="p-2.5 text-center">
                      {row.stockCase === 'PRICE_ONLY' ? (
                        <label className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={row.applyPriceUpdate}
                            disabled={!row.priceActuallyChanged}
                            onChange={(e) =>
                              updateFactureRow(row.rowKey, {
                                applyPriceUpdate: e.target.checked,
                                userToggledApply: true,
                              })
                            }
                            className="w-3.5 h-3.5 accent-brand-500 disabled:opacity-30"
                          />
                          <span>{tr('سعر فقط', 'Prix seul', 'Price only')}</span>
                        </label>
                      ) : row.stockCase === 'CASE1' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                          +{row.totalUnits} {tr('مباشر + سعر', 'Direct + Prix', 'Direct + Price')}
                        </span>
                      ) : row.stockCase === 'CASE2' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-brand-100 dark:bg-brand-500/20 text-brand-700 dark:text-brand-300 text-[10px] font-black font-mono">
                          {row.curStock} → {roundMoney(row.curStock + row.totalUnits)}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            updateFactureRow(row.rowKey, {
                              priceStrategy: row.priceStrategy === 'IMMEDIATE' ? 'FIFO' : 'IMMEDIATE',
                            })
                          }
                          title={tr(
                            'اضغط للتبديل بين طابور FIFO (بعد نفاد القديم) أو التحديث الفوري للسعر',
                            'Cliquer pour basculer entre File FIFO (après épuisement) et Prix immédiat',
                            'Click to switch between FIFO Queue (after old stock ends) and Immediate Reprice'
                          )}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black border transition-colors ${
                            row.priceStrategy === 'IMMEDIATE'
                              ? 'bg-amber-100 dark:bg-amber-500/20 border-amber-400 text-amber-800 dark:text-amber-300'
                              : 'bg-blue-100 dark:bg-blue-500/20 border-blue-400 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          {row.priceStrategy === 'IMMEDIATE' ? (
                            <>
                              <Zap className="w-3 h-3" />
                              {tr('تحديث فوري', 'Immédiat', 'Immediate')}
                            </>
                          ) : (
                            <>
                              <Layers className="w-3 h-3" />
                              {tr(`FIFO (+${row.totalUnits})`, `File FIFO (+${row.totalUnits})`, `FIFO (+${row.totalUnits})`)}
                            </>
                          )}
                        </button>
                      )}
                    </td>

                    <td className="p-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {row.productId && (
                          <button
                            type="button"
                            onClick={() => openEditRowProductModal(row)}
                            title={tr('تعديل بطاقة المنتج (الاسم، الصورة، التنبيه...)', 'Modifier fiche article (nom, photo, seuil…)', 'Edit product details (name, photo, alert…)')}
                            className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {row.barcode && (
                          <button
                            type="button"
                            onClick={() => handlePrintFactureSticker(row)}
                            title={tr('طباعة ملصق باركود (40×30 مم)', 'Imprimer étiquette 40×30 mm', 'Print 40×30mm label')}
                            className="p-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 rounded-lg transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeFactureRow(row.rowKey)}
                          className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {auditSummary.computedRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-12 text-center text-slate-400">
                      <Barcode className="w-12 h-12 mx-auto mb-2 opacity-30" />
                      <p className="font-bold text-sm">
                        {tr(
                          'امسح باركود أول سلعة من الفاتورة الورقية للبدء في التدقيق',
                          'Scannez le premier article de la facture papier pour commencer l’audit',
                          'Scan the first item from the paper facture to begin auditing'
                        )}
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Sticky Reconciliation Footer */}
          <div className="p-4 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-700 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <span className="block text-[10px] font-black uppercase text-slate-400">
                    {tr('إجمالي الفاتورة الورقية', 'Total Papier', 'Paper Total')}
                  </span>
                  <span className="text-lg font-black font-mono text-slate-800 dark:text-white">
                    {auditSummary.parsedPaper !== null ? `${auditSummary.parsedPaper.toLocaleString()} ${currency}` : '---'}
                  </span>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase text-slate-400">
                    {tr('مجموع السلع الممسوحة', 'Somme Scannée', 'Scanned Lines Total')}
                  </span>
                  <span className="text-lg font-black font-mono text-brand-600 dark:text-brand-400">
                    {auditSummary.linesSubtotal.toLocaleString()} {currency}
                  </span>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase text-slate-400">
                    {tr('بتسعيرة المخزون السابقة', 'Base Anciens Prix', 'Old Stock Cost Basis')}
                  </span>
                  <span className="text-sm font-bold font-mono text-slate-500">
                    {auditSummary.stockBaselineSubtotal.toLocaleString()} {currency}
                    {Math.abs(auditSummary.costDrift) > 0.001 && (
                      <span className={auditSummary.costDrift > 0 ? ' text-red-500 ms-1' : ' text-blue-500 ms-1'}>
                        ({auditSummary.costDrift > 0 ? '+' : ''}
                        {auditSummary.costDrift.toLocaleString()})
                      </span>
                    )}
                  </span>
                </div>

                {/* Live Reconciliation Status Badge */}
                {auditSummary.paperVariance !== null && (
                  <div
                    className={`px-3.5 py-2 rounded-2xl border font-black text-xs flex items-center gap-2 ${
                      Math.abs(auditSummary.paperVariance) <= 0.01
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-50 dark:bg-red-500/15 border-red-300 dark:border-red-500/40 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {Math.abs(auditSummary.paperVariance) <= 0.01 ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        {tr('مطابقة تامة (0 دج فرق)', 'Facture Exacte (0 DA écart)', 'Exact Match (0 variance)')}
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4" />
                        {tr('فارق مكتشف:', 'Écart détecté :', 'Variance:')}{' '}
                        <span className="font-mono">
                          {auditSummary.paperVariance > 0 ? '+' : ''}
                          {auditSummary.paperVariance.toLocaleString()} {currency}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {auditSummary.lossMarginCount > 0 && (
                  <div className="px-3 py-2 rounded-2xl bg-red-600 text-white text-xs font-black flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    {auditSummary.lossMarginCount}{' '}
                    {tr('منتج بسعر بيع أقل من الشراء!', 'article(s) vendu(s) à perte !', 'item(s) at negative margin!')}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {editingFactureId && (
                  <button
                    type="button"
                    onClick={() =>
                      handleDeletePurchase({
                        id: editingFactureId,
                        invoiceNumber,
                        totalAmount: auditSummary.netPaperTotal ?? auditSummary.netLinesTotal,
                        status: paidStatus,
                        supplierId: parseInt(factureSupplierId, 10),
                      })
                    }
                    className="px-4 py-3 rounded-xl font-bold bg-red-50 dark:bg-red-500/15 hover:bg-red-100 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/30 text-sm flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    {t('delete')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={requestExitFactureMode}
                  className="px-4 py-3 rounded-xl font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={savingFacture}
                  onClick={handleSaveFacture}
                  className="px-5 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-brand-500/20 flex items-center gap-2 active:scale-95 transition-all"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  {editingFactureId
                    ? tr('حفظ تعديلات الفاتورة', 'Enregistrer les modifications', 'Save Facture Changes')
                    : auditSummary.fifoBatchCount > 0
                    ? tr(
                        `حفظ الفاتورة (+${auditSummary.fifoBatchCount} دفعة FIFO)`,
                        `Enregistrer Facture (+${auditSummary.fifoBatchCount} lot FIFO)`,
                        `Save Facture (+${auditSummary.fifoBatchCount} FIFO batch)`
                      )
                    : tr('حفظ الفاتورة وتحديث المخزون', 'Enregistrer la Facture', 'Save Facture')}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Full Product Create / Edit Modal right inside Facture Audit (Name, Photo, Alert Threshold, Pin, Prices!) */}
        <AddProductModal
          isOpen={productModalState.isOpen}
          editingProduct={productModalState.editingProduct}
          initialBarcode={productModalState.initialBarcode}
          initialName={productModalState.initialName}
          stockHint={
            !productModalState.editingProduct
              ? tr(
                  'ملاحظة: عند حفظ الفاتورة سيتم إضافة كمية الفاتورة تلقائياً إلى هذا المخزون.',
                  'Astuce : laisser à 0 — l’enregistrement de la facture ajoutera automatiquement la quantité achetée.',
                  'Tip: leave at 0 — saving the facture will automatically add the purchased stock.'
                )
              : ''
          }
          onClose={() => {
            setProductModalState({ isOpen: false, editingProduct: null, rowKey: null, initialBarcode: '', initialName: '' });
            focusFactureScan();
          }}
          onSaved={handleFactureProductSaved}
        />

        {/* Quick-Create / Edit Supplier Modal inside Facture mode */}
        <Modal
          isOpen={showAddSupplier}
          onClose={() => {
            setShowAddSupplier(false);
            setEditingSupplier(null);
          }}
          title={editingSupplier ? tr('تعديل المورد', 'Modifier le fournisseur', 'Edit Supplier') : t('new_supplier')}
          size="sm"
        >
          <form onSubmit={handleAddSupplier} className="space-y-4">
            <input
              required
              autoFocus
              type="text"
              placeholder={tr('اسم المورد / الموزع', 'Nom du fournisseur / grossiste', 'Supplier Name')}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 outline-none focus:border-brand-500 font-bold"
              value={newSupplier.name}
              onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
            />
            <input
              type="text"
              placeholder={tr('رقم الهاتف (اختياري)', 'Téléphone (optionnel)', 'Phone (optional)')}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 outline-none focus:border-brand-500"
              value={newSupplier.phone}
              onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })}
            />
            <button
              type="submit"
              className="w-full bg-brand-500 hover:bg-brand-600 text-white font-black py-3.5 rounded-xl shadow-lg"
            >
              {t('save')}
            </button>
          </form>
        </Modal>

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

  // --- DEFAULT SUPPLIERS LIST & FACTURE HISTORY VIEW ---
  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 relative overflow-hidden">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Truck className="w-6 h-6 text-brand-500" />
            {t('suppliers')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">
            {tr(
              'إدارة الموردين، مراجعة وتدقيق فواتير الشراء، وكشف تغيرات الأسعار',
              'Gestion des fournisseurs, audit des factures / BL et détection des écarts de prix',
              'Manage suppliers, audit purchase factures, and detect wholesale price changes'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => openNewFactureWorkspace()}
            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 rounded-xl font-bold shadow-md transition-colors flex items-center gap-2"
          >
            <FileText className="w-5 h-5" />
            {tr('تدقيق فاتورة جديدة', 'Nouvelle Facture / Audit', 'New Facture Audit')}
          </button>
          <button
            type="button"
            onClick={() => openSupplierModal(null)}
            className="bg-brand-500 hover:bg-brand-600 text-white px-4 py-2.5 rounded-xl font-bold shadow-md transition-colors flex items-center gap-2"
          >
            <Plus className="w-5 h-5" />
            {t('new_supplier')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Suppliers List */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-700 flex items-center gap-4">
            <div className="relative flex-1">
              <Search className="w-5 h-5 absolute start-3 top-2.5 text-slate-400" />
              <input
                type="text"
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg ps-10 p-2.5 outline-none focus:border-brand-500 transition-colors"
                placeholder={tr('ابحث عن مورد بالاسم...', 'Rechercher un fournisseur...', 'Search for a supplier...')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto p-2 space-y-2 custom-scrollbar">
            {filtered.map((supplier) => (
              <div
                key={supplier.id}
                onClick={() => setSelectedSupplier(supplier)}
                className={`p-4 rounded-xl border cursor-pointer transition-colors flex justify-between items-center ${
                  selectedSupplier?.id === supplier.id
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10'
                    : 'border-slate-100 dark:border-slate-700 hover:border-brand-300 dark:hover:border-slate-600'
                }`}
              >
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-slate-100 text-lg">{supplier.name}</h3>
                  <p className="text-sm text-slate-500">{supplier.phone || tr('بدون رقم', 'Sans téléphone', 'No phone')}</p>
                </div>
                <div className="text-end">
                  <p className="text-sm text-slate-500 mb-1">{t('unpaid_purchases')}</p>
                  <p className={`font-bold text-lg ${supplier.totalUnpaid > 0 ? 'text-red-500' : 'text-green-500 dark:text-green-400'}`}>
                    {supplier.totalUnpaid.toLocaleString()} {currency}
                  </p>
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="p-8 text-center text-slate-400">
                {tr('لم يتم إيجاد موردين.', 'Aucun fournisseur trouvé.', 'No suppliers found.')}
              </div>
            )}
          </div>
        </div>

        {/* Selected Supplier Panel & Saved Facture History */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 flex flex-col overflow-hidden">
          {selectedSupplier ? (
            <>
              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-slate-100 dark:border-slate-700 shrink-0">
                <div className="w-12 h-12 bg-brand-100 dark:bg-brand-500/20 text-brand-600 rounded-xl flex items-center justify-center shrink-0">
                  <Truck className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between items-center">
                    <h2 className="text-lg font-bold text-slate-800 dark:text-white truncate">{selectedSupplier.name}</h2>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openSupplierModal(selectedSupplier)}
                        title={tr('تعديل المورد', 'Modifier le fournisseur', 'Edit Supplier')}
                        className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg transition-all"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSupplier}
                        className="p-1.5 text-red-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('unpaid_purchases')}:</span>
                    <span className="text-red-500 font-black text-xl">
                      {selectedSupplier.totalUnpaid.toLocaleString()} <span className="text-xs">{currency}</span>
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 mb-4 shrink-0">
                <button
                  type="button"
                  onClick={() => openNewFactureWorkspace(selectedSupplier)}
                  className="bg-brand-500 hover:bg-brand-600 text-white rounded-xl py-3 px-2 font-bold flex flex-col justify-center items-center gap-1 shadow-sm transition-all active:scale-[0.98]"
                >
                  <PackagePlus className="w-5 h-5" />
                  <span className="text-xs text-center leading-tight">
                    {tr('فاتورة جديدة / تدقيق أسعار', 'Nouvelle Facture / Audit Prix', 'New Facture / Price Audit')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowVersementModal(true)}
                  className="bg-green-500 hover:bg-green-600 text-white rounded-xl py-3 px-2 font-bold flex flex-col justify-center items-center gap-1 shadow-sm transition-all active:scale-[0.98]"
                >
                  <HandCoins className="w-5 h-5" />
                  <span className="text-xs text-center leading-tight">{t('payment_to_supplier')}</span>
                </button>
              </div>

              <div className="flex-1 flex flex-col min-h-0">
                <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 uppercase tracking-widest">
                  {tr('سجل الفواتير والمدفوعات', 'Historique des Factures & Versements', 'Facture & Payment History')}
                </h4>
                <div className="flex-1 overflow-y-auto space-y-2 custom-scrollbar pe-1">
                  {selectedSupplier.purchases?.map((p) => {
                    const hasItems = Array.isArray(p.items) && p.items.length > 0;
                    return (
                      <div
                        key={p.id}
                        onClick={() => hasItems && setViewingPurchase(p)}
                        className={`flex justify-between items-center text-sm border rounded-xl p-3 transition-colors ${
                          hasItems
                            ? 'border-slate-200 dark:border-slate-700 hover:border-brand-500 cursor-pointer bg-slate-50/50 dark:bg-slate-900/40'
                            : 'border-slate-100 dark:border-slate-700/60'
                        }`}
                      >
                        {p.status === 'PAYMENT' ? (
                          <span className="text-green-500 font-bold">
                            {tr('تسديد دفعة (Versement)', 'Versement fournisseur', 'Versement Payment')}
                          </span>
                        ) : (
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-slate-800 dark:text-white font-bold">
                                {tr(
                                  `فاتورة بقيمة ${Number(p.totalAmount).toLocaleString()} دج`,
                                  `Facture : ${Number(p.totalAmount).toLocaleString()} DA`,
                                  `Facture: ${Number(p.totalAmount).toLocaleString()} DZD`
                                )}
                              </span>
                              {hasItems && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-black">
                                  <Eye className="w-3 h-3" />
                                  {p.items.length} {tr('منتج', 'art.', 'items')}
                                </span>
                              )}
                            </div>
                            {p.invoiceNumber && <div className="text-xs text-brand-500 font-mono mt-0.5">BL: {p.invoiceNumber}</div>}
                            <div className="flex gap-2 text-xs mt-1">
                              {p.status === 'PAID' && (
                                <span className="text-green-500 font-semibold">{tr('مدفوعة كلياً', 'Payée', 'Fully Paid')}</span>
                              )}
                              {p.status === 'UNPAID' && (
                                <span className="text-red-500 font-semibold">{tr('غير مدفوعة (كريدي)', 'Impayée (Crédit)', 'Unpaid (Credit)')}</span>
                              )}
                              {p.status === 'PARTIAL' && (
                                <span className="text-orange-500 font-semibold">
                                  {tr(
                                    `مدفوع جزئياً: ${p.paidAmount} دج`,
                                    `Partiel : ${p.paidAmount} DA`,
                                    `Partial: ${p.paidAmount} DZD`
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-slate-400 text-xs text-end">
                            {p.status === 'PAYMENT' ? (
                              <span className="text-green-500 font-bold">
                                {Number(p.paidAmount).toLocaleString()} {currency}
                              </span>
                            ) : (
                              <span>{new Date(p.createdAt).toLocaleDateString(locale)}</span>
                            )}
                          </span>
                          {p.status !== 'PAYMENT' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditFactureWorkspace(p);
                              }}
                              title={tr('تعديل الفاتورة', 'Modifier la facture', 'Modify facture')}
                              className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleDeletePurchase(p, e)}
                            title={t('delete')}
                            className="p-1.5 rounded-lg text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {(!selectedSupplier.purchases || selectedSupplier.purchases.length === 0) && (
                    <p className="text-slate-400 text-xs text-center py-6">
                      {tr('لا توجد عمليات شراء مع هذا المورد', 'Aucun achat enregistré', 'No purchase history')}
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col justify-center items-center text-slate-400 text-center space-y-4">
              <Truck className="w-16 h-16 opacity-30" />
              <p>
                {tr(
                  'يرجى اختيار مورد من القائمة لعرض سجل الفواتير أو بدء تدقيق فاتورة جديدة.',
                  'Sélectionnez un fournisseur pour consulter ses factures ou lancer un audit.',
                  'Select a supplier to view facture history or start a new price audit.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Saved Facture Audit History Detail Modal (with Modify & Delete footer actions) */}
      <Modal
        isOpen={!!viewingPurchase}
        onClose={() => setViewingPurchase(null)}
        size="2xl"
        title={
          viewingPurchase
            ? `${tr('تفاصيل الفاتورة', 'Détail Facture / BL', 'Facture Details')} — ${viewingPurchase.invoiceNumber || '#' + viewingPurchase.id}`
            : ''
        }
        footer={
          viewingPurchase && (
            <div className="w-full flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handleDeletePurchase(viewingPurchase)}
                className="px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/15 hover:bg-red-100 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/30 font-black text-sm flex items-center gap-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                {tr('حذف الفاتورة', 'Supprimer la facture', 'Delete Facture')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingPurchase(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-sm"
                >
                  {tr('إغلاق', 'Fermer', 'Close')}
                </button>
                <button
                  type="button"
                  onClick={() => openEditFactureWorkspace(viewingPurchase)}
                  className="px-5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-black text-sm shadow-md flex items-center gap-2 active:scale-95 transition-all"
                >
                  <Pencil className="w-4 h-4" />
                  {tr('تعديل الفاتورة (العودة للجدول)', 'Modifier la facture', 'Modify Facture')}
                </button>
              </div>
            </div>
          )
        }
      >
        {viewingPurchase && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-black uppercase text-slate-400">{tr('المبلغ الصافي', 'Total Net', 'Net Total')}</span>
                <p className="text-lg font-black font-mono text-slate-800 dark:text-white">
                  {Number(viewingPurchase.totalAmount).toLocaleString()} {currency}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-black uppercase text-slate-400">{tr('إجمالي الورقة', 'Total Papier', 'Paper Total')}</span>
                <p className="text-lg font-black font-mono text-blue-600 dark:text-blue-400">
                  {viewingPurchase.paperTotal !== null && viewingPurchase.paperTotal !== undefined
                    ? `${Number(viewingPurchase.paperTotal).toLocaleString()} ${currency}`
                    : '---'}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-black uppercase text-slate-400">{tr('المدفوع', 'Payé', 'Paid')}</span>
                <p className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {Number(viewingPurchase.paidAmount).toLocaleString()} {currency}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <span className="text-[10px] font-black uppercase text-slate-400">{tr('التاريخ', 'Date', 'Date')}</span>
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200 mt-1">
                  {new Date(viewingPurchase.createdAt).toLocaleString(locale)}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[10px] uppercase text-slate-500 font-black border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="p-3 text-start">{tr('المنتج', 'Article', 'Product')}</th>
                    <th className="p-3 text-center">{tr('الكمية', 'Qté', 'Qty')}</th>
                    <th className="p-3 text-end">{tr('س. السابق', 'Ancien Coût', 'Old Cost')}</th>
                    <th className="p-3 text-end">{tr('س. الفاتورة', 'Coût Facture', 'Facture Cost')}</th>
                    <th className="p-3 text-center">{tr('الفارق', 'Écart', 'Variance')}</th>
                    <th className="p-3 text-end">{tr('س. البيع', 'P. Vente', 'Sell Price')}</th>
                    <th className="p-3 text-end">{tr('المجموع', 'Total', 'Line Total')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/70">
                  {(viewingPurchase.items || []).map((item) => (
                    <tr key={item.id}>
                      <td className="p-3">
                        <p className="font-bold text-slate-800 dark:text-white">{item.productName}</p>
                        <p className="text-[10px] font-mono text-slate-400">
                          {item.barcode || '---'}
                          {item.stockAction === 'FIFO_BATCH' && (
                            <span className="ms-2 px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 font-sans font-bold">
                              🕒 {tr(`دفعة FIFO (+${item.totalUnits})`, `Lot FIFO (+${item.totalUnits})`, `FIFO Batch (+${item.totalUnits})`)}
                            </span>
                          )}
                          {(item.stockAction === 'DIRECT_ADD' || item.stockAction === 'DIRECT_RESTOCK' || item.stockAction === 'IMMEDIATE_REPRICE') && (
                            <span className="ms-2 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-sans font-bold">
                              ✓ +{item.stockAdded || item.totalUnits} {tr('مخزون', 'Stock', 'Stock')}
                            </span>
                          )}
                          {item.stockAction === 'PRICE_ONLY' && item.pricesApplied && (
                            <span className="ms-2 px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-600 dark:text-brand-400 font-sans font-bold">
                              ✓ {tr('سعر فقط', 'Prix MAJ', 'Price Only')}
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="p-3 text-center font-mono font-bold">
                        {item.totalUnits || item.quantity} u
                      </td>
                      <td className="p-3 text-end font-mono text-slate-500">
                        {item.previousCostPrice} {currency}
                      </td>
                      <td className="p-3 text-end font-mono font-bold text-slate-800 dark:text-white">
                        {item.invoiceUnitCost} {currency}/u
                      </td>
                      <td className="p-3 text-center font-mono font-black">
                        {Math.abs(item.priceVariance) <= 0.01 ? (
                          <span className="text-emerald-500">✓ 0</span>
                        ) : (
                          <span className={item.priceVariance > 0 ? 'text-red-500' : 'text-blue-500'}>
                            {item.priceVariance > 0 ? '+' : ''}
                            {Number(item.priceVariance).toLocaleString()} {currency}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-end font-mono text-brand-600 dark:text-brand-400 font-bold">
                        {item.newSellingPrice !== null ? `${item.newSellingPrice} ${currency}` : '---'}
                      </td>
                      <td className="p-3 text-end font-mono font-black">
                        {Number(item.lineTotal).toLocaleString()} {currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Versement Modal */}
      <Modal
        isOpen={showVersementModal}
        onClose={() => setShowVersementModal(false)}
        title={t('payment_to_supplier')}
        size="sm"
        footer={
          <button
            type="button"
            onClick={handleSubmitVersement}
            className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-4 rounded-xl shadow-lg transition-all active:scale-95 flex justify-center items-center gap-2"
          >
            <HandCoins className="w-5 h-5" />
            {t('confirm')}
          </button>
        }
      >
        <div className="space-y-4">
          <div className="text-center p-3 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl mb-2">
            <p className="text-xs font-bold text-slate-400 tracking-widest uppercase mb-1">
              {tr('المورد المختار', 'Fournisseur sélectionné', 'Current Supplier')}
            </p>
            <h4 className="font-bold text-slate-800 dark:text-white text-lg">{selectedSupplier?.name}</h4>
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                {tr('المبلغ المدفوع', 'Montant versé', 'Amount Paid')} ({currency})
              </label>
              {selectedSupplier?.totalUnpaid > 0 && (
                <button
                  type="button"
                  onClick={() => setVersementAmount(String(selectedSupplier.totalUnpaid))}
                  className="px-2.5 py-1 rounded-lg bg-green-50 dark:bg-green-500/15 hover:bg-green-500 hover:text-white text-green-700 dark:text-green-300 text-[11px] font-black transition-colors"
                >
                  {tr(`تسديد الكل (${selectedSupplier.totalUnpaid.toLocaleString()})`, `Tout solder (${selectedSupplier.totalUnpaid.toLocaleString()})`, `Pay Full (${selectedSupplier.totalUnpaid.toLocaleString()})`)}
                </button>
              )}
            </div>
            <input
              autoFocus
              type="number"
              className="w-full text-center text-3xl font-bold bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-green-500 text-green-500"
              value={versementAmount}
              onChange={(e) => setVersementAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSubmitVersement();
              }}
              placeholder="0"
            />
          </div>
        </div>
      </Modal>

      {/* Add / Edit Supplier Modal */}
      <Modal
        isOpen={showAddSupplier}
        onClose={() => {
          setShowAddSupplier(false);
          setEditingSupplier(null);
        }}
        title={editingSupplier ? tr('تعديل المورد', 'Modifier le fournisseur', 'Edit Supplier') : t('new_supplier')}
        size="sm"
      >
        <form onSubmit={handleAddSupplier} className="space-y-4">
          <input
            required
            autoFocus
            type="text"
            placeholder={tr('اسم المورد / الموزع', 'Nom du fournisseur / grossiste', 'Supplier Name')}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500 font-bold"
            value={newSupplier.name}
            onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
          />
          <input
            type="text"
            placeholder={tr('رقم الهاتف (اختياري)', 'Téléphone (optionnel)', 'Phone (optional)')}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500"
            value={newSupplier.phone}
            onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })}
          />
          <button
            type="submit"
            className="w-full bg-brand-500 hover:bg-brand-600 text-white font-black py-4 rounded-2xl shadow-lg active:scale-95 transition-all"
          >
            {t('save')}
          </button>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={dialogConfig.isOpen}
        onClose={() => setDialogConfig({ ...dialogConfig, isOpen: false })}
        onConfirm={dialogConfig.onConfirm}
        title={dialogConfig.title}
        message={dialogConfig.message}
        type={dialogConfig.type}
        showCheckbox={dialogConfig.showCheckbox}
        checkboxLabel={dialogConfig.checkboxLabel}
      />
    </div>
  );
}
