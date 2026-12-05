import { useState, useEffect, useCallback, useRef } from 'react';
import { Barcode, Search, Printer, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ReactBarcode from 'react-barcode';
import ProductThumb from '../ui/ProductThumb';
import { normalizeScannedBarcode, normalizeLiveBarcodeInput } from '../../utils/barcode';
import { useBarcodeScanner } from '../../hooks/useBarcodeScanner';

const PAGE_SIZE = 40;

export default function BarcodesView() {
  const { t, tr, currency, storeSettings } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [copies, setCopies] = useState(1);

  const searchInputRef = useRef(null);
  const copiesInputRef = useRef(null);

  const focusScanBar = useCallback((select = true) => {
    setTimeout(() => {
      const el = searchInputRef.current;
      if (el) {
        el.focus();
        if (select) el.select();
      }
    }, 30);
  }, []);

  // Auto-focus search/scan input on mount
  useEffect(() => {
    focusScanBar(false);
  }, [focusScanBar]);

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
        withBarcodeOnly: true,
      });
      setProducts(res.items || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      console.error('Failed to load barcodes:', err);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, page]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handlePrint = useCallback(() => {
    if (selectedProduct) {
      window.dispatchEvent(
        new CustomEvent('trigger-barcode-print', {
          detail: { data: selectedProduct, copies },
        })
      );
      focusScanBar(true);
    }
  }, [selectedProduct, copies, focusScanBar]);

  const lookupScannedBarcode = useCallback(async (rawCode) => {
    const code = normalizeScannedBarcode(rawCode, { minLengthForSearch: 1 });
    if (!code || !window.electronAPI?.getProductByBarcode) return;
    setSearchTerm(code);
    setDebouncedSearch(code);
    const exact = await window.electronAPI.getProductByBarcode(code);
    if (exact && exact.barcode) {
      setSelectedProduct(exact);
      setTimeout(() => {
        copiesInputRef.current?.focus();
        copiesInputRef.current?.select();
      }, 50);
    }
  }, []);

  // Global HID barcode scanner listener + Layer-3 burst rescue on copies input
  useBarcodeScanner({
    enabled: true,
    onScan: (code) => lookupScannedBarcode(code),
    onBurstRescue: (code) => lookupScannedBarcode(code),
  });

  // Zero-mouse keyboard shortcuts on Barcodes tab (F4 focus, Up/Down select, Escape reset)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'F4') {
        e.preventDefault();
        setSearchTerm('');
        focusScanBar(false);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSearchTerm('');
        focusScanBar(false);
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && products.length > 0 && document.activeElement !== copiesInputRef.current) {
        e.preventDefault();
        const curIdx = selectedProduct ? products.findIndex((p) => p.id === selectedProduct.id) : -1;
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % products.length
            : (curIdx <= 0 ? products.length - 1 : curIdx - 1);
        setSelectedProduct(products[nextIdx]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [products, selectedProduct, focusScanBar]);

  const handleSearchKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = searchTerm.trim();
    if (raw) {
      const code = normalizeScannedBarcode(raw, { minLengthForSearch: 1 });
      if (code && window.electronAPI?.getProductByBarcode) {
        const exact = await window.electronAPI.getProductByBarcode(code);
        if (exact && exact.barcode) {
          setSelectedProduct(exact);
          setTimeout(() => {
            copiesInputRef.current?.focus();
            copiesInputRef.current?.select();
          }, 50);
          return;
        }
      }
    }
    if (products.length > 0) {
      setSelectedProduct(selectedProduct || products[0]);
      setTimeout(() => {
        copiesInputRef.current?.focus();
        copiesInputRef.current?.select();
      }, 50);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 overflow-hidden">
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Barcode className="w-6 h-6 text-brand-500" />
            {t('barcodes')}
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-brand-500/10 text-brand-600 dark:text-brand-400">
              {total.toLocaleString()}
            </span>
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            {tr(
              'طباعة ملصقات الباركود الحرارية (40×30 مم) — امسح الباركود واختر العدد واضغط Enter للطباعة',
              'Impression d’étiquettes thermiques (40×30 mm) — scannez puis Entrée pour imprimer',
              'Print thermal barcode labels (40×30mm) — scan then press Enter to print'
            )}
          </p>
        </div>
        <div className="text-xs font-bold px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
          {tr('طابعة الباركود:', 'Imprimante :', 'Printer:')}{' '}
          <span className="text-brand-600 dark:text-brand-400">
            {storeSettings?.barcodePrinter || tr('الافتراضية', 'Par défaut', 'Default')}
          </span>
        </div>
      </div>

      <div className="flex gap-6 flex-1 min-h-0">
        {/* Products List */}
        <div className="flex-1 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col min-h-0">
          <div className="p-4 border-b border-slate-100 dark:border-slate-700">
            <div className="relative">
              <Search className="w-5 h-5 absolute start-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder={t('search_product_barcode')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(normalizeLiveBarcodeInput(e.target.value))}
                onKeyDown={handleSearchKeyDown}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl ps-12 pe-12 py-3 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 transition-all"
              />
              <kbd className="absolute end-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500">
                F4
              </kbd>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
            {loading ? (
              <div className="p-10 text-center text-slate-400 font-bold">{t('loading')}</div>
            ) : (
              products.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => setSelectedProduct(product)}
                  className={`w-full flex items-center justify-between p-3.5 my-1 rounded-xl transition-all text-start ${
                    selectedProduct?.id === product.id
                      ? 'bg-brand-50 dark:bg-brand-500/15 border border-brand-500 ring-1 ring-brand-500/20'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-transparent cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 pe-3">
                    <ProductThumb imagePath={product.imagePath} name={product.name} size="sm" />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-white mb-0.5 truncate">{product.name}</div>
                      <div className="text-xs text-slate-500 font-mono tracking-wider">{product.barcode}</div>
                    </div>
                  </div>
                  <div className="font-black text-brand-600 dark:text-brand-400 shrink-0">
                    {product.sellingPrice} {currency}
                  </div>
                </button>
              ))
            )}
            {!loading && products.length === 0 && (
              <div className="p-10 text-center text-slate-400 font-bold">
                {tr('لا توجد منتجات مسجل لها باركود', 'Aucun article avec code-barres trouvé', 'No products with barcode found')}
              </div>
            )}
          </div>

          {/* Pagination */}
          <div className="p-3 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between text-xs font-bold text-slate-500">
            <span>
              {tr('صفحة', 'Page', 'Page')} {page} / {totalPages.toLocaleString()}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700 disabled:opacity-40 hover:bg-slate-200 dark:hover:bg-slate-600"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700 disabled:opacity-40 hover:bg-slate-200 dark:hover:bg-slate-600"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Preview Panel */}
        <div className="w-96 flex flex-col gap-4 min-h-0 shrink-0">
          {selectedProduct ? (
            <>
              <div className="bg-white dark:bg-slate-800 flex-1 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm p-6 flex flex-col items-center justify-center">
                <div className="mb-4 text-center">
                  <p className="font-bold text-slate-500 dark:text-slate-400">
                    {tr('معاينة الملصق (40×30 مم)', 'Aperçu étiquette (40×30 mm)', 'Label Preview (40×30mm)')}
                  </p>
                </div>

                {/* Screen visualization */}
                <div className="w-[40mm] h-[30mm] bg-white border-2 border-black p-[2mm] flex flex-col items-center justify-center shadow-lg transform scale-150 origin-center my-8 overflow-hidden">
                  <p className="text-[8px] font-bold m-0 p-0 text-black whitespace-nowrap overflow-hidden text-ellipsis max-w-full text-center">
                    {selectedProduct.name}
                  </p>
                  <ReactBarcode value={String(selectedProduct.barcode)} width={1.2} height={28} fontSize={9} margin={0} />
                  <p className="text-[10px] font-black m-0 p-0 text-black mt-[2px]">
                    {selectedProduct.sellingPrice} {currency}
                  </p>
                </div>

                {/* Copies selector */}
                <div className="w-full mt-6 pt-4 border-t border-slate-100 dark:border-slate-700">
                  <label className="block text-xs font-bold text-slate-500 mb-2">
                    {tr('عدد الملصقات للطباعة (Enter للطباعة)', 'Nombre d’étiquettes (Entrée pour imprimer)', 'Copies (Enter to print)')}
                  </label>
                  <div className="flex items-center gap-2">
                    {[1, 2, 5, 10].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCopies(n)}
                        className={`flex-1 py-2 rounded-xl text-xs font-black border transition-colors ${
                          copies === n
                            ? 'bg-brand-500 text-white border-brand-500'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        ×{n}
                      </button>
                    ))}
                    <input
                      ref={copiesInputRef}
                      data-scanner-guard="true"
                      type="number"
                      min="1"
                      max="100"
                      value={copies}
                      onChange={(e) => setCopies(Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1)))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handlePrint();
                        }
                      }}
                      className="w-16 text-center py-2 rounded-xl text-xs font-black bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-brand-500"
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handlePrint}
                className="bg-brand-600 hover:bg-brand-700 text-white p-4 rounded-2xl font-bold flex items-center justify-center gap-3 transition-colors shadow-lg"
              >
                <Printer className="w-6 h-6" />
                {tr('طباعة الملصق', 'Imprimer l’étiquette', 'Print Label')} (×{copies})
              </button>
            </>
          ) : (
            <div className="bg-slate-100 dark:bg-slate-800/50 flex-1 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center p-6 text-center">
              <p className="text-slate-400 font-bold">
                {tr(
                  'اختر منتجاً من القائمة أو امسح الباركود مباشرة للمعاينة والطباعة',
                  'Sélectionnez un article ou scannez un code-barres pour imprimer',
                  'Select a product or scan a barcode to preview and print'
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
