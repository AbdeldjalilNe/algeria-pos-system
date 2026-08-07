import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Search, Barcode, Trash2, Printer, UserCircle, UserPlus, ChevronDown, CreditCard, CheckCircle, TrendingUp, Banknote } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';
import ConfirmDialog from '../ui/ConfirmDialog';

export default function PosView() {
  const { lang, t, storeSettings, user, validateAlgerianPhone } = useAppContext();
  const [searchTerm, setSearchTerm] = useState('');
  const [products, setProducts] = useState([]);
  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem('pos_cart');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });
  const [customers, setCustomers] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => {
    return localStorage.getItem('pos_customer') || '';
  });
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [topProducts, setTopProducts] = useState([]);

  // UI States
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [showQuickAddCustomer, setShowQuickAddCustomer] = useState(false);
  const [printReceipt, setPrintReceipt] = useState(true);
  
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerNumber, setNewCustomerNumber] = useState('');
  const [dialogConfig, setDialogConfig] = useState({ isOpen: false });

  const searchInputRef = useRef(null);
  const customerDropdownRef = useRef(null);

  // Persist cart & customer across navigation
  useEffect(() => {
    localStorage.setItem('pos_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    localStorage.setItem('pos_customer', selectedCustomerId);
  }, [selectedCustomerId]);

  const loadData = async () => {
    if (window.electronAPI) {
      const p = await window.electronAPI.getProducts();
      const c = await window.electronAPI.getCustomers();
      const used = await window.electronAPI.getUsedCustomerNumbers();
      const reports = await window.electronAPI.getExtendedReports();
      
      setProducts(p);
      setCustomers(c);
      setTopProducts(reports?.topProducts || []);

      // Suggest vacant customer number
      if (!newCustomerNumber) {
        let next = 1;
        while (used.includes(next)) next++;
        setNewCustomerNumber(next.toString());
      }
    }
  };

  const filteredProducts = useMemo(() => {
    return products.filter(
        (p) => p.name.toLowerCase().includes(searchTerm.toLowerCase()) || (p.barcode && p.barcode.includes(searchTerm))
    );
  }, [products, searchTerm]);

  const filteredCustomers = useMemo(() => {
    return customers.filter(c => 
        c.name.toLowerCase().includes(customerSearchTerm.toLowerCase()) || 
        (c.phone && c.phone.includes(customerSearchTerm)) ||
        (c.customerNumber && c.customerNumber.toString() === customerSearchTerm)
      ).sort((a, b) => {
        if (a.customerNumber?.toString() === customerSearchTerm) return -1;
        if (b.customerNumber?.toString() === customerSearchTerm) return 1;
        return b.totalDebt - a.totalDebt;
      });
  }, [customers, customerSearchTerm]);

  const selectedCustomer = customers.find(c => c.id === parseInt(selectedCustomerId));

  const handleQuickAddCustomer = async (e) => {
    if (e) e.preventDefault();
    if (window.electronAPI && newCustomerName) {
      // Phone validation
      if (newCustomerPhone && !validateAlgerianPhone(newCustomerPhone)) {
        setDialogConfig({
          isOpen: true,
          title: t('error'),
          message: t('invalid_phone'),
          type: 'DANGER',
          onConfirm: () => setDialogConfig({ isOpen: false })
        });
        return;
      }

      try {
        const created = await window.electronAPI.createCustomer({ 
          name: newCustomerName, 
          phone: newCustomerPhone || null,
          customerNumber: parseInt(newCustomerNumber)
        });
        await loadData();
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
          onConfirm: () => setDialogConfig({ isOpen: false })
        });
      }
    }
  };

  const addToCart = (product) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, qty: item.qty + 1 }
            : item
        );
      }
      return [...prev, { product, qty: 1 }];
    });
  };

  const removeFromCart = (productId) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const calculateTotal = useCallback(() => {
    const subtotal = cart.reduce((acc, item) => acc + item.product.sellingPrice * item.qty, 0);
    const tax = storeSettings.enableTva ? (subtotal * storeSettings.tva / 100) : 0;
    const total = subtotal + tax;
    return { subtotal, tax, total };
  }, [cart, storeSettings]);

  const handleCreateSale = async (paymentType = 'CASH', force = false) => {
    if (cart.length === 0) return;
    
    if (paymentType === 'CREDIT' && !selectedCustomerId) {
      setDialogConfig({
        isOpen: true,
        title: t('error'),
        message: lang === 'ar' ? 'يرجى اختيار زبون لعملية الكريدي' : 'Please select a customer for credit payment',
        type: 'DANGER',
        onConfirm: () => setDialogConfig({ isOpen: false })
      });
      return;
    }

    // Stock Check
    const lowStockItems = cart.filter(item => item.qty > item.product.stock);
    if (lowStockItems.length > 0 && !force) {
      const itemNames = lowStockItems.map(i => i.product.name).join('، ');
      const isAdmin = user?.role === 'ADMIN';
      
      setDialogConfig({
        isOpen: true,
        title: t('stock_warning'),
        message: isAdmin 
          ? `${t('insufficient_stock')}: (${itemNames}). ${t('proceed_anyway')}`
          : `${t('insufficient_stock')}: (${itemNames}).`,
        type: isAdmin ? 'WARNING' : 'DANGER',
        onConfirm: isAdmin ? () => {
          setDialogConfig({ isOpen: false });
          handleCreateSale(paymentType, true); // Recurse with force flag
        } : () => setDialogConfig({ isOpen: false }),
        onCancel: isAdmin ? () => setDialogConfig({ isOpen: false }) : null
      });
      return;
    }

    const { total } = calculateTotal();
    
    if (window.electronAPI) {
      try {
        const saleData = {
          totalAmount: total,
          paidAmount: paymentType === 'CASH' ? total : 0,
          paymentType: paymentType,
          customerId: selectedCustomerId ? parseInt(selectedCustomerId) : null,
          force: force,
          items: cart.map(item => ({
            product: item.product,
            qty: item.qty
          }))
        };

        const result = await window.electronAPI.createSale(saleData);
        
        if (printReceipt && result) {
          await window.electronAPI.printReceipt(result);
        }

        // Reset state & clear persisted cart
        setCart([]);
        setSearchTerm('');
        setSelectedCustomerId('');
        setCustomerSearchTerm('');
        localStorage.removeItem('pos_cart');
        localStorage.removeItem('pos_customer');
        loadData();
        if (searchInputRef.current) {
            setTimeout(() => searchInputRef.current?.focus(), 100);
        }
      } catch (err) {
        setDialogConfig({
            isOpen: true,
            title: t('error'),
            message: err.message,
            type: 'DANGER',
            onConfirm: () => setDialogConfig({ isOpen: false })
        });
      }
    }
  };

  useEffect(() => {
    loadData();
    
    // Only focus if no other input is active
    if (searchInputRef.current && !document.activeElement.closest('input')) {
        searchInputRef.current.focus();
    }

    // Key board shortcuts
    const handleKeyDown = (e) => {
      // F1: Pay Cash
      if (e.key === 'F1') {
        e.preventDefault();
        if (cart.length > 0) handleCreateSale('CASH');
      }
      // F3: Credit Pay
      if (e.key === 'F3') {
        e.preventDefault();
        if (cart.length > 0) handleCreateSale('CREDIT');
      }
      // F4: Focus search
      if (e.key === 'F4') {
        e.preventDefault();
        setSearchTerm('');
        if (searchInputRef.current) searchInputRef.current.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    // Close dropdown on click outside
    const handleClickOutside = (event) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target)) {
        setShowCustomerDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    
    return () => {
        document.removeEventListener('mousedown', handleClickOutside);
        window.removeEventListener('keydown', handleKeyDown);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, selectedCustomerId, printReceipt]);

  const handleSearchKeyPress = (e) => {
    if (e.key === 'Enter' && searchTerm) {
      const exactMatch = products.find(p => p.barcode === searchTerm);
      if (exactMatch) {
         addToCart(exactMatch);
         setSearchTerm('');
      } else if (filteredProducts.length === 1) {
         addToCart(filteredProducts[0]);
         setSearchTerm('');
      }
    }
  };

  const { total } = calculateTotal();

  const enrichTopProduct = (name) => {
      return products.find(p => p.name === name);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 h-full bg-slate-50 dark:bg-slate-900 gap-3 p-3 overflow-hidden">
      
      {/* Middle Panel - Scanner & Cart */}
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
              onKeyDown={handleSearchKeyPress}
            />
          </div>
          <div className="bg-brand-50 dark:bg-brand-500/10 p-2 rounded-xl border border-brand-100 dark:border-brand-500/20">
            <Barcode className="w-5 h-5 text-brand-500" />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
           {searchTerm ? (
             <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
               {filteredProducts.map(product => (
                 <button
                   key={product.id}
                   onClick={() => addToCart(product)}
                   className="p-3 bg-white dark:bg-slate-700 border border-slate-100 dark:border-slate-600 rounded-2xl text-start hover:border-brand-500 hover:shadow-md transition-all active:scale-95 group"
                 >
                   <h4 className="font-bold text-slate-800 dark:text-white group-hover:text-brand-500 transition-colors line-clamp-1 text-sm">{product.name}</h4>
                   <p className="text-[10px] text-slate-400 font-mono mb-1">{product.barcode || '---'}</p>
                   <div className="flex justify-between items-end">
                     <span className="text-brand-600 dark:text-brand-400 font-bold">{product.sellingPrice} {lang === 'ar' ? 'دج' : 'DZD'}</span>
                     <span className={`text-[9px] px-2 py-0.5 rounded-full ${product.stock <= product.alertStock ? 'bg-red-100 text-red-600' : 'bg-slate-100 dark:bg-slate-600 text-slate-500 dark:text-slate-400'}`}>
                       {t('stock')}: {product.stock}
                     </span>
                   </div>
                 </button>
               ))}
               {filteredProducts.length === 0 && (
                 <p className="col-span-full py-12 text-center text-slate-400">{lang === 'ar' ? 'لا يوجد منتجات تطابق البحث' : 'No matches found'}</p>
               )}
             </div>
           ) : (
             <div className="h-full flex flex-col">
                {topProducts.length > 0 && (
                    <div className="mb-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
                        <h3 className="text-slate-500 dark:text-slate-400 text-xs font-bold flex items-center gap-2 mb-3 tracking-wider uppercase">
                            <TrendingUp className="w-3.5 h-3.5 text-brand-500" />
                            {t('top_selling')}
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {topProducts.map((item, idx) => {
                                const p = enrichTopProduct(item.name);
                                if (!p) return null;
                                return (
                                    <button
                                        key={idx}
                                        onClick={() => addToCart(p)}
                                        className="flex items-center gap-2.5 p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl hover:border-brand-500 hover:shadow-sm transition-all text-start"
                                    >
                                        <div className="w-8 h-8 rounded-lg bg-brand-500/10 flex items-center justify-center font-bold text-brand-600 text-xs shrink-0">
                                            {idx + 1}
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-slate-700 dark:text-slate-200 truncate">{p.name}</p>
                                            <p className="text-xs text-brand-500 font-bold">{p.sellingPrice} دج</p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
                <div className="flex-1 flex flex-col items-center justify-center text-slate-400 opacity-30">
                    <Barcode className="w-16 h-16 mb-2" />
                    <p className="text-base font-bold">{lang === 'ar' ? 'انتظار المسح...' : 'Waiting for scan...'}</p>
                    <p className="text-xs">{lang === 'ar' ? 'قم بمسح الباركود أو ابحث عن المنتج' : 'Scan barcode or search for product'}</p>
                </div>
             </div>
           )}
        </div>
      </div>

      {/* Right Column: Checkout and Cart */}
      <div className="w-full lg:col-span-6 flex flex-col min-h-0 gap-3">
        
        {/* Top Header Section: Customer + Credit Pay */}
        <div className="bg-white dark:bg-slate-800 rounded-3xl p-4 shadow-sm border border-slate-200 dark:border-slate-700">
          <div className="flex flex-col md:flex-row gap-4 items-start md:items-center">
            
            {/* Customer Box */}
            <div className="flex-1 w-full" ref={customerDropdownRef}>
              <div className="flex items-center gap-2 mb-2">
                 <UserCircle className="w-5 h-5 text-slate-400" />
                 <h3 className="font-bold text-slate-700 dark:text-white text-sm">{t('customer')}</h3>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input 
                    type="text"
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm outline-none focus:border-brand-500"
                    placeholder={t('search_customer')}
                    value={customerSearchTerm}
                    onChange={(e) => {
                      setCustomerSearchTerm(e.target.value);
                      setShowCustomerDropdown(true);
                    }}
                    onFocus={() => setShowCustomerDropdown(true)}
                  />
                  <ChevronDown className={`w-4 h-4 absolute end-3 top-2.5 text-slate-400 transition-transform ${showCustomerDropdown ? 'rotate-180' : ''}`} />
                  
                  {showCustomerDropdown && (
                    <div className="absolute top-full start-0 end-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                       {filteredCustomers.map(c => (
                         <button
                           key={c.id}
                           onClick={() => {
                             setSelectedCustomerId(c.id.toString());
                             setCustomerSearchTerm(c.name);
                             setShowCustomerDropdown(false);
                           }}
                           className={`w-full p-2.5 text-start hover:bg-slate-50 dark:hover:bg-slate-700 flex justify-between items-center border-b border-slate-50 dark:border-slate-700 last:border-0
                             ${selectedCustomerId === c.id.toString() ? 'bg-brand-50 dark:bg-brand-500/10' : ''}
                           `}
                         >
                           <div className="min-w-0">
                             <p className="font-bold text-slate-800 dark:text-white text-xs truncate">{c.name}</p>
                             <p className="text-[10px] text-slate-400">{c.phone || '---'}</p>
                           </div>
                           <div className="text-end shrink-0">
                             <p className={`text-[10px] font-bold ${c.totalDebt > 0 ? 'text-red-500' : 'text-green-500'}`}>{c.totalDebt} دج</p>
                           </div>
                         </button>
                       ))}
                       {filteredCustomers.length === 0 && (
                          <div className="p-3 text-center">
                            <button 
                              onClick={() => { setShowQuickAddCustomer(true); setShowCustomerDropdown(false); }}
                              className="text-xs text-brand-500 font-bold"
                            >+ {t('new_customer')}</button>
                          </div>
                       )}
                    </div>
                  )}
                </div>
                <button onClick={() => setShowQuickAddCustomer(true)} className="p-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 rounded-xl text-slate-500"><UserPlus className="w-5 h-5" /></button>
              </div>
              {selectedCustomer && (
                 <div className="mt-2 flex items-center justify-between px-3 py-1.5 bg-brand-50 dark:bg-brand-500/5 rounded-xl border border-brand-100 dark:border-brand-500/10">
                    <span className="text-xs font-bold text-brand-700 dark:text-brand-400 truncate max-w-[150px]">{selectedCustomer.name}</span>
                    <button onClick={() => { setSelectedCustomerId(''); setCustomerSearchTerm(''); }} className="text-[10px] text-red-500 font-bold uppercase">{t('cancel')}</button>
                 </div>
              )}
            </div>

            {/* Red Credit Button - Now side-by-side on wide screens or stacked */}
            <div className="w-full md:w-48 self-end">
              <button
                disabled={cart.length === 0}
                onClick={() => handleCreateSale('CREDIT')}
                className={`w-full py-4 px-2 rounded-2xl font-black flex items-center justify-center gap-2 transition-all active:scale-95 border-2 shadow-sm ${cart.length === 0 ? 'bg-slate-50 text-slate-300 border-slate-100' : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/20'}`}
              >
                <CreditCard className="w-5 h-5" />
                <div className="text-center font-bold">
                    <p className="text-xs">{t('credit_pay')}</p>
                </div>
              </button>
            </div>

          </div>
        </div>

        {/* Cart Panel - Expands to fill vertical */}
        <div className="flex-1 min-h-0 bg-white dark:bg-slate-800 rounded-3xl flex flex-col shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
          <div className="px-5 py-4 bg-slate-50 dark:bg-slate-900/50 flex justify-between items-center border-b border-slate-200 dark:border-slate-700">
             <div className="flex items-center gap-3">
                <h3 className="font-black text-slate-700 dark:text-white uppercase tracking-wider">{t('cart')}</h3>
                <span className="bg-brand-500 text-white text-xs font-bold px-2.5 py-0.5 rounded-full shadow-sm">{cart.length}</span>
             </div>
             {cart.length > 0 && (
                <button onClick={() => setCart([])} className="text-xs text-red-500 hover:text-red-700 font-bold flex items-center gap-1 transition-colors">
                  <Trash2 className="w-3.5 h-3.5" />
                  {lang === 'ar' ? 'إفراغ السلة' : 'Empty Cart'}
                </button>
             )}
          </div>
          
          <div className="flex-1 h-0 overflow-y-auto p-4 space-y-3">
            {cart.map(item => (
              <div key={item.product.id} className="p-4 bg-slate-50 dark:bg-slate-900/40 rounded-2xl flex items-center gap-4 group border border-transparent hover:border-brand-500/10 hover:bg-white dark:hover:bg-slate-700 shadow-sm transition-all">
                <div className="min-w-0 flex-1">
                  <h5 className="text-sm font-bold text-slate-800 dark:text-gray-100 leading-snug line-clamp-2 mb-2">{item.product.name}</h5>
                  <div className="flex items-center gap-3">
                    <div className="flex border border-slate-200 dark:border-slate-600 rounded-xl overflow-hidden bg-white dark:bg-slate-800 shadow-sm">
                        <button onClick={() => item.qty > 1 ? setCart(prev => prev.map(i => i.product.id === item.product.id ? {...i, qty: i.qty - 1} : i)) : removeFromCart(item.product.id)} className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 transition-colors">-</button>
                        <span className="w-10 h-8 flex items-center justify-center text-sm font-black border-x border-slate-200 dark:border-slate-600 dark:text-white">{item.qty}</span>
                        <button onClick={() => addToCart(item.product)} className="w-8 h-8 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 transition-colors">+</button>
                    </div>
                    <div className="text-xs font-bold text-brand-600 dark:text-brand-400">
                        {item.product.sellingPrice} × {item.qty} = <span className="text-sm">{(item.product.sellingPrice * item.qty).toFixed(2)}</span> دج
                    </div>
                  </div>
                </div>
                <button onClick={() => removeFromCart(item.product.id)} className="p-2 text-red-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-all">
                   <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
            {cart.length === 0 && (
              <div className="py-20 text-center flex flex-col items-center gap-4 opacity-20">
                <Barcode className="w-20 h-20" />
                <p className="font-black text-xl uppercase tracking-widest">{t('cart_empty')}</p>
              </div>
            )}
          </div>

          {/* Modern Checkout Section */}
          <div className="p-6 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-200 dark:border-slate-700 space-y-4 shadow-[0_-15px_40px_rgba(0,0,0,0.03)] dark:shadow-none">
             <div className="flex justify-between items-center bg-white dark:bg-slate-800 p-2 rounded-2xl border border-slate-100 dark:border-slate-700/50 shadow-sm">
                <div className="flex items-center gap-2 px-2">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${printReceipt ? 'bg-brand-500/10 text-brand-500' : 'bg-slate-100 dark:bg-slate-700 text-slate-400'}`}>
                        <Printer className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-tighter">{t('receipt_printing')}</span>
                </div>
                <button 
                  onClick={() => setPrintReceipt(!printReceipt)}
                  className={`w-11 h-6 rounded-full relative transition-all duration-300 ${printReceipt ? 'bg-brand-500 shadow-md shadow-brand-500/20' : 'bg-slate-200 dark:bg-slate-700'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-sm transition-all duration-300 ${printReceipt ? 'right-1' : 'right-6'}`} />
                </button>
             </div>

             <div className="flex justify-between items-center px-1">
                <div className="flex flex-col">
                    <span className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-widest">{t('total')}</span>
                    <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-black text-slate-900 dark:text-white font-mono tracking-tighter leading-none">
                            {total.toFixed(2)}
                        </span>
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-500 uppercase">دج</span>
                    </div>
                </div>
                {/* Visual Accent for Total */}
                <div className="w-12 h-12 bg-brand-500/5 dark:bg-brand-500/10 rounded-2xl flex items-center justify-center">
                    <Banknote className="w-6 h-6 text-brand-500 opacity-60" />
                </div>
             </div>

             {/* Final Pay Button - Enhanced Premium Style */}
             <button 
              disabled={cart.length === 0}
              onClick={() => handleCreateSale('CASH')}
              className="w-full bg-brand-500 hover:bg-brand-600 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 text-slate-900 font-black py-4 rounded-2xl shadow-xl shadow-brand-500/20 transition-all flex items-center justify-center gap-3 active:scale-[0.98] group relative overflow-hidden"
             >
               <div className="absolute inset-0 bg-white/10 translate-y-full group-hover:translate-y-0 transition-transform" />
               <CheckCircle className="w-6 h-6" />
               <span className="text-xl uppercase tracking-tight">{t('pay')}</span>
             </button>
          </div>
        </div>
      </div>

      <Modal isOpen={showQuickAddCustomer} onClose={() => setShowQuickAddCustomer(false)} title={t('new_customer')} size="sm">
          <form onSubmit={handleQuickAddCustomer} className="space-y-4">
              <div>
                  <label className="text-[10px] font-bold text-slate-500 mb-1 block uppercase tracking-widest">{lang === 'ar' ? 'رقم الزبون الرقمي' : 'Customer ID'}</label>
                  <input type="number" className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500 font-bold" value={newCustomerNumber} onChange={e => setNewCustomerNumber(e.target.value)} />
              </div>
              <input required type="text" placeholder={t('customer_name')} className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500 font-bold" value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)} />
              <input type="text" placeholder={t('phone')} className="w-full bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 outline-none focus:border-brand-500" value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)} />
              <button type="submit" className="w-full bg-brand-500 hover:bg-brand-600 text-slate-900 font-black py-4 rounded-2xl shadow-lg active:scale-95 transition-all">{t('save')}</button>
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
