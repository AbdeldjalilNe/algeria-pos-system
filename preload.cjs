const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Products & Scaled Search
  getProducts: () => ipcRenderer.invoke('get-products'),
  getProductsPaginated: (params) => ipcRenderer.invoke('get-products-paginated', params),
  getInventorySummary: () => ipcRenderer.invoke('get-inventory-summary'),
  generateUniqueBarcode: () => ipcRenderer.invoke('generate-unique-barcode'),
  getProductByBarcode: (barcode) => ipcRenderer.invoke('get-product-by-barcode', barcode),
  getProductById: (id) => ipcRenderer.invoke('get-product-by-id', id),
  getPinnedProducts: () => ipcRenderer.invoke('get-pinned-products'),
  togglePinProduct: (data) => ipcRenderer.invoke('toggle-pin-product', data),
  promoteStockBatch: (data) => ipcRenderer.invoke('promote-stock-batch', data),
  deleteStockBatch: (data) => ipcRenderer.invoke('delete-stock-batch', data),
  getLowStockAlerts: () => ipcRenderer.invoke('get-low-stock-alerts'),
  getCategories: () => ipcRenderer.invoke('get-categories'),
  createProduct: (data) => ipcRenderer.invoke('create-product', data),
  updateProduct: (data) => ipcRenderer.invoke('update-product', data),
  deleteProduct: (data) => ipcRenderer.invoke('delete-product', data),

  // Product Images (Offline Disk Storage)
  selectProductImage: () => ipcRenderer.invoke('select-product-image'),
  deleteProductImage: (filename) => ipcRenderer.invoke('delete-product-image', filename),

  // Catalog Maintenance (42k Reset Controls)
  getCatalogStats: () => ipcRenderer.invoke('get-catalog-stats'),
  clearUnpricedCatalog: (data) => ipcRenderer.invoke('clear-unpriced-catalog', data),
  clearAllProducts: (data) => ipcRenderer.invoke('clear-all-products', data),

  // Customers & Credit
  getCustomers: () => ipcRenderer.invoke('get-customers'),
  getUsedCustomerNumbers: () => ipcRenderer.invoke('get-used-customer-numbers'),
  createCustomer: (data) => ipcRenderer.invoke('create-customer', data),
  updateCustomer: (data) => ipcRenderer.invoke('update-customer', data),
  deleteCustomer: (data) => ipcRenderer.invoke('delete-customer', data),
  addCreditTransaction: (data) => ipcRenderer.invoke('add-credit-transaction', data),

  // Sales & Reports
  getSales: () => ipcRenderer.invoke('get-sales'),
  getSaleById: (id) => ipcRenderer.invoke('get-sale-by-id', id),
  createSale: (data) => ipcRenderer.invoke('create-sale', data),
  updateSalePayment: (data) => ipcRenderer.invoke('update-sale-payment', data),
  partialReturnSale: (data) => ipcRenderer.invoke('partial-return-sale', data),
  deleteSale: (data) => ipcRenderer.invoke('delete-sale', data),
  getDailyStats: () => ipcRenderer.invoke('get-daily-stats'),
  getDailyZReport: (opts) => ipcRenderer.invoke('get-daily-z-report', opts),
  getWeeklyStats: () => ipcRenderer.invoke('get-weekly-stats'),
  getExtendedReports: () => ipcRenderer.invoke('get-extended-reports'),

  // Suppliers
  getSuppliers: () => ipcRenderer.invoke('get-suppliers'),
  createSupplier: (data) => ipcRenderer.invoke('create-supplier', data),
  updateSupplier: (data) => ipcRenderer.invoke('update-supplier', data),
  deleteSupplier: (data) => ipcRenderer.invoke('delete-supplier', data),
  addPurchase: (data) => ipcRenderer.invoke('add-purchase', data),
  saveSupplierFacture: (data) => ipcRenderer.invoke('save-supplier-facture', data),
  updateSupplierFacture: (data) => ipcRenderer.invoke('update-supplier-facture', data),
  deletePurchase: (data) => ipcRenderer.invoke('delete-purchase', data),

  // Auth & Users
  login: (creds) => ipcRenderer.invoke('login', creds),
  getUsers: () => ipcRenderer.invoke('get-users'),
  createUser: (data) => ipcRenderer.invoke('create-user', data),
  updateUserPassword: (data) => ipcRenderer.invoke('update-user-password', data),
  deleteUser: (id) => ipcRenderer.invoke('delete-user', id),

  // Dual Printers
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  printReceipt: (options) => ipcRenderer.invoke('print-receipt', options),
  printBarcode: (options) => ipcRenderer.invoke('print-barcode', options),

  // Store Settings & Backup / Restore
  getStoreSettings: () => ipcRenderer.invoke('get-store-settings'),
  updateStoreSettings: (data) => ipcRenderer.invoke('update-store-settings', data),
  selectBackupFolder: () => ipcRenderer.invoke('select-backup-folder'),
  backupNow: (folder) => ipcRenderer.invoke('backup-now', folder),
  listBackups: (folder) => ipcRenderer.invoke('list-backups', folder),
  selectBackupFile: () => ipcRenderer.invoke('select-backup-file'),
  restoreBackup: (data) => ipcRenderer.invoke('restore-backup', data),

  // Audit Logs
  getAuditLogs: () => ipcRenderer.invoke('get-audit-logs'),
  createAuditLog: (data) => ipcRenderer.invoke('create-audit-log', data),

  // Standalone MARW Algeria Zakat Calculator (85g Gold / 2.5%)
  getZakatData: () => ipcRenderer.invoke('get-zakat-data'),
  saveZakatSettings: (data) => ipcRenderer.invoke('save-zakat-settings', data),
  saveZakatSnapshot: (data) => ipcRenderer.invoke('save-zakat-snapshot', data),
  toggleZakatSnapshotPaid: (data) => ipcRenderer.invoke('toggle-zakat-snapshot-paid', data),
  deleteZakatSnapshot: (data) => ipcRenderer.invoke('delete-zakat-snapshot', data),

  // Offline Licensing & Activation
  getLicenseStatus: () => ipcRenderer.invoke('get-license-status'),
  activateLicense: (token) => ipcRenderer.invoke('activate-license', token),
  onLicenseStatusChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('license-status-changed', handler);
    return () => ipcRenderer.removeListener('license-status-changed', handler);
  },
});
