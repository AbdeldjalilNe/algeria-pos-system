import { createContext, useContext, useState, useEffect } from 'react';

const AppContext = createContext();

const SUPPORTED_LANGS = ['ar', 'fr', 'en'];

const DICT = {
  // Sidebar & Navigation
  pos: { ar: 'نقطة البيع', fr: 'Caisse (POS)', en: 'Point of Sale' },
  inventory: { ar: 'المخزون والمنتجات', fr: 'Stock & Articles', en: 'Inventory' },
  customers: { ar: 'الزبائن والكريدي', fr: 'Clients & Crédit', en: 'Customers & Credit' },
  suppliers: { ar: 'الموردون والمشتريات', fr: 'Fournisseurs & Achats', en: 'Suppliers & Purchases' },
  reports: { ar: 'التقارير', fr: 'Rapports', en: 'Reports' },
  zakat: { ar: 'حاسبة الزكاة', fr: 'Zakat (2,5%)', en: 'Zakat Calculator' },
  sales_history: { ar: 'سجل المبيعات', fr: 'Historique des ventes', en: 'Sales History' },
  settings: { ar: 'الإعدادات', fr: 'Paramètres', en: 'Settings' },
  barcodes: { ar: 'طباعة الباركود', fr: 'Étiquettes Code-barres', en: 'Barcodes' },
  audit_logs: { ar: 'سجل النشاطات', fr: 'Journal d’activité', en: 'Audit Logs' },

  // POS View
  search_product: {
    ar: 'ابحث عن منتج بالاسم أو الباركود (F4)...',
    fr: 'Rechercher par nom ou code-barres (F4)...',
    en: 'Search product by name or barcode (F4)...',
  },
  search_product_barcode: {
    ar: 'امسح الباركود أو ابحث بالاسم (F4)...',
    fr: 'Scanner code-barres ou rechercher (F4)...',
    en: 'Scan barcode or search by name (F4)...',
  },
  total: { ar: 'الإجمالي', fr: 'Total', en: 'Total' },
  subtotal: { ar: 'المجموع الفرعي', fr: 'Sous-total', en: 'Subtotal' },
  pay: { ar: 'دفع نقداً (F1)', fr: 'Encaisser Espèces (F1)', en: 'Pay Cash (F1)' },
  credit_pay: { ar: 'كريدي (F3)', fr: 'Crédit (F3)', en: 'Credit Pay (F3)' },
  cart_empty: { ar: 'السلة فارغة', fr: 'Panier vide', en: 'Cart is empty' },
  select_customer: { ar: 'اختر زبون...', fr: 'Choisir un client...', en: 'Select customer...' },
  receipt_printing: { ar: 'طباعة التذكرة تلقائياً', fr: 'Imprimer le ticket', en: 'Print Receipt' },
  sale_id: { ar: 'رقم العملية', fr: 'N° Vente', en: 'Sale ID' },
  date: { ar: 'التاريخ', fr: 'Date', en: 'Date' },
  payment_method: { ar: 'طريقة الدفع', fr: 'Paiement', en: 'Payment Method' },
  customer: { ar: 'الزبون', fr: 'Client', en: 'Customer' },
  cash: { ar: 'نقداً', fr: 'Espèces', en: 'Cash' },
  credit: { ar: 'كريدي', fr: 'Crédit', en: 'Credit' },
  items_count: { ar: 'عدد المنتجات', fr: 'Articles', en: 'Items Count' },

  // Inventory View
  add_product: { ar: 'إضافة منتج', fr: 'Ajouter un article', en: 'Add Product' },
  product_name: { ar: 'اسم المنتج', fr: 'Désignation', en: 'Product Name' },
  barcode: { ar: 'الباركود', fr: 'Code-barres', en: 'Barcode' },
  buying_price: { ar: 'سعر الشراء', fr: 'Prix d’achat', en: 'Buying Price' },
  selling_price: { ar: 'سعر البيع', fr: 'Prix de vente', en: 'Selling Price' },
  stock_qty: { ar: 'الكمية', fr: 'Quantité', en: 'Quantity' },
  alert_limit: { ar: 'تنبيه النقص', fr: 'Seuil d’alerte', en: 'Alert Limit' },
  actions: { ar: 'الإجراءات', fr: 'Actions', en: 'Actions' },
  no_products: { ar: 'لا توجد منتجات', fr: 'Aucun article trouvé', en: 'No products found' },

  // Customers View
  new_customer: { ar: 'إضافة زبون جديد', fr: 'Nouveau client', en: 'Add New Customer' },
  customer_name: { ar: 'اسم الزبون', fr: 'Nom du client', en: 'Customer Name' },
  phone: { ar: 'رقم الهاتف', fr: 'Téléphone', en: 'Phone Number' },
  total_debt: { ar: 'إجمالي الديون', fr: 'Dette totale', en: 'Total Debt' },
  add_debt: { ar: 'إضافة دين جديد', fr: 'Ajouter crédit', en: 'Add New Debt' },
  versement: { ar: 'تسديد دفعة', fr: 'Versement', en: 'Make Payment' },
  search_customer: { ar: 'ابحث عن زبون...', fr: 'Rechercher un client...', en: 'Search customer...' },

  // Suppliers View
  new_supplier: { ar: 'إضافة مورد جديد', fr: 'Nouveau fournisseur', en: 'Add New Supplier' },
  supplier_name: { ar: 'اسم المورد', fr: 'Nom du fournisseur', en: 'Supplier Name' },
  new_purchase: { ar: 'فاتورة شراء جديدة', fr: 'Nouvel achat (BL)', en: 'New Purchase Order' },
  payment_to_supplier: { ar: 'تسديد دفعة للمورد', fr: 'Versement fournisseur', en: 'Payment to Supplier' },
  unpaid_purchases: { ar: 'مستحقات غير مدفوعة', fr: 'Reste à payer', en: 'Unpaid Invoices' },

  // Settings
  store_name: { ar: 'اسم المحل', fr: 'Nom du magasin', en: 'Store Name' },
  printer_type: { ar: 'عرض ورق التذكرة', fr: 'Largeur du papier ticket', en: 'Receipt Paper Width' },
  receipt_printer: { ar: 'طابعة الفواتير (80mm / 58mm)', fr: 'Imprimante Tickets (80mm / 58mm)', en: 'Receipt Printer (80mm / 58mm)' },
  barcode_printer: { ar: 'طابعة ملصقات الباركود (40×30mm)', fr: 'Imprimante Code-barres (40×30mm)', en: 'Barcode Label Printer (40×30mm)' },
  save_settings: { ar: 'حفظ الإعدادات', fr: 'Enregistrer les paramètres', en: 'Save Settings' },
  backup_db: { ar: 'نسخة احتياطية', fr: 'Sauvegarde BDD', en: 'Backup Database' },

  // Common
  confirm: { ar: 'تأكيد', fr: 'Confirmer', en: 'Confirm' },
  cancel: { ar: 'إلغاء', fr: 'Annuler', en: 'Cancel' },
  delete: { ar: 'حذف', fr: 'Supprimer', en: 'Delete' },
  save: { ar: 'حفظ', fr: 'Enregistrer', en: 'Save' },
  success: { ar: 'تم بنجاح', fr: 'Succès', en: 'Success' },
  error: { ar: 'خطأ', fr: 'Erreur', en: 'Error' },
  loading: { ar: 'جاري التحميل...', fr: 'Chargement...', en: 'Loading...' },
  backup_success: { ar: 'تم عمل نسخة احتياطية بنجاح', fr: 'Sauvegarde effectuée avec succès', en: 'Backup created successfully' },
  data_management: { ar: 'إدارة البيانات', fr: 'Gestion des données', en: 'Data Management' },
  backup_now: { ar: 'حفظ نسخة احتياطية الآن', fr: 'Sauvegarder maintenant', en: 'Backup Now' },
  top_selling: { ar: 'الأكثر مبيعاً', fr: 'Meilleures ventes', en: 'Top Selling' },
  payment_analysis: { ar: 'تحليل طرق الدفع', fr: 'Répartition des paiements', en: 'Payment Method Analysis' },
  login: { ar: 'تسجيل الدخول', fr: 'Connexion', en: 'Login' },
  username: { ar: 'اسم المستخدم', fr: 'Nom d’utilisateur', en: 'Username' },
  password: { ar: 'كلمة السر', fr: 'Mot de passe', en: 'Password' },
  logout: { ar: 'تسجيل الخروج', fr: 'Déconnexion', en: 'Logout' },
  invalid_login: { ar: 'بيانات الدخول غير صحيحة', fr: 'Identifiants incorrects', en: 'Invalid credentials' },
  stock: { ar: 'المخزون', fr: 'Stock', en: 'Stock' },
  cart: { ar: 'السلة', fr: 'Panier', en: 'Cart' },
  low_stock: { ar: 'تنبيهات المخزون', fr: 'Alertes de stock', en: 'Low Stock' },
  invalid_phone: {
    ar: 'رقم هاتف غير صحيح (يجب أن يبدأ بـ 05/06/07 للجوال أو 02/03/04 للثابت)',
    fr: 'Numéro invalide (Mobile : 05/06/07 — Fixe : 02/03/04)',
    en: 'Invalid phone number (Mobile: 05/06/07, Landline: 02/03/04...)',
  },
  insufficient_stock: { ar: 'الكمية المطلوبة غير متوفرة في المخزون', fr: 'Stock insuffisant', en: 'Insufficient stock available' },
  payment_exceeds_debt: {
    ar: 'المبلغ المدفوع أكبر من إجمالي الدين المحدد لهذا الزبون',
    fr: 'Le montant dépasse la dette totale du client',
    en: 'Payment exceeds target total debt',
  },
  stock_warning: { ar: 'تنبيه: الكمية في المخزون غير كافية', fr: 'Attention : stock insuffisant', en: 'Warning: Insufficient stock' },
  proceed_anyway: {
    ar: 'هل تريد المتابعة رغم ذلك؟ (صلاحية مدير فقط)',
    fr: 'Voulez-vous continuer quand même ? (Admin uniquement)',
    en: 'Do you want to proceed anyway? (Admin only)',
  },
};

export const AppProvider = ({ children }) => {
  const [lang, setLangState] = useState('fr');
  const [theme, setTheme] = useState('light');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('dzpos-sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [user, setUser] = useState(null);
  const [licenseStatus, setLicenseStatus] = useState(null);
  const [storeSettings, setStoreSettings] = useState({
    storeName: 'Dz POS Pro',
    printerType: '80mm',
    receiptPrinter: '',
    barcodePrinter: '',
  });
  const [loading, setLoading] = useState(true);

  const setLang = (nextLang) => {
    if (SUPPORTED_LANGS.includes(nextLang)) {
      setLangState(nextLang);
    }
  };

  useEffect(() => {
    const initApp = async () => {
      try {
        const savedLang = localStorage.getItem('dzpos-lang');
        if (savedLang && SUPPORTED_LANGS.includes(savedLang)) {
          setLangState(savedLang);
        }

        const savedTheme = localStorage.getItem('dzpos-theme');
        if (savedTheme) setTheme(savedTheme);

        const savedUser = localStorage.getItem('dzpos_user');
        if (savedUser) setUser(JSON.parse(savedUser));

        if (window.electronAPI) {
          const [dbSettings, lic] = await Promise.all([
            window.electronAPI.getStoreSettings(),
            window.electronAPI.getLicenseStatus ? window.electronAPI.getLicenseStatus() : Promise.resolve(null),
          ]);
          if (dbSettings) setStoreSettings(dbSettings);
          if (lic) setLicenseStatus(lic);
        }
      } catch (err) {
        console.error('App Init Error:', err);
      } finally {
        setLoading(false);
      }
    };

    initApp();

    const unsubscribeLicense = window.electronAPI?.onLicenseStatusChanged
      ? window.electronAPI.onLicenseStatusChanged((nextStatus) => {
          if (nextStatus) setLicenseStatus(nextStatus);
        })
      : () => {};

    return () => {
      unsubscribeLicense();
    };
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
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    localStorage.setItem('dzpos-lang', lang);
  }, [lang]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('dzpos-theme', theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('dzpos-sidebar-collapsed', String(sidebarCollapsed));
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  const toggleSidebar = () => setSidebarCollapsed((prev) => !prev);

  const toggleLang = () => {
    setLangState((prev) => {
      const idx = SUPPORTED_LANGS.indexOf(prev);
      return SUPPORTED_LANGS[(idx + 1) % SUPPORTED_LANGS.length];
    });
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const refreshSettings = async () => {
    if (window.electronAPI) {
      const dbSettings = await window.electronAPI.getStoreSettings();
      if (dbSettings) setStoreSettings(dbSettings);
    }
  };

  const refreshLicenseStatus = async () => {
    if (window.electronAPI?.getLicenseStatus) {
      const lic = await window.electronAPI.getLicenseStatus();
      if (lic) setLicenseStatus(lic);
      return lic;
    }
    return null;
  };

  const activateLicense = async (rawToken) => {
    if (!window.electronAPI?.activateLicense) {
      return { success: false, message: 'Electron API unavailable' };
    }
    const res = await window.electronAPI.activateLicense(rawToken);
    if (res?.status) {
      setLicenseStatus(res.status);
    }
    return res;
  };

  const t = (key) => DICT[key]?.[lang] || DICT[key]?.fr || DICT[key]?.en || key;
  const tr = (ar, fr, en) => (lang === 'ar' ? ar : lang === 'fr' ? fr : en);
  const currency = lang === 'ar' ? 'دج' : lang === 'fr' ? 'DA' : 'DZD';
  const locale = lang === 'ar' ? 'ar-DZ' : lang === 'fr' ? 'fr-DZ' : 'en-US';

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        theme,
        setTheme,
        user,
        login,
        logout,
        storeSettings,
        refreshSettings,
        licenseStatus,
        refreshLicenseStatus,
        activateLicense,
        t,
        tr,
        currency,
        locale,
        loading,
        toggleLang,
        toggleTheme,
        sidebarCollapsed,
        setSidebarCollapsed,
        toggleSidebar,
        validateAlgerianPhone: (phone) => {
          if (!phone) return false;
          const regex = /^0[2-7]\d{7,8}$/;
          return regex.test(phone.replace(/\s/g, ''));
        },
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAppContext = () => useContext(AppContext);
