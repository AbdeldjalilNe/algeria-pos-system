import { useState, useEffect, useRef } from 'react';
import { Barcode, Search, Printer } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import ReactBarcode from 'react-barcode';

export default function BarcodesView() {
  const { lang, t } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [products, setProducts] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const printRef = useRef(null);

  useEffect(() => {
    const loadProducts = async () => {
      if (window.electronAPI) {
        const data = await window.electronAPI.getProducts();
        setProducts(data.filter(p => !!p.barcode)); // Only products with a barcode
      }
    };
    loadProducts();
  }, []);

  const filteredProducts = products.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    p.barcode.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handlePrint = () => {
    if (selectedProduct) {
        window.dispatchEvent(new CustomEvent('trigger-barcode-print', { 
            detail: { data: selectedProduct } 
        }));
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 overflow-hidden">
      <div className="flex items-center justify-between mb-6 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <Barcode className="w-6 h-6 text-brand-500" />
            {t('barcodes')}
          </h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'ar' ? 'طباعة ملصقات الباركود للمنتجات' : 'Print barcode labels for products'}
          </p>
        </div>
      </div>

      <div className="flex gap-6 h-full min-h-0">
        
        {/* Products List */}
        <div className="flex-1 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col min-h-0">
          <div className="p-4 border-b border-slate-100 dark:border-slate-700">
            <div className="relative">
              <Search className="w-5 h-5 absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
              <input 
                type="text" 
                placeholder={t('search_product_barcode')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 pr-12 outline-none focus:border-brand-500"
              />
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto p-2">
            {filteredProducts.map(product => (
              <button
                key={product.id}
                onClick={() => setSelectedProduct(product)}
                className={`w-full flex items-center justify-between p-4 my-1 rounded-xl transition-all ${
                  selectedProduct?.id === product.id 
                    ? 'bg-brand-50 dark:bg-brand-500/10 border border-brand-200 dark:border-brand-500/20' 
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/80 border border-transparent cursor-pointer'
                }`}
              >
                <div className="text-right">
                  <div className="font-bold text-slate-800 dark:text-white mb-1">{product.name}</div>
                  <div className="text-xs text-slate-500 font-mono tracking-widest">{product.barcode}</div>
                </div>
                <div className="font-black text-brand-600 dark:text-brand-400">{product.sellingPrice} د.ج</div>
              </button>
            ))}
            {filteredProducts.length === 0 && (
              <div className="p-10 text-center text-slate-400 font-bold">
                {lang === 'ar' ? 'لا توجد منتجات مسجل لها باركود' : 'No products with barcode found'}
              </div>
            )}
          </div>
        </div>

        {/* Preview Panel */}
        <div className="w-96 flex flex-col gap-4 min-h-0 shrink-0">
            {selectedProduct ? (
                <>
                  <div className="bg-white dark:bg-slate-800 flex-1 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm p-6 flex flex-col items-center justify-center">
                      <div className="mb-4 text-center">
                          <p className="font-bold text-slate-500 dark:text-slate-400">{lang === 'ar' ? 'معاينة الملصق (Preview)' : 'Label Preview'}</p>
                      </div>

                      {/* Hidden div just for actual printing */}
                      <div className="hidden">
                          <div ref={printRef} className="print-only text-center flex flex-col items-center justify-center" style={{ width: '40mm', height: '30mm', padding: '2mm', boxSizing: 'border-box' }}>
                                <p style={{ fontSize: '12px', fontWeight: 'bold', margin: '0 0 2px 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{selectedProduct.name}</p>
                                <ReactBarcode value={selectedProduct.barcode} width={1.5} height={40} fontSize={12} margin={0} />
                                <p style={{ fontSize: '14px', fontWeight: '900', margin: '2px 0 0 0' }}>{selectedProduct.sellingPrice} د.ج</p>
                          </div>
                      </div>

                      {/* Screen visualization */}
                      <div className="w-[40mm] h-[30mm] bg-white border-2 border-black p-[2mm] flex flex-col items-center justify-center shadow-lg transform scale-150 transform-origin-center my-8">
                            <p className="text-[8px] font-bold m-0 p-0 text-black whitespace-nowrap overflow-hidden text-ellipsis max-w-full text-center">{selectedProduct.name}</p>
                            <ReactBarcode value={selectedProduct.barcode} width={1.5} height={30} fontSize={10} margin={0} />
                            <p className="text-[10px] font-black m-0 p-0 text-black mt-[2px]">{selectedProduct.sellingPrice} د.ج</p>
                      </div>
                  </div>
                  <button 
                    onClick={handlePrint}
                    className="bg-brand-600 hover:bg-brand-700 text-white p-4 rounded-2xl font-bold flex items-center justify-center gap-3 transition-colors shadow-lg"
                  >
                    <Printer className="w-6 h-6" />
                    {lang === 'ar' ? 'طباعة الملصق' : 'Print Label'}
                  </button>
                </>
            ) : (
                <div className="bg-slate-100 dark:bg-slate-800/50 flex-1 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center p-6 text-center">
                    <p className="text-slate-400 font-bold">{lang === 'ar' ? 'اختر منتجاً من القائمة لمعاينة وطباعة الباركود' : 'Select a product to preview and print'}</p>
                </div>
            )}
        </div>
      </div>
    </div>
  );
}
