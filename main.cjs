const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { execSync } = require("node:child_process");
const { PrismaClient } = require("./prisma/client");

// --- ICON DATA ---
const getAppIcon = () => {
    try {
        const paths = [
            path.join(__dirname, 'build', 'icon.png'), // Dev
            path.join(__dirname, 'dist', 'logo.png'), // Prod (bundled by vite)
            path.join(__dirname, 'logo.png')          // Root fallback
        ];
        for (const p of paths) {
            if (fs.existsSync(p)) {
                return nativeImage.createFromPath(p);
            }
        }
        return null;
    } catch (e) {
        return null;
    }
};

// --- SINGLE INSTANCE LOCK ---
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        const windows = BrowserWindow.getAllWindows();
        if (windows.length) {
            if (windows[0].isMinimized()) windows[0].restore();
            windows[0].focus();
        }
    });
}

// --- APP IDENTITY FOR ICON REFRESH ---
app.setAppUserModelId('com.algeriapos.system');

// --- DATABASE RELOCATION ---
const isDev = process.env.NODE_ENV === "development";
const dbPath = isDev 
  ? path.join(__dirname, "prisma", "dev.db")
  : path.join(app.getPath("userData"), "dev.db");

if (!isDev && !fs.existsSync(dbPath)) {
    const bundledDbPath = path.join(process.resourcesPath, "dev.db");
    if (fs.existsSync(bundledDbPath)) {
        fs.copyFileSync(bundledDbPath, dbPath);
    }
}

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: `file:${dbPath}?connection_limit=1&busy_timeout=5000`,
    },
  },
});

async function runMigrations() {
    try {
        await prisma.$queryRawUnsafe(`PRAGMA journal_mode = WAL;`);
        const tableInfo = await prisma.$queryRawUnsafe(`PRAGMA table_info(StoreSettings)`);
        const cols = tableInfo.map(col => col.name);

        if (!cols.includes('autoBackupPath')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN autoBackupPath TEXT`);
        }
        if (!cols.includes('lastBackupDate')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN lastBackupDate DATETIME`);
        }
        if (!cols.includes('firstRunDate')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN firstRunDate DATETIME`);
        }
        if (!cols.includes('receiptPrinter')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN receiptPrinter TEXT NOT NULL DEFAULT ''`);
        }
        if (!cols.includes('barcodePrinter')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN barcodePrinter TEXT NOT NULL DEFAULT ''`);
        }

        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_name_idx ON Product(name)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_description_idx ON Product(description)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_sellingPrice_idx ON Product(sellingPrice)`);
    } catch (err) {
        console.error("Migration failed:", err);
    }
}

async function seedAdmin() {
    try {
        await runMigrations();
        const userCount = await prisma.user.count();
        if (userCount === 0) {
            const username = process.env.INITIAL_ADMIN_USERNAME || "admin";
            const password = process.env.INITIAL_ADMIN_PASSWORD || "1234";
            await prisma.user.create({ data: { username, password, role: "ADMIN" } });
        }
    } catch (err) {}
}
seedAdmin();


ipcMain.handle("login", async (event, { username, password }) => {
    const user = await prisma.user.findUnique({ where: { username } });
    if (user && user.password === password) {
        const { password: _, ...userWithoutPass } = user;
        return userWithoutPass;
    }
    return null;
});

ipcMain.handle("get-users", async () => await prisma.user.findMany({ select: { id: true, username: true, role: true } }));
ipcMain.handle("create-user", async (event, data) => await prisma.user.create({ data }));
ipcMain.handle("update-user-password", async (event, { id, password }) => await prisma.user.update({ where: { id }, data: { password } }));
ipcMain.handle("delete-user", async (event, id) => {
    const adminCount = await prisma.user.count({ where: { role: 'ADMIN' } });
    const userToDelete = await prisma.user.findUnique({ where: { id } });
    if (userToDelete.role === 'ADMIN' && adminCount <= 1) {
        throw new Error('Cannot delete the last admin');
    }
    return await prisma.user.delete({ where: { id } });
});

// --- SETTINGS ---
ipcMain.handle('get-store-settings', async () => {
    let settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
    if (!settings) {
        settings = await prisma.storeSettings.upsert({
            where: { id: 1 },
            update: {},
            create: { id: 1 }
        });
    }
    return settings;
});

ipcMain.handle('update-store-settings', async (event, data) => {
    try {
        const result = await prisma.storeSettings.upsert({
            where: { id: 1 },
            update: data,
            create: { ...data, id: 1 }
        });
        return result;
    } catch (err) {
        console.error("Prisma error in update-store-settings:", err);
        throw err; // Re-throw so the frontend catch block receives it
    }
});


function createWindow() {
  const iconData = getAppIcon();
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: iconData,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (iconData) {
      win.setIcon(iconData);
  }

  if (isDev) {
    win.loadURL("http://localhost:5173");
  } else {
    win.loadFile(path.join(__dirname, "dist", "index.html"));
  }
}

function startAutoBackupDaemon() {
    const doBackup = async () => {
        try {
            const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
            if (settings && settings.autoBackupPath) {
                const fs = require('node:fs');
                if (fs.existsSync(settings.autoBackupPath)) {
                    const dateStr = new Date().toISOString().split('T')[0];
                    const backupFilePath = path.join(settings.autoBackupPath, `backup_dzpos_${dateStr}.db`);
                    
                    // If today's backup doesn't exist, create it. 
                    // This is 100% reliable regardless of what time they open the shop.
                    if (!fs.existsSync(backupFilePath)) {
                        fs.copyFileSync(dbPath, backupFilePath);
                        await prisma.storeSettings.update({
                            where: { id: 1 },
                            data: { lastBackupDate: new Date() }
                        });
                        console.log('Automated backup completed to', backupFilePath);
                    }
                }
            }
        } catch (err) {
            console.error('Auto backup failed', err);
        }
    };
    
    // Check every 30 minutes to be safe
    setInterval(doBackup, 30 * 60 * 1000);
    // Initial check 5 seconds after startup
    setTimeout(doBackup, 5000);
}

app.whenReady().then(() => {
    createWindow();
    startAutoBackupDaemon();
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("get-products", async () => {
    return await prisma.product.findMany({
        take: 100,
        orderBy: [{ sellingPrice: 'desc' }, { name: 'asc' }],
        include: { category: true }
    });
});

// Scaled product query for 42,000+ Algerian catalog articles
ipcMain.handle("get-products-paginated", async (event, params = {}) => {
    const rawSearch = (params.search || '').trim();
    const page = Math.max(1, parseInt(params.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(10, parseInt(params.pageSize, 10) || 50));
    const filter = params.filter || 'all'; // 'all' | 'priced' | 'in_stock' | 'low_stock'
    const withBarcodeOnly = !!params.withBarcodeOnly;

    const conditions = [];
    if (withBarcodeOnly) {
        conditions.push({ barcode: { not: null } }, { barcode: { not: '' } });
    }
    if (filter === 'priced') {
        conditions.push({ sellingPrice: { gt: 0 } });
    } else if (filter === 'in_stock') {
        conditions.push({ stock: { gt: 0 } });
    }

    if (rawSearch) {
        const tokens = rawSearch.split(/\s+/).filter(Boolean).slice(0, 5);
        for (const token of tokens) {
            conditions.push({
                OR: [
                    { name: { contains: token } },
                    { barcode: { contains: token } },
                    { description: { contains: token } }
                ]
            });
        }
    }

    if (filter === 'low_stock') {
        // Only active priced items where stock <= alertStock (SQLite raw for column comparison)
        const likeArg = `%${rawSearch}%`;
        const searchSql = rawSearch ? `AND (name LIKE ? OR barcode LIKE ? OR description LIKE ?)` : '';
        const args = rawSearch ? [likeArg, likeArg, likeArg] : [];
        const countRows = await prisma.$queryRawUnsafe(
            `SELECT COUNT(*) as cnt FROM Product WHERE sellingPrice > 0 AND stock <= alertStock ${searchSql}`,
            ...args
        );
        const total = Number(countRows[0]?.cnt || 0);
        const items = await prisma.$queryRawUnsafe(
            `SELECT id, barcode, name, description, costPrice, sellingPrice, stock, alertStock, categoryId
             FROM Product
             WHERE sellingPrice > 0 AND stock <= alertStock ${searchSql}
             ORDER BY stock ASC, name ASC
             LIMIT ? OFFSET ?`,
            ...args, pageSize, (page - 1) * pageSize
        );
        const [totalCatalog, pricedCount] = await Promise.all([
            prisma.product.count(),
            prisma.product.count({ where: { sellingPrice: { gt: 0 } } })
        ]);
        return {
            items,
            total,
            totalCatalog,
            pricedCount,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(total / pageSize))
        };
    }

    const where = conditions.length > 0 ? { AND: conditions } : {};
    const [items, total, totalCatalog, pricedCount] = await Promise.all([
        prisma.product.findMany({
            where,
            orderBy: [
                { sellingPrice: 'desc' },
                { stock: 'desc' },
                { name: 'asc' }
            ],
            skip: (page - 1) * pageSize,
            take: pageSize
        }),
        prisma.product.count({ where }),
        prisma.product.count(),
        prisma.product.count({ where: { sellingPrice: { gt: 0 } } })
    ]);

    // If user typed an exact barcode, ensure it appears first
    if (rawSearch && page === 1 && !items.some(p => p.barcode === rawSearch)) {
        const exact = await prisma.product.findFirst({
            where: { OR: [{ barcode: rawSearch }, { description: rawSearch }] }
        });
        if (exact) {
            items.unshift(exact);
            if (items.length > pageSize) items.pop();
        }
    }

    return {
        items,
        total,
        totalCatalog,
        pricedCount,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize))
    };
});

// O(log N) exact barcode scan lookup (matches Code Barre OR secondary Référence EAN)
ipcMain.handle("get-product-by-barcode", async (event, rawCode) => {
    const code = (rawCode || '').trim();
    if (!code) return null;
    const byBarcode = await prisma.product.findUnique({ where: { barcode: code } });
    if (byBarcode) return byBarcode;
    return await prisma.product.findFirst({ where: { description: code } });
});

// Fast low-stock alert query (active priced items only, never scans/returns all 42k catalog items)
ipcMain.handle("get-low-stock-alerts", async () => {
    const countRows = await prisma.$queryRawUnsafe(
        `SELECT COUNT(*) as cnt FROM Product WHERE sellingPrice > 0 AND stock <= alertStock`
    );
    const totalCount = Number(countRows[0]?.cnt || 0);
    const items = await prisma.$queryRawUnsafe(
        `SELECT id, name, barcode, stock, alertStock, sellingPrice
         FROM Product
         WHERE sellingPrice > 0 AND stock <= alertStock
         ORDER BY stock ASC, name ASC
         LIMIT 30`
    );
    return {
        totalCount,
        outOfStock: items.filter(p => p.stock <= 0),
        lowStock: items.filter(p => p.stock > 0 && p.stock <= p.alertStock)
    };
});

ipcMain.handle("get-categories", async () => await prisma.category.findMany());
ipcMain.handle("create-product", async (event, data) => await prisma.product.create({ data }));
ipcMain.handle("update-product", async (event, { id, ...data }) => await prisma.product.update({ where: { id }, data }));

// DELETE PRODUCT — supports force delete with cascade
ipcMain.handle("delete-product", async (event, arg) => {
    const id = typeof arg === 'object' ? arg.id : arg;
    const force = typeof arg === 'object' ? arg.force : false;
    const userId = typeof arg === 'object' ? arg.userId : null;
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) return false;

    if (force) {
        await prisma.$transaction(async (tx) => {
            await tx.saleItem.deleteMany({ where: { productId: id } });
            await tx.product.delete({ where: { id } });
        });
    } else {
        const hasItems = await prisma.saleItem.count({ where: { productId: id } });
        if (hasItems > 0) {
            throw new Error('هذا المنتج مرتبط بمبيعات. استخدم الحذف القسري لمسح السجل.');
        }
        await prisma.product.delete({ where: { id } });
    }

    // Log the action in Arabic
    await prisma.auditLog.create({
        data: {
            action: 'DELETE_PRODUCT',
            details: `حذف المنتج: ${product.name} (ID: ${id})${force ? ' - حذف قسري' : ''}`,
            userId: userId
        }
    });

    return true;
});

// GET CUSTOMERS — enriched with totalDebt calculation
ipcMain.handle("get-customers", async () => {
    const customers = await prisma.customer.findMany({ include: { debts: true } });
    return customers.map(c => {
        const totalDebt = c.debts.reduce((sum, d) => d.type === 'DEBT' ? sum + d.amount : sum - d.amount, 0);
        return { ...c, totalDebt: Math.max(0, totalDebt) };
    });
});
ipcMain.handle("get-used-customer-numbers", async () => (await prisma.customer.findMany({ select: { customerNumber: true } })).map(c => c.customerNumber));
ipcMain.handle("create-customer", async (event, data) => {
    const ALGERIAN_PHONE_REGEX = /^0[2-7]\d{7,8}$/;
    if (data.phone && !ALGERIAN_PHONE_REGEX.test(data.phone.replace(/\s/g, ''))) {
        throw new Error('رقم الهاتف غير صحيح. يجب أن يتكون من 9 أرقام للثابت أو 10 أرقام للجوال ويبدأ بـ 02، 03، 04، 05، 06، أو 07.');
    }
    return await prisma.customer.create({ data });
});

ipcMain.handle("add-credit-transaction", async (event, data) => {
    if (data.type === 'PAYMENT') {
        const customer = await prisma.customer.findUnique({ where: { id: data.customerId }, include: { debts: true } });
        const currentDebt = customer.debts.reduce((sum, d) => d.type === 'DEBT' ? sum + d.amount : sum - d.amount, 0);
        if (data.amount > currentDebt) {
            throw new Error(`المبلغ المدفوع (${data.amount}) يتجاوز إجمالي الدين الحالي للزبون (${currentDebt})`);
        }
    }
    return await prisma.creditDebt.create({ data });
});

// DELETE CUSTOMER — supports force delete with cascade
ipcMain.handle("delete-customer", async (event, arg) => {
    const id = typeof arg === 'object' ? arg.id : arg;
    const force = typeof arg === 'object' ? arg.force : false;
    const userId = typeof arg === 'object' ? arg.userId : null;
    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) return false;

    if (force) {
        await prisma.$transaction(async (tx) => {
            await tx.creditDebt.deleteMany({ where: { customerId: id } });
            // Remove customer link from sales (don't delete sales, just unlink)
            await tx.sale.updateMany({ where: { customerId: id }, data: { customerId: null } });
            await tx.customer.delete({ where: { id } });
        });
    } else {
        const hasSales = await prisma.sale.count({ where: { customerId: id } });
        const hasDebts = await prisma.creditDebt.count({ where: { customerId: id } });
        if (hasSales > 0 || hasDebts > 0) {
            throw new Error('هذا الزبون مرتبط بمبيعات أو ديون. استخدم الحذف القسري لمسح السجل.');
        }
        await prisma.customer.delete({ where: { id } });
    }

    // Log the action in Arabic
    await prisma.auditLog.create({
        data: {
            action: 'DELETE_CUSTOMER',
            details: `حذف الزبون: ${customer.name} (ID: ${id})${force ? ' - حذف قسري' : ''}`,
            userId: userId
        }
    });

    return true;
});

ipcMain.handle("get-sales", async () => await prisma.sale.findMany({ include: { customer: true, items: { include: { product: true } } }, orderBy: { createdAt: "desc" } }));

// CREATE SALE — auto-registers credit debt when payment is CREDIT
ipcMain.handle("create-sale", async (event, data) => {
    return await prisma.$transaction(async (tx) => {
        const sale = await tx.sale.create({
            data: {
                totalAmount: data.totalAmount, paidAmount: data.paidAmount, paymentType: data.paymentType, customerId: data.customerId,
                items: { create: data.items.map(i => ({ productId: i.product.id, quantity: i.qty, unitPrice: i.product.sellingPrice, subtotal: i.qty * i.product.sellingPrice })) }
            },
            include: { items: { include: { product: true } }, customer: true }
        });
        
        for (const item of data.items) {
            const prod = await tx.product.findUnique({ where: { id: item.product.id }, select: { stock: true } });
            if (prod && prod.stock > 0) {
                const nextStock = Math.max(0, prod.stock - item.qty);
                await tx.product.update({ where: { id: item.product.id }, data: { stock: nextStock } });
            }
        }
        
        // Auto-register credit debt if payment type is CREDIT
        if (data.paymentType === 'CREDIT' && data.customerId) {
            await tx.creditDebt.create({
                data: {
                    customerId: data.customerId,
                    amount: data.totalAmount,
                    type: 'DEBT',
                    note: `Facture #${sale.id}`
                }
            });
        }
        
        return sale;
    });
});

// DELETE SALE — supports stock restore and debt correction
ipcMain.handle("delete-sale", async (event, arg) => {
    const saleId = typeof arg === 'object' ? arg.saleId : arg;
    const userId = typeof arg === 'object' ? arg.userId : null;
    const options = typeof arg === 'object' ? (arg.options || {}) : {};
    
    const sale = await prisma.sale.findUnique({
        where: { id: saleId },
        include: { items: true }
    });
    if (!sale) throw new Error('الفاتورة غير موجودة');
    
    await prisma.$transaction(async (tx) => {
        // Restore stock if requested
        if (options.restoreStock) {
            for (const item of sale.items) {
                await tx.product.updateMany({
                    where: { id: item.productId },
                    data: { stock: { increment: item.quantity } }
                });
            }
        }
        
        // Fix debt if it was a credit sale and requested
        if (options.fixDebt && sale.paymentType === 'CREDIT' && sale.customerId) {
            // Find and delete the auto-created debt for this sale
            const debts = await tx.creditDebt.findMany({
                where: {
                    customerId: sale.customerId,
                    amount: sale.totalAmount,
                    type: 'DEBT',
                    note: { contains: `#${sale.id}` }
                }
            });
            if (debts.length > 0) {
                await tx.creditDebt.delete({ where: { id: debts[0].id } });
            }
        }
        
        // Delete sale items then sale
        await tx.saleItem.deleteMany({ where: { saleId } });
        await tx.sale.delete({ where: { id: saleId } });
    });
    
    // Log the action in Arabic
    const detailList = [];
    if (options.restoreStock) detailList.push("إرجاع السلع للمخزون");
    if (options.fixDebt) detailList.push("تعديل الديون");
    const detailStr = detailList.length > 0 ? ` (${detailList.join(" و ")})` : "";

    await prisma.auditLog.create({
        data: {
            action: 'DELETE_SALE',
            details: `حذف الفاتورة رقم #${saleId}${detailStr}`,
            userId: userId
        }
    });
    
    return true;
});

ipcMain.handle("select-backup-folder", async () => {
    const { filePaths } = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (filePaths && filePaths.length > 0) {
        return filePaths[0];
    }
    return null;
});
ipcMain.handle("get-daily-stats", async () => {
    const start = new Date(); start.setHours(0,0,0,0);
    const sales = await prisma.sale.findMany({
        where: { createdAt: { gte: start } },
        include: { items: { include: { product: true } } }
    });
    const totalRevenue = sales.reduce((sum, s) => sum + s.paidAmount, 0);
    const grossProfit = sales.reduce((sum, s) => {
        return sum + s.items.reduce((itemSum, item) => {
            const cost = item.product ? item.product.costPrice : 0;
            return itemSum + ((item.unitPrice - cost) * item.quantity);
        }, 0);
    }, 0);
    
    const allDebts = await prisma.creditDebt.findMany();
    const totalUnpaidCredit = allDebts.reduce((sum, d) => {
        return d.type === 'DEBT' ? sum + d.amount : sum - d.amount;
    }, 0);
    return { totalRevenue, totalProfit: grossProfit, totalUnpaidCredit: Math.max(0, totalUnpaidCredit) };
});
ipcMain.handle("get-weekly-stats", async () => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        const start = new Date(date); start.setHours(0, 0, 0, 0);
        const end = new Date(date); end.setHours(23, 59, 59, 999);
        const sales = await prisma.sale.findMany({
            where: { createdAt: { gte: start, lte: end } }
        });
        const total = sales.reduce((sum, s) => sum + s.totalAmount, 0);
        days.push({ dayIndex: date.getDay(), date: date.toISOString().split('T')[0], value: total });
    }
    return days;
});
ipcMain.handle("get-extended-reports", async () => {
    const saleItems = await prisma.saleItem.findMany({
        include: { product: true }
    });
    const productMap = new Map();
    for (const item of saleItems) {
        if (!item.product) continue;
        const key = item.product.id;
        const existing = productMap.get(key);
        if (existing) {
            existing.value += item.quantity;
        } else {
            productMap.set(key, {
                name: item.product.name,
                value: item.quantity,
                product: item.product
            });
        }
    }
    const topProducts = Array.from(productMap.values())
        .sort((a, b) => b.value - a.value)
        .slice(0, 8);

    const allSales = await prisma.sale.findMany();
    let cashTotal = 0;
    let creditTotal = 0;
    for (const sale of allSales) {
        if (sale.paymentType === 'CREDIT') {
            creditTotal += sale.totalAmount;
        } else {
            cashTotal += sale.totalAmount;
        }
    }
    const paymentMethods = [
        { key: 'cash', value: cashTotal },
        { key: 'credit', value: creditTotal }
    ];

    return { topProducts, paymentMethods };
});

// GET SUPPLIERS — includes purchases for history display
ipcMain.handle("get-suppliers", async () => await prisma.supplier.findMany({ include: { purchases: { orderBy: { createdAt: 'desc' } } } }));
ipcMain.handle("create-supplier", async (event, data) => await prisma.supplier.create({ data }));
ipcMain.handle("add-purchase", async (event, data) => await prisma.purchase.create({ data }));

// DELETE SUPPLIER — supports force delete with cascade
ipcMain.handle("delete-supplier", async (event, arg) => {
    const id = typeof arg === 'object' ? arg.id : arg;
    const force = typeof arg === 'object' ? arg.force : false;
    const userId = typeof arg === 'object' ? arg.userId : null;
    const supplier = await prisma.supplier.findUnique({ where: { id } });
    if (!supplier) return false;

    if (force) {
        await prisma.$transaction(async (tx) => {
            await tx.purchase.deleteMany({ where: { supplierId: id } });
            await tx.supplier.delete({ where: { id } });
        });
    } else {
        const hasPurchases = await prisma.purchase.count({ where: { supplierId: id } });
        if (hasPurchases > 0) {
            throw new Error('هذا المورد مرتبط بفواتير شراء. استخدم الحذف القسري لمسح السجل.');
        }
        await prisma.supplier.delete({ where: { id } });
    }

    await prisma.auditLog.create({
        data: {
            action: 'DELETE_SUPPLIER',
            details: `حذف المورد: ${supplier.name}${force ? ' (مع حذف سجل المشتريات)' : ''}`,
            userId: userId
        }
    });

    return true;
});

ipcMain.handle("get-printers", async (event) => {
    try {
        return await event.sender.getPrintersAsync();
    } catch {
        return [];
    }
});

ipcMain.handle("print-receipt", async (event, arg) => {
    const opts = typeof arg === 'string' ? { deviceName: arg } : (arg || {});
    const deviceName = opts.deviceName ? String(opts.deviceName).trim() : '';
    const printOpts = {
        silent: true,
        printBackground: true,
        color: false,
        margins: { marginType: 'none' },
        landscape: false,
        header: '',
        footer: '',
        usePrinterDefaultPageSize: true
    };
    if (deviceName) {
        printOpts.deviceName = deviceName;
    }
    return new Promise((resolve) => {
        event.sender.print(printOpts, (success, failureReason) => {
            resolve({ success, reason: failureReason });
        });
    });
});

ipcMain.handle("print-barcode", async (event, arg) => {
    const opts = typeof arg === 'string' ? { deviceName: arg } : (arg || {});
    const deviceName = opts.deviceName ? String(opts.deviceName).trim() : '';
    const copies = Math.max(1, Math.min(100, parseInt(opts.copies, 10) || 1));
    const widthMm = parseFloat(opts.widthMm) || 40;
    const heightMm = parseFloat(opts.heightMm) || 30;
    const printOpts = {
        silent: true,
        printBackground: true,
        color: false,
        margins: { marginType: 'none' },
        landscape: false,
        copies,
        header: '',
        footer: '',
        pageSize: {
            width: Math.round(widthMm * 1000),
            height: Math.round(heightMm * 1000)
        }
    };
    if (deviceName) {
        printOpts.deviceName = deviceName;
    }
    return new Promise((resolve) => {
        event.sender.print(printOpts, (success, failureReason) => {
            resolve({ success, reason: failureReason });
        });
    });
});

// Audit Logs
ipcMain.handle("get-audit-logs", async () => {
    return await prisma.auditLog.findMany({
        include: { user: { select: { username: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500
    });
});
ipcMain.handle("create-audit-log", async (event, data) => await prisma.auditLog.create({ data }));

