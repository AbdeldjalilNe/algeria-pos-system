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
  Pin,
  PauseCircle,
  Clock,
  RotateCcw,
  List,
  LayoutGrid,
  Maximize2,
  ScanLine,
  Zap,
  Pencil,
  Percent,
  Plus,
  X,
  CopyPlus,
} from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ConfirmDialog from '../ui/ConfirmDialog';
import ProductThumb from '../ui/ProductThumb';
import AddProductModal from '../inventory/AddProductModal';
import PriceCheckModal from './PriceCheckModal';
import QuickSaleModal from './QuickSaleModal';
import CartLineEditModal from './CartLineEditModal';
import SaleDoneOverlay from './SaleDoneOverlay';
import { normalizeScannedBarcode, normalizeLiveBarcodeInput } from '../../utils/barcode';
import { hasProductRemise, getEffectiveSellingPrice, formatRemiseBadge } from '../../utils/pricing';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';
import { playBeep } from '../../utils/sound';

const QUICK_BANKNOTES = [100, 200, 500, 1000, 2000];

const ARABIC_INDIC_DIGIT_RE = /[\u0660-\u0669\u06F0-\u06F9]/;
const STRICT_ASCII_DIGITS_RE = /^[0-9]*$/;
const SINGLE_ASCII_DIGIT_RE = /^[0-9]$/;
const MAX_CART_QTY = 99999;
const DRAFTS_STORAGE_KEY = 'pos_draft_carts';
const CARD_SIZE_STORAGE_KEY = 'pos_card_size';

function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseMultiplierPrefix(rawInput) {
  const str = String(rawInput || '');
  const match = /^\s*([1-9][0-9]{0,3})\*(.*)$/.exec(str);
  if (!match) return { multiplier: 1, query: str };
  const qty = Math.max(1, Math.min(MAX_CART_QTY, parseInt(match[1], 10) || 1));
  return { multiplier: qty, query: match[2] };
}

function formatDraftTimestamp(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '--/--/---- --:--:--';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} — ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export default function PosView() {
  const { t, tr, currency, storeSettings, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [selectedSearchIdx, setSelectedSearchIdx] = useState(0);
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
  const [draftCarts, setDraftCarts] = useState(() => {
    try {
      const saved = localStorage.getItem(DRAFTS_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [cardSize, setCardSize] = useState(() => {
    try {
      const saved = localStorage.getItem(CARD_SIZE_STORAGE_KEY);
      return ['sm', 'md', 'lg'].includes(saved) ? saved : 'md';
    } catch {
      return 'md';
    }
  });

  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => localStorage.getItem('pos_customer') || '');
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [topProducts, setTopProducts] = useState([]);
  const [pinnedProducts, setPinnedProducts] = useState([]);

  // Calculator / Change helper
  const [receivedCash, setReceivedCash] = useState('');

  // Quick-Price modal for newly scanned 0-price catalog articles
  const [pricePromptProduct, setPricePromptProduct] = useState(null);
  const [pricePromptQty, setPricePromptQty] = useState(1);
  const [quickPriceInput, setQuickPriceInput] = useState('');
  const [quickCostInput, setQuickCostInput] = useState('');
  const [quickNameInput, setQuickNameInput] = useState('');
  const [quickImagePath, setQuickImagePath] = useState('');
  const [quickTempImage, setQuickTempImage] = useState(null);

  // UI States
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState(false);
  const [showCreditModal, setShowCreditModal] = useState(false);
  const [showDraftsModal, setShowDraftsModal] = useState(false);
  const [selectedDraftIdx, setSelectedDraftIdx] = useState(0);
  const [creditModalTab, setCreditModalTab] = useState('existing'); // 'existing' | 'new'
  const [creditModalSearch, setCreditModalSearch] = useState('');
  const [creditModalSelectedId, setCreditModalSelectedId] = useState('');
  const [creditModalError, setCreditModalError] = useState('');
  const [printReceipt, setPrintReceipt] = useState(() => {
    try {
      const saved = localStorage.getItem('dzpos_print_receipt');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [lastCompletedReceipt, setLastCompletedReceipt] = useState(() => {
    try {
      const raw = sessionStorage.getItem('dzpos_last_receipt');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [scanToast, setScanToast] = useState('');
  const [lastScan, setLastScan] = useState(null); // { name, price }
  const [unknownBarcode, setUnknownBarcode] = useState('');
  const [showPriceCheck, setShowPriceCheck] = useState(false);
  const [showQuickSale, setShowQuickSale] = useState(false);
  const [editingCartItem, setEditingCartItem] = useState(null);
  const [posProductModal, setPosProductModal] = useState({
    isOpen: false,
    editingProduct: null,
    initialBarcode: '',
    initialName: '',
    addAfterSave: false,
  });
  const [cartDiscount, setCartDiscount] = useState({ kind: 'none', value: '' }); // 'none' | 'percent' | 'amount'
  const [showCartDiscount, setShowCartDiscount] = useState(false);
  const [creditCashPart, setCreditCashPart] = useState('');
  const [saleDoneSummary, setSaleDoneSummary] = useState(null);
  const [fifoAlerts, setFifoAlerts] = useState([]);
  const [qtyDrafts, setQtyDrafts] = useState({});
  const [lastScannedProductId, setLastScannedProductId] = useState(null);

  const isAdmin = user?.role === 'ADMIN';

  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerNumber, setNewCustomerNumber] = useState('');
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false });

  const searchInputRef = useRef(null);
  const quickPriceInputRef = useRef(null);
  const customerDropdownRef = useRef(null);
  const qtyInputRefs = useRef({});
  const qtyPreEditRef = useRef({ productId: null, prevQty: 1 });
  const receivedCashRef = useRef(null);
  const creditSearchInputRef = useRef(null);
  const toastTimerRef = useRef(null);

  const { multiplier: activeMultiplier, query: effectiveSearchQuery } = useMemo(
    () => parseMultiplierPrefix(searchTerm),
    [searchTerm]
  );

  const focusScanBar = useCallback((select = false) => {
    setTimeout(() => {
      const el = searchInputRef.current;
      if (el) {
        el.focus();
        if (select) el.select();
      }
    }, 30);
  }, []);

  useEffect(() => {
    localStorage.setItem('pos_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(draftCarts));
  }, [draftCarts]);

  useEffect(() => {
    localStorage.setItem(CARD_SIZE_STORAGE_KEY, cardSize);
  }, [cardSize]);

  useEffect(() => {
    localStorage.setItem('pos_customer', selectedCustomerId);
  }, [selectedCustomerId]);

  const showToast = useCallback((msg) => {
    setScanToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setScanToast(''), 2600);
  }, []);

  // Load customers, pinned favorites, top sellers, and total catalog size
  const loadSideData = useCallback(async () => {
    if (!window.electronAPI) return;
    try {
      const [c, used, reports, meta, pinned] = await Promise.all([
        window.electronAPI.getCustomers(),
        window.electronAPI.getUsedCustomerNumbers(),
        window.electronAPI.getExtendedReports(),
        window.electronAPI.getProductsPaginated({ page: 1, pageSize: 10 }),
        window.electronAPI.getPinnedProducts ? window.electronAPI.getPinnedProducts() : Promise.resolve([]),
      ]);
      setCustomers(c || []);
      setTopProducts(reports?.topProducts || []);
      setCatalogTotal(meta?.totalCatalog || 0);
      setPinnedProducts(pinned || []);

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
    focusScanBar();
  }, [loadSideData, focusScanBar]);

  // Debounced SQLite search for effectiveSearchQuery (supports N* prefix multiplier)
  useEffect(() => {
    const q = normalizeScannedBarcode(effectiveSearchQuery, { minLengthForSearch: 4 });
    if (!q.trim()) {
      setSearchResults([]);
      setSearchTotal(0);
      setSelectedSearchIdx(0);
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
          setSelectedSearchIdx(0);
        }
      } catch (err) {
        console.error('Search error:', err);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 110);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [effectiveSearchQuery]);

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

  const activeCartProductId = useMemo(() => {
    if (cart.length === 0) return null;
    if (cart.some((i) => i.product.id === lastScannedProductId)) return lastScannedProductId;
    return cart[cart.length - 1].product.id;
  }, [cart, lastScannedProductId]);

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
        focusScanBar();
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

  const pushProductToCart = useCallback((product, qtyToAdd = 1) => {
    const safeAdd = Math.max(1, Math.min(MAX_CART_QTY, Math.floor(Number(qtyToAdd) || 1)));
    const hasAutoRemise = !product.isOpenItem && !product._cartPriceOverridden && hasProductRemise(product);
    const effectivePrice = hasAutoRemise ? getEffectiveSellingPrice(product) : Number(product.sellingPrice || 0);
    const cartProduct = hasAutoRemise
      ? {
          ...product,
          baseSellingPrice: Number(product.sellingPrice || 0),
          sellingPrice: effectivePrice,
        }
      : product;

    setLastScannedProductId(cartProduct.id);
    setLastScan({ name: cartProduct.name, price: effectivePrice });
    setUnknownBarcode('');
    playBeep('ok');
    setQtyDrafts((prev) => {
      if (!(cartProduct.id in prev)) return prev;
      const next = { ...prev };
      delete next[cartProduct.id];
      return next;
    });
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === cartProduct.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === cartProduct.id
            ? {
                ...item,
                product: existing.product._cartPriceOverridden ? existing.product : cartProduct,
                qty: Math.min(MAX_CART_QTY, item.qty + safeAdd),
              }
            : item
        );
      }
      return [...prev, { product: cartProduct, qty: safeAdd }];
    });
  }, []);

  const handleAddOpenItem = useCallback(
    ({ name, sellingPrice, qty = 1 }) => {
      const openProd = {
        id: `open_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        isOpenItem: true,
        name,
        barcode: null,
        sellingPrice,
        costPrice: 0,
        stock: 999999,
      };
      pushProductToCart(openProd, qty);
      focusScanBar();
    },
    [pushProductToCart, focusScanBar]
  );

  const handleRepeatLastCartItem = useCallback(() => {
    if (cart.length === 0) return;
    const last = cart[cart.length - 1];
    if (!last) return;
    pushProductToCart(last.product, 1);
    focusScanBar();
  }, [cart, pushProductToCart, focusScanBar]);

  const handleApplyCartLineEdit = useCallback(
    ({ product, qty }) => {
      const overridden = { ...product, _cartPriceOverridden: true };
      setCart((prev) =>
        prev.map((it) => (it.product.id === product.id ? { ...it, product: overridden, qty } : it))
      );
      setLastScan({ name: product.name, price: Number(product.sellingPrice || 0) });
      setSearchResults((prev) => prev.map((p) => (p.id === product.id ? { ...p, ...product } : p)));
      focusScanBar();
    },
    [focusScanBar]
  );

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
    (product, qtyToAdd = 1) => {
      if (!product) return;
      const safeAdd = Math.max(1, Math.min(MAX_CART_QTY, Math.floor(Number(qtyToAdd) || 1)));
      if (!product.sellingPrice || product.sellingPrice <= 0) {
        setPricePromptProduct(product);
        setPricePromptQty(safeAdd);
        setQuickPriceInput('');
        setQuickCostInput(product.costPrice > 0 ? String(product.costPrice) : '');
        setQuickNameInput(product.name || '');
        setQuickImagePath(product.imagePath || '');
        setQuickTempImage(null);
        setTimeout(() => quickPriceInputRef.current?.focus(), 60);
        return;
      }
      pushProductToCart(product, safeAdd);
    },
    [pushProductToCart]
  );

  const handlePosProductSaved = useCallback(
    (savedProd) => {
      if (!savedProd) return;
      setSearchResults((prev) => prev.map((p) => (p.id === savedProd.id ? { ...p, ...savedProd } : p)));
      setCart((prev) =>
        prev.map((it) => (it.product.id === savedProd.id ? { ...it, product: { ...it.product, ...savedProd } } : it))
      );
      if (posProductModal.addAfterSave) {
        addToCart(savedProd, 1);
      }
      loadSideData();
    },
    [posProductModal.addAfterSave, addToCart, loadSideData]
  );

  const handleCloseQuickPrice = async () => {
    if (quickTempImage && window.electronAPI?.deleteProductImage) {
      await window.electronAPI.deleteProductImage(quickTempImage).catch(() => {});
    }
    setQuickTempImage(null);
    setPricePromptProduct(null);
    setPricePromptQty(1);
    setQuickCostInput('');
    focusScanBar();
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

    const rawCost = quickCostInput.trim();
    const parsedCost = rawCost === '' ? null : parseFloat(rawCost);
    const hasValidCost = parsedCost !== null && Number.isFinite(parsedCost) && parsedCost >= 0;

    const cleanName = quickNameInput.trim() || pricePromptProduct.name;
    try {
      let updated = {
        ...pricePromptProduct,
        name: cleanName,
        sellingPrice: price,
        ...(hasValidCost ? { costPrice: parsedCost } : {}),
        imagePath: quickImagePath || null,
      };
      if (window.electronAPI?.updateProduct) {
        updated = await window.electronAPI.updateProduct({
          id: pricePromptProduct.id,
          name: cleanName,
          sellingPrice: price,
          ...(hasValidCost ? { costPrice: parsedCost } : {}),
          imagePath: quickImagePath || null,
        });
      }
      pushProductToCart(updated, pricePromptQty);
      setSearchResults((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setQuickTempImage(null);
      setPricePromptProduct(null);
      setPricePromptQty(1);
      setQuickPriceInput('');
      setQuickCostInput('');
      focusScanBar();
    } catch (err) {
      console.error('Quick price save error:', err);
    }
  };

  const removeFromCart = useCallback((productId) => {
    setQtyDrafts((prev) => {
      if (!(productId in prev)) return prev;
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === productId);
      const next = prev.filter((item) => item.product.id !== productId);
      if (next.length === 0) {
        setLastScannedProductId(null);
      } else if (idx !== -1) {
        const nextFocus = next[Math.min(idx, next.length - 1)];
        setLastScannedProductId(nextFocus.product.id);
      }
      return next;
    });
  }, []);

  const clearActiveCart = useCallback(() => {
    setCart([]);
    setQtyDrafts({});
    setLastScannedProductId(null);
    setLastScan(null);
    setUnknownBarcode('');
    setReceivedCash('');
    setCartDiscount({ kind: 'none', value: '' });
    setShowCartDiscount(false);
    setSelectedCustomerId('');
    setCustomerSearchTerm('');
    localStorage.removeItem('pos_cart');
    localStorage.removeItem('pos_customer');
    focusScanBar();
  }, [focusScanBar]);

  const requestEmptyCart = useCallback(() => {
    if (cart.length === 0) return;
    if (cart.length <= 1) {
      clearActiveCart();
      return;
    }
    setDialogConfig({
      isOpen: true,
      title: tr('إفراغ السلة', 'Vider le panier', 'Empty Cart'),
      message: tr(
        `هل تريد إفراغ السلة الحالية (${cart.length} منتجات)؟`,
        `Voulez-vous vider le panier actuel (${cart.length} articles) ?`,
        `Clear the current cart (${cart.length} items)?`
      ),
      type: 'DANGER',
      onConfirm: () => {
        setDialogConfig({ isOpen: false });
        clearActiveCart();
      },
    });
  }, [cart.length, clearActiveCart, tr]);

  const calculateTotal = useCallback(() => {
    const subtotal = roundMoney(
      cart.reduce((acc, item) => acc + roundMoney(Number(item.product.sellingPrice || 0) * Number(item.qty || 0)), 0)
    );
    const tax = storeSettings.enableTva && Number(storeSettings.tva) > 0
      ? roundMoney((subtotal * Number(storeSettings.tva)) / 100)
      : 0;
    const gross = roundMoney(subtotal + tax);
    const rawDiscVal = Math.max(0, Number(cartDiscount.value) || 0);
    let discountAmount = 0;
    if (cartDiscount.kind === 'percent' && rawDiscVal > 0) {
      discountAmount = roundMoney((gross * Math.min(100, rawDiscVal)) / 100);
    } else if (cartDiscount.kind === 'amount' && rawDiscVal > 0) {
      discountAmount = roundMoney(Math.min(gross, rawDiscVal));
    }
    const total = roundMoney(Math.max(0, gross - discountAmount));
    return { subtotal, tax, discountAmount, total };
  }, [cart, storeSettings, cartDiscount]);

  const { discountAmount, total } = calculateTotal();
  const parsedReceived = parseFloat(receivedCash);
  const changeDue =
    Number.isFinite(parsedReceived) && parsedReceived >= total ? roundMoney(parsedReceived - total) : null;

  // --- Feature 3: Draft / Park & Resume Cart Queue ---
  const handleParkCart = useCallback(() => {
    if (cart.length === 0) {
      if (draftCarts.length > 0) {
        setSelectedDraftIdx(0);
        setShowDraftsModal(true);
      } else {
        showToast(tr('السلة فارغة — لا يوجد شيء لتعليقه', 'Panier vide — rien à mettre en attente', 'Cart is empty'));
      }
      return;
    }

    const newDraft = {
      id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      cart,
      selectedCustomerId,
      customerSearchTerm: selectedCustomer?.name || customerSearchTerm || '',
      total,
      itemCount: cart.reduce((acc, i) => acc + i.qty, 0),
    };

    setDraftCarts((prev) => [...prev, newDraft]);
    clearActiveCart();
    showToast(
      tr(
        'تم تعليق السلة مؤقتاً (F8 للاسترجاع)',
        'Panier mis en attente (F8 pour reprendre)',
        'Cart parked to queue (F8 to resume)'
      )
    );
  }, [
    cart,
    draftCarts.length,
    selectedCustomerId,
    selectedCustomer,
    customerSearchTerm,
    total,
    clearActiveCart,
    showToast,
    tr,
  ]);

  const handleRestoreDraft = useCallback(
    (draftId) => {
      const target = draftCarts.find((d) => d.id === draftId);
      if (!target) return;

      // Safe swap: if active register has items, park them automatically so nothing is lost
      setDraftCarts((prev) => {
        const remaining = prev.filter((d) => d.id !== draftId);
        if (cart.length > 0) {
          remaining.push({
            id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            createdAt: new Date().toISOString(),
            cart,
            selectedCustomerId,
            customerSearchTerm: selectedCustomer?.name || customerSearchTerm || '',
            total,
            itemCount: cart.reduce((acc, i) => acc + i.qty, 0),
          });
        }
        return remaining;
      });

      setCart(target.cart || []);
      setQtyDrafts({});
      setReceivedCash('');
      setSelectedCustomerId(target.selectedCustomerId || '');
      setCustomerSearchTerm(target.customerSearchTerm || '');
      if (target.cart?.length > 0) {
        setLastScannedProductId(target.cart[target.cart.length - 1].product.id);
      }
      setShowDraftsModal(false);
      showToast(
        tr('تم استرجاع السلة المعلقة بنجاح', 'Panier en attente repris', 'Parked cart restored')
      );
      focusScanBar();
    },
    [cart, draftCarts, selectedCustomerId, selectedCustomer, customerSearchTerm, total, showToast, tr, focusScanBar]
  );

  const handleDeleteDraft = useCallback((draftId) => {
    setDraftCarts((prev) => {
      const next = prev.filter((d) => d.id !== draftId);
      setSelectedDraftIdx((idx) => Math.max(0, Math.min(idx, next.length - 1)));
      return next;
    });
  }, []);

  const openCreditCheckoutModal = useCallback(() => {
    setCreditModalError('');
    setCreditModalSearch(customerSearchTerm.trim());
    setCreditModalSelectedId(selectedCustomerId || '');
    // Pre-fill split cash upfront if cashier typed a partial amount in Cash Received (< total)
    const prePartial =
      Number.isFinite(parsedReceived) && parsedReceived > 0 && parsedReceived < total
        ? String(parsedReceived)
        : '';
    setCreditCashPart(prePartial);
    setCreditModalTab('existing');
    setShowCreditModal(true);
    setTimeout(() => creditSearchInputRef.current?.focus(), 60);
  }, [customerSearchTerm, selectedCustomerId, parsedReceived, total]);

  const handleCreateSale = useCallback(
    async (paymentType = 'CASH', overrideCustomerId = null, splitCashUpfront = null) => {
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
          const resolvedSplitInput =
            splitCashUpfront !== null && splitCashUpfront !== ''
              ? splitCashUpfront
              : paymentType === 'CREDIT' && Number.isFinite(parsedReceived) && parsedReceived > 0 && parsedReceived < total
                ? parsedReceived
                : 0;
          const splitCashNum =
            paymentType === 'CREDIT'
              ? Math.max(0, Math.min(total, roundMoney(Number(resolvedSplitInput) || 0)))
              : 0;
          const effectivePaid = paymentType === 'CASH' ? total : splitCashNum;
          const saleData = {
            totalAmount: total,
            paidAmount: effectivePaid,
            discount: discountAmount,
            paymentType,
            customerId: resolvedCustomerId ? parseInt(resolvedCustomerId, 10) : null,
            userId: user?.id || null,
            force: true,
            items: cart.map((item) => ({
              product: item.product,
              isOpenItem: Boolean(item.product?.isOpenItem),
              unitPrice: Number(item.product?.sellingPrice || 0),
              qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
            })),
          };

          const result = await window.electronAPI.createSale(saleData);
          playBeep('cash');

          if (result?.promotedBatches?.length > 0) {
            setFifoAlerts(result.promotedBatches);
            setTimeout(() => setFifoAlerts([]), 12000);
          }

          const receiptPayload = {
            ...result,
            discountAmount,
            receivedAmount:
              result?.paymentType === 'CASH' && Number.isFinite(parsedReceived) && parsedReceived > 0
                ? parsedReceived
                : null,
            changeAmount: result?.paymentType === 'CASH' ? changeDue : null,
          };

          if (result) {
            setLastCompletedReceipt(receiptPayload);
            try {
              sessionStorage.setItem('dzpos_last_receipt', JSON.stringify(receiptPayload));
            } catch {
              /* ignore storage quota */
            }
          }

          if (printReceipt && result) {
            window.dispatchEvent(
              new CustomEvent('trigger-print', {
                detail: { data: receiptPayload },
              })
            );
          }

          // Show Giant Green Change / Split Summary overlay when change is due or partial cash+credit was used
          const shouldShowDoneOverlay =
            (result?.paymentType === 'CASH' && changeDue !== null && changeDue > 0) ||
            (result?.paymentType === 'CREDIT' && Number(result?.paidAmount || 0) > 0);

          if (shouldShowDoneOverlay && result) {
            setSaleDoneSummary({
              sale: result,
              receiptPayload,
              paymentType: result.paymentType,
              totalAmount: result.totalAmount,
              paidAmount: result.paidAmount,
              creditDue: result.creditDue ?? roundMoney(Math.max(0, result.totalAmount - result.paidAmount)),
              receivedAmount: result.paymentType === 'CASH' ? parsedReceived : result.paidAmount,
              changeAmount: result.paymentType === 'CASH' ? changeDue : 0,
              customerName: result.customer?.name || null,
              customerNewDebt: result.customerNewDebt ?? null,
            });
          }

          setCart([]);
          setQtyDrafts({});
          setLastScannedProductId(null);
          setLastScan(null);
          setUnknownBarcode('');
          setSearchTerm('');
          setReceivedCash('');
          setCartDiscount({ kind: 'none', value: '' });
          setShowCartDiscount(false);
          setCreditCashPart('');
          setSelectedCustomerId('');
          setCustomerSearchTerm('');
          setShowCreditModal(false);
          localStorage.removeItem('pos_cart');
          localStorage.removeItem('pos_customer');
          loadSideData();
          window.dispatchEvent(new CustomEvent('sales-updated'));
          focusScanBar();
        } catch (err) {
          playBeep('error');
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
      discountAmount,
      printReceipt,
      parsedReceived,
      changeDue,
      loadSideData,
      focusScanBar,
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
        await handleCreateSale('CREDIT', created.id.toString(), creditCashPart);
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
    await handleCreateSale('CREDIT', creditModalSelectedId, creditCashPart);
  };

  // Process barcode string (from global HID wedge, search Enter, or Layer-3 Qty burst rescue)
  const processBarcodeCode = useCallback(
    async (rawCode, qtyOverride = 1) => {
      const code = normalizeScannedBarcode(rawCode, { minLengthForSearch: 1 });
      if (!code || !window.electronAPI?.getProductByBarcode) return false;

      // Signature dzbuild-pos speed trick: scanning the next customer's item while Change Overlay is open
      // immediately dismisses the overlay and starts the next sale!
      if (saleDoneSummary) {
        setSaleDoneSummary(null);
      }

      const exactMatch = await window.electronAPI.getProductByBarcode(code);
      if (exactMatch) {
        addToCart(exactMatch, qtyOverride);
        setSearchTerm('');
        setUnknownBarcode('');
        return true;
      }
      playBeep('error');
      setUnknownBarcode(code);
      showToast(
        tr(
          `الباركود "${code}" غير موجود — يمكنك إنشاؤه أو بيعه كمنتج حر أعلاه`,
          `Code-barres "${code}" introuvable — créez-le ou vendez en Article libre ci-dessus`,
          `Barcode "${code}" not found — create it or use Open Item above`
        )
      );
      return false;
    },
    [addToCart, showToast, tr, saleDoneSummary]
  );

  // Layer 1 + Layer 3 Global HID Barcode Scanner Hook
  // Intentionally keeps scanner ACTIVE while saleDoneSummary is shown so scanning starts the next sale!
  const anyModalOpen = Boolean(
    pricePromptProduct ||
      showQuickAddCustomer ||
      showCreditModal ||
      showDraftsModal ||
      showPriceCheck ||
      showQuickSale ||
      editingCartItem ||
      posProductModal.isOpen ||
      dialogConfig.isOpen
  );

  useBarcodeScanner({
    enabled: !anyModalOpen,
    onScan: (code) => {
      processBarcodeCode(code, activeMultiplier);
    },
    onBurstRescue: (code, activeEl) => {
      // Revert quantity input back to pre-edit value before handling rescued barcode scan!
      const saved = qtyPreEditRef.current;
      if (saved.productId) {
        setCartItemQty(saved.productId, saved.prevQty);
        setQtyDrafts((prev) => {
          const next = { ...prev };
          delete next[saved.productId];
          return next;
        });
      }
      activeEl?.blur?.();
      focusScanBar();
      processBarcodeCode(code, 1);
    },
  });

  useEffect(() => {
    try {
      localStorage.setItem('dzpos_print_receipt', String(printReceipt));
    } catch {
      /* ignore */
    }
  }, [printReceipt]);

  const handleReprintLastReceipt = useCallback(() => {
    if (!lastCompletedReceipt) return;
    window.dispatchEvent(new CustomEvent('trigger-print', { detail: { data: lastCompletedReceipt } }));
    showToast(
      tr(
        `إعادة طباعة آخر تذكرة (#${lastCompletedReceipt.id || ''})...`,
        `Réimpression du dernier ticket (#${lastCompletedReceipt.id || ''})...`,
        `Reprinting last receipt (#${lastCompletedReceipt.id || ''})...`
      )
    );
    focusScanBar();
  }, [lastCompletedReceipt, showToast, tr, focusScanBar]);

  // Focus & select active cart item's Qty input (F2 or Numpad *)
  const focusActiveQtyInput = useCallback(() => {
    if (!activeCartProductId) return;
    const inputEl = qtyInputRefs.current[activeCartProductId];
    if (inputEl) {
      inputEl.focus();
      inputEl.select();
    }
  }, [activeCartProductId]);

  // Complete VPRIME Zero-Mouse Keyboard Shortcut Handler
  useEffect(() => {
    const handleKeyDown = (e) => {
      // Drafts Queue Modal keyboard navigation (Up/Down, Enter restore, Delete remove, Esc close)
      if (showDraftsModal) {
        if (e.key === 'ArrowDown' && draftCarts.length > 0) {
          e.preventDefault();
          setSelectedDraftIdx((i) => (i + 1) % draftCarts.length);
        } else if (e.key === 'ArrowUp' && draftCarts.length > 0) {
          e.preventDefault();
          setSelectedDraftIdx((i) => (i - 1 + draftCarts.length) % draftCarts.length);
        } else if (e.key === 'Enter' && draftCarts[selectedDraftIdx]) {
          e.preventDefault();
          handleRestoreDraft(draftCarts[selectedDraftIdx].id);
        } else if (e.key === 'Delete' && draftCarts[selectedDraftIdx]) {
          e.preventDefault();
          handleDeleteDraft(draftCarts[selectedDraftIdx].id);
        }
        return;
      }

      if (
        pricePromptProduct ||
        showQuickAddCustomer ||
        showCreditModal ||
        showPriceCheck ||
        showQuickSale ||
        editingCartItem ||
        posProductModal.isOpen ||
        saleDoneSummary ||
        dialogConfig.isOpen
      ) {
        return;
      }

      // Function keys F1-F12 (work from anywhere on POS)
      if (e.key === 'F11') {
        e.preventDefault();
        setShowPriceCheck(true);
        return;
      }
      if (e.key === 'F12') {
        e.preventDefault();
        setShowQuickSale(true);
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        if (cart.length > 0) handleCreateSale('CASH');
        return;
      }
      if (e.key === 'F2') {
        if (cart.length > 0) {
          e.preventDefault();
          focusActiveQtyInput();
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
        focusScanBar();
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        receivedCashRef.current?.focus();
        receivedCashRef.current?.select();
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        setPrintReceipt((prev) => {
          const next = !prev;
          showToast(
            next
              ? tr('طباعة التذكرة: مفعّلة ✓', 'Impression ticket : ACTIVÉE ✓', 'Receipt Printing: ON ✓')
              : tr('طباعة التذكرة: متوقفة', 'Impression ticket : DÉSACTIVÉE', 'Receipt Printing: OFF')
          );
          return next;
        });
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        handleParkCart();
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        setSelectedDraftIdx(0);
        setShowDraftsModal(true);
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        requestEmptyCart();
        return;
      }
      if (e.key === 'Escape') {
        if (showCustomerDropdown) {
          setShowCustomerDropdown(false);
          focusScanBar();
          return;
        }
        if (searchTerm) {
          setSearchTerm('');
          focusScanBar();
          return;
        }
        focusScanBar();
        return;
      }

      const active = document.activeElement;
      const inSearchBar = active === searchInputRef.current;
      const inOtherInput =
        !inSearchBar &&
        (active?.tagName === 'INPUT' ||
          active?.tagName === 'TEXTAREA' ||
          active?.tagName === 'SELECT');

      if (inOtherInput) return;

      const hasSearchText = searchTerm.trim().length > 0;

      // Arrow Up / Down: navigate search results if searching, or navigate cart rows if idle!
      if (e.key === 'ArrowDown') {
        if (hasSearchText && searchResults.length > 0) {
          e.preventDefault();
          setSelectedSearchIdx((i) => Math.min(searchResults.length - 1, i + 1));
          return;
        }
        if (!hasSearchText && cart.length > 0) {
          e.preventDefault();
          const curIdx = cart.findIndex((i) => i.product.id === activeCartProductId);
          const nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % cart.length;
          setLastScannedProductId(cart[nextIdx].product.id);
          return;
        }
      }
      if (e.key === 'ArrowUp') {
        if (hasSearchText && searchResults.length > 0) {
          e.preventDefault();
          setSelectedSearchIdx((i) => Math.max(0, i - 1));
          return;
        }
        if (!hasSearchText && cart.length > 0) {
          e.preventDefault();
          const curIdx = cart.findIndex((i) => i.product.id === activeCartProductId);
          const prevIdx = curIdx === -1 ? cart.length - 1 : (curIdx - 1 + cart.length) % cart.length;
          setLastScannedProductId(cart[prevIdx].product.id);
          return;
        }
      }

      // Delete (Suppr): instantly remove selected/last scanned cart item when not editing search text
      if (e.key === 'Delete' && !hasSearchText && activeCartProductId) {
        e.preventDefault();
        removeFromCart(activeCartProductId);
        focusScanBar();
        return;
      }

      // Numpad * when search is empty -> jump into Qty edit of active cart item!
      // (When user typed digits like "6" in search bar first, let "*" type "6*" for pre-scan multiplier!)
      if ((e.code === 'NumpadMultiply' || e.key === '*') && !hasSearchText && cart.length > 0) {
        e.preventDefault();
        focusActiveQtyInput();
        return;
      }

      // Numpad + / - when search is empty -> quick +1 / -1 on active cart item
      if ((e.code === 'NumpadAdd' || e.key === '+') && !hasSearchText && activeCartProductId) {
        e.preventDefault();
        const target = cart.find((i) => i.product.id === activeCartProductId);
        if (target) setCartItemQty(target.product.id, target.qty + 1);
        return;
      }
      if ((e.code === 'NumpadSubtract' || e.key === '-') && !hasSearchText && activeCartProductId) {
        e.preventDefault();
        const target = cart.find((i) => i.product.id === activeCartProductId);
        if (target && target.qty > 1) setCartItemQty(target.product.id, target.qty - 1);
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
    showDraftsModal,
    draftCarts,
    selectedDraftIdx,
    handleRestoreDraft,
    handleDeleteDraft,
    pricePromptProduct,
    showQuickAddCustomer,
    showCreditModal,
    showPriceCheck,
    showQuickSale,
    editingCartItem,
    posProductModal.isOpen,
    saleDoneSummary,
    dialogConfig.isOpen,
    cart,
    activeCartProductId,
    handleCreateSale,
    focusActiveQtyInput,
    focusScanBar,
    showToast,
    tr,
    handleParkCart,
    requestEmptyCart,
    showCustomerDropdown,
    searchTerm,
    searchResults,
    removeFromCart,
    setCartItemQty,
  ]);

  // Ultra-fast O(log N) barcode scan / search Enter handler (supports N*barcode & Arrow-selected result)
  const handleSearchKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    const { multiplier, query } = parseMultiplierPrefix(searchTerm);
    const trimmed = query.trim();
    if (!trimmed) return;
    e.preventDefault();

    const normalizedCode = normalizeScannedBarcode(trimmed, { minLengthForSearch: 1 });
    if (window.electronAPI?.getProductByBarcode && normalizedCode) {
      const exactMatch = await window.electronAPI.getProductByBarcode(normalizedCode);
      if (exactMatch) {
        addToCart(exactMatch, multiplier);
        setSearchTerm('');
        return;
      }
    }

    if (searchResults.length > 0) {
      const picked = searchResults[Math.min(selectedSearchIdx, searchResults.length - 1)] || searchResults[0];
      if (picked) {
        addToCart(picked, multiplier);
        setSearchTerm('');
        return;
      }
    }

    if (normalizedCode && normalizedCode !== searchTerm.trim()) {
      setSearchTerm(normalizedCode);
    }
    playBeep('error');
    setUnknownBarcode(normalizedCode || trimmed);
    showToast(
      tr(
        `الباركود "${normalizedCode || trimmed}" غير موجود`,
        `Code-barres "${normalizedCode || trimmed}" introuvable`,
        `Barcode "${normalizedCode || trimmed}" not found`
      )
    );
    focusScanBar(true);
  };

  // Auto-refocus scan bar when clicking any non-editable surface on POS (dzbuild-pos ergonomics)
  const handlePosPointerUp = (e) => {
    if (anyModalOpen || saleDoneSummary) return;
    if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    setTimeout(() => {
      if (!document.querySelector('[role="dialog"]')) {
        searchInputRef.current?.focus();
      }
    }, 0);
  };

  // Visual product card renderer across all 3 sizes (Compact | Moyen | Grand)
  const gridClass =
    cardSize === 'lg'
      ? 'grid grid-cols-2 md:grid-cols-2 xl:grid-cols-3 gap-3'
      : cardSize === 'md'
      ? 'grid grid-cols-2 md:grid-cols-3 gap-3'
      : 'grid grid-cols-1 md:grid-cols-2 gap-2.5';

  const renderProductCard = (product, { isSelected = false, badge = null, onClickOverride = null } = {}) => {
    const onSelect = () => {
      if (onClickOverride) {
        onClickOverride();
      } else {
        addToCart(product, activeMultiplier);
        if (searchTerm) setSearchTerm('');
        focusScanBar();
      }
    };

    if (cardSize === 'sm') {
      return (
        <button
          key={product.id}
          type="button"
          onClick={onSelect}
          className={`p-2.5 rounded-2xl text-start transition-all active:scale-[0.98] group flex items-center gap-3 border ${
            isSelected
              ? 'bg-brand-50 dark:bg-brand-500/15 border-brand-500 ring-2 ring-brand-500/20 shadow-sm'
              : 'bg-slate-50 dark:bg-slate-900/70 border-slate-100 dark:border-slate-700 hover:border-brand-500 hover:bg-white dark:hover:bg-slate-700'
          }`}
        >
          <ProductThumb imagePath={product.imagePath} name={product.name} size="md" />
          <div className="min-w-0 flex-1">
            <h4 className="font-bold text-slate-800 dark:text-white group-hover:text-brand-500 transition-colors line-clamp-1 text-sm">
              {product.name}
            </h4>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              {product.sellingPrice > 0 ? (
                hasProductRemise(product) ? (
                  <span className="flex items-center gap-1.5 font-mono">
                    <span className="text-[10px] line-through text-slate-400">{product.sellingPrice}</span>
                    <span className="text-amber-600 dark:text-amber-400 font-black text-xs">
                      {getEffectiveSellingPrice(product)} {currency}
                    </span>
                    <span className="px-1 py-0.2 rounded bg-amber-500 text-white text-[9px] font-black">
                      {formatRemiseBadge(product, currency)}
                    </span>
                  </span>
                ) : (
                  <span className="text-brand-600 dark:text-brand-400 font-black text-xs font-mono">
                    {product.sellingPrice} {currency}
                  </span>
                )
              ) : (
                <span className="text-amber-600 dark:text-amber-400 text-[11px] font-bold flex items-center gap-1">
                  <Tag className="w-3 h-3" />
                  {tr('تحديد السعر', 'Définir prix', 'Set price')}
                </span>
              )}
              {badge}
            </div>
          </div>
        </button>
      );
    }

    return (
      <button
        key={product.id}
        type="button"
        onClick={onSelect}
        className={`p-2.5 rounded-2xl text-start transition-all active:scale-[0.98] group flex flex-col gap-2 border relative overflow-hidden ${
          isSelected
            ? 'bg-brand-50 dark:bg-brand-500/15 border-brand-500 ring-2 ring-brand-500/25 shadow-md'
            : 'bg-white dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-700 hover:border-brand-500 hover:shadow-md'
        }`}
      >
        <div className="relative w-full">
          <ProductThumb
            imagePath={product.imagePath}
            name={product.name}
            size={cardSize === 'lg' ? 'card-lg' : 'card-md'}
          />
          {badge && <div className="absolute top-1.5 end-1.5">{badge}</div>}
        </div>
        <div className="min-w-0 flex-1 flex flex-col justify-between w-full">
          <h4 className="font-bold text-slate-800 dark:text-white group-hover:text-brand-500 transition-colors line-clamp-2 text-xs leading-snug">
            {product.name}
          </h4>
          <div className="flex items-center justify-between gap-1 mt-1.5">
            {product.sellingPrice > 0 ? (
              hasProductRemise(product) ? (
                <div className="flex flex-wrap items-baseline gap-1 font-mono">
                  <span className="text-[10px] line-through text-slate-400">{product.sellingPrice}</span>
                  <span className="text-amber-600 dark:text-amber-400 font-black text-sm">
                    {getEffectiveSellingPrice(product)} <span className="text-[10px]">{currency}</span>
                  </span>
                  <span className="px-1 rounded bg-amber-500 text-white text-[9px] font-black">
                    {formatRemiseBadge(product, currency)}
                  </span>
                </div>
              ) : (
                <span className="text-brand-600 dark:text-brand-400 font-black text-sm font-mono">
                  {product.sellingPrice} <span className="text-[10px]">{currency}</span>
                </span>
              )
            ) : (
              <span className="text-amber-600 dark:text-amber-400 text-[11px] font-bold flex items-center gap-1">
                <Tag className="w-3 h-3" />
                {tr('السعر', 'Prix', 'Price')}
              </span>
            )}
            {product.stock > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono font-bold">
                {product.stock}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div
      onPointerUp={handlePosPointerUp}
      className="grid grid-cols-1 lg:grid-cols-12 h-full bg-slate-50 dark:bg-slate-900 gap-3 p-3 overflow-hidden"
    >
      {/* Left/Middle Panel - Scanner, Quick Actions, Pinned Favorites, Top Sellers & Product Lookup */}
      <div className="lg:col-span-6 flex flex-col min-h-0 bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-700 space-y-2">
          <div className="flex gap-2 items-center">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                className={`w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl ps-10 ${
                  activeMultiplier > 1 ? 'pe-16' : 'pe-12'
                } p-2 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition-all text-sm`}
                placeholder={tr(
                  'امسح الباركود أو ابحث (مثال: 6* ثم امسح للكمية)...',
                  'Scanner ou chercher (ex: 6* puis scan pour qté)...',
                  'Scan barcode or search (e.g. 6* then scan for qty)...'
                )}
                value={searchTerm}
                onChange={(e) => setSearchTerm(normalizeLiveBarcodeInput(e.target.value))}
                onKeyDown={handleSearchKeyDown}
              />
              {activeMultiplier > 1 ? (
                <span className="absolute end-2 top-1.5 px-2 py-0.5 rounded-lg bg-brand-500 text-white text-xs font-black font-mono shadow-xs">
                  ×{activeMultiplier}
                </span>
              ) : (
                <kbd className="absolute end-2 top-2 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500">
                  F4
                </kbd>
              )}
            </div>

            {/* 3-Mode Visual Card Size Switcher (Compact | Moyen | Grand) */}
            <div
              className="flex items-center bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
              title={tr('حجم صور المنتجات', 'Taille des cartes produits', 'Product card size')}
            >
              {[
                { id: 'sm', icon: List, label: tr('مضغوط', 'Compact', 'Compact') },
                { id: 'md', icon: LayoutGrid, label: tr('متوسط', 'Moyen', 'Medium') },
                { id: 'lg', icon: Maximize2, label: tr('كبير', 'Grand', 'Large') },
              ].map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCardSize(opt.id)}
                    title={opt.label}
                    className={`p-1.5 rounded-lg transition-colors ${
                      cardSize === opt.id
                        ? 'bg-brand-500 text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            <div className="bg-brand-50 dark:bg-brand-500/10 px-2.5 py-1.5 rounded-xl border border-brand-100 dark:border-brand-500/20 hidden sm:flex items-center gap-1.5 shrink-0">
              <Barcode className="w-4 h-4 text-brand-500" />
              {catalogTotal > 0 && (
                <span className="text-[11px] font-black text-brand-600 dark:text-brand-400">
                  {catalogTotal.toLocaleString()}
                </span>
              )}
            </div>
          </div>

          {/* Supermarket Quick Tools Strip (Price Check F11 + Quick Sale/Open Item F12) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowPriceCheck(true)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-brand-50 dark:hover:bg-brand-500/15 border border-slate-200 dark:border-slate-700 hover:border-brand-400 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <ScanLine className="w-3.5 h-3.5 text-brand-500" />
              <span>{tr('تحقق من السعر', 'Vérif. Prix', 'Price Check')}</span>
              <kbd className="text-[9px] font-mono px-1 rounded bg-white dark:bg-slate-800 text-slate-400">F11</kbd>
            </button>
            <button
              type="button"
              onClick={() => setShowQuickSale(true)}
              className="px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              <span>{tr('أقسام / منتج حر', 'Rayons / Article libre', 'Quick / Open Item')}</span>
              <kbd className="text-[9px] font-mono px-1 rounded bg-white/80 dark:bg-slate-800 text-amber-600">F12</kbd>
            </button>
            {lastCompletedReceipt && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleReprintLastReceipt}
                title={tr(
                  `إعادة طباعة آخر تذكرة #${lastCompletedReceipt.id || ''} (${Number(lastCompletedReceipt.totalAmount || 0).toLocaleString()} ${currency})`,
                  `Réimprimer le dernier ticket #${lastCompletedReceipt.id || ''} (${Number(lastCompletedReceipt.totalAmount || 0).toLocaleString()} ${currency})`,
                  `Reprint last receipt #${lastCompletedReceipt.id || ''} (${Number(lastCompletedReceipt.totalAmount || 0).toLocaleString()} ${currency})`
                )}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-500/15 border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <Printer className="w-3.5 h-3.5 text-blue-500" />
                <span>{tr('آخر تذكرة', 'Dernier ticket', 'Last Receipt')}</span>
                {lastCompletedReceipt.id && (
                  <span className="text-[10px] font-mono font-black px-1 rounded bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400">
                    #{lastCompletedReceipt.id}
                  </span>
                )}
              </button>
            )}
            {lastScan && !unknownBarcode && !scanToast && (
              <div className="ms-auto px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-xs font-bold flex items-center gap-2 max-w-[260px]">
                <span className="text-emerald-700 dark:text-emerald-300 truncate">{lastScan.name}</span>
                <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 shrink-0">
                  {lastScan.price.toLocaleString()} {currency}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Actionable Unknown Barcode Banner (Zero Double-Work right in POS!) */}
        {unknownBarcode && (
          <div className="mx-3 mt-2 px-3.5 py-2.5 rounded-2xl bg-red-50 dark:bg-red-500/15 border-2 border-red-300 dark:border-red-500/40 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-red-700 dark:text-red-300">
              {tr('غير موجود:', 'Introuvable :', 'Unknown:')}{' '}
              <span className="font-mono font-black px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/50">{unknownBarcode}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    const code = unknownBarcode;
                    setUnknownBarcode('');
                    setPosProductModal({
                      isOpen: true,
                      editingProduct: null,
                      initialBarcode: code,
                      initialName: '',
                      addAfterSave: true,
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-black flex items-center gap-1 shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {tr('إنشاء وبيع الآن', 'Créer & Vendre', 'Create & Sell')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setUnknownBarcode('');
                  setShowQuickSale(true);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center gap-1 shadow-xs"
              >
                <Zap className="w-3.5 h-3.5" />
                {tr('بيع حر', 'Article libre', 'Open Item')}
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

        {scanToast && !unknownBarcode && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold">
            {scanToast}
          </div>
        )}

        {fifoAlerts.length > 0 && (
          <div className="mx-3 mt-2 px-3.5 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 border-2 border-blue-400 dark:border-blue-500/40 text-blue-800 dark:text-blue-200 text-xs font-bold space-y-1">
            {fifoAlerts.map((b) => (
              <div key={b.productId} className="flex items-center justify-between gap-2">
                <span>
                  🔄{' '}
                  {tr(
                    `تم تفعيل الدفعة الجديدة: "${b.productName}" أصبح بسعر ${b.newSellingPrice} ${currency} (المخزون: ${b.newStock}) — لا تنسَ تحديث بطاقة السعر!`,
                    `Nouveau lot activé : « ${b.productName} » passe à ${b.newSellingPrice} ${currency} (Stock : ${b.newStock}) — pensez à changer l’étiquette !`,
                    `New FIFO batch active: "${b.productName}" is now ${b.newSellingPrice} ${currency} (Stock: ${b.newStock}) — update shelf tag!`
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setFifoAlerts((prev) => prev.filter((x) => x.productId !== b.productId))}
                  className="px-1.5 py-0.5 rounded bg-blue-200/70 dark:bg-blue-800/70 text-[10px] font-black shrink-0"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {effectiveSearchQuery.trim() ? (
            <>
              <div className="mb-3 flex items-center justify-between text-xs text-slate-400 font-bold">
                <span>
                  {searching
                    ? t('loading')
                    : tr(
                        `النتائج: ${searchTotal.toLocaleString()} (عرض أول ${searchResults.length}) — ↑↓ + Enter`,
                        `Résultats : ${searchTotal.toLocaleString()} (top ${searchResults.length}) — ↑↓ + Entrée`,
                        `Results: ${searchTotal.toLocaleString()} (top ${searchResults.length}) — ↑↓ + Enter`
                      )}
                </span>
              </div>
              <div className={gridClass}>
                {searchResults.map((product, idx) =>
                  renderProductCard(product, {
                    isSelected: idx === selectedSearchIdx,
                    badge: product.isPinned ? (
                      <span className="w-5 h-5 rounded-full bg-brand-500 text-white flex items-center justify-center shadow-xs">
                        <Pin className="w-3 h-3" />
                      </span>
                    ) : null,
                  })
                )}
                {!searching && searchResults.length === 0 && (
                  <p className="col-span-full py-12 text-center text-slate-400">
                    {tr('لا توجد منتجات تطابق البحث', 'Aucun article correspondant', 'No matches found')}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="h-full flex flex-col gap-5">
              {/* Pinned Quick-Access Favorites Section (Manual Control from Inventory) */}
              {pinnedProducts.length > 0 && (
                <div>
                  <h3 className="text-brand-600 dark:text-brand-400 text-xs font-black flex items-center gap-2 mb-3 tracking-wider uppercase">
                    <Pin className="w-3.5 h-3.5" />
                    {tr('المنتجات المثبتة (وصول سريع)', 'Favoris / Accès Rapide', 'Pinned Quick-Access')}
                    <span className="px-2 py-0.5 rounded-full bg-brand-500/10 text-[10px]">
                      {pinnedProducts.length}
                    </span>
                  </h3>
                  <div className={gridClass}>
                    {pinnedProducts.map((p) =>
                      renderProductCard(p, {
                        badge: (
                          <span className="w-5 h-5 rounded-full bg-brand-500/90 text-white flex items-center justify-center shadow-xs">
                            <Pin className="w-3 h-3" />
                          </span>
                        ),
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Auto-Calculated Top Selling Section */}
              {topProducts.length > 0 && (
                <div>
                  <h3 className="text-slate-500 dark:text-slate-400 text-xs font-bold flex items-center gap-2 mb-3 tracking-wider uppercase">
                    <TrendingUp className="w-3.5 h-3.5 text-brand-500" />
                    {t('top_selling')}
                  </h3>
                  <div className={gridClass}>
                    {topProducts.map((item, idx) => {
                      const p = item.product;
                      if (!p) return null;
                      return renderProductCard(p, {
                        badge: (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-black font-mono">
                            #{idx + 1}
                          </span>
                        ),
                      });
                    })}
                  </div>
                </div>
              )}

              {pinnedProducts.length === 0 && topProducts.length === 0 && (
                <div className="flex-1 flex flex-col items-center justify-center text-slate-400 opacity-60 text-center px-4">
                  <Barcode className="w-16 h-16 mb-2" />
                  <p className="text-base font-bold">
                    {tr('جاهز لمسح الباركود...', 'Prêt à scanner...', 'Ready to scan...')}
                  </p>
                  <p className="text-xs mt-1">
                    {tr(
                      `قاعدة بيانات جاهزة بـ ${catalogTotal.toLocaleString()} منتج — يمكنك تثبيت المنتجات السريعة (📌) من المخزون`,
                      `${catalogTotal.toLocaleString()} articles prêts — épinglez vos favoris (📌) depuis le Stock`,
                      `${catalogTotal.toLocaleString()} products ready — pin quick items (📌) from Inventory`
                    )}
                  </p>
                </div>
              )}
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
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(c.id.toString());
                            setCustomerSearchTerm(c.name);
                            setShowCustomerDropdown(false);
                            focusScanBar();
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
                  type="button"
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
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId('');
                      setCustomerSearchTerm('');
                      focusScanBar();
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
                type="button"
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
                <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">F3</kbd>
              </button>
            </div>
          </div>
        </div>

        {/* Cart Panel */}
        <div className="flex-1 min-h-0 bg-white dark:bg-slate-800 rounded-3xl flex flex-col shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/50 flex flex-wrap justify-between items-center gap-2 border-b border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2.5">
              <h3 className="font-black text-slate-700 dark:text-white uppercase tracking-wider text-sm">{t('cart')}</h3>
              <span className="bg-brand-500 text-white text-xs font-bold px-2.5 py-0.5 rounded-full shadow-sm">
                {cart.reduce((acc, i) => acc + i.qty, 0)}
              </span>
            </div>

            {/* Feature 3: Blue Draft / Park Buttons with Notification Badge right beside Empty Cart */}
            <div className="flex items-center gap-2">
              {draftCarts.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDraftIdx(0);
                    setShowDraftsModal(true);
                  }}
                  title={tr('فتح قائمة السلات المعلقة (F8)', 'Ouvrir les paniers en attente (F8)', 'Open parked carts (F8)')}
                  className="relative px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{tr('المعلقة', 'En attente', 'Drafts')}</span>
                  <kbd className="text-[9px] font-mono px-1 rounded bg-white/20">F8</kbd>
                  <span className="absolute -top-2 -end-2 min-w-5 h-5 px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-sm">
                    {draftCarts.length}
                  </span>
                </button>
              )}

              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={handleRepeatLastCartItem}
                  title={tr('تكرار آخر منتج (+1)', 'Répéter le dernier article (+1)', 'Repeat last item (+1)')}
                  className="px-2 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-700 hover:bg-brand-500 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 transition-colors"
                >
                  <CopyPlus className="w-3.5 h-3.5" />
                </button>
              )}

              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={handleParkCart}
                  title={tr('تعليق السلة مؤقتاً (F7)', 'Mettre en attente / Brouillon (F7)', 'Park cart to Drafts (F7)')}
                  className="relative px-2.5 py-1.5 rounded-xl bg-blue-500 hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>{tr('مسودة', 'Brouillon', 'Draft')}</span>
                  <kbd className="text-[9px] font-mono px-1 rounded bg-white/20">F7</kbd>
                </button>
              )}

              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={requestEmptyCart}
                  title={tr('إفراغ السلة (F9)', 'Vider le panier (F9)', 'Empty Cart (F9)')}
                  className="px-2 py-1.5 rounded-xl text-xs text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-500/10 font-bold flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{tr('إفراغ السلة', 'Vider', 'Empty')}</span>
                  <kbd className="text-[9px] font-mono opacity-70">F9</kbd>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 h-0 overflow-y-auto p-3 space-y-2 custom-scrollbar">
            {cart.map((item) => {
              const isSelectedRow = item.product.id === activeCartProductId;
              return (
                <div
                  key={item.product.id}
                  onClick={() => setLastScannedProductId(item.product.id)}
                  onDoubleClick={() => setEditingCartItem(item)}
                  className={`p-3 rounded-2xl flex items-center gap-3 group border transition-all cursor-pointer ${
                    isSelectedRow
                      ? 'bg-brand-50/70 dark:bg-brand-500/10 border-brand-500/70 ring-1 ring-brand-500/20 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-900/40 border-transparent hover:border-brand-500/20 hover:bg-white dark:hover:bg-slate-700/70'
                  }`}
                >
                  <ProductThumb imagePath={item.product.imagePath} name={item.product.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <h5 className="text-sm font-bold text-slate-800 dark:text-gray-100 leading-snug line-clamp-1">
                        {item.product.name}
                      </h5>
                      {isSelectedRow && (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-brand-500/15 text-brand-700 dark:text-brand-300 shrink-0">
                          * / + / - / Suppr
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex border border-slate-200 dark:border-slate-600 rounded-xl overflow-hidden bg-white dark:bg-slate-800 shadow-sm focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 transition-all">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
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
                            focusScanBar();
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
                          data-scanner-guard="true"
                          type="text"
                          inputMode="numeric"
                          maxLength={5}
                          aria-label={`${t('stock_qty')} — ${item.product.name}`}
                          title={tr(
                            'اكتب الكمية بالأرقام الغربية (0-9) واضغط Enter (F2 أو *)',
                            'Saisissez la quantité (0-9) puis Entrée (F2 ou *)',
                            'Type quantity (0-9) then Enter (F2 or *)'
                          )}
                          value={qtyDrafts[item.product.id] !== undefined ? qtyDrafts[item.product.id] : String(item.qty)}
                          onClick={(e) => e.stopPropagation()}
                          onFocus={(e) => {
                            qtyPreEditRef.current = { productId: item.product.id, prevQty: item.qty };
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
                              focusScanBar();
                              return;
                            }
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              setCartItemQty(item.product.id, qtyPreEditRef.current.prevQty || item.qty);
                              setQtyDrafts((prev) => {
                                const next = { ...prev };
                                delete next[item.product.id];
                                return next;
                              });
                              e.currentTarget.blur();
                              focusScanBar();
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
                          onClick={(e) => {
                            e.stopPropagation();
                            pushProductToCart(item.product, 1);
                            focusScanBar();
                          }}
                          className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 transition-colors font-bold"
                        >
                          +
                        </button>
                      </div>
                      <div className="text-xs font-bold text-brand-600 dark:text-brand-400 flex flex-wrap items-center gap-1.5">
                        {item.product.baseSellingPrice > item.product.sellingPrice && (
                          <span className="text-[10px] line-through text-slate-400 font-mono">
                            {item.product.baseSellingPrice}
                          </span>
                        )}
                        <span>
                          {item.product.sellingPrice} × {item.qty} ={' '}
                          <span className="text-sm">{roundMoney(item.product.sellingPrice * item.qty).toLocaleString()}</span> {currency}
                        </span>
                        {item.product.baseSellingPrice > item.product.sellingPrice && hasProductRemise({ ...item.product, sellingPrice: item.product.baseSellingPrice }) && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[9px] font-black font-mono">
                            {formatRemiseBadge({ ...item.product, sellingPrice: item.product.baseSellingPrice }, currency)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingCartItem(item);
                      }}
                      title={tr('تعديل السعر / تخفيض / صورة', 'Modifier prix / remise / fiche', 'Edit price / discount / product')}
                      className="p-2 text-blue-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-xl transition-all"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFromCart(item.product.id);
                        focusScanBar();
                      }}
                      title={tr('حذف (Suppr)', 'Supprimer (Suppr)', 'Remove (Delete)')}
                      className="p-2 text-red-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-all"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {cart.length === 0 && (
              <div className="py-16 text-center flex flex-col items-center gap-4 opacity-25">
                <Barcode className="w-20 h-20" />
                <p className="font-black text-xl uppercase tracking-widest">{t('cart_empty')}</p>
              </div>
            )}
          </div>

          {/* Checkout Footer + Change Calculator */}
          <div className="p-4 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-700 space-y-3">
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
                <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 font-bold">
                  F6
                </kbd>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPrintReceipt(!printReceipt);
                  focusScanBar();
                }}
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

            {/* Quick Algerian Banknote Pills (100 / 200 / 500 / 1000 / 2000 DA + Exact) + Cart Discount Toggle */}
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_BANKNOTES.map((note) => (
                <button
                  key={note}
                  type="button"
                  disabled={cart.length === 0}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const cur = Number(receivedCash) || 0;
                    setReceivedCash(String(roundMoney(cur + note)));
                  }}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-brand-500 hover:text-brand-600 disabled:opacity-40 text-[11px] font-mono font-black text-slate-700 dark:text-slate-200 transition-colors active:scale-95"
                >
                  +{note}
                </button>
              ))}
              <button
                type="button"
                disabled={cart.length === 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setReceivedCash(String(total))}
                className="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-500/15 border border-brand-200 dark:border-brand-500/30 hover:bg-brand-500 hover:text-white disabled:opacity-40 text-[11px] font-black text-brand-700 dark:text-brand-300 transition-colors"
              >
                {tr('بالضبط', 'Exact', 'Exact')}
              </button>
              {receivedCash && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setReceivedCash('')}
                  className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-[11px] font-black text-slate-600 dark:text-slate-300"
                >
                  C
                </button>
              )}
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  setShowCartDiscount((v) => !v);
                  if (cartDiscount.kind === 'none') {
                    setCartDiscount({ kind: 'amount', value: '' });
                  }
                }}
                className={`ms-auto px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 border transition-colors ${
                  discountAmount > 0
                    ? 'bg-emerald-500 text-white border-emerald-500'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-brand-500'
                }`}
              >
                <Percent className="w-3 h-3" />
                {discountAmount > 0
                  ? `-${discountAmount.toLocaleString()} ${currency}`
                  : tr('تخفيض', 'Remise', 'Disc.')}
              </button>
            </div>

            {showCartDiscount && cart.length > 0 && (
              <div className="p-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-brand-300 dark:border-brand-500/40 flex items-center gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-[11px] font-black shrink-0">
                  <button
                    type="button"
                    onClick={() => setCartDiscount((d) => ({ ...d, kind: 'amount' }))}
                    className={`px-2 py-1 rounded-md ${cartDiscount.kind === 'amount' ? 'bg-brand-500 text-white' : 'text-slate-500'}`}
                  >
                    {currency}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCartDiscount((d) => ({ ...d, kind: 'percent' }))}
                    className={`px-2 py-1 rounded-md ${cartDiscount.kind === 'percent' ? 'bg-brand-500 text-white' : 'text-slate-500'}`}
                  >
                    %
                  </button>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder={cartDiscount.kind === 'percent' ? '5, 10...' : '50, 100...'}
                  value={cartDiscount.value}
                  onChange={(e) => setCartDiscount((d) => ({ ...d, value: e.target.value }))}
                  className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-sm font-mono font-black outline-none focus:border-brand-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCartDiscount({ kind: 'none', value: '' });
                    setShowCartDiscount(false);
                  }}
                  className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Cash Received / Change Calculator */}
            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="bg-white dark:bg-slate-800 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 focus-within:border-brand-500 transition-colors">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider">
                    {tr('المبلغ المستلم', 'Montant reçu', 'Cash Received')} ({currency})
                  </label>
                  <kbd className="text-[9px] font-mono text-slate-400 font-bold">F5</kbd>
                </div>
                <input
                  ref={receivedCashRef}
                  type="number"
                  min="0"
                  placeholder="0"
                  value={receivedCash}
                  onChange={(e) => setReceivedCash(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && cart.length > 0) {
                      e.preventDefault();
                      handleCreateSale('CASH');
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.currentTarget.blur();
                      focusScanBar();
                    }
                  }}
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
              type="button"
              disabled={cart.length === 0 || isSubmittingSale}
              onClick={() => handleCreateSale('CASH')}
              className="w-full bg-brand-500 hover:bg-brand-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 text-white font-black py-4 rounded-2xl shadow-xl shadow-brand-500/20 transition-all flex items-center justify-center gap-3 active:scale-[0.98]"
            >
              <CheckCircle className="w-6 h-6" />
              <span className="text-xl tracking-tight">{t('pay')}</span>
              <kbd className="text-xs font-mono px-2 py-0.5 rounded-lg bg-white/20">F1</kbd>
            </button>
          </div>
        </div>
      </div>

      {/* Parked Drafts Queue Modal (F8) */}
      <Modal
        isOpen={showDraftsModal}
        onClose={() => {
          setShowDraftsModal(false);
          focusScanBar();
        }}
        title={
          <span className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-blue-500" />
            {tr('السلات المعلقة (طابور الانتظار)', 'Paniers en attente (File d’attente)', 'Parked Carts Queue')}
            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 font-black">
              {draftCarts.length}
            </span>
          </span>
        }
        size="lg"
      >
        <div className="space-y-3">
          {cart.length > 0 && draftCarts.length > 0 && (
            <div className="px-3 py-2 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-xs font-bold text-blue-700 dark:text-blue-300">
              {tr(
                'ملاحظة: استرجاع سلة معلقة سيضع السلة الحالية في الانتظار تلقائياً دون فقدان أي منتج.',
                'Astuce : Reprendre un panier placera automatiquement votre panier actuel en attente.',
                'Tip: Restoring a parked cart will safely swap your active cart into the queue.'
              )}
            </div>
          )}

          {draftCarts.length === 0 ? (
            <div className="py-10 text-center text-slate-400 font-bold text-sm">
              {tr('لا توجد سلات معلقة حالياً.', 'Aucun panier en attente.', 'No parked carts right now.')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {draftCarts.map((draft, idx) => {
                const isSelected = idx === selectedDraftIdx;
                return (
                  <div
                    key={draft.id}
                    onClick={() => setSelectedDraftIdx(idx)}
                    className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10 ring-2 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/50 hover:border-blue-400'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-xs font-black font-mono">
                          #{idx + 1}
                        </span>
                        <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-blue-500" />
                          {formatDraftTimestamp(draft.createdAt)}
                        </span>
                        {draft.customerSearchTerm && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-brand-500/10 text-brand-700 dark:text-brand-300">
                            {draft.customerSearchTerm}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {(draft.cart || [])
                          .slice(0, 3)
                          .map((i) => `${i.qty}× ${i.product.name}`)
                          .join(' · ')}
                        {(draft.cart || []).length > 3 ? ` (+${draft.cart.length - 3})` : ''}
                      </p>
                      <div className="flex items-center gap-3 text-xs font-black">
                        <span className="text-slate-500">
                          {draft.itemCount} {tr('قطعة', 'art.', 'pcs')}
                        </span>
                        <span className="text-brand-600 dark:text-brand-400 font-mono text-sm">
                          {Number(draft.total || 0).toLocaleString()} {currency}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRestoreDraft(draft.id);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm active:scale-95 transition-all"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {tr('استرجاع', 'Reprendre', 'Resume')}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteDraft(draft.id);
                        }}
                        title={tr('حذف (Suppr)', 'Supprimer (Suppr)', 'Delete')}
                        className="p-2 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              <p className="text-[11px] text-slate-400 text-center pt-1 font-bold">
                {tr('↑ / ↓ للاختيار · Enter للاسترجاع · Suppr للحذف · Echap للإغلاق', '↑ / ↓ Choisir · Entrée Reprendre · Suppr Effacer · Echap Fermer', '↑/↓ Select · Enter Resume · Delete Remove · Esc Close')}
              </p>
            </div>
          )}
        </div>
      </Modal>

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
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  {t('buying_price')} ({currency}) — {tr('اختياري', 'optionnel', 'optional')}
                </label>
                {(() => {
                  const s = parseFloat(quickPriceInput);
                  const c = parseFloat(quickCostInput);
                  if (Number.isFinite(s) && s > 0 && Number.isFinite(c) && c > 0) {
                    const diff = roundMoney(s - c);
                    return (
                      <span
                        className={`text-[11px] font-mono font-black ${
                          diff >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                        }`}
                      >
                        {diff >= 0 ? '+' : ''}
                        {diff.toLocaleString()} {currency}
                      </span>
                    );
                  }
                  return null;
                })()}
              </div>
              <input
                type="number"
                step="any"
                min="0"
                value={quickCostInput}
                onChange={(e) => setQuickCostInput(e.target.value)}
                placeholder={tr('اتركه فارغاً للتسريع', 'Laisser vide si inconnu', 'Leave blank to skip')}
                className="w-full text-center text-base font-bold font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:border-brand-500 rounded-xl px-3.5 py-2 outline-none text-slate-700 dark:text-slate-200"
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

      {/* Inline Credit Checkout Customer Picker & Quick-Create Modal (Arrow-key navigable!) */}
      <Modal
        isOpen={showCreditModal}
        onClose={() => {
          setShowCreditModal(false);
          setCreditModalError('');
          focusScanBar();
        }}
        title={tr('اختر أو أضف زبوناً للكريدي', 'Assigner le Crédit à un client', 'Assign Credit to Customer')}
        size="md"
      >
        <form onSubmit={handleConfirmCreditModal} className="space-y-4">
          <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-500/10 border border-red-100 dark:border-red-500/20 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-red-700 dark:text-red-300">
                {tr('إجمالي السلة', 'Total du panier', 'Cart Total')}
              </span>
              <span className="text-xl font-black text-red-600 dark:text-red-400 font-mono">
                {total.toLocaleString()} {currency}
              </span>
            </div>

            {/* Split Cash + Credit Payment Input */}
            <div className="pt-2 border-t border-red-200/70 dark:border-red-500/20 flex items-center gap-2">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                {tr('دفعة نقدية الآن (اختياري):', 'Avance espèces (optionnel) :', 'Cash Paid Now (optional):')}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                max={total}
                placeholder="0"
                value={creditCashPart}
                onChange={(e) => setCreditCashPart(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-sm font-mono font-black outline-none focus:border-brand-500 text-end"
              />
            </div>
            {Number(creditCashPart) > 0 && Number(creditCashPart) < total && (
              <div className="flex items-center justify-between text-xs font-black">
                <span className="text-emerald-600 dark:text-emerald-400">
                  {tr('نقداً:', 'Espèces :', 'Cash:')} {Number(creditCashPart).toLocaleString()} {currency}
                </span>
                <span className="text-red-600 dark:text-red-400">
                  {tr('المتبقي كريدي:', 'Reste Crédit :', 'Credit:')} {roundMoney(total - Number(creditCashPart)).toLocaleString()} {currency}
                </span>
              </div>
            )}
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
                  onKeyDown={(e) => {
                    if (filteredCreditModalCustomers.length === 0) return;
                    const idx = filteredCreditModalCustomers.findIndex(
                      (c) => c.id.toString() === creditModalSelectedId
                    );
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      const next = filteredCreditModalCustomers[(idx + 1) % filteredCreditModalCustomers.length];
                      setCreditModalSelectedId(next.id.toString());
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      const prev =
                        filteredCreditModalCustomers[
                          (idx <= 0 ? filteredCreditModalCustomers.length - 1 : idx - 1)
                        ];
                      setCreditModalSelectedId(prev.id.toString());
                    }
                  }}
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
              onClick={() => {
                setShowCreditModal(false);
                focusScanBar();
              }}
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
        onClose={() => {
          setShowQuickAddCustomer(false);
          focusScanBar();
        }}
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

      {/* Price Check Modal (F11) */}
      <PriceCheckModal
        isOpen={showPriceCheck}
        isAdmin={isAdmin}
        onClose={() => {
          setShowPriceCheck(false);
          focusScanBar();
        }}
        onAddToCart={(prod) => addToCart(prod, 1)}
        onCreateProduct={(code) => {
          setShowPriceCheck(false);
          setPosProductModal({
            isOpen: true,
            editingProduct: null,
            initialBarcode: code,
            initialName: '',
            addAfterSave: false,
          });
        }}
        onEditProduct={async (prod) => {
          const fresh = window.electronAPI?.getProductById
            ? await window.electronAPI.getProductById(prod.id).catch(() => prod)
            : prod;
          setPosProductModal({
            isOpen: true,
            editingProduct: fresh || prod,
            initialBarcode: '',
            initialName: '',
            addAfterSave: false,
          });
        }}
      />

      {/* Department Quick Keys / Open Item Modal (F12) */}
      <QuickSaleModal
        isOpen={showQuickSale}
        onClose={() => {
          setShowQuickSale(false);
          focusScanBar();
        }}
        onAddOpenItem={handleAddOpenItem}
      />

      {/* Cart Line Edit Modal (Price override, % / DA discount, Full Card jump) */}
      <CartLineEditModal
        item={editingCartItem}
        isOpen={!!editingCartItem}
        isAdmin={isAdmin}
        onClose={() => {
          setEditingCartItem(null);
          focusScanBar();
        }}
        onApply={handleApplyCartLineEdit}
        onOpenFullProductEdit={async (prod) => {
          const fresh = window.electronAPI?.getProductById
            ? await window.electronAPI.getProductById(prod.id).catch(() => prod)
            : prod;
          setPosProductModal({
            isOpen: true,
            editingProduct: fresh || prod,
            initialBarcode: '',
            initialName: '',
            addAfterSave: false,
          });
        }}
      />

      {/* Full Product Create / Edit right inside POS */}
      <AddProductModal
        isOpen={posProductModal.isOpen}
        editingProduct={posProductModal.editingProduct}
        initialBarcode={posProductModal.initialBarcode}
        initialName={posProductModal.initialName}
        onClose={() => {
          setPosProductModal({ isOpen: false, editingProduct: null, initialBarcode: '', initialName: '', addAfterSave: false });
          focusScanBar();
        }}
        onSaved={handlePosProductSaved}
      />

      {/* Giant Post-Sale Change / Split Summary Overlay (auto-dismissed by next barcode scan!) */}
      <SaleDoneOverlay
        summary={saleDoneSummary}
        onDismiss={() => {
          setSaleDoneSummary(null);
          focusScanBar();
        }}
        onReprint={() => {
          if (saleDoneSummary?.receiptPayload) {
            window.dispatchEvent(new CustomEvent('trigger-print', { detail: { data: saleDoneSummary.receiptPayload } }));
          }
        }}
      />

      <ConfirmDialog
        isOpen={dialogConfig.isOpen}
        onClose={() => {
          setDialogConfig({ ...dialogConfig, isOpen: false });
          focusScanBar();
        }}
        onConfirm={dialogConfig.onConfirm}
        title={dialogConfig.title}
        message={dialogConfig.message}
        type={dialogConfig.type}
        options={dialogConfig.options}
      />
    </div>
  );
}
