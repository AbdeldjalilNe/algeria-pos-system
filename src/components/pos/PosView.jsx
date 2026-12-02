import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Search,
  Barcode,
  Trash2,
  Printer,
  UserCircle,
  UserPlus,
  ChevronDown,
  CreditCard,
  CheckCircle,
  TrendingUp,
  Banknote,
  Tag,
  ImagePlus,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ConfirmDialog from '../ui/ConfirmDialog';
import ProductThumb from '../ui/ProductThumb';
import { normalizeScannedBarcode } from '../../utils/barcode';

const ARABIC_INDIC_DIGIT_RE = /[\u0660-\u0669\u06F0-\u06F9]/;
const STRICT_ASCII_DIGITS_RE = /^[0-9]*$/;
const SINGLE_ASCII_DIGIT_RE = /^[0-9]$/;
const MAX_CART_QTY = 99999;

function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export default function PosView() {
  const { t, tr, currency, storeSettings, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const submittingSaleRef = useRef(false);

  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem('pos_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => localStorage.getItem('pos_customer') || '');
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [topProducts, setTopProducts] = useState([]);

  // Calculator / Change helper
  const [receivedCash, setReceivedCash] = useState('');

  // Quick-Price modal for newly scanned 0-price catalog articles
  const [pricePromptProduct, setPricePromptProduct] = useState(null);
  const [quickPriceInput, setQuickPriceInput] = useState('');
  const [quickNameInput, setQuickNameInput] = useState('');
  const [quickImagePath, setQuickImagePath] = useState('');
  const [quickTempImage, setQuickTempImage] = useState(null);

  // UI States
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState(false);
  const [showCreditModal, setShowCreditModal] = useState(false);
  const [creditModalTab, setCreditModalTab] = useState('existing'); // 'existing' | 'new'
  const [creditModalSearch, setCreditModalSearch] = useState('');
  const [creditModalSelectedId, setCreditModalSelectedId] = useState('');
  const [creditModalError, setCreditModalError] = useState('');
  const [printReceipt, setPrintReceipt] = useState(true);
  const [scanToast, setScanToast] = useState('');
  const [qtyDrafts, setQtyDrafts] = useState({});
  const [lastScannedProductId, setLastScannedProductId] = useState(null);

  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerNumber, setNewCustomerNumber] = useState('');
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false });

  const searchInputRef = useRef(null);
  const quickPriceInputRef = useRef(null);
  const customerDropdownRef = useRef(null);
  const qtyInputRefs = useRef({});
  const creditSearchInputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem('pos_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    localStorage.setItem('pos_customer', selectedCustomerId);
  }, [selectedCustomerId]);

  const showToast = useCallback((msg) => {
    setScanToast(msg);
    setTimeout(() => setScanToast(''), 2500);
  }, []);

  // Load customers, top sellers, and total catalog size (lightweight — never pulls 42k rows)
  const loadSideData = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      const [c, used, reports, meta] = await Promise.all([
        window.electronAPI.getCustomers(),
        window.electronAPI.getUsedCustomerNumbers(),
        window.electronAPI.getExtendedReports(),
        window.electronAPI.getProductsPaginated({ page: 1, pageSize: 10 }),
      ]);
      setCustomers(c || []);
      setTopProducts(reports?.topProducts || []);
      setCatalogTotal(meta?.totalCatalog || 0);

      setNewCustomerNumber((prev) => {
        if (prev) return prev;
        let next = 1;
        while ((used || []).includes(next)) next++;
        return next.toString();
      });
    } catch (err) {
      console.error('POS loadSideData error:', err);
    }
  }, []);

  useEffect(() => {
    loadSideData();
    if (searchInputRef.current && !document.activeElement?.closest('input')) {
      searchInputRef.current.focus();
    }
  }, [loadSideData]);

  // Debounced SQLite search for searchTerm (top 40 matches in ~3ms; AZERTY & Arabic-digit safe)
  useEffect(() => {
    const q = normalizeScannedBarcode(searchTerm, { minLengthForSearch: 4 });
    if (!q) {
      setSearchResults([]);
      setSearchTotal(0);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      if (!window.electronAPI?.getProductsPaginated) return;
      try {
        const res = await window.electronAPI.getProductsPaginated({
          search: q,
          page: 1,
          pageSize: 40,
        });
        if (!cancelled) {
          setSearchResults(res.items || []);
          setSearchTotal(res.total || 0);
        }
      } catch (err) {
        console.error('Search error:', err);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchTerm]);

  const filteredCustomers = useMemo(() => {
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(customerSearchTerm.toLowerCase()) ||
          (c.phone && c.phone.includes(customerSearchTerm)) ||
          (c.customerNumber && c.customerNumber.toString() === customerSearchTerm)
      )
      .sort((a, b) => {
        if (a.customerNumber?.toString() === customerSearchTerm) return -1;
        if (b.customerNumber?.toString() === customerSearchTerm) return 1;
        return b.totalDebt - a.totalDebt;
      });
  }, [customers, customerSearchTerm]);

  const filteredCreditModalCustomers = useMemo(() => {
    const q = creditModalSearch.trim().toLowerCase();
    return customers
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          (c.phone && c.phone.includes(q)) ||
          (c.customerNumber && c.customerNumber.toString() === q)
      )
      .sort((a, b) => {
        if (a.customerNumber?.toString() === q) return -1;
        if (b.customerNumber?.toString() === q) return 1;
        return b.totalDebt - a.totalDebt;
      });
  }, [customers, creditModalSearch]);

  const selectedCustomer = customers.find((c) => c.id === parseInt(selectedCustomerId, 10));

  const handleQuickAddCustomer = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI && newCustomerName) {
      if (newCustomerPhone && !validateAlgerianPhone(newCustomerPhone)) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: t('invalid_phone'),
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false }),
        });
        return;
      }

      try {
        const created = await window.electronAPI.createCustomer({
          name: newCustomerName,
          phone: newCustomerPhone || null,
          customerNumber: parseInt(newCustomerNumber, 10),
        });
        await loadSideData();
        setSelectedCustomerId(created.id.toString());
        setCustomerSearchTerm(created.name);
        setShowQuickAddCustomer(false);
        setNewCustomerName('');
        setNewCustomerPhone('');
        setNewCustomerNumber('');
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

  const pushProductToCart = useCallback((product) => {
    setLastScannedProductId(product.id);
    setQtyDrafts((prev) => {
      if (!(product.id in prev)) return prev;
      const next = { ...prev };
      delete next[product.id];
      return next;
    });
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, product, qty: Math.min(MAX_CART_QTY, item.qty + 1) }
            : item
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  }, []);

  const setCartItemQty = useCallback((productId, nextQty) => {
    const clamped = Math.max(1, Math.min(MAX_CART_QTY, Math.floor(nextQty)));
    setCart((prev) =>
      prev.map((item) => (item.product.id === productId ? { ...item, qty: clamped } : item))
    );
  }, []);

  const warnAsciiDigitsOnly = useCallback(() => {
    showToast(
      tr(
        'الكمية تقبل الأرقام الغربية فقط (0-9) — الأرقام العربية غير مسموحة',
        'Utilisez uniquement les chiffres occidentaux (0-9) pour la quantité',
        'Quantity accepts Western ASCII digits (0-9) only'
      )
    );
  }, [showToast, tr]);

  const commitQtyDraft = useCallback(
    (productId, fallbackQty) => {
      const draft = qtyDrafts[productId];
      if (draft !== undefined) {
        if (STRICT_ASCII_DIGITS_RE.test(draft) && draft.length > 0) {
          const parsed = parseInt(draft, 10);
          if (Number.isInteger(parsed) && parsed >= 1) {
            setCartItemQty(productId, parsed);
          } else {
            setCartItemQty(productId, fallbackQty);
          }
        }
        setQtyDrafts((prev) => {
          const next = { ...prev };
          delete next[productId];
          return next;
        });
      }
    },
    [qtyDrafts, setCartItemQty]
  );

  const addToCart = useCallback(
    (product) => {
      if (!product) return;
      // If product from 42k catalog has no selling price yet, ask once & save permanently
      if (!product.sellingPrice || product.sellingPrice <= 0) {
        setPricePromptProduct(product);
        setQuickPriceInput('');
        setQuickNameInput(product.name || '');
        setQuickImagePath(product.imagePath || '');
        setQuickTempImage(null);
        setTimeout(() => quickPriceInputRef.current?.focus(), 60);
        return;
      }
      pushProductToCart(product);
    },
    [pushProductToCart]
  );

  const handleCloseQuickPrice = async () => {
    if (quickTempImage && window.electronAPI?.deleteProductImage) {
      await window.electronAPI.deleteProductImage(quickTempImage).catch(() => {});
    }
    setQuickTempImage(null);
    setPricePromptProduct(null);
  };

  const handleQuickPickImage = async () => {
    if (!window.electronAPI?.selectProductImage) return;
    try {
      const res = await window.electronAPI.selectProductImage();
      if (res?.filename) {
        if (quickTempImage && quickTempImage !== res.filename && window.electronAPI?.deleteProductImage) {
          await window.electronAPI.deleteProductImage(quickTempImage).catch(() => {});
        }
        setQuickTempImage(res.filename);
        setQuickImagePath(res.filename);
      }
    } catch (err) {
      console.error('Quick image pick error:', err);
    }
  };

  const handleConfirmQuickPrice = async (e) => {
    if (e) e.preventDefault();
    if (!pricePromptProduct) return;
    const price = parseFloat(quickPriceInput);
    if (!Number.isFinite(price) || price <= 0) return;

    const cleanName = quickNameInput.trim() || pricePromptProduct.name;
    try {
      let updated = {
        ...pricePromptProduct,
        name: cleanName,
        sellingPrice: price,
        imagePath: quickImagePath || null,
      };
      if (window.electronAPI?.updateProduct) {
        updated = await window.electronAPI.updateProduct({
          id: pricePromptProduct.id,
          name: cleanName,
          sellingPrice: price,
          imagePath: quickImagePath || null,
        });
      }
      pushProductToCart(updated);
      setSearchResults((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setQuickTempImage(null);
      setPricePromptProduct(null);
      setQuickPriceInput('');
      setTimeout(() => searchInputRef.current?.focus(), 80);
    } catch (err) {
      console.error('Quick price save error:', err);
    }
  };

  const removeFromCart = (productId) => {
    setQtyDrafts((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const calculateTotal = useCallback(() => {
    const subtotal = roundMoney(
      cart.reduce((acc, item) => acc + roundMoney(Number(item.product.sellingPrice || 0) * Number(item.qty || 0)), 0)
    );
    const tax = storeSettings.enableTva && Number(storeSettings.tva) > 0
      ? roundMoney((subtotal * Number(storeSettings.tva)) / 100)
      : 0;
    const total = roundMoney(subtotal + tax);
    return { subtotal, tax, total };
  }, [cart, storeSettings]);

  const { total } = calculateTotal();
  const parsedReceived = parseFloat(receivedCash);
  const changeDue =
    Number.isFinite(parsedReceived) && parsedReceived >= total ? roundMoney(parsedReceived - total) : null;

  const openCreditCheckoutModal = useCallback(() => {
    setCreditModalError('');
    setCreditModalSearch(customerSearchTerm.trim());
    setCreditModalSelectedId(selectedCustomerId || '');
    setCreditModalTab('existing');
    setShowCreditModal(true);
    setTimeout(() => creditSearchInputRef.current?.focus(), 60);
  }, [customerSearchTerm, selectedCustomerId]);

  const handleCreateSale = useCallback(
    async (paymentType = 'CASH', overrideCustomerId = null) => {
      if (cart.length === 0 || submittingSaleRef.current) return;

      const resolvedCustomerId = overrideCustomerId || selectedCustomerId;

      if (paymentType === 'CREDIT' && !resolvedCustomerId) {
        openCreditCheckoutModal();
        return;
      }

      if (window.electronAPI) {
        submittingSaleRef.current = true;
        setIsSubmittingSale(true);
        try {
          const saleData = {
            totalAmount: total,
            paidAmount: paymentType === 'CASH' ? total : 0,
            paymentType,
            customerId: resolvedCustomerId ? parseInt(resolvedCustomerId, 10) : null,
            userId: user?.id || null,
            force: true,
            items: cart.map((item) => ({
              product: item.product,
              qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
            })),
          };

          const result = await window.electronAPI.createSale(saleData);

          if (printReceipt && result) {
            window.dispatchEvent(
              new CustomEvent('trigger-print', {
                detail: {
                  data: {
                    ...result,
                    receivedAmount:
                      paymentType === 'CASH' && Number.isFinite(parsedReceived) && parsedReceived > 0
                        ? parsedReceived
                        : null,
                    changeAmount: changeDue,
                  },
                },
              })
            );
          }

          setCart([]);
          setQtyDrafts({});
          setLastScannedProductId(null);
          setSearchTerm('');
          setReceivedCash('');
          setSelectedCustomerId('');
          setCustomerSearchTerm('');
          setShowCreditModal(false);
          localStorage.removeItem('pos_cart');
          localStorage.removeItem('pos_customer');
          loadSideData();
          window.dispatchEvent(new CustomEvent('sales-updated'));
          setTimeout(() => searchInputRef.current?.focus(), 100);
        } catch (err) {
          setDialogConfig({
            isOpen: true,
            title: t('error'),
            message: err.message,
            type: 'DANGER',
            onConfirm: () => setDialogConfig({ isOpen: false }),
          });
        } finally {
          submittingSaleRef.current = false;
          setIsSubmittingSale(false);
        }
      }
    },
    [
      cart,
      selectedCustomerId,
      openCreditCheckoutModal,
      user,
      total,
      printReceipt,
      parsedReceived,
      changeDue,
      loadSideData,
      t,
    ]
  );

  const handleConfirmCreditModal = async (e) => {
    if (e) e.preventDefault();
    setCreditModalError('');

    if (creditModalTab === 'new') {
      const cleanName = newCustomerName.trim();
      if (!cleanName) {
        setCreditModalError(tr('يرجى إدخال اسم الزبون', 'Veuillez saisir le nom du client', 'Please enter customer name'));
        return;
      }
      if (newCustomerPhone && !validateAlgerianPhone(newCustomerPhone)) {
        setCreditModalError(t('invalid_phone'));
        return;
      }
      if (!window.electronAPI) return;
      try {
        const created = await window.electronAPI.createCustomer({
          name: cleanName,
          phone: newCustomerPhone.trim() || null,
          customerNumber: parseInt(newCustomerNumber, 10) || undefined,
        });
        setNewCustomerName('');
        setNewCustomerPhone('');
        setNewCustomerNumber('');
        setSelectedCustomerId(created.id.toString());
        setCustomerSearchTerm(created.name);
        await handleCreateSale('CREDIT', created.id.toString());
      } catch (err) {
        setCreditModalError(err.message);
      }
      return;
    }

    if (!creditModalSelectedId) {
      setCreditModalError(
        tr('يرجى اختيار زبون أو إنشاء زبون جديد', 'Sélectionnez un client ou créez-en un nouveau', 'Select a customer or create a new one')
      );
      return;
    }

    const picked = customers.find((c) => c.id.toString() === creditModalSelectedId);
    setSelectedCustomerId(creditModalSelectedId);
    if (picked) setCustomerSearchTerm(picked.name);
    await handleCreateSale('CREDIT', creditModalSelectedId);
  };

  // Keyboard shortcuts + Global USB HID barcode wedge listener (works even if cashier clicked cart/buttons!)
  const globalScanBufRef = useRef('');
  const globalScanTsRef = useRef(0);

  useEffect(() => {
    const handleKeyDown = async (e) => {
      if (pricePromptProduct || showQuickAddCustomer || showCreditModal) return;
      if (e.key === 'F1') {
        e.preventDefault();
        if (cart.length > 0) handleCreateSale('CASH');
        return;
      }
      if (e.key === 'F2') {
        if (cart.length > 0) {
          e.preventDefault();
          const targetId =
            cart.some((i) => i.product.id === lastScannedProductId)
              ? lastScannedProductId
              : cart[cart.length - 1].product.id;
          const inputEl = qtyInputRefs.current[targetId];
          if (inputEl) {
            inputEl.focus();
            inputEl.select();
          }
        }
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (cart.length > 0) handleCreateSale('CREDIT');
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        setSearchTerm('');
        searchInputRef.current?.focus();
        return;
      }

      // If focus is inside ANY input/textarea/select (including cart quantity inputs),
      // NEVER let the global HID barcode wedge listener intercept or swallow keystrokes!
      const tag = document.activeElement?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        e.target?.closest?.('input, textarea, select')
      ) {
        globalScanBufRef.current = '';
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const now = Date.now();
      if (now - globalScanTsRef.current > 250) {
        globalScanBufRef.current = '';
      }
      globalScanTsRef.current = now;

      if (e.key === 'Enter') {
        const code = normalizeScannedBarcode(globalScanBufRef.current);
        globalScanBufRef.current = '';
        if (code.length >= 4 && window.electronAPI?.getProductByBarcode) {
          e.preventDefault();
          const exactMatch = await window.electronAPI.getProductByBarcode(code);
          if (exactMatch) {
            addToCart(exactMatch);
          } else {
            showToast(
              tr(
                `الباركود "${code}" غير موجود`,
                `Code-barres "${code}" introuvable`,
                `Barcode "${code}" not found`
              )
            );
          }
        }
        return;
      }

      // Extract physical Digit0-9 / Numpad0-9 directly (works even on AZERTY/Arabic Windows layouts)
      const digitMatch = !e.shiftKey && e.code ? /^(?:Digit|Numpad)([0-9])$/.exec(e.code) : null;
      if (digitMatch) {
        globalScanBufRef.current += digitMatch[1];
      } else if (e.key.length === 1) {
        globalScanBufRef.current += e.key;
      }
    };

    const handleClickOutside = (event) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target)) {
        setShowCustomerDropdown(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [
    cart,
    lastScannedProductId,
    handleCreateSale,
    pricePromptProduct,
    showQuickAddCustomer,
    showCreditModal,
    addToCart,
    showToast,
    tr,
  ]);

  // Ultra-fast O(log N) barcode scan handler (<2ms on 42k products; AZERTY & Arabic-digit safe)
  const handleSearchKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    const code = normalizeScannedBarcode(searchTerm);
    if (!code) return;
    e.preventDefault();

    if (window.electronAPI?.getProductByBarcode) {
      const exactMatch = await window.electronAPI.getProductByBarcode(code);
      if (exactMatch) {
        addToCart(exactMatch);
        setSearchTerm('');
        return;
      }
    }

    if (searchResults.length === 1) {
      addToCart(searchResults[0]);
      setSearchTerm('');
      return;
    }

    showToast(
      tr(
        `الباركود "${code}" غير موجود`,
        `Code-barres "${code}" introuvable`,
        `Barcode "${code}" not found`
      )
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 h-full bg-slate-50 dark:bg-slate-900 gap-3 p-3 overflow-hidden">
      {/* Left/Middle Panel - Scanner & Product Lookup */}
      <div className="lg:col-span-6 flex flex-col min-h-0 bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-700 flex gap-3 items-center">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl ps-10 p-2 outline-none focus:border-brand-500 transition-colors text-sm"
              placeholder={t('search_product_barcode')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
          </div>
          <div className="bg-brand-50 dark:bg-brand-500/10 px-3 py-2 rounded-xl border border-brand-100 dark:border-brand-500/20 flex items-center gap-2 shrink-0">
            <Barcode className="w-5 h-5 text-brand-500" />
            {catalogTotal > 0 && (
              <span className="text-[11px] font-black text-brand-600 dark:text-brand-400">
                {catalogTotal.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {scanToast && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold">
            {scanToast}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {searchTerm.trim() ? (
            <>
              <div className="mb-3 flex items-center justify-between text-xs text-slate-400 font-bold">
                <span>
                  {searching
                    ? t('loading')
                    : tr(
                        `النتائج: ${searchTotal.toLocaleString()} (عرض أول ${searchResults.length})`,
                        `Résultats : ${searchTotal.toLocaleString()} (top ${searchResults.length})`,
                        `Results: ${searchTotal.toLocaleString()} (showing top ${searchResults.length})`
                      )}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {searchResults.map((product) => (
                  <button
                    key={product.id}
                    onClick={() => addToCart(product)}
                    className="p-3 bg-white dark:bg-slate-700 border border-slate-100 dark:border-slate-600 rounded-2xl text-start hover:border-brand-500 hover:shadow-md transition-all active:scale-95 group flex items-center gap-3"
                  >
                    <ProductThumb imagePath={product.imagePath} name={product.name} size="md" />
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-slate-800 dark:text-white group-hover:text-brand-500 transition-colors line-clamp-1 text-sm">
                        {product.name}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-mono mb-1">{product.barcode || '---'}</p>
                      <div className="flex justify-between items-end">
                        {product.sellingPrice > 0 ? (
                          <span className="text-brand-600 dark:text-brand-400 font-bold">
                            {product.sellingPrice} {currency}
                          </span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400 text-xs font-bold flex items-center gap-1">
                            <Tag className="w-3 h-3" />
                            {tr('تحديد السعر', 'Définir prix', 'Set price')}
                          </span>
                        )}
                        {product.stock > 0 && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-600 text-slate-500 dark:text-slate-300">
                            {t('stock')}: {product.stock}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
                {!searching && searchResults.length === 0 && (
                  <p className="col-span-full py-12 text-center text-slate-400">
                    {tr('لا توجد منتجات تطابق البحث', 'Aucun article correspondant', 'No matches found')}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col">
              {topProducts.length > 0 && (
                <div className="mb-4">
                  <h3 className="text-slate-500 dark:text-slate-400 text-xs font-bold flex items-center gap-2 mb-3 tracking-wider uppercase">
                    <TrendingUp className="w-3.5 h-3.5 text-brand-500" />
                    {t('top_selling')}
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {topProducts.map((item, idx) => {
                      const p = item.product;
                      if (!p) return null;
                      return (
                        <button
                          key={p.id}
                          onClick={() => addToCart(p)}
                          className="flex items-center gap-2.5 p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl hover:border-brand-500 hover:shadow-sm transition-all text-start"
                        >
                          {p.imagePath ? (
                            <ProductThumb imagePath={p.imagePath} name={p.name} size="sm" />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-brand-500/10 flex items-center justify-center font-bold text-brand-600 text-xs shrink-0">
                              {idx + 1}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-700 dark:text-slate-200 truncate">{p.name}</p>
                            <p className="text-xs text-brand-500 font-bold">
                              {p.sellingPrice} {currency}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex-1 flex flex-col items-center justify-center text-slate-400 opacity-50 text-center px-4">
                <Barcode className="w-16 h-16 mb-2" />
                <p className="text-base font-bold">
                  {tr('جاهز لمسح الباركود...', 'Prêt à scanner...', 'Ready to scan...')}
                </p>
                <p className="text-xs mt-1">
                  {tr(
                    `قاعدة بيانات جاهزة بـ ${catalogTotal.toLocaleString()} منتج جزائري — امسح الباركود أو ابحث بالاسم`,
                    `${catalogTotal.toLocaleString()} articles algériens prêts — scannez un code-barres ou tapez un nom`,
                    `${catalogTotal.toLocaleString()} Algerian products ready — scan a barcode or type a name`
                  )}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Checkout and Cart */}
      <div className="w-full lg:col-span-6 flex flex-col min-h-0 gap-3">
        {/* Customer + Credit Button */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex flex-col md:flex-row gap-4 items-start md:items-center">
            <div className="flex-1 w-full" ref={customerDropdownRef}>
              <div className="flex items-center gap-2 mb-2">
                <UserCircle className="w-5 h-5 text-slate-400" />
                <h3 className="font-bold text-slate-700 dark:text-white text-sm">{t('customer')}</h3>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl ps-3 pe-8 py-2 text-sm outline-none focus:border-brand-500"
                    placeholder={t('search_customer')}
                    value={customerSearchTerm}
                    onChange={(e) => {
                      setCustomerSearchTerm(e.target.value);
                      setShowCustomerDropdown(true);
                    }}
                    onFocus={() => setShowCustomerDropdown(true)}
                  />
                  <ChevronDown
                    className={`w-4 h-4 absolute end-3 top-2.5 text-slate-400 transition-transform ${
                      showCustomerDropdown ? 'rotate-180' : ''
                    }`}
                  />

                  {showCustomerDropdown && (
                    <div className="absolute top-full start-0 end-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                      {filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            setSelectedCustomerId(c.id.toString());
                            setCustomerSearchTerm(c.name);
                            setShowCustomerDropdown(false);
                          }}
                          className={`w-full p-2.5 text-start hover:bg-slate-50 dark:hover:bg-slate-700 flex justify-between items-center border-b border-slate-50 dark:border-slate-700 last:border-0 ${
                            selectedCustomerId === c.id.toString() ? 'bg-brand-50 dark:bg-brand-500/10' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800 dark:text-white text-xs truncate">{c.name}</p>
                            <p className="text-[10px] text-slate-400">{c.phone || '---'}</p>
                          </div>
                          <div className="text-end shrink-0">
                            <p className={`text-[10px] font-bold ${c.totalDebt > 0 ? 'text-red-500' : 'text-green-500'}`}>
                              {c.totalDebt} {currency}
                            </p>
                          </div>
                        </button>
                      ))}
                      <div className="p-2 border-t border-slate-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (customerSearchTerm.trim()) setNewCustomerName(customerSearchTerm.trim());
                            setShowQuickAddCustomer(true);
                            setShowCustomerDropdown(false);
                          }}
                          className="w-full py-1.5 text-xs text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-500/10 rounded-lg font-bold transition-colors"
                        >
                          + {t('new_customer')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <button
                  onClick={() => setShowQuickAddCustomer(true)}
                  className="p-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 rounded-xl text-slate-500"
                >
                  <UserPlus className="w-5 h-5" />
                </button>
              </div>
              {selectedCustomer && (
                <div className="mt-2 flex items-center justify-between px-3 py-1.5 bg-brand-50 dark:bg-brand-500/5 rounded-xl border border-brand-100 dark:border-brand-500/10">
                  <span className="text-xs font-bold text-brand-700 dark:text-brand-400 truncate max-w-[150px]">
                    {selectedCustomer.name}
                  </span>
                  <button
                    onClick={() => {
                      setSelectedCustomerId('');
                      setCustomerSearchTerm('');
                    }}
                    className="text-[10px] text-red-500 font-bold uppercase"
                  >
                    {t('cancel')}
                  </button>
                </div>
              )}
            </div>

            <div className="w-full md:w-48 self-end">
              <button
                disabled={cart.length === 0 || isSubmittingSale}
                onClick={() => handleCreateSale('CREDIT')}
                className={`w-full py-4 px-2 rounded-2xl font-black flex items-center justify-center gap-2 transition-all active:scale-95 border-2 shadow-sm ${
                  cart.length === 0
                    ? 'bg-slate-50 text-slate-300 border-slate-100 dark:bg-slate-900 dark:border-slate-700'
                    : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/20'
                }`}
              >
                <CreditCard className="w-5 h-5" />
                <span className="text-xs font-bold">{t('credit_pay')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Cart Panel */}
        <div className="flex-1 min-h-0 bg-white dark:bg-slate-800 rounded-3xl flex flex-col shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/50 flex justify-between items-center border-b border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-3">
              <h3 className="font-black text-slate-700 dark:text-white uppercase tracking-wider">{t('cart')}</h3>
              <span className="bg-brand-500 text-white text-xs font-bold px-2.5 py-0.5 rounded-full shadow-sm">
                {cart.reduce((acc, i) => acc + i.qty, 0)}
              </span>
            </div>
            {cart.length > 0 && (
              <button
                onClick={() => {
                  setCart([]);
                  setQtyDrafts({});
                  setLastScannedProductId(null);
                  setReceivedCash('');
                }}
                className="text-xs text-red-500 hover:text-red-700 font-bold flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {tr('إفراغ السلة', 'Vider le panier', 'Empty Cart')}
              </button>
            )}
          </div>

          <div className="flex-1 h-0 overflow-y-auto p-4 space-y-2.5">
            {cart.map((item) => (
              <div
                key={item.product.id}
                className="p-3.5 bg-slate-50 dark:bg-slate-900/40 rounded-2xl flex items-center gap-3 group border border-transparent hover:border-brand-500/10 hover:bg-white dark:hover:bg-slate-700 shadow-sm transition-all"
              >
                <ProductThumb imagePath={item.product.imagePath} name={item.product.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <h5 className="text-sm font-bold text-slate-800 dark:text-gray-100 leading-snug line-clamp-2 mb-2">
                    {item.product.name}
                  </h5>
                  <div className="flex items-center gap-3">
                    <div className="flex border border-slate-200 dark:border-slate-600 rounded-xl overflow-hidden bg-white dark:bg-slate-800 shadow-sm focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 transition-all">
                      <button
                        type="button"
                        onClick={() => {
                          setQtyDrafts((prev) => {
                            if (!(item.product.id in prev)) return prev;
                            const next = { ...prev };
                            delete next[item.product.id];
                            return next;
                          });
                          if (item.qty > 1) {
                            setCartItemQty(item.product.id, item.qty - 1);
                          } else {
                            removeFromCart(item.product.id);
                          }
                        }}
                        className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 transition-colors font-bold"
                      >
                        -
                      </button>
                      <input
                        ref={(el) => {
                          if (el) qtyInputRefs.current[item.product.id] = el;
                          else delete qtyInputRefs.current[item.product.id];
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        aria-label={`${t('stock_qty')} — ${item.product.name}`}
                        title={tr(
                          'اكتب الكمية بالأرقام الغربية (0-9) واضغط Enter (اختصار F2)',
                          'Saisissez la quantité (chiffres 0-9 uniquement) puis Entrée (F2)',
                          'Type quantity (ASCII 0-9 only) and press Enter (F2)'
                        )}
                        value={qtyDrafts[item.product.id] !== undefined ? qtyDrafts[item.product.id] : String(item.qty)}
                        onFocus={(e) => {
                          globalScanBufRef.current = '';
                          setLastScannedProductId(item.product.id);
                          setQtyDrafts((prev) => ({ ...prev, [item.product.id]: String(item.qty) }));
                          e.target.select();
                        }}
                        onBeforeInput={(e) => {
                          const incoming = e.data;
                          if (incoming && !STRICT_ASCII_DIGITS_RE.test(incoming)) {
                            e.preventDefault();
                            if (ARABIC_INDIC_DIGIT_RE.test(incoming)) {
                              warnAsciiDigitsOnly();
                            }
                          }
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData?.getData('text') || '';
                          if (!pasted || !/^[0-9]+$/.test(pasted)) {
                            e.preventDefault();
                            if (ARABIC_INDIC_DIGIT_RE.test(pasted)) {
                              warnAsciiDigitsOnly();
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            commitQtyDraft(item.product.id, item.qty);
                            e.currentTarget.blur();
                            setTimeout(() => searchInputRef.current?.focus(), 40);
                            return;
                          }
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setQtyDrafts((prev) => {
                              const next = { ...prev };
                              delete next[item.product.id];
                              return next;
                            });
                            e.currentTarget.blur();
                            return;
                          }
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            const nextVal = Math.min(MAX_CART_QTY, item.qty + 1);
                            setCartItemQty(item.product.id, nextVal);
                            setQtyDrafts((prev) => ({ ...prev, [item.product.id]: String(nextVal) }));
                            return;
                          }
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            const nextVal = Math.max(1, item.qty - 1);
                            setCartItemQty(item.product.id, nextVal);
                            setQtyDrafts((prev) => ({ ...prev, [item.product.id]: String(nextVal) }));
                            return;
                          }
                          if (e.ctrlKey || e.metaKey || e.altKey) return;
                          if (e.key.length === 1 && !SINGLE_ASCII_DIGIT_RE.test(e.key)) {
                            e.preventDefault();
                            if (ARABIC_INDIC_DIGIT_RE.test(e.key)) {
                              warnAsciiDigitsOnly();
                            }
                          }
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (ARABIC_INDIC_DIGIT_RE.test(raw)) {
                            warnAsciiDigitsOnly();
                            return;
                          }
                          if (!STRICT_ASCII_DIGITS_RE.test(raw)) {
                            return;
                          }
                          const trimmed = raw.slice(0, 5);
                          setQtyDrafts((prev) => ({ ...prev, [item.product.id]: trimmed }));
                          if (trimmed.length > 0) {
                            const parsed = parseInt(trimmed, 10);
                            if (Number.isInteger(parsed) && parsed >= 1) {
                              setCartItemQty(item.product.id, parsed);
                            }
                          }
                        }}
                        onBlur={() => commitQtyDraft(item.product.id, item.qty)}
                        className="w-12 h-8 text-center text-sm font-black border-x border-slate-200 dark:border-slate-600 bg-transparent dark:text-white outline-none focus:bg-brand-50 dark:focus:bg-brand-500/15 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => pushProductToCart(item.product)}
                        className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 transition-colors font-bold"
                      >
                        +
                      </button>
                    </div>
                    <div className="text-xs font-bold text-brand-600 dark:text-brand-400">
                      {item.product.sellingPrice} × {item.qty} ={' '}
                      <span className="text-sm">{roundMoney(item.product.sellingPrice * item.qty).toLocaleString()}</span> {currency}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => removeFromCart(item.product.id)}
                  className="p-2 text-red-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-all"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
            {cart.length === 0 && (
              <div className="py-16 text-center flex flex-col items-center gap-4 opacity-20">
                <Barcode className="w-20 h-20" />
                <p className="font-black text-xl uppercase tracking-widest">{t('cart_empty')}</p>
              </div>
            )}
          </div>

          {/* Checkout Footer + Change Calculator */}
          <div className="p-5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex justify-between items-center bg-white dark:bg-slate-800 p-2 rounded-2xl border border-slate-100 dark:border-slate-700/50 shadow-sm">
              <div className="flex items-center gap-2 px-2">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                    printReceipt ? 'bg-brand-500/10 text-brand-500' : 'bg-slate-100 dark:bg-slate-700 text-slate-400'
                  }`}
                >
                  <Printer className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-black text-slate-600 dark:text-slate-300">
                  {t('receipt_printing')}
                </span>
              </div>
              <button
                onClick={() => setPrintReceipt(!printReceipt)}
                className={`w-11 h-6 rounded-full relative transition-all duration-300 ${
                  printReceipt ? 'bg-brand-500 shadow-md shadow-brand-500/20' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                <div
                  className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all duration-300 ${
                    printReceipt ? 'end-1' : 'start-1'
                  }`}
                />
              </button>
            </div>

            {/* Cash Received / Change Calculator */}
            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="bg-white dark:bg-slate-800 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                  {tr('المبلغ المستلم', 'Montant reçu', 'Cash Received')} ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={receivedCash}
                  onChange={(e) => setReceivedCash(e.target.value)}
                  className="w-full bg-transparent text-lg font-black text-slate-800 dark:text-white outline-none font-mono"
                />
              </div>
              <div className="bg-white dark:bg-slate-800 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700">
                <span className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                  {tr('الباقي للزبون', 'Monnaie à rendre', 'Change Due')}
                </span>
                <span
                  className={`text-lg font-black font-mono ${
                    changeDue !== null ? 'text-brand-600 dark:text-brand-400' : 'text-slate-300 dark:text-slate-600'
                  }`}
                >
                  {changeDue !== null ? `${changeDue.toLocaleString()} ${currency}` : '---'}
                </span>
              </div>
            </div>

            <div className="flex justify-between items-center px-1">
              <div className="flex flex-col">
                <span className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-widest">
                  {t('total')}
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-black text-slate-900 dark:text-white font-mono tracking-tighter leading-none">
                    {total.toLocaleString()}
                  </span>
                  <span className="text-xs font-bold text-slate-500 uppercase">{currency}</span>
                </div>
              </div>
              <div className="w-12 h-12 bg-brand-500/5 dark:bg-brand-500/10 rounded-2xl flex items-center justify-center">
                <Banknote className="w-6 h-6 text-brand-500 opacity-60" />
              </div>
            </div>

            <button
              disabled={cart.length === 0 || isSubmittingSale}
              onClick={() => handleCreateSale('CASH')}
              className="w-full bg-brand-500 hover:bg-brand-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 text-white font-black py-4 rounded-2xl shadow-xl shadow-brand-500/20 transition-all flex items-center justify-center gap-3 active:scale-[0.98]"
            >
              <CheckCircle className="w-6 h-6" />
              <span className="text-xl tracking-tight">{t('pay')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quick Price + Optional Rename / Photo Modal for 0-priced articles from the 42k catalog */}
      <Modal
        isOpen={!!pricePromptProduct}
        onClose={handleCloseQuickPrice}
        title={tr('تحديد سعر البيع', 'Définir le prix de vente', 'Set Selling Price')}
        size="sm"
      >
        {pricePromptProduct && (
          <form onSubmit={handleConfirmQuickPrice} className="space-y-4">
            <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl flex items-center gap-3">
              <ProductThumb imagePath={quickImagePath} name={quickNameInput} size="lg" />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] text-slate-400 font-mono">{pricePromptProduct.barcode}</p>
                <button
                  type="button"
                  onClick={handleQuickPickImage}
                  className="mt-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-brand-500 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-brand-500" />
                  {quickImagePath
                    ? tr('تغيير الصورة', 'Changer photo', 'Change photo')
                    : tr('إضافة صورة', 'Ajouter photo', 'Add photo')}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1 uppercase tracking-wider">
                {t('product_name')} ({tr('يمكن تعديله', 'modifiable', 'editable')})
              </label>
              <input
                type="text"
                value={quickNameInput}
                onChange={(e) => setQuickNameInput(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-bold outline-none focus:border-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wider">
                {t('selling_price')} ({currency}) *
              </label>
              <input
                ref={quickPriceInputRef}
                type="number"
                step="any"
                min="1"
                required
                autoFocus
                value={quickPriceInput}
                onChange={(e) => setQuickPriceInput(e.target.value)}
                placeholder="100"
                className="w-full text-center text-3xl font-black bg-slate-50 dark:bg-slate-900 border-2 border-brand-500 rounded-2xl p-3.5 outline-none text-brand-600 dark:text-brand-400"
              />
              <p className="text-[11px] text-slate-400 mt-1.5 text-center">
                {tr(
                  'اضغط Enter لحفظ السعر والصورة تلقائياً للمرات القادمة.',
                  'Appuyez sur Entrée pour enregistrer et ajouter au panier.',
                  'Press Enter to save automatically for future scans.'
                )}
              </p>
            </div>
            <button
              type="submit"
              className="w-full bg-brand-500 hover:bg-brand-600 text-white font-black py-3.5 rounded-2xl shadow-lg active:scale-95 transition-all"
            >
              {tr('حفظ وإضافة للسلة', 'Enregistrer & Ajouter au panier', 'Save & Add to Cart')}
            </button>
          </form>
        )}
      </Modal>

      {/* Inline Credit Checkout Customer Picker & Quick-Create Modal (never leaves or clears active cart) */}
      <Modal
        isOpen={showCreditModal}
        onClose={() => {
          setShowCreditModal(false);
          setCreditModalError('');
        }}
        title={tr('اختر أو أضف زبوناً للكريدي', 'Assigner le Crédit à un client', 'Assign Credit to Customer')}
        size="md"
      >
        <form onSubmit={handleConfirmCreditModal} className="space-y-4">
          <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-100 dark:border-red-500/20 flex items-center justify-between">
            <span className="text-xs font-bold text-red-700 dark:text-red-300">
              {tr('مبلغ السلة بالكريدي', 'Montant du panier en crédit', 'Cart Credit Amount')}
            </span>
            <span className="text-xl font-black text-red-600 dark:text-red-400 font-mono">
              {total.toLocaleString()} {currency}
            </span>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setCreditModalTab('existing');
                setCreditModalError('');
              }}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                creditModalTab === 'existing'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <UserCircle className="w-4 h-4" />
              {tr('زبون موجود', 'Client existant', 'Existing Customer')}
            </button>
            <button
              type="button"
              onClick={() => {
                setCreditModalTab('new');
                setCreditModalError('');
                if (!newCustomerName && creditModalSearch.trim()) {
                  setNewCustomerName(creditModalSearch.trim());
                }
              }}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                creditModalTab === 'new'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              {tr('+ زبون جديد', '+ Nouveau client', '+ New Customer')}
            </button>
          </div>

          {creditModalError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-bold">
              {creditModalError}
            </div>
          )}

          {creditModalTab === 'existing' ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute start-3 top-3 text-slate-400" />
                <input
                  ref={creditSearchInputRef}
                  type="text"
                  placeholder={t('search_customer')}
                  value={creditModalSearch}
                  onChange={(e) => setCreditModalSearch(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl ps-9 pe-3 py-2.5 text-sm outline-none focus:border-brand-500"
                />
              </div>

              <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700 custom-scrollbar">
                {filteredCreditModalCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCreditModalSelectedId(c.id.toString())}
                    className={`w-full p-3 text-start flex items-center justify-between transition-colors ${
                      creditModalSelectedId === c.id.toString()
                        ? 'bg-brand-50 dark:bg-brand-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-700/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 dark:text-white text-sm truncate">
                        <span className="text-brand-500 font-mono me-1.5">#{c.customerNumber || c.id}</span>
                        {c.name}
                      </p>
                      <p className="text-[11px] text-slate-400">{c.phone || '---'}</p>
                    </div>
                    <div className="text-end shrink-0">
                      <span className={`text-xs font-mono font-bold ${c.totalDebt > 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                        {c.totalDebt.toLocaleString()} {currency}
                      </span>
                    </div>
                  </button>
                ))}
                {filteredCreditModalCustomers.length === 0 && (
                  <div className="p-6 text-center space-y-2">
                    <p className="text-xs text-slate-400">
                      {tr('لم يتم العثور على زبون مطابق', 'Aucun client correspondant', 'No matching customer found')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCreditModalTab('new');
                        if (creditModalSearch.trim()) setNewCustomerName(creditModalSearch.trim());
                      }}
                      className="px-3 py-1.5 rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400 text-xs font-bold"
                    >
                      + {tr('إنشاء هذا الزبون الآن', 'Créer ce client maintenant', 'Create this customer now')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="text-[10px] font-bold text-slate-500 mb-1 block uppercase tracking-widest">
                  {tr('رقم الزبون الرقمي', 'N° Client', 'Customer ID')}
                </label>
                <input
                  type="number"
                  className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 outline-none focus:border-brand-500 font-bold"
                  value={newCustomerNumber}
                  onChange={(e) => setNewCustomerNumber(e.target.value)}
                />
              </div>
              <input
                required
                autoFocus
                type="text"
                placeholder={`${t('customer_name')} *`}
                className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 outline-none focus:border-brand-500 font-bold"
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
              />
              <input
                type="text"
                placeholder={`${t('phone')} (${tr('اختياري', 'optionnel', 'optional')})`}
                className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3 outline-none focus:border-brand-500"
                value={newCustomerPhone}
                onChange={(e) => setNewCustomerPhone(e.target.value)}
              />
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreditModal(false)}
              className="px-4 py-3 rounded-xl font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingSale}
              className="flex-1 bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white font-black py-3 rounded-xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <CreditCard className="w-5 h-5" />
              {creditModalTab === 'new'
                ? tr('إنشاء وتأكيد الكريدي', 'Créer & Valider Crédit', 'Create & Confirm Credit')
                : tr('تأكيد البيع بالكريدي', 'Valider le Crédit', 'Confirm Credit Sale')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Add Customer Modal */}
      <Modal
        isOpen={showQuickAddCustomer}
        onClose={() => setShowQuickAddCustomer(false)}
        title={t('new_customer')}
        size="sm"
      >
        <form onSubmit={handleQuickAddCustomer} className="space-y-4">
          <div>
            <label className="text-[10px] font-bold text-slate-500 mb-1 block uppercase tracking-widest">
              {tr('رقم الزبون الرقمي', 'N° Client', 'Customer ID')}
            </label>
            <input
              type="number"
              className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500 font-bold"
              value={newCustomerNumber}
              onChange={(e) => setNewCustomerNumber(e.target.value)}
            />
          </div>
          <input
            required
            type="text"
            placeholder={t('customer_name')}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500 font-bold"
            value={newCustomerName}
            onChange={(e) => setNewCustomerName(e.target.value)}
          />
          <input
            type="text"
            placeholder={t('phone')}
            className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500"
            value={newCustomerPhone}
            onChange={(e) => setNewCustomerPhone(e.target.value)}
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
        options={dialogConfig.options}
      />
    </div>
  );
}
