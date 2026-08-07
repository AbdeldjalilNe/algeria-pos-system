import { createContext, useContext, useState, useEffect } from 'react';

const AppContext = createContext();

export const AppProvider = ({ children }) => {
  const [lang, setLang] = useState('ar');
  const [theme, setTheme] = useState('light');
  const [user, setUser] = useState(null);
  const [storeSettings, setStoreSettings] = useState({ storeName: 'Dz POS Pro' });
  const [loading, setLoading] = useState(true);

  // Load preferences from local storage or defaults
  useEffect(() => {
    const initApp = async () => {
        try {
            const savedLang = localStorage.getItem('dzpos-lang');
            if (savedLang) setLang(savedLang);
            
            const savedTheme = localStorage.getItem('dzpos-theme');
            if (savedTheme) setTheme(savedTheme);

            const savedUser = localStorage.getItem('dzpos_user');
            if (savedUser) setUser(JSON.parse(savedUser));
            
            if (window.electronAPI) {
                const dbSettings = await window.electronAPI.getStoreSettings();
                if (dbSettings) setStoreSettings(dbSettings);
            }
        } catch (err) {
            console.error('App Init Error:', err);
        } finally {
            setLoading(false);
        }
    };
    
    initApp();
  }, []);

  const login = async (username, password) => {
    if (window.electronAPI) {
        const result = await window.electronAPI.login({ username, password });
        if (result) {
            setUser(result);
            localStorage.setItem('dzpos_user', JSON.stringify(result));
            return true;
        }
    }
    return false;
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem('dzpos_user');
  };

  useEffect(() => {
    // Apply RTL for Arabic
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    localStorage.setItem('dzpos-lang', lang);
  }, [lang]);

  useEffect(() => {
    // Apply Dark mode to the root html element
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('dzpos-theme', theme);
  }, [theme]);

  const toggleLang = () => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));
  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const refreshSettings = async () => {
    if (window.electronAPI) {
        const dbSettings = await window.electronAPI.getStoreSettings();
        if (dbSettings) setStoreSettings(dbSettings);
    }
  };

  const t = (key) => {
    const dict = {
      // Sidebar & Navigation
      'pos': { ar: 'نقطة البيع', en: 'Point of Sale' },
      'inventory': { ar: 'المخزون', en: 'Inventory' },
      'customers': { ar: 'الزبائن والكريدي', en: 'Customers & Credit' },
      'suppliers': { ar: 'الموردون والمشتريات', en: 'Suppliers & Purchases' },
      'reports': { ar: 'التقارير', en: 'Reports' },
      'sales_history': { ar: 'سجل المبيعات', en: 'Sales History' },
      'settings': { ar: 'الإعدادات', en: 'Settings' },
      
      // POS View
      'search_product': { ar: 'ابحث عن منتج بالاسم أو الباركود (F4)...', en: 'Search product by name or barcode (F4)...' },
      'search_product_barcode': { ar: 'ابحث بالاسم أو الباركود (F4)...', en: 'Search by name/barcode (F4)...' },
      'total': { ar: 'الإجمالي', en: 'Total' },
      'subtotal': { ar: 'المجموع الفرعي', en: 'Subtotal' },
      'pay': { ar: 'دفع نقداً (F1)', en: 'Pay Cash (F1)' },
      'credit_pay': { ar: 'كريدي (F3)', en: 'Credit Pay (F3)' },
      'cart_empty': { ar: 'السلة فارغة', en: 'Cart is empty' },
      'select_customer': { ar: 'اختر زبون...', en: 'Select customer...' },
      'receipt_printing': { ar: 'طباعة الفاتورة', en: 'Print Receipt' },
      'sale_id': { ar: 'رقم العملية', en: 'Sale ID' },
      'date': { ar: 'التاريخ', en: 'Date' },
      'payment_method': { ar: 'طريقة الدفع', en: 'Payment Method' },
      'customer': { ar: 'الزبون', en: 'Customer' },
      'cash': { ar: 'نقداً', en: 'Cash' },
      'credit': { ar: 'كريدي', en: 'Credit' },
      'items_count': { ar: 'عدد المنتجات', en: 'Items Count' },
      
      // Inventory View
      'add_product': { ar: 'إضافة منتج', en: 'Add Product' },
      'product_name': { ar: 'اسم المنتج', en: 'Product Name' },
      'barcode': { ar: 'الباركود', en: 'Barcode' },
      'buying_price': { ar: 'سعر الشراء', en: 'Buying Price' },
      'selling_price': { ar: 'سعر البيع', en: 'Selling Price' },
      'stock_qty': { ar: 'الكمية', en: 'Quantity' },
      'alert_limit': { ar: 'تنبيه النقص', en: 'Alert Limit' },
      'actions': { ar: 'الإجراءات', en: 'Actions' },
      'no_products': { ar: 'لا توجد منتجات', en: 'No products found' },

      // Customers View
      'new_customer': { ar: 'إضافة زبون جديد', en: 'Add New Customer' },
      'customer_name': { ar: 'اسم الزبون', en: 'Customer Name' },
      'phone': { ar: 'رقم الهاتف', en: 'Phone Number' },
      'total_debt': { ar: 'إجمالي الديون', en: 'Total Debt' },
      'add_debt': { ar: 'إضافة دين جديد', en: 'Add New Debt' },
      'versement': { ar: 'تسديد دفعة', en: 'Make Payment' },
      'search_customer': { ar: 'ابحث عن زبون...', en: 'Search customer...' },

      // Suppliers View
      'new_supplier': { ar: 'إضافة مورد جديد', en: 'Add New Supplier' },
      'supplier_name': { ar: 'اسم المورد', en: 'Supplier Name' },
      'new_purchase': { ar: 'فاتورة شراء جديدة', en: 'New Purchase Order' },
      'payment_to_supplier': { ar: 'تسديد دفعة للمورد', en: 'Payment to Supplier' },
      'unpaid_purchases': { ar: 'مستحقات غير مدفوعة', en: 'Unpaid Invoices' },

      // Settings
      'store_name': { ar: 'اسم المحل', en: 'Store Name' },
      'printer_type': { ar: 'نوع الطابعة', en: 'Printer Type' },
      'save_settings': { ar: 'حفظ الإعدادات', en: 'Save Settings' },
      'backup_db': { ar: 'نسخة احتياطية', en: 'Backup Database' },

      // Common
      'confirm': { ar: 'تأكيد', en: 'Confirm' },
      'cancel': { ar: 'إلغاء', en: 'Cancel' },
      'delete': { ar: 'حذف', en: 'Delete' },
      'save': { ar: 'حفظ', en: 'Save' },
      'success': { ar: 'تم بنجاح', en: 'Success' },
      'error': { ar: 'خطأ', en: 'Error' },
      'loading': { ar: 'جاري التحميل...', en: 'Loading...' },
      'backup_success': { ar: 'تم عمل نسخة احتياطية بنجاح', en: 'Backup created successfully' },
      'data_management': { ar: 'إدارة البيانات', en: 'Data Management' },
      'backup_now': { ar: 'حفظ نسخة احتياطية الآن', en: 'Backup Now' },
      'top_selling': { ar: 'الأكثر مبيعاً', en: 'Top Selling' },
      'payment_analysis': { ar: 'تحليل طرق الدفع', en: 'Payment Method Analysis' },
      'login': { ar: 'تسجيل الدخول', en: 'Login' },
      'username': { ar: 'اسم المستخدم', en: 'Username' },
      'password': { ar: 'كلمة السر', en: 'Password' },
      'logout': { ar: 'تسجيل الخروج', en: 'Logout' },
      'invalid_login': { ar: 'بيانات الدخول غير صحيحة', en: 'Invalid credentials' },
      'stock': { ar: 'المخزون', en: 'Stock' },
      'cart': { ar: 'السلة', en: 'Cart' },
      
      // Phase 2 Additions
      'expenses': { ar: 'المصاريف العامة', en: 'Expenses' },
      'barcodes': { ar: 'الباركود', en: 'Barcodes' },
      'audit_logs': { ar: 'سجل النشاطات', en: 'Audit Logs' },
      'low_stock': { ar: 'نفاذ المخزون', en: 'Low Stock' },
      'invalid_phone': { ar: 'رقم هاتف غير صحيح (يجب أن يبدأ بـ 05/06/07 للجوال أو 02/03/04 للثابت)', en: 'Invalid phone number (Mobile: 05/06/07, Landline: 02/03/04...)' },
      'insufficient_stock': { ar: 'الكمية المطلوبة غير متوفرة في المخزون', en: 'Insufficient stock available' },
      'payment_exceeds_debt': { ar: 'المبلغ المدفوع أكبر من إجمالي الدين المحدد لهذا الزبون', en: 'Payment exceeds target total debt' },
      'stock_warning': { ar: 'تنبيه: الكمية في المخزون غير كافية', en: 'Warning: Insufficient stock' },
      'proceed_anyway': { ar: 'هل تريد المتابعة رغم ذلك؟ (صلاحية مدير فقط)', en: 'Do you want to proceed anyway? (Admin only)' },
    };
    return dict[key]?.[lang] || key;
  };

  return (
    <AppContext.Provider value={{ 
      lang, setLang, 
      theme, setTheme, 
      user, login, logout,
      storeSettings, refreshSettings,
      t, loading,
      toggleLang, toggleTheme,
      validateAlgerianPhone: (phone) => {
        if (!phone) return false;
        // Algerian format: 0(5|6|7) + 8 digits OR 0(2|3|4) + 7 digits
        const regex = /^0[2-7]\d{7,8}$/;
        return regex.test(phone.replace(/\s/g, ''));
      }
    }}>
      {children}
    </AppContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAppContext = () => useContext(AppContext);
