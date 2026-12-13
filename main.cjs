const { app, BrowserWindow, Menu, ipcMain, dialog, nativeImage, protocol } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { PrismaClient } = require("./prisma/client");
const license = require("./license.cjs");

// License IPC gate: when the 50h evaluation expires (or is tampered), block all
// business IPC channels while keeping license status & activation always reachable.
const LICENSE_EXEMPT_CHANNELS = new Set([
    "get-license-status",
    "activate-license",
    "get-store-settings",
]);
const _origIpcHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => {
    return _origIpcHandle(channel, async (event, ...args) => {
        if (!LICENSE_EXEMPT_CHANNELS.has(channel) && license.isAppLocked()) {
            throw new Error("LICENSE_LOCKED");
        }
        return await listener(event, ...args);
    });
};

// Register custom offline image protocol before app is ready
protocol.registerSchemesAsPrivileged([
    {
        scheme: "pos-img",
        privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            bypassCSP: true,
        },
    },
]);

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
    process.exit(0);
}

app.on('second-instance', () => {
    const windows = BrowserWindow.getAllWindows();
    if (windows.length) {
        if (windows[0].isMinimized()) windows[0].restore();
        windows[0].focus();
    }
});

// --- APP IDENTITY FOR ICON REFRESH ---
app.setAppUserModelId('com.algeriapos.system');

// --- DATABASE & PRODUCT IMAGES RELOCATION ---
const isDev = process.env.NODE_ENV === "development";
const dbPath = isDev 
  ? path.join(__dirname, "prisma", "dev.db")
  : path.join(app.getPath("userData"), "dev.db");
const imagesDir = isDev
  ? path.join(__dirname, "prisma", "product-images")
  : path.join(app.getPath("userData"), "product-images");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
fs.mkdirSync(imagesDir, { recursive: true });

// Never overwrite an existing client database on updates; only seed on a brand-new install.
// runMigrations() safely creates any new tables/columns (FIFO batches, Zakat, etc.) in place.
const bundledDbPath = path.join(process.resourcesPath, "dev.db");
if (!isDev && !fs.existsSync(dbPath) && fs.existsSync(bundledDbPath)) {
    try {
        fs.copyFileSync(bundledDbPath, dbPath);
    } catch (seedErr) {
        console.error("Initial DB copy error:", seedErr);
    }
}

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: `file:${dbPath}?connection_limit=1&busy_timeout=5000`,
    },
  },
});

function safeRemoveImageFile(filename) {
    if (!filename) return;
    try {
        const cleanName = path.basename(String(filename));
        const full = path.join(imagesDir, cleanName);
        if (fs.existsSync(full)) fs.unlinkSync(full);
    } catch (err) {
        console.error("Failed to remove image file:", err);
    }
}

// Normalize barcode scans from USB HID scanners when Windows is set to French (AZERTY) or Arabic layouts
const AZERTY_DIGIT_MAP = {
    "&": "1",
    "é": "2",
    "É": "2",
    "\"": "3",
    "'": "4",
    "(": "5",
    "-": "6",
    "§": "6",
    "è": "7",
    "È": "7",
    "_": "8",
    "!": "8",
    "ç": "9",
    "Ç": "9",
    "à": "0",
    "À": "0",
};
const PURE_AZERTY_BARCODE_RE = /^[0-9&éÉ"'(\-§èÈ_!çÇàÀ]+$/;
const HAS_AZERTY_SYMBOL_RE = /[&éÉ"'(\-§èÈ_!çÇàÀ]/;

function normalizeScannedBarcode(raw, minLengthForAzerty = 1) {
    if (raw === null || raw === undefined) return "";
    let str = String(raw).replace(/[\r\n]+/g, "").trim();
    if (!str) return "";

    str = str
        .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
        .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06F0));

    if (
        str.length >= minLengthForAzerty &&
        PURE_AZERTY_BARCODE_RE.test(str) &&
        HAS_AZERTY_SYMBOL_RE.test(str)
    ) {
        let mapped = "";
        for (const ch of str) {
            mapped += AZERTY_DIGIT_MAP[ch] ?? ch;
        }
        return mapped;
    }

    return str;
}

async function runMigrations() {
    try {
        await prisma.$queryRawUnsafe(`PRAGMA journal_mode = WAL;`);
        const tableInfo = await prisma.$queryRawUnsafe(`PRAGMA table_info(StoreSettings)`);
        const cols = tableInfo.map(col => col.name);

        if (!cols.includes('autoBackupPath')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN autoBackupPath TEXT`);
        }
        if (!cols.includes('backupIntervalMinutes')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE StoreSettings ADD COLUMN backupIntervalMinutes INTEGER NOT NULL DEFAULT 60`);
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

        const prodInfo = await prisma.$queryRawUnsafe(`PRAGMA table_info(Product)`);
        const prodCols = prodInfo.map(col => col.name);
        if (!prodCols.includes('imagePath')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN imagePath TEXT`);
        }
        if (!prodCols.includes('isPinned')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN isPinned INTEGER NOT NULL DEFAULT 0`);
        }
        if (!prodCols.includes('discountType')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN discountType TEXT`);
        }
        if (!prodCols.includes('discountValue')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Product ADD COLUMN discountValue REAL NOT NULL DEFAULT 0`);
        }

        const purchaseInfo = await prisma.$queryRawUnsafe(`PRAGMA table_info(Purchase)`);
        const purchaseCols = purchaseInfo.map(col => col.name);
        if (purchaseCols.length > 0 && !purchaseCols.includes('paperTotal')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Purchase ADD COLUMN paperTotal REAL`);
        }
        if (purchaseCols.length > 0 && !purchaseCols.includes('discount')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Purchase ADD COLUMN discount REAL NOT NULL DEFAULT 0`);
        }
        if (purchaseCols.length > 0 && !purchaseCols.includes('updateStock')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE Purchase ADD COLUMN updateStock INTEGER NOT NULL DEFAULT 1`);
        }

        await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "PurchaseItem" (
                "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                "purchaseId" INTEGER NOT NULL,
                "productId" INTEGER,
                "productName" TEXT NOT NULL,
                "barcode" TEXT,
                "mode" TEXT NOT NULL DEFAULT 'UNIT',
                "quantity" REAL NOT NULL,
                "unitsPerPack" REAL NOT NULL DEFAULT 1,
                "totalUnits" REAL NOT NULL,
                "previousCostPrice" REAL NOT NULL DEFAULT 0,
                "invoiceUnitCost" REAL NOT NULL DEFAULT 0,
                "invoiceLinePrice" REAL NOT NULL DEFAULT 0,
                "lineTotal" REAL NOT NULL DEFAULT 0,
                "newSellingPrice" REAL,
                "priceVariance" REAL NOT NULL DEFAULT 0,
                "pricesApplied" INTEGER NOT NULL DEFAULT 0,
                "stockAction" TEXT NOT NULL DEFAULT 'NONE',
                "stockAdded" REAL NOT NULL DEFAULT 0,
                CONSTRAINT "PurchaseItem_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
                CONSTRAINT "PurchaseItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE
            );
        `);
        const piInfo = await prisma.$queryRawUnsafe(`PRAGMA table_info(PurchaseItem)`);
        const piCols = piInfo.map(col => col.name);
        if (piCols.length > 0 && !piCols.includes('stockAction')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE PurchaseItem ADD COLUMN stockAction TEXT NOT NULL DEFAULT 'NONE'`);
        }
        if (piCols.length > 0 && !piCols.includes('stockAdded')) {
            await prisma.$executeRawUnsafe(`ALTER TABLE PurchaseItem ADD COLUMN stockAdded REAL NOT NULL DEFAULT 0`);
        }
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS PurchaseItem_purchaseId_idx ON PurchaseItem(purchaseId)`);

        await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "StockBatch" (
                "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                "productId" INTEGER NOT NULL,
                "purchaseId" INTEGER,
                "initialQty" REAL NOT NULL,
                "remainingQty" REAL NOT NULL,
                "costPrice" REAL NOT NULL,
                "sellingPrice" REAL NOT NULL,
                "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT "StockBatch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
                CONSTRAINT "StockBatch_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase" ("id") ON DELETE SET NULL ON UPDATE CASCADE
            );
        `);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS StockBatch_productId_createdAt_idx ON StockBatch(productId, createdAt)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS StockBatch_purchaseId_idx ON StockBatch(purchaseId)`);

        // Migrate SaleItem to add unitCost + productName snapshots and nullable productId (ON DELETE SET NULL)
        // so force-deleting a product never corrupts historical sales or profit calculations.
        const saleItemInfo = await prisma.$queryRawUnsafe(`PRAGMA table_info(SaleItem)`);
        const saleItemCols = saleItemInfo.map(col => col.name);
        const productIdCol = saleItemInfo.find(col => col.name === 'productId');
        const needsSaleItemMigration =
            saleItemInfo.length > 0 &&
            (!saleItemCols.includes('unitCost') ||
                !saleItemCols.includes('productName') ||
                (productIdCol && Number(productIdCol.notnull) === 1));

        if (needsSaleItemMigration) {
            const hasUnitCost = saleItemCols.includes('unitCost');
            const hasProductName = saleItemCols.includes('productName');
            await prisma.$executeRawUnsafe(`PRAGMA foreign_keys = OFF;`);
            try {
                await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "SaleItem_migrated";`);
                await prisma.$executeRawUnsafe(`
                    CREATE TABLE "SaleItem_migrated" (
                        "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                        "quantity" REAL NOT NULL,
                        "unitPrice" REAL NOT NULL,
                        "unitCost" REAL,
                        "subtotal" REAL NOT NULL,
                        "productName" TEXT,
                        "saleId" INTEGER NOT NULL,
                        "productId" INTEGER,
                        CONSTRAINT "SaleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
                        CONSTRAINT "SaleItem_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale" ("id") ON DELETE CASCADE ON UPDATE CASCADE
                    );
                `);
                await prisma.$executeRawUnsafe(`
                    INSERT INTO "SaleItem_migrated" ("id", "quantity", "unitPrice", "unitCost", "subtotal", "productName", "saleId", "productId")
                    SELECT si."id", si."quantity", si."unitPrice",
                           ${hasUnitCost ? 'COALESCE(si."unitCost", p."costPrice", 0)' : 'COALESCE(p."costPrice", 0)'},
                           si."subtotal",
                           ${hasProductName ? 'COALESCE(si."productName", p."name")' : 'p."name"'},
                           si."saleId", si."productId"
                    FROM "SaleItem" si
                    LEFT JOIN "Product" p ON p."id" = si."productId";
                `);
                await prisma.$executeRawUnsafe(`DROP TABLE "SaleItem";`);
                await prisma.$executeRawUnsafe(`ALTER TABLE "SaleItem_migrated" RENAME TO "SaleItem";`);
            } finally {
                await prisma.$executeRawUnsafe(`PRAGMA foreign_keys = ON;`);
            }
        }

        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_name_idx ON Product(name)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_description_idx ON Product(description)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_sellingPrice_idx ON Product(sellingPrice)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_isPinned_idx ON Product(isPinned)`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_discountValue_idx ON Product(discountValue)`);

        // Standalone Offline MARW Algeria Zakat Tables (zakat_settings & zakat_snapshots)
        await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "zakat_settings" (
                "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1,
                "gold_price_per_gram" REAL NOT NULL DEFAULT 27000,
                "nisab_da" REAL NOT NULL DEFAULT 2295000,
                "use_custom_nisab" BOOLEAN NOT NULL DEFAULT 0,
                "valuation_mode" TEXT NOT NULL DEFAULT 'selling',
                "deduct_debts" BOOLEAN NOT NULL DEFAULT 1,
                "hawl_date" TEXT,
                "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "zakat_snapshots" (
                "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                "snapshot_date" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "hijri_year" TEXT,
                "gregorian_year" INTEGER NOT NULL,
                "gold_price_per_gram" REAL NOT NULL,
                "nisab_da" REAL NOT NULL,
                "valuation_mode" TEXT NOT NULL,
                "stock_value" REAL NOT NULL,
                "cash_and_bank" REAL NOT NULL,
                "customer_credits" REAL NOT NULL,
                "doubtful_credits" REAL NOT NULL,
                "collectable_credits" REAL NOT NULL,
                "supplier_debts" REAL NOT NULL,
                "other_due_bills" REAL NOT NULL,
                "deduct_debts" BOOLEAN NOT NULL,
                "total_deductions" REAL NOT NULL,
                "net_wealth" REAL NOT NULL,
                "is_above_nisab" BOOLEAN NOT NULL,
                "zakat_due" REAL NOT NULL,
                "is_paid" BOOLEAN NOT NULL DEFAULT 0,
                "paid_at" DATETIME,
                "note" TEXT,
                "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS zakat_snapshots_snapshot_date_idx ON zakat_snapshots(snapshot_date)`);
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
    } catch (err) {
        console.error("seedAdmin failed:", err);
    }
}


ipcMain.handle("login", async (event, { username, password }) => {
    const user = await prisma.user.findUnique({ where: { username } });
    if (user && user.password === password) {
        const { password: _, ...userWithoutPass } = user;
        return userWithoutPass;
    }
    return null;
});

ipcMain.handle("get-users", async () => await prisma.user.findMany({ select: { id: true, username: true, role: true } }));
ipcMain.handle("create-user", async (event, data) => {
    const username = (data?.username || '').trim();
    if (!username || !data?.password) {
        throw new Error('Nom d’utilisateur et mot de passe requis / اسم المستخدم وكلمة السر مطلوبان');
    }
    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) {
        throw new Error(`L’utilisateur « ${username} » existe déjà / اسم المستخدم موجود بالفعل`);
    }
    return await prisma.user.create({ data: { ...data, username } });
});
ipcMain.handle("update-user-password", async (event, { id, password }) => await prisma.user.update({ where: { id }, data: { password } }));
ipcMain.handle("delete-user", async (event, id) => {
    const adminCount = await prisma.user.count({ where: { role: 'ADMIN' } });
    const userToDelete = await prisma.user.findUnique({ where: { id } });
    if (!userToDelete) return false;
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
        await restartAutoBackupDaemon();
        return result;
    } catch (err) {
        console.error("Prisma error in update-store-settings:", err);
        throw err; // Re-throw so the frontend catch block receives it
    }
});


function createWindow() {
  const iconData = getAppIcon();
  // Remove default Electron menu so F11 (Price Check), F5 (Cash Received) & F12 (Quick Sale)
  // are never stolen by Electron's native Fullscreen / Reload / DevTools accelerators.
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    icon: iconData,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.setMenuBarVisibility(false);

  // Keep DevTools & Reload handy ONLY in dev mode while Menu is null
  if (isDev) {
    win.webContents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown") return;
      if (input.control || input.meta) {
        const k = (input.key || "").toLowerCase();
        if (input.shift && k === "i") {
          event.preventDefault();
          win.webContents.toggleDevTools();
        } else if (k === "r") {
          event.preventDefault();
          win.webContents.reload();
        }
      }
    });
  }

  if (iconData) {
      win.setIcon(iconData);
  }

  win.maximize();

  if (isDev) {
    win.loadURL("http://localhost:5173");
  } else {
    win.loadFile(path.join(__dirname, "dist", "index.html"));
  }
}

// --- WAL-SAFE ATOMIC BACKUP (ROLLING 7-DAY ROTATION) & RESTORE ENGINE ---
const MAX_DAILY_BACKUPS = 7;
let backupTimer = null;
let backupInFlight = false;
let quitBackupDone = false;

function getDirectorySizeBytes(dirPath) {
    let total = 0;
    if (!dirPath || !fs.existsSync(dirPath)) return 0;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const full = path.join(dirPath, entry.name);
        try {
            if (entry.isDirectory()) {
                total += getDirectorySizeBytes(full);
            } else if (entry.isFile()) {
                total += fs.statSync(full).size;
            }
        } catch {
            // ignore inaccessible files
        }
    }
    return total;
}

function syncImagesFolder(srcDir, destDir) {
    if (!fs.existsSync(srcDir)) return 0;
    fs.mkdirSync(destDir, { recursive: true });
    let copied = 0;
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const srcFile = path.join(srcDir, entry.name);
        const destFile = path.join(destDir, entry.name);
        try {
            const srcStat = fs.statSync(srcFile);
            let needsCopy = !fs.existsSync(destFile);
            if (!needsCopy) {
                const destStat = fs.statSync(destFile);
                if (destStat.size !== srcStat.size) needsCopy = true;
            }
            if (needsCopy) {
                fs.copyFileSync(srcFile, destFile);
                copied++;
            }
        } catch (err) {
            console.error("Image sync skip:", entry.name, err);
        }
    }
    return copied;
}

function escapeSqlLiteral(val) {
    return String(val).replace(/'/g, "''");
}

function safeReplaceFile(src, dest) {
    try {
        fs.renameSync(src, dest);
    } catch {
        // Fallback for Windows NTFS / FAT32 USB drives where rename over an existing file can fail with EPERM/EXDEV
        fs.copyFileSync(src, dest);
        try {
            fs.unlinkSync(src);
        } catch {
            // ignore temp cleanup failure
        }
    }
}

async function performAtomicBackup(targetFolder) {
    if (!targetFolder || !fs.existsSync(targetFolder)) {
        throw new Error("Backup folder does not exist");
    }
    if (backupInFlight) {
        return { skipped: true };
    }
    backupInFlight = true;
    const tempFile = path.join(targetFolder, `.dzpos_tmp_${Date.now()}.db`);
    try {
        const historyDir = path.join(targetFolder, "history");
        const backupImagesDir = path.join(targetFolder, "product-images");
        fs.mkdirSync(historyDir, { recursive: true });
        fs.mkdirSync(backupImagesDir, { recursive: true });

        // Atomic WAL-safe snapshot using SQLite VACUUM INTO
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
        await prisma.$executeRawUnsafe(`VACUUM INTO '${escapeSqlLiteral(tempFile)}'`);

        const latestPath = path.join(targetFolder, "dzpos_latest.db");
        safeReplaceFile(tempFile, latestPath);

        // Maintain rolling 7-day daily history
        const dateStr = new Date().toISOString().split("T")[0];
        const dailyPath = path.join(historyDir, `dzpos_${dateStr}.db`);
        fs.copyFileSync(latestPath, dailyPath);

        const historyFiles = fs
            .readdirSync(historyDir)
            .filter((name) => /^dzpos_\d{4}-\d{2}-\d{2}\.db$/.test(name))
            .sort()
            .reverse();
        for (const stale of historyFiles.slice(MAX_DAILY_BACKUPS)) {
            try {
                fs.unlinkSync(path.join(historyDir, stale));
            } catch {
                // ignore
            }
        }

        // Incrementally sync product photos (no duplication across daily backups)
        syncImagesFolder(imagesDir, backupImagesDir);

        const now = new Date();
        await prisma.storeSettings.update({
            where: { id: 1 },
            data: { lastBackupDate: now },
        });

        return {
            success: true,
            latestPath,
            dailyPath,
            lastBackupDate: now,
            totalFolderBytes: getDirectorySizeBytes(targetFolder),
        };
    } catch (err) {
        try {
            if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
        } catch {
            // ignore
        }
        throw err;
    } finally {
        backupInFlight = false;
    }
}

async function runScheduledBackup() {
    try {
        const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
        if (settings?.autoBackupPath && fs.existsSync(settings.autoBackupPath)) {
            await performAtomicBackup(settings.autoBackupPath);
            console.log("Automated WAL-safe backup completed:", settings.autoBackupPath);
        }
    } catch (err) {
        console.error("Auto backup failed:", err);
    }
}

async function restartAutoBackupDaemon() {
    if (backupTimer) {
        clearInterval(backupTimer);
        backupTimer = null;
    }
    try {
        const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
        if (!settings?.autoBackupPath) return;
        const minutes = Math.max(15, parseInt(settings.backupIntervalMinutes, 10) || 60);
        backupTimer = setInterval(runScheduledBackup, minutes * 60 * 1000);
    } catch (err) {
        console.error("Failed to schedule auto backup:", err);
    }
}

function registerImageProtocol() {
    protocol.handle("pos-img", (request) => {
        try {
            const urlObj = new URL(request.url);
            const rawName = decodeURIComponent(urlObj.hostname || urlObj.pathname.replace(/^\/+/, ""));
            const cleanName = path.basename(rawName);
            const fullPath = path.join(imagesDir, cleanName);
            if (!cleanName || !fs.existsSync(fullPath)) {
                return new Response("Not Found", { status: 404 });
            }
            const ext = path.extname(cleanName).toLowerCase();
            const mime =
                ext === ".png"
                    ? "image/png"
                    : ext === ".webp"
                    ? "image/webp"
                    : ext === ".gif"
                    ? "image/gif"
                    : "image/jpeg";
            const buffer = fs.readFileSync(fullPath);
            return new Response(buffer, {
                status: 200,
                headers: {
                    "Content-Type": mime,
                    "Cache-Control": "public, max-age=31536000",
                },
            });
        } catch (err) {
            console.error("pos-img protocol error:", err);
            return new Response("Error", { status: 500 });
        }
    });
}

let licenseHeartbeatTimer = null;

function broadcastLicenseStatus(status) {
    for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
            win.webContents.send("license-status-changed", status);
        }
    }
}

ipcMain.handle("get-license-status", async () => {
    return await license.evaluateLicense(prisma);
});

ipcMain.handle("activate-license", async (event, rawToken) => {
    const res = await license.activateLicense(rawToken, prisma);
    if (res?.success && res.status) {
        broadcastLicenseStatus(res.status);
    }
    return res;
});

app.whenReady().then(async () => {
    try {
        await seedAdmin();
        await license.evaluateLicense(prisma).catch((err) => {
            console.error("License init warning:", err);
        });
        registerImageProtocol();
        createWindow();
        await restartAutoBackupDaemon();
        setTimeout(runScheduledBackup, 8000);

        // 5-minute license heartbeat (updates lastSeenAt & locks live if 50h expires while running)
        licenseHeartbeatTimer = setInterval(async () => {
            try {
                const prev = license.getCachedLicenseStatus();
                const next = await license.evaluateLicense(prisma);
                if (!prev || prev.state !== next.state || prev.locked !== next.locked) {
                    broadcastLicenseStatus(next);
                }
            } catch (err) {
                console.error("License heartbeat error:", err);
            }
        }, 5 * 60 * 1000);
    } catch (fatalErr) {
        console.error("Fatal startup error:", fatalErr);
        try {
            const logPath = path.join(app.getPath("userData"), "startup-error.log");
            fs.writeFileSync(logPath, `${new Date().toISOString()}\n${fatalErr?.stack || fatalErr}\n`, "utf8");
        } catch {
            // ignore log failure
        }
        dialog.showErrorBox("Dz POS Pro — Startup Error", String(fatalErr?.message || fatalErr));
        app.quit();
    }
});

app.on("before-quit", (event) => {
    if (quitBackupDone) return;
    // Must call preventDefault() synchronously before any async work on Windows/Electron
    event.preventDefault();
    quitBackupDone = true;
    if (backupTimer) {
        clearInterval(backupTimer);
        backupTimer = null;
    }
    if (licenseHeartbeatTimer) {
        clearInterval(licenseHeartbeatTimer);
        licenseHeartbeatTimer = null;
    }

    (async () => {
        try {
            await license.evaluateLicense(prisma, { forceHeartbeatWrite: true }).catch(() => {});
            const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
            if (settings?.autoBackupPath && fs.existsSync(settings.autoBackupPath)) {
                await Promise.race([
                    performAtomicBackup(settings.autoBackupPath),
                    new Promise((resolve) => setTimeout(resolve, 12000)),
                ]);
            }
        } catch (e) {
            console.error("Quit backup failed:", e);
        } finally {
            await prisma.$disconnect().catch(() => {});
            app.quit();
        }
    })();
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
    const rawSearch = normalizeScannedBarcode(params.search || '', 4);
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
    } else if (filter === 'pinned') {
        conditions.push({ isPinned: true });
    } else if (filter === 'discounted') {
        conditions.push({ sellingPrice: { gt: 0 } }, { discountValue: { gt: 0 } });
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
            `SELECT id, barcode, name, description, imagePath, costPrice, sellingPrice, discountType, discountValue, stock, alertStock, isPinned, categoryId
             FROM Product
             WHERE sellingPrice > 0 AND stock <= alertStock ${searchSql}
             ORDER BY stock ASC, name ASC
             LIMIT ? OFFSET ?`,
            ...args, pageSize, (page - 1) * pageSize
        );
        const [totalCatalog, pricedCount, pinnedCount, discountedCount] = await Promise.all([
            prisma.product.count(),
            prisma.product.count({ where: { sellingPrice: { gt: 0 } } }),
            prisma.product.count({ where: { isPinned: true } }),
            prisma.product.count({ where: { sellingPrice: { gt: 0 }, discountValue: { gt: 0 } } })
        ]);
        const lowIds = items.map((i) => i.id);
        const lowBatches = lowIds.length > 0
            ? await prisma.stockBatch.findMany({
                where: { productId: { in: lowIds } },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
            })
            : [];
        const batchMap = new Map();
        for (const b of lowBatches) {
            if (!batchMap.has(b.productId)) batchMap.set(b.productId, []);
            batchMap.get(b.productId).push(b);
        }
        return {
            items: items.map((item) => ({
                ...item,
                isPinned: Boolean(item.isPinned),
                batches: batchMap.get(item.id) || []
            })),
            total,
            totalCatalog,
            pricedCount,
            pinnedCount,
            discountedCount,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(total / pageSize))
        };
    }

    const where = conditions.length > 0 ? { AND: conditions } : {};
    const [items, total, totalCatalog, pricedCount, pinnedCount, discountedCount] = await Promise.all([
        prisma.product.findMany({
            where,
            include: {
                batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }
            },
            orderBy: [
                { isPinned: 'desc' },
                { sellingPrice: 'desc' },
                { stock: 'desc' },
                { name: 'asc' }
            ],
            skip: (page - 1) * pageSize,
            take: pageSize
        }),
        prisma.product.count({ where }),
        prisma.product.count(),
        prisma.product.count({ where: { sellingPrice: { gt: 0 } } }),
        prisma.product.count({ where: { isPinned: true } }),
        prisma.product.count({ where: { sellingPrice: { gt: 0 }, discountValue: { gt: 0 } } })
    ]);

    // If user typed an exact barcode, ensure it appears first
    if (rawSearch && page === 1 && !items.some(p => p.barcode === rawSearch)) {
        const exact = await prisma.product.findFirst({
            where: { OR: [{ barcode: rawSearch }, { description: rawSearch }] },
            include: { batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }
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
        pinnedCount,
        discountedCount,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize))
    };
});

ipcMain.handle("get-pinned-products", async () => {
    return await prisma.product.findMany({
        where: { isPinned: true },
        orderBy: [{ name: 'asc' }],
        take: 60
    });
});

ipcMain.handle("toggle-pin-product", async (event, { id, isPinned }) => {
    const productId = parseInt(id, 10);
    if (!Number.isInteger(productId)) throw new Error("Invalid product ID");
    const existing = await prisma.product.findUnique({ where: { id: productId } });
    if (!existing) throw new Error("Product not found");
    const nextVal = typeof isPinned === 'boolean' ? isPinned : !existing.isPinned;
    return await prisma.product.update({
        where: { id: productId },
        data: { isPinned: nextVal }
    });
});

// Manually promote a queued FIFO StockBatch onto the active Product shelf immediately
ipcMain.handle("promote-stock-batch", async (event, { batchId, userId }) => {
    const id = parseInt(batchId, 10);
    if (!Number.isInteger(id)) throw new Error("Lot invalide");
    return await prisma.$transaction(async (tx) => {
        const batch = await tx.stockBatch.findUnique({ where: { id } });
        if (!batch) throw new Error("Lot introuvable");
        const prod = await tx.product.findUnique({ where: { id: batch.productId } });
        if (!prod) throw new Error("Produit introuvable");

        const mergedStock = roundMoney(Math.max(0, Number(prod.stock || 0)) + Number(batch.remainingQty || 0));
        const updated = await tx.product.update({
            where: { id: prod.id },
            data: {
                stock: mergedStock,
                costPrice: batch.costPrice,
                sellingPrice: batch.sellingPrice,
                discountType: null,
                discountValue: 0,
            },
            include: { batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
        });
        await tx.stockBatch.delete({ where: { id: batch.id } });
        await tx.auditLog.create({
            data: {
                action: 'PROMOTE_STOCK_BATCH',
                details: `Activation manuelle lot FIFO: ${prod.name} -> Stock ${mergedStock}, Achat ${batch.costPrice} DA, Vente ${batch.sellingPrice} DA`,
                userId: userId ? parseInt(userId, 10) : null,
            },
        });
        return {
            ...updated,
            batches: (updated.batches || []).filter((b) => b.id !== batch.id),
        };
    });
});

ipcMain.handle("delete-stock-batch", async (event, { batchId, userId }) => {
    const id = parseInt(batchId, 10);
    if (!Number.isInteger(id)) throw new Error("Lot invalide");
    const batch = await prisma.stockBatch.findUnique({
        where: { id },
        include: { product: { select: { name: true } } },
    });
    if (!batch) return { success: false };
    await prisma.stockBatch.delete({ where: { id } });
    await prisma.auditLog.create({
        data: {
            action: 'DELETE_STOCK_BATCH',
            details: `Suppression lot FIFO en attente: ${batch.product?.name || '#' + batch.productId} (${batch.remainingQty}u @ ${batch.sellingPrice} DA)`,
            userId: userId ? parseInt(userId, 10) : null,
        },
    });
    return { success: true };
});

ipcMain.handle("get-product-by-id", async (event, rawId) => {
    const id = parseInt(rawId, 10);
    if (!Number.isInteger(id)) return null;
    return await prisma.product.findUnique({
        where: { id },
        include: { batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }
    });
});

// O(log N) exact barcode scan lookup (matches Code Barre OR secondary Référence EAN; AZERTY + Arabic-digit safe)
ipcMain.handle("get-product-by-barcode", async (event, rawCode) => {
    const raw = (rawCode || '').trim();
    if (!raw) return null;
    const normalized = normalizeScannedBarcode(raw, 1);
    const candidates = normalized && normalized !== raw ? [normalized, raw] : [raw];
    for (const code of candidates) {
        const byBarcode = await prisma.product.findUnique({
            where: { barcode: code },
            include: { batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }
        });
        if (byBarcode) return byBarcode;
        const byRef = await prisma.product.findFirst({
            where: { description: code },
            include: { batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } }
        });
        if (byRef) return byRef;
    }
    return null;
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

function sanitizeProductDiscount(discountType, discountValue) {
    const val = Number(discountValue);
    if (!Number.isFinite(val) || val <= 0) {
        return { discountType: null, discountValue: 0 };
    }
    const type = discountType === 'PERCENT' || discountType === 'AMOUNT' ? discountType : null;
    if (!type) return { discountType: null, discountValue: 0 };
    const safeVal = type === 'PERCENT' ? Math.min(100, roundMoney(val)) : roundMoney(val);
    return safeVal > 0 ? { discountType: type, discountValue: safeVal } : { discountType: null, discountValue: 0 };
}

function getEffectiveSellingPrice(prod) {
    const base = Math.max(0, roundMoney(Number(prod?.sellingPrice || 0)));
    const { discountType, discountValue } = sanitizeProductDiscount(prod?.discountType, prod?.discountValue);
    if (base <= 0 || !discountType || discountValue <= 0) return base;
    const net = discountType === 'PERCENT' ? base * (1 - discountValue / 100) : base - discountValue;
    return Math.max(0, roundMoney(net));
}

// Duplicate-safe product creation: if barcode already exists in the 42k catalog,
// either updates cleanly when updateIfExists=true or returns structured { duplicate: true, existing }.
ipcMain.handle("create-product", async (event, rawData) => {
    const { updateIfExists, ...data } = rawData || {};
    const cleanBarcode = data.barcode ? (normalizeScannedBarcode(data.barcode, 1) || null) : null;
    const cleanDiscount = sanitizeProductDiscount(data.discountType, data.discountValue);
    const payload = { ...data, barcode: cleanBarcode, ...cleanDiscount };

    if (cleanBarcode) {
        const existing = await prisma.product.findFirst({
            where: { OR: [{ barcode: cleanBarcode }, { description: cleanBarcode }] }
        });
        if (existing) {
            if (updateIfExists) {
                if (existing.imagePath && payload.imagePath !== undefined && payload.imagePath !== existing.imagePath) {
                    safeRemoveImageFile(existing.imagePath);
                }
                const updated = await prisma.product.update({
                    where: { id: existing.id },
                    data: {
                        name: payload.name || existing.name,
                        costPrice: payload.costPrice ?? existing.costPrice,
                        sellingPrice: payload.sellingPrice ?? existing.sellingPrice,
                        discountType: cleanDiscount.discountType,
                        discountValue: cleanDiscount.discountValue,
                        stock: payload.stock ?? existing.stock,
                        alertStock: payload.alertStock ?? existing.alertStock,
                        ...(payload.imagePath !== undefined ? { imagePath: payload.imagePath } : {}),
                    },
                });
                return { ...updated, _wasUpdated: true };
            }
            return { _duplicate: true, existing };
        }
    }

    return await prisma.product.create({ data: payload });
});

ipcMain.handle("update-product", async (event, { id, ...data }) => {
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) throw new Error("Product not found");

    const payload = { ...data };
    if (payload.discountType !== undefined || payload.discountValue !== undefined) {
        const cleanDiscount = sanitizeProductDiscount(
            payload.discountType !== undefined ? payload.discountType : existing.discountType,
            payload.discountValue !== undefined ? payload.discountValue : existing.discountValue
        );
        payload.discountType = cleanDiscount.discountType;
        payload.discountValue = cleanDiscount.discountValue;
    }
    if (payload.barcode !== undefined) {
        payload.barcode = payload.barcode ? (normalizeScannedBarcode(payload.barcode, 1) || null) : null;
        if (payload.barcode && payload.barcode !== existing.barcode) {
            const clash = await prisma.product.findUnique({ where: { barcode: payload.barcode } });
            if (clash && clash.id !== id) {
                return { _duplicate: true, existing: clash };
            }
        }
    }

    if (existing.imagePath && payload.imagePath !== undefined && payload.imagePath !== existing.imagePath) {
        safeRemoveImageFile(existing.imagePath);
    }

    return await prisma.product.update({ where: { id }, data: payload });
});

// Product Image Import (Zero external deps — uses Electron built-in nativeImage)
ipcMain.handle("select-product-image", async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ["openFile"],
        filters: [
            { name: "Images", extensions: ["jpg", "jpeg", "png", "webp", "bmp"] }
        ]
    });
    if (canceled || !filePaths || filePaths.length === 0) return null;

    const srcPath = filePaths[0];
    const ext = path.extname(srcPath).toLowerCase();
    fs.mkdirSync(imagesDir, { recursive: true });

    const img = nativeImage.createFromPath(srcPath);
    if (!img.isEmpty()) {
        const size = img.getSize();
        const resized = size.width > 320 ? img.resize({ width: 320, quality: "good" }) : img;
        const filename = `img_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.jpg`;
        fs.writeFileSync(path.join(imagesDir, filename), resized.toJPEG(82));
        return { filename, url: `pos-img://${filename}` };
    }

    // Fallback copy if nativeImage cannot decode (e.g., certain WebP variants)
    const stat = fs.statSync(srcPath);
    if (stat.size > 5 * 1024 * 1024) {
        throw new Error("Image file is too large (max 5 MB)");
    }
    const safeExt = [".jpg", ".jpeg", ".png", ".webp", ".bmp"].includes(ext) ? ext : ".jpg";
    const filename = `img_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${safeExt}`;
    fs.copyFileSync(srcPath, path.join(imagesDir, filename));
    return { filename, url: `pos-img://${filename}` };
});

ipcMain.handle("delete-product-image", async (event, filename) => {
    safeRemoveImageFile(filename);
    return true;
});

// Catalog Stats & Protected Wipe Controls
ipcMain.handle("get-catalog-stats", async () => {
    const [totalProducts, unpricedProducts, pricedProducts, linkedRows] = await Promise.all([
        prisma.product.count(),
        prisma.product.count({ where: { sellingPrice: { lte: 0 } } }),
        prisma.product.count({ where: { sellingPrice: { gt: 0 } } }),
        prisma.$queryRawUnsafe(`SELECT COUNT(DISTINCT productId) as cnt FROM SaleItem WHERE productId IS NOT NULL`),
    ]);
    let dbSizeBytes = 0;
    try {
        if (fs.existsSync(dbPath)) dbSizeBytes = fs.statSync(dbPath).size;
    } catch {
        // ignore
    }
    let imagesCount = 0;
    let imagesSizeBytes = 0;
    try {
        if (fs.existsSync(imagesDir)) {
            for (const entry of fs.readdirSync(imagesDir, { withFileTypes: true })) {
                if (entry.isFile()) {
                    imagesCount++;
                    imagesSizeBytes += fs.statSync(path.join(imagesDir, entry.name)).size;
                }
            }
        }
    } catch {
        // ignore
    }
    return {
        totalProducts,
        unpricedProducts,
        pricedProducts,
        linkedToSalesProducts: Number(linkedRows[0]?.cnt || 0),
        dbSizeBytes,
        imagesCount,
        imagesSizeBytes,
    };
});

// Dedicated timestamped safety snapshot before destructive catalog operations
// (saved into history/ so it NEVER overwrites dzpos_latest.db or daily backups)
async function createPreClearSafetySnapshot(targetFolder) {
    if (!targetFolder || !fs.existsSync(targetFolder)) return null;
    const historyDir = path.join(targetFolder, "history");
    const backupImagesDir = path.join(targetFolder, "product-images");
    fs.mkdirSync(historyDir, { recursive: true });
    fs.mkdirSync(backupImagesDir, { recursive: true });

    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const snapPath = path.join(historyDir, `dzpos_before_clear_${stamp}.db`);
    const tmpPath = path.join(historyDir, `.dzpos_preclear_tmp_${Date.now()}.db`);
    try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        await prisma.$executeRawUnsafe(`VACUUM INTO '${escapeSqlLiteral(tmpPath)}'`);
        safeReplaceFile(tmpPath, snapPath);
        syncImagesFolder(imagesDir, backupImagesDir);

        // Keep at most 5 pre-clear safety snapshots so disk never fills up
        const preClearFiles = fs
            .readdirSync(historyDir)
            .filter((name) => /^dzpos_before_clear_.*\.db$/i.test(name))
            .sort()
            .reverse();
        for (const stale of preClearFiles.slice(5)) {
            try { fs.unlinkSync(path.join(historyDir, stale)); } catch {}
        }
        return snapPath;
    } catch (err) {
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
        throw err;
    }
}

ipcMain.handle("clear-unpriced-catalog", async (event, { userId } = {}) => {
    // Dedicated timestamped pre-clear safety snapshot (preserves dzpos_latest.db!)
    const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
    if (settings?.autoBackupPath && fs.existsSync(settings.autoBackupPath)) {
        await createPreClearSafetySnapshot(settings.autoBackupPath).catch((e) => console.error("Pre-clear backup failed:", e));
    }

    const beforeCount = await prisma.product.count();
    await prisma.$executeRawUnsafe(
        `DELETE FROM Product WHERE sellingPrice <= 0 AND id NOT IN (SELECT DISTINCT productId FROM SaleItem WHERE productId IS NOT NULL)`
    );
    await prisma.$executeRawUnsafe(`VACUUM`);
    await prisma.$queryRawUnsafe(`PRAGMA wal_checkpoint(TRUNCATE);`);
    const remainingCount = await prisma.product.count();
    const deletedCount = Math.max(0, beforeCount - remainingCount);

    await prisma.auditLog.create({
        data: {
            action: "CLEAR_UNPRICED_CATALOG",
            details: `Suppression des articles non tarifés (0 DA) : ${deletedCount} supprimés, ${remainingCount} conservés`,
            userId: userId || null,
        },
    });

    const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    return { deletedCount, remainingCount, dbSizeBytes };
});

ipcMain.handle("clear-all-products", async (event, { force = false, userId } = {}) => {
    const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
    if (settings?.autoBackupPath && fs.existsSync(settings.autoBackupPath)) {
        await createPreClearSafetySnapshot(settings.autoBackupPath).catch((e) => console.error("Pre-clear backup failed:", e));
    }

    const beforeCount = await prisma.product.count();
    if (force) {
        await prisma.$transaction(async (tx) => {
            await tx.saleItem.deleteMany({});
            await tx.product.deleteMany({});
        });
    } else {
        await prisma.$executeRawUnsafe(
            `DELETE FROM Product WHERE id NOT IN (SELECT DISTINCT productId FROM SaleItem WHERE productId IS NOT NULL)`
        );
    }

    // Remove unused product image files
    const keptImages = new Set(
        (await prisma.product.findMany({ where: { imagePath: { not: null } }, select: { imagePath: true } }))
            .map((p) => p.imagePath)
            .filter(Boolean)
    );
    if (fs.existsSync(imagesDir)) {
        for (const entry of fs.readdirSync(imagesDir, { withFileTypes: true })) {
            if (entry.isFile() && !keptImages.has(entry.name)) {
                safeRemoveImageFile(entry.name);
            }
        }
    }

    await prisma.$executeRawUnsafe(`VACUUM`);
    await prisma.$queryRawUnsafe(`PRAGMA wal_checkpoint(TRUNCATE);`);
    const remainingCount = await prisma.product.count();
    const deletedCount = Math.max(0, beforeCount - remainingCount);

    await prisma.auditLog.create({
        data: {
            action: "CLEAR_ALL_PRODUCTS",
            details: `Réinitialisation du catalogue : ${deletedCount} supprimés, ${remainingCount} conservés${force ? " (forcé)" : ""}`,
            userId: userId || null,
        },
    });

    const dbSizeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    return { deletedCount, remainingCount, dbSizeBytes };
});

// --- FINANCIAL & ACCOUNTING HELPERS (EXACT ROUNDING, COST SNAPSHOT & REALIZED PROFIT) ---
function roundMoney(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
}

function getItemUnitCost(item) {
    // Prefer snapshotted unitCost when > 0 so future supplier cost changes never distort past profit.
    // If unitCost was 0/null at sale time (e.g. quick-priced 42k catalog item), fall back to current product costPrice.
    const snap = item?.unitCost !== null && item?.unitCost !== undefined ? Number(item.unitCost) : null;
    if (snap !== null && Number.isFinite(snap) && snap > 0) return snap;
    const liveCost = item?.product && Number.isFinite(Number(item.product.costPrice)) ? Number(item.product.costPrice) : 0;
    if (liveCost > 0) return liveCost;
    return snap !== null && Number.isFinite(snap) ? snap : 0;
}

function calcSaleProfit(sale) {
    // Only realized cash portion counts toward realized daily profit; unpaid CREDIT contributes 0 until paid.
    if (!sale) return 0;
    const paid = Number(sale.paidAmount ?? (sale.paymentType === 'CREDIT' ? 0 : sale.totalAmount) ?? 0);
    const saleTotal = Number(sale.totalAmount) || 0;
    if (sale.paymentType === 'CREDIT' && paid <= 0) return 0;

    const items = Array.isArray(sale.items) ? sale.items : [];
    let itemsSubtotal = 0;
    let itemsProfit = 0;
    for (const item of items) {
        const qty = Number(item.quantity) || 0;
        const unitPrice = Number(item.unitPrice) || 0;
        const unitCost = getItemUnitCost(item);
        itemsSubtotal += unitPrice * qty;
        itemsProfit += (unitPrice - unitCost) * qty;
    }
    // Deduct any sale-level discount (if totalAmount < itemsSubtotal); TVA (totalAmount > itemsSubtotal) is excluded from profit
    const discount = itemsSubtotal > saleTotal ? itemsSubtotal - saleTotal : 0;
    const fullProfit = itemsProfit - discount;
    if (sale.paymentType === 'CREDIT' && saleTotal > 0) {
        const ratio = Math.min(1, Math.max(0, paid / saleTotal));
        return roundMoney(fullProfit * ratio);
    }
    return roundMoney(fullProfit);
}

function matchSaleDebtNote(note, saleId) {
    if (!note) return false;
    return new RegExp(`#${saleId}(?!\\d)`).test(String(note));
}

function formatLocalDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// DELETE PRODUCT — returns structured response instead of throwing unhandled IPC errors;
// force=true preserves historical SaleItem names & costs (productId -> null) so past sales & profit stay accurate.
ipcMain.handle("delete-product", async (event, arg) => {
    try {
        const id = typeof arg === 'object' ? Number(arg.id) : Number(arg);
        const force = typeof arg === 'object' ? !!arg.force : false;
        const userId = typeof arg === 'object' ? (arg.userId || null) : null;
        if (!Number.isFinite(id)) {
            return { success: false, message: 'Invalid product ID' };
        }
        const product = await prisma.product.findUnique({ where: { id } });
        if (!product) {
            return { success: false, notFound: true, message: 'المنتج غير موجود' };
        }

        const linkedSalesCount = await prisma.saleItem.count({ where: { productId: id } });
        if (!force && linkedSalesCount > 0) {
            return {
                success: false,
                requiresForce: true,
                linkedSalesCount,
                productName: product.name,
                message: 'هذا المنتج مرتبط بمبيعات سابقة. استخدم الحذف القسري لتأكيد الحذف مع الحفاظ على سجل المبيعات.',
            };
        }

        if (force && linkedSalesCount > 0) {
            await prisma.$transaction(async (tx) => {
                // Snapshot productName and unitCost on linked SaleItems before unlinking productId
                const linkedItems = await tx.saleItem.findMany({ where: { productId: id } });
                for (const item of linkedItems) {
                    const effectiveCost =
                        item.unitCost !== null && item.unitCost !== undefined && Number(item.unitCost) > 0
                            ? Number(item.unitCost)
                            : Number(product.costPrice || 0);
                    await tx.saleItem.update({
                        where: { id: item.id },
                        data: {
                            productId: null,
                            productName: item.productName || product.name,
                            unitCost: effectiveCost,
                        },
                    });
                }
                await tx.product.delete({ where: { id } });
            });
        } else {
            await prisma.product.delete({ where: { id } });
        }

        if (product.imagePath) {
            safeRemoveImageFile(product.imagePath);
        }

        await prisma.auditLog.create({
            data: {
                action: 'DELETE_PRODUCT',
                details: `حذف المنتج: ${product.name} (ID: ${id})${force ? ' - حذف قسري' : ''}`,
                userId: userId
            }
        });

        return { success: true, forced: force, id };
    } catch (err) {
        console.error("delete-product error:", err);
        return {
            success: false,
            message: err?.message || 'فشل حذف المنتج',
        };
    }
});

// GET CUSTOMERS — enriched with totalDebt calculation & newest-first debt history
ipcMain.handle("get-customers", async () => {
    const customers = await prisma.customer.findMany({
        include: { debts: { orderBy: { createdAt: 'desc' } } },
        orderBy: { id: 'asc' }
    });
    return customers.map(c => {
        const totalDebt = roundMoney(c.debts.reduce((sum, d) => d.type === 'DEBT' ? sum + d.amount : sum - d.amount, 0));
        return { ...c, totalDebt: Math.max(0, totalDebt) };
    });
});
ipcMain.handle("get-used-customer-numbers", async () => (await prisma.customer.findMany({ select: { customerNumber: true } })).map(c => c.customerNumber));
ipcMain.handle("create-customer", async (event, data) => {
    const ALGERIAN_PHONE_REGEX = /^0[2-7]\d{7,8}$/;
    if (data.phone && !ALGERIAN_PHONE_REGEX.test(data.phone.replace(/\s/g, ''))) {
        throw new Error('Numéro invalide (Mobile: 05/06/07, Fixe: 02/03/04) / رقم الهاتف غير صحيح');
    }
    if (data.customerNumber !== undefined && data.customerNumber !== null && !Number.isNaN(data.customerNumber)) {
        const existingNum = await prisma.customer.findUnique({ where: { customerNumber: data.customerNumber } });
        if (existingNum) {
            throw new Error(`Le numéro client #${data.customerNumber} est déjà utilisé par ${existingNum.name} / رقم الزبون مستخدم بالفعل`);
        }
    }
    return await prisma.customer.create({ data });
});

ipcMain.handle("update-customer", async (event, rawData) => {
    const id = parseInt(rawData?.id, 10);
    if (!Number.isInteger(id)) throw new Error('Client invalide / زبون غير صالح');
    const name = String(rawData?.name || '').trim();
    if (!name) throw new Error('Le nom du client est obligatoire / اسم الزبون مطلوب');

    const phone = rawData?.phone ? String(rawData.phone).trim() : null;
    const ALGERIAN_PHONE_REGEX = /^0[2-7]\d{7,8}$/;
    if (phone && !ALGERIAN_PHONE_REGEX.test(phone.replace(/\s/g, ''))) {
        throw new Error('Numéro invalide (Mobile: 05/06/07, Fixe: 02/03/04) / رقم الهاتف غير صحيح');
    }

    const parsedNum =
        rawData?.customerNumber !== undefined && rawData?.customerNumber !== null && rawData?.customerNumber !== ''
            ? parseInt(rawData.customerNumber, 10)
            : null;
    if (parsedNum !== null && !Number.isNaN(parsedNum)) {
        const existingNum = await prisma.customer.findUnique({ where: { customerNumber: parsedNum } });
        if (existingNum && existingNum.id !== id) {
            throw new Error(`Le numéro client #${parsedNum} est déjà utilisé par ${existingNum.name} / رقم الزبون مستخدم بالفعل`);
        }
    }

    return await prisma.customer.update({
        where: { id },
        data: {
            name,
            phone,
            ...(parsedNum !== null && !Number.isNaN(parsedNum) ? { customerNumber: parsedNum } : {}),
        },
    });
});

ipcMain.handle("add-credit-transaction", async (event, data) => {
    if (data.type === 'PAYMENT') {
        const customer = await prisma.customer.findUnique({ where: { id: data.customerId }, include: { debts: true } });
        if (!customer) {
            throw new Error('Client introuvable / الزبون غير موجود');
        }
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

ipcMain.handle("get-sale-by-id", async (event, rawId) => {
    const id = parseInt(rawId, 10);
    if (!Number.isInteger(id)) return null;
    return await prisma.sale.findUnique({
        where: { id },
        include: { customer: true, items: { include: { product: true } } },
    });
});

// CREATE SALE — server-authoritative totals/cost snapshots, open items, split cash+credit, FIFO promotion & auto-credit debt
ipcMain.handle("create-sale", async (event, data) => {
    if (!data?.items || !Array.isArray(data.items) || data.items.length === 0) {
        throw new Error("Panier vide / السلة فارغة");
    }
    let paymentType = data.paymentType === 'CREDIT' ? 'CREDIT' : 'CASH';
    const customerId = data.customerId ? parseInt(data.customerId, 10) : null;

    if (paymentType === 'CREDIT' && !customerId) {
        throw new Error("Veuillez sélectionner un client pour le crédit / يرجى اختيار زبون لعملية الكريدي");
    }

    return await prisma.$transaction(async (tx) => {
        if (customerId) {
            const cust = await tx.customer.findUnique({ where: { id: customerId } });
            if (!cust) {
                throw new Error("Client introuvable / الزبون غير موجود");
            }
        }

        const settings = await tx.storeSettings.findUnique({ where: { id: 1 } });
        const preparedItems = [];
        let itemsSubtotal = 0;

        for (const item of data.items) {
            const qty = Number(item?.qty);
            if (!Number.isFinite(qty) || qty <= 0) {
                throw new Error("Quantité invalide / الكمية غير صالحة");
            }

            const isOpenItem = Boolean(item?.isOpenItem || item?.product?.isOpenItem || item?.product?.id === null || item?.product?.id === undefined || String(item?.product?.id).startsWith('open_'));
            if (isOpenItem) {
                const openName = String(item?.product?.name || item?.productName || 'Article libre').trim() || 'Article libre';
                const unitPrice = roundMoney(Number(item?.unitPrice ?? item?.product?.sellingPrice ?? 0));
                if (!Number.isFinite(unitPrice) || unitPrice < 0) {
                    throw new Error("Prix invalide / السعر غير صالح");
                }
                const subtotal = roundMoney(qty * unitPrice);
                itemsSubtotal = roundMoney(itemsSubtotal + subtotal);
                preparedItems.push({
                    productId: null,
                    productName: openName,
                    quantity: qty,
                    unitPrice,
                    unitCost: 0,
                    subtotal,
                    currentStock: 0,
                });
                continue;
            }

            const prodId = Number(item?.product?.id);
            const dbProd = Number.isFinite(prodId)
                ? await tx.product.findUnique({ where: { id: prodId } })
                : null;
            if (!dbProd) {
                throw new Error("Produit introuvable / المنتج غير موجود");
            }
            const rawUnitPrice =
                item?.unitPrice !== undefined && Number.isFinite(Number(item.unitPrice))
                    ? Number(item.unitPrice)
                    : item?.product?.sellingPrice !== undefined && Number.isFinite(Number(item.product.sellingPrice))
                        ? Number(item.product.sellingPrice)
                        : getEffectiveSellingPrice(dbProd);
            const unitPrice = Math.max(0, roundMoney(rawUnitPrice));
            const unitCost = roundMoney(Number(dbProd.costPrice || 0));
            const subtotal = roundMoney(qty * unitPrice);
            itemsSubtotal = roundMoney(itemsSubtotal + subtotal);

            preparedItems.push({
                productId: dbProd.id,
                productName: dbProd.name,
                quantity: qty,
                unitPrice,
                unitCost,
                subtotal,
                currentStock: dbProd.stock,
            });
        }

        const tvaRate = settings?.enableTva && Number(settings.tva) > 0 ? Number(settings.tva) : 0;
        const tax = tvaRate > 0 ? roundMoney((itemsSubtotal * tvaRate) / 100) : 0;
        const rawDiscount = Number(data.discount || 0);
        const discount = Number.isFinite(rawDiscount) && rawDiscount > 0
            ? Math.min(roundMoney(itemsSubtotal + tax), roundMoney(rawDiscount))
            : 0;
        const totalAmount = roundMoney(itemsSubtotal + tax - discount);

        // Support Split Payment (partial cash upfront + remaining on customer credit)
        let paidAmount = totalAmount;
        let creditDue = 0;
        if (paymentType === 'CREDIT') {
            const rawPaid = Number(data.paidAmount || 0);
            const safePaid = Number.isFinite(rawPaid) && rawPaid > 0 ? roundMoney(Math.min(totalAmount, rawPaid)) : 0;
            if (safePaid >= totalAmount && totalAmount > 0) {
                paymentType = 'CASH';
                paidAmount = totalAmount;
                creditDue = 0;
            } else {
                paidAmount = safePaid;
                creditDue = roundMoney(Math.max(0, totalAmount - safePaid));
            }
        }

        const sale = await tx.sale.create({
            data: {
                totalAmount,
                paidAmount,
                paymentType,
                customerId,
                userId: data.userId || null,
                items: {
                    create: preparedItems.map(({ productId, productName, quantity, unitPrice, unitCost, subtotal }) => ({
                        productId,
                        productName,
                        quantity,
                        unitPrice,
                        unitCost,
                        subtotal,
                    })),
                },
            },
            include: { items: { include: { product: true } }, customer: true },
        });

        const promotedBatches = [];
        for (const item of preparedItems) {
            if (!item.productId) continue;
            const prodNow = await tx.product.findUnique({
                where: { id: item.productId },
                include: { batches: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
            });
            if (!prodNow) continue;

            if (prodNow.stock > 0 || (prodNow.batches && prodNow.batches.length > 0)) {
                const rawRemaining = roundMoney(Number(prodNow.stock || 0) - item.quantity);
                if (rawRemaining > 0) {
                    await tx.product.update({
                        where: { id: prodNow.id },
                        data: { stock: rawRemaining },
                    });
                } else if (prodNow.batches && prodNow.batches.length > 0) {
                    // Option 1 Automatic FIFO Promotion:
                    // Active shelf stock reached 0 -> promote next queued StockBatch seamlessly!
                    let overflow = Math.max(0, roundMoney(-rawRemaining));
                    let promoted = null;
                    for (const batch of prodNow.batches) {
                        const batchRem = roundMoney(Number(batch.remainingQty || 0) - overflow);
                        await tx.stockBatch.delete({ where: { id: batch.id } });
                        if (batchRem > 0) {
                            promoted = {
                                costPrice: batch.costPrice,
                                sellingPrice: batch.sellingPrice,
                                stock: batchRem,
                            };
                            overflow = 0;
                            break;
                        } else {
                            promoted = {
                                costPrice: batch.costPrice,
                                sellingPrice: batch.sellingPrice,
                                stock: 0,
                            };
                            overflow = Math.max(0, roundMoney(-batchRem));
                        }
                    }
                    if (promoted) {
                        await tx.product.update({
                            where: { id: prodNow.id },
                            data: {
                                stock: promoted.stock,
                                costPrice: promoted.costPrice,
                                sellingPrice: promoted.sellingPrice,
                                discountType: null,
                                discountValue: 0,
                            },
                        });
                        promotedBatches.push({
                            productId: prodNow.id,
                            productName: prodNow.name,
                            newCostPrice: promoted.costPrice,
                            newSellingPrice: promoted.sellingPrice,
                            newStock: promoted.stock,
                        });
                    }
                } else {
                    await tx.product.update({
                        where: { id: prodNow.id },
                        data: { stock: 0 },
                    });
                }
            }
        }

        // Auto-register remaining credit debt if payment type is CREDIT
        let customerNewDebt = null;
        if (paymentType === 'CREDIT' && customerId && creditDue > 0) {
            await tx.creditDebt.create({
                data: {
                    customerId,
                    amount: creditDue,
                    type: 'DEBT',
                    note: paidAmount > 0 ? `Facture #${sale.id} (Avance ${paidAmount} DA)` : `Facture #${sale.id}`,
                },
            });
        }
        if (customerId) {
            const custDebts = await tx.creditDebt.findMany({ where: { customerId } });
            customerNewDebt = Math.max(
                0,
                roundMoney(custDebts.reduce((sum, d) => (d.type === 'DEBT' ? sum + d.amount : sum - d.amount), 0))
            );
        }

        return { ...sale, discountAmount: discount, creditDue, customerNewDebt, promotedBatches };
    });
});

// RETROACTIVE PAYMENT FLIP — Cash <-> Credit with atomic customer credit ledger adjustment
ipcMain.handle("update-sale-payment", async (event, arg) => {
    try {
        const saleId = Number(arg?.saleId);
        const targetType = arg?.paymentType === 'CREDIT' ? 'CREDIT' : 'CASH';
        const customerId = arg?.customerId ? parseInt(arg.customerId, 10) : null;
        const userId = arg?.userId || null;

        if (!Number.isFinite(saleId)) {
            return { success: false, message: 'Numéro de vente invalide / رقم الفاتورة غير صالح' };
        }

        const updatedSale = await prisma.$transaction(async (tx) => {
            const sale = await tx.sale.findUnique({
                where: { id: saleId },
                include: { customer: true, items: { include: { product: true } } },
            });
            if (!sale) {
                throw new Error('الفاتورة غير موجودة / Vente introuvable');
            }

            if (targetType === 'CREDIT') {
                const resolvedCustomerId = customerId || sale.customerId;
                if (!resolvedCustomerId) {
                    throw new Error('يرجى اختيار زبون لتحويل الفاتورة إلى كريدي / Veuillez choisir un client pour le crédit');
                }
                const targetCustomer = await tx.customer.findUnique({ where: { id: resolvedCustomerId } });
                if (!targetCustomer) {
                    throw new Error('الزبون غير موجود / Client introuvable');
                }

                // Already CREDIT for the same customer -> no-op
                if (sale.paymentType === 'CREDIT' && sale.customerId === targetCustomer.id) {
                    return sale;
                }

                // If reassigning from another credit customer, clear old customer's linked debt first
                if (sale.paymentType === 'CREDIT' && sale.customerId && sale.customerId !== targetCustomer.id) {
                    const oldDebts = await tx.creditDebt.findMany({
                        where: { customerId: sale.customerId, type: 'DEBT' },
                    });
                    const oldMatch =
                        oldDebts.find((d) => matchSaleDebtNote(d.note, sale.id) && roundMoney(d.amount) === roundMoney(sale.totalAmount)) ||
                        oldDebts.find((d) => matchSaleDebtNote(d.note, sale.id));
                    if (oldMatch) {
                        await tx.creditDebt.delete({ where: { id: oldMatch.id } });
                    }
                }

                const updated = await tx.sale.update({
                    where: { id: sale.id },
                    data: {
                        paymentType: 'CREDIT',
                        paidAmount: 0,
                        customerId: targetCustomer.id,
                    },
                    include: { customer: true, items: { include: { product: true } } },
                });

                // Ensure linked DEBT entry exists once for this sale
                const existingDebts = await tx.creditDebt.findMany({
                    where: { customerId: targetCustomer.id, type: 'DEBT' },
                });
                const alreadyLinked = existingDebts.some((d) => matchSaleDebtNote(d.note, sale.id));
                if (!alreadyLinked) {
                    await tx.creditDebt.create({
                        data: {
                            customerId: targetCustomer.id,
                            amount: roundMoney(sale.totalAmount),
                            type: 'DEBT',
                            note: `Facture #${sale.id}`,
                        },
                    });
                }

                await tx.auditLog.create({
                    data: {
                        action: 'UPDATE_SALE_PAYMENT',
                        details: `تحويل الفاتورة #${sale.id} إلى كريدي — الزبون: ${targetCustomer.name} (${roundMoney(sale.totalAmount)} DA)`,
                        userId,
                    },
                });

                return updated;
            }

            // Target is CASH (Mark as Paid)
            if (sale.paymentType === 'CASH') {
                return sale;
            }

            if (sale.customerId) {
                const customerDebts = await tx.creditDebt.findMany({
                    where: { customerId: sale.customerId },
                });
                const linkedDebt =
                    customerDebts.find(
                        (d) => d.type === 'DEBT' && matchSaleDebtNote(d.note, sale.id) && roundMoney(d.amount) === roundMoney(sale.totalAmount)
                    ) || customerDebts.find((d) => d.type === 'DEBT' && matchSaleDebtNote(d.note, sale.id));

                if (linkedDebt) {
                    await tx.creditDebt.delete({ where: { id: linkedDebt.id } });
                } else {
                    // Fallback if legacy debt note didn't include #saleId: offset up to current customer balance
                    const currentBalance = roundMoney(
                        customerDebts.reduce((sum, d) => (d.type === 'DEBT' ? sum + d.amount : sum - d.amount), 0)
                    );
                    const settleAmount = Math.min(roundMoney(sale.totalAmount), Math.max(0, currentBalance));
                    if (settleAmount > 0) {
                        await tx.creditDebt.create({
                            data: {
                                customerId: sale.customerId,
                                amount: settleAmount,
                                type: 'PAYMENT',
                                note: `Règlement Facture #${sale.id}`,
                            },
                        });
                    }
                }
            }

            const updated = await tx.sale.update({
                where: { id: sale.id },
                data: {
                    paymentType: 'CASH',
                    paidAmount: roundMoney(sale.totalAmount),
                },
                include: { customer: true, items: { include: { product: true } } },
            });

            await tx.auditLog.create({
                data: {
                    action: 'UPDATE_SALE_PAYMENT',
                    details: `تحويل الفاتورة #${sale.id} من كريدي إلى نقداً (مدفوعة) (${roundMoney(sale.totalAmount)} DA)`,
                    userId,
                },
            });

            return updated;
        });

        return { success: true, sale: updatedSale };
    } catch (err) {
        console.error("update-sale-payment error:", err);
        return {
            success: false,
            message: err?.message || 'فشل تعديل حالة الدفع',
        };
    }
});

// PARTIAL RETURN — return selected quantities from an existing sale with atomic restock + cash/kridi refund
ipcMain.handle("partial-return-sale", async (event, arg) => {
    try {
        const saleId = parseInt(arg?.saleId, 10);
        const userId = arg?.userId ? parseInt(arg.userId, 10) : null;
        const reqItems = Array.isArray(arg?.items) ? arg.items : [];
        if (!Number.isInteger(saleId) || reqItems.length === 0) {
            return { success: false, message: 'Veuillez sélectionner au moins un article à retourner / يرجى اختيار منتج واحد على الأقل' };
        }

        const result = await prisma.$transaction(async (tx) => {
            const sale = await tx.sale.findUnique({
                where: { id: saleId },
                include: { items: { include: { product: true } }, customer: true },
            });
            if (!sale) throw new Error('Vente introuvable / الفاتورة غير موجودة');

            const itemById = new Map(sale.items.map((it) => [it.id, it]));
            let rawReturnTotal = 0;
            const processed = [];

            for (const req of reqItems) {
                const saleItemId = parseInt(req?.saleItemId, 10);
                const returnQty = roundMoney(Number(req?.returnQty || 0));
                if (!Number.isInteger(saleItemId) || returnQty <= 0) continue;

                const saleItem = itemById.get(saleItemId);
                if (!saleItem) continue;
                const clampedQty = Math.min(roundMoney(saleItem.quantity), returnQty);
                if (clampedQty <= 0) continue;

                const lineRefund = roundMoney(clampedQty * Number(saleItem.unitPrice || 0));
                rawReturnTotal = roundMoney(rawReturnTotal + lineRefund);
                processed.push({
                    saleItem,
                    returnQty: clampedQty,
                    restock: req?.restock !== false,
                    lineRefund,
                });
            }

            if (processed.length === 0) {
                throw new Error('Aucune quantité valide sélectionnée / لا توجد كمية صالحة للإرجاع');
            }

            const returnTotal = roundMoney(Math.min(Number(sale.totalAmount || 0), rawReturnTotal));

            for (const entry of processed) {
                const { saleItem, returnQty, restock } = entry;
                if (restock && saleItem.productId) {
                    await tx.product.updateMany({
                        where: { id: saleItem.productId },
                        data: { stock: { increment: returnQty } },
                    });
                }
                const remainingQty = roundMoney(Number(saleItem.quantity) - returnQty);
                if (remainingQty <= 0.0001) {
                    await tx.saleItem.delete({ where: { id: saleItem.id } });
                } else {
                    await tx.saleItem.update({
                        where: { id: saleItem.id },
                        data: {
                            quantity: remainingQty,
                            subtotal: roundMoney(remainingQty * Number(saleItem.unitPrice || 0)),
                        },
                    });
                }
            }

            const remainingItems = await tx.saleItem.findMany({ where: { saleId: sale.id } });
            const newSaleTotal = remainingItems.length === 0
                ? 0
                : roundMoney(Math.max(0, Number(sale.totalAmount || 0) - returnTotal));

            let creditReduction = 0;
            let cashRefund = returnTotal;
            let newPaidAmount = newSaleTotal;

            if (sale.paymentType === 'CREDIT' && sale.customerId) {
                const unpaidBefore = roundMoney(Math.max(0, Number(sale.totalAmount || 0) - Number(sale.paidAmount || 0)));
                creditReduction = roundMoney(Math.min(unpaidBefore, returnTotal));
                cashRefund = roundMoney(Math.max(0, returnTotal - creditReduction));
                newPaidAmount = roundMoney(Math.max(0, Number(sale.paidAmount || 0) - cashRefund));

                if (creditReduction > 0) {
                    const debts = await tx.creditDebt.findMany({ where: { customerId: sale.customerId } });
                    const linkedDebt = debts.find((d) => d.type === 'DEBT' && matchSaleDebtNote(d.note, sale.id));
                    if (linkedDebt) {
                        const nextDebtAmt = roundMoney(Number(linkedDebt.amount || 0) - creditReduction);
                        if (nextDebtAmt <= 0.01) {
                            await tx.creditDebt.delete({ where: { id: linkedDebt.id } });
                        } else {
                            await tx.creditDebt.update({
                                where: { id: linkedDebt.id },
                                data: { amount: nextDebtAmt },
                            });
                        }
                    } else {
                        const bal = roundMoney(debts.reduce((s, d) => (d.type === 'DEBT' ? s + d.amount : s - d.amount), 0));
                        const offset = Math.min(creditReduction, Math.max(0, bal));
                        if (offset > 0) {
                            await tx.creditDebt.create({
                                data: {
                                    customerId: sale.customerId,
                                    amount: offset,
                                    type: 'PAYMENT',
                                    note: `Retour Facture #${sale.id}`,
                                },
                            });
                        }
                    }
                }
            }

            let updatedSale = null;
            let saleDeleted = false;
            if (remainingItems.length === 0) {
                await tx.sale.delete({ where: { id: sale.id } });
                saleDeleted = true;
            } else {
                const nextType = sale.paymentType === 'CREDIT' && newPaidAmount >= newSaleTotal && newSaleTotal > 0 ? 'CASH' : sale.paymentType;
                updatedSale = await tx.sale.update({
                    where: { id: sale.id },
                    data: {
                        totalAmount: newSaleTotal,
                        paidAmount: newPaidAmount,
                        paymentType: nextType,
                    },
                    include: { customer: true, items: { include: { product: true } } },
                });
            }

            const summaryText = processed
                .map((p) => `${p.saleItem.product?.name || p.saleItem.productName || 'Article'} ×${p.returnQty}`)
                .join(', ');
            await tx.auditLog.create({
                data: {
                    action: 'PARTIAL_RETURN',
                    details: `Retour Facture #${sale.id} (${summaryText}) — Total: ${returnTotal} DA | Remb. Espèces: ${cashRefund} DA | Réduc. Crédit: ${creditReduction} DA`,
                    userId,
                },
            });

            return { returnTotal, cashRefund, creditReduction, saleDeleted, sale: updatedSale };
        });

        return { success: true, ...result };
    } catch (err) {
        console.error("partial-return-sale error:", err);
        return { success: false, message: err?.message || 'Échec du retour partiel' };
    }
});

// DELETE SALE — supports stock restore and exact debt correction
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
        // Restore stock if requested (skip items whose product was previously force-deleted)
        if (options.restoreStock) {
            for (const item of sale.items) {
                if (item.productId) {
                    await tx.product.updateMany({
                        where: { id: item.productId },
                        data: { stock: { increment: item.quantity } }
                    });
                }
            }
        }
        
        // Fix debt if it was a credit sale and requested (exact #saleId token match so #1 never matches #10)
        if (options.fixDebt && sale.paymentType === 'CREDIT' && sale.customerId) {
            const debts = await tx.creditDebt.findMany({
                where: {
                    customerId: sale.customerId,
                    type: 'DEBT',
                }
            });
            const match =
                debts.find((d) => matchSaleDebtNote(d.note, sale.id) && roundMoney(d.amount) === roundMoney(sale.totalAmount)) ||
                debts.find((d) => matchSaleDebtNote(d.note, sale.id));
            if (match) {
                await tx.creditDebt.delete({ where: { id: match.id } });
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

ipcMain.handle("backup-now", async (event, customFolder) => {
    let targetFolder = customFolder;
    if (!targetFolder) {
        const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
        targetFolder = settings?.autoBackupPath;
    }
    if (!targetFolder || !fs.existsSync(targetFolder)) {
        throw new Error("Aucun dossier de sauvegarde valide sélectionné.");
    }
    return await performAtomicBackup(targetFolder);
});

ipcMain.handle("list-backups", async (event, customFolder) => {
    let targetFolder = customFolder;
    if (!targetFolder) {
        const settings = await prisma.storeSettings.findUnique({ where: { id: 1 } });
        targetFolder = settings?.autoBackupPath;
    }
    if (!targetFolder || !fs.existsSync(targetFolder)) {
        return { latest: null, history: [], totalFolderBytes: 0, imagesCount: 0 };
    }

    const inspectFile = (fullPath, label) => {
        if (!fs.existsSync(fullPath)) return null;
        const st = fs.statSync(fullPath);
        return {
            name: path.basename(fullPath),
            label: label || path.basename(fullPath),
            fullPath,
            sizeBytes: st.size,
            modifiedAt: st.mtime.toISOString(),
        };
    };

    const latest = inspectFile(path.join(targetFolder, "dzpos_latest.db"), "dzpos_latest.db");
    const historyDir = path.join(targetFolder, "history");
    const history = [];
    if (fs.existsSync(historyDir)) {
        for (const name of fs.readdirSync(historyDir)) {
            if (/\.db$/i.test(name)) {
                const info = inspectFile(path.join(historyDir, name), name);
                if (info) history.push(info);
            }
        }
    }
    // Also detect legacy backup_dzpos_*.db files placed directly in targetFolder
    for (const name of fs.readdirSync(targetFolder)) {
        if (/^backup_dzpos_.*\.db$/i.test(name)) {
            const info = inspectFile(path.join(targetFolder, name), name);
            if (info) history.push(info);
        }
    }
    history.sort((a, b) => new Date(b.modifiedAt) - new Date(a.modifiedAt));

    let imagesCount = 0;
    const backupImagesDir = path.join(targetFolder, "product-images");
    if (fs.existsSync(backupImagesDir)) {
        imagesCount = fs.readdirSync(backupImagesDir).filter((f) => !f.startsWith(".")).length;
    }

    return {
        latest,
        history,
        totalFolderBytes: getDirectorySizeBytes(targetFolder),
        imagesCount,
    };
});

ipcMain.handle("select-backup-file", async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ["openFile"],
        filters: [{ name: "Dz POS Database Backup", extensions: ["db", "sqlite"] }],
    });
    if (canceled || !filePaths || filePaths.length === 0) return null;
    return filePaths[0];
});

ipcMain.handle("restore-backup", async (event, { filePath } = {}) => {
    if (!filePath || !fs.existsSync(filePath)) {
        throw new Error("Fichier de sauvegarde introuvable.");
    }
    if (path.resolve(filePath) === path.resolve(dbPath)) {
        throw new Error("Impossible de restaurer le fichier actif sur lui-même.");
    }

    // 1. Validate SQLite magic header
    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(filePath, "r");
    try {
        fs.readSync(fd, headerBuf, 0, 16, 0);
    } finally {
        fs.closeSync(fd);
    }
    if (headerBuf.toString("utf8", 0, 15) !== "SQLite format 3") {
        throw new Error("Fichier invalide : ce n'est pas une base SQLite Dz POS Pro.");
    }

    // 2. Validate required Dz POS Pro tables using SQLite ATTACH (read-only structure check)
    let attached = false;
    try {
        await prisma.$executeRawUnsafe(`ATTACH DATABASE '${escapeSqlLiteral(filePath)}' AS verify_restore`);
        attached = true;
        const tables = await prisma.$queryRawUnsafe(
            `SELECT name FROM verify_restore.sqlite_master WHERE type='table'`
        );
        const tableNames = new Set(tables.map((t) => t.name));
        if (!tableNames.has("Product") || !tableNames.has("User") || !tableNames.has("StoreSettings")) {
            throw new Error("Base de données incompatible : tables Dz POS Pro manquantes.");
        }
    } finally {
        if (attached) {
            await prisma.$executeRawUnsafe(`DETACH DATABASE verify_restore`).catch(() => {});
        }
    }

    // 3. Create pre-restore safety snapshot of current live database
    const safetyPath = `${dbPath}.before_restore`;
    try {
        if (fs.existsSync(safetyPath)) fs.unlinkSync(safetyPath);
        await prisma.$executeRawUnsafe(`VACUUM INTO '${escapeSqlLiteral(safetyPath)}'`);
    } catch (e) {
        console.error("Safety pre-restore snapshot warning:", e);
    }

    // 4. Stop auto-backup timer, disconnect Prisma, remove stale WAL/SHM files, and copy restored DB (Windows EBUSY-safe)
    if (backupTimer) {
        clearInterval(backupTimer);
        backupTimer = null;
    }
    await prisma.$disconnect();

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let copied = false;
    let lastCopyErr = null;
    for (let attempt = 0; attempt < 6; attempt++) {
        try {
            for (const suffix of ["-wal", "-shm"]) {
                const walFile = `${dbPath}${suffix}`;
                if (fs.existsSync(walFile)) {
                    fs.unlinkSync(walFile);
                }
            }
            fs.copyFileSync(filePath, dbPath);
            copied = true;
            break;
        } catch (err) {
            lastCopyErr = err;
            await sleep(150);
        }
    }
    if (!copied) {
        throw lastCopyErr || new Error("Impossible de remplacer la base de données.");
    }

    // 5. Restore accompanying product-images folder if present beside backup or parent of history/
    const backupDir = path.dirname(filePath);
    const candidateImgDirs = [
        path.join(backupDir, "product-images"),
        path.join(path.dirname(backupDir), "product-images"),
    ];
    for (const candidate of candidateImgDirs) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
            syncImagesFolder(candidate, imagesDir);
            break;
        }
    }

    // 6. Release single-instance lock BEFORE relaunch so Windows allows the new instance immediately
    quitBackupDone = true;
    setTimeout(() => {
        app.releaseSingleInstanceLock();
        app.relaunch();
        app.exit(0);
    }, 300);

    return { restored: true, relaunching: true };
});
ipcMain.handle("get-daily-stats", async () => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(); end.setHours(23, 59, 59, 999);
    const sales = await prisma.sale.findMany({
        where: { createdAt: { gte: start, lte: end } },
        include: { items: { include: { product: true } } }
    });

    // Realized cash includes full CASH sales plus any upfront cash paid on split CREDIT sales.
    const totalRevenue = roundMoney(
        sales.reduce((sum, s) => {
            if (s.paymentType === 'CREDIT') return sum + Math.max(0, Number(s.paidAmount || 0));
            return sum + Number(s.paidAmount ?? s.totalAmount ?? 0);
        }, 0)
    );
    const totalProfit = roundMoney(
        sales.reduce((sum, s) => sum + calcSaleProfit(s), 0)
    );
    const todayCreditSales = roundMoney(
        sales
            .filter((s) => s.paymentType === 'CREDIT')
            .reduce((sum, s) => sum + Math.max(0, roundMoney(Number(s.totalAmount || 0) - Number(s.paidAmount || 0))), 0)
    );

    // Sum per-customer clamped unpaid debt so Reports ALWAYS matches CustomersView total exactly
    const customers = await prisma.customer.findMany({ include: { debts: true } });
    const totalUnpaidCredit = roundMoney(
        customers.reduce((sum, c) => {
            const custDebt = c.debts.reduce(
                (acc, d) => (d.type === 'DEBT' ? acc + Number(d.amount || 0) : acc - Number(d.amount || 0)),
                0
            );
            return sum + Math.max(0, roundMoney(custDebt));
        }, 0)
    );

    return { totalRevenue, totalProfit, totalUnpaidCredit, todayCreditSales };
});

// END-OF-DAY THERMAL Z-REPORT ("Clôture de Caisse") — Exact cash drawer accounting for today
ipcMain.handle("get-daily-z-report", async (event, opts = {}) => {
    const now = new Date();
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(now); end.setHours(23, 59, 59, 999);

    const [sales, todayPayments, todayPurchases, todayExpenses] = await Promise.all([
        prisma.sale.findMany({
            where: { createdAt: { gte: start, lte: end } },
            include: { items: { include: { product: true } } },
        }),
        prisma.creditDebt.findMany({
            where: { type: "PAYMENT", createdAt: { gte: start, lte: end } },
        }),
        prisma.purchase.findMany({
            where: { createdAt: { gte: start, lte: end }, paidAmount: { gt: 0 } },
        }),
        prisma.expense.findMany({
            where: { date: { gte: start, lte: end } },
        }),
    ]);

    const todaySaleIds = new Set(sales.map((s) => s.id));
    let totalSalesGross = 0;
    let cashFromSales = 0;
    let creditSalesUnpaid = 0;
    let dailyProfit = 0;
    let cashTicketsCount = 0;
    let creditTicketsCount = 0;
    let itemsSoldCount = 0;

    for (const s of sales) {
        const saleTotal = roundMoney(Number(s.totalAmount || 0));
        totalSalesGross = roundMoney(totalSalesGross + saleTotal);
        dailyProfit = roundMoney(dailyProfit + calcSaleProfit(s));

        if (s.paymentType === "CREDIT") {
            creditTicketsCount++;
            const upfront = Math.max(0, roundMoney(Number(s.paidAmount || 0)));
            cashFromSales = roundMoney(cashFromSales + upfront);
            creditSalesUnpaid = roundMoney(creditSalesUnpaid + Math.max(0, roundMoney(saleTotal - upfront)));
        } else {
            cashTicketsCount++;
            cashFromSales = roundMoney(cashFromSales + roundMoney(Number(s.paidAmount ?? saleTotal)));
        }

        for (const it of s.items || []) {
            itemsSoldCount = roundMoney(itemsSoldCount + Number(it.quantity || 0));
        }
    }

    // Genuine cash collected from customer credit payments today:
    // - Exclude partial-return debt offsets ("Retour Facture #...") which involve zero cash in
    // - Exclude same-day Credit->Cash flip settlements ("Règlement Facture #ID") already counted in cashFromSales
    let creditPaymentsCollected = 0;
    let creditPaymentsCount = 0;
    for (const pay of todayPayments) {
        const note = String(pay.note || "");
        if (/^Retour Facture #\d+/i.test(note)) continue;
        const regMatch = /^Règlement Facture #(\d+)/i.exec(note);
        if (regMatch && todaySaleIds.has(parseInt(regMatch[1], 10))) continue;
        creditPaymentsCollected = roundMoney(creditPaymentsCollected + Math.max(0, Number(pay.amount || 0)));
        creditPaymentsCount++;
    }

    const supplierCashOut = roundMoney(
        todayPurchases.reduce((sum, p) => sum + Math.max(0, Number(p.paidAmount || 0)), 0)
    );
    const expensesCashOut = roundMoney(
        todayExpenses.reduce((sum, e) => sum + Math.max(0, Number(e.amount || 0)), 0)
    );
    const totalCashIn = roundMoney(cashFromSales + creditPaymentsCollected);
    const totalCashOut = roundMoney(supplierCashOut + expensesCashOut);
    const expectedNetDrawer = roundMoney(totalCashIn - totalCashOut);

    if (opts?.logAudit) {
        await prisma.auditLog.create({
            data: {
                action: "PRINT_Z_REPORT",
                details: `Clôture du jour ${formatLocalDateKey(now)} | Tickets: ${sales.length} | Espèces: ${cashFromSales} DA | Vers. clients: ${creditPaymentsCollected} DA | Net caisse: ${expectedNetDrawer} DA`,
                userId: opts?.userId ? parseInt(opts.userId, 10) : null,
            },
        }).catch(() => {});
    }

    return {
        dateKey: formatLocalDateKey(now),
        generatedAt: now.toISOString(),
        ticketsCount: sales.length,
        cashTicketsCount,
        creditTicketsCount,
        itemsSoldCount,
        totalSalesGross,
        cashFromSales,
        creditSalesUnpaid,
        creditPaymentsCollected,
        creditPaymentsCount,
        supplierCashOut,
        expensesCashOut,
        totalCashIn,
        totalCashOut,
        expectedNetDrawer,
        dailyProfit,
    };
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
        // Realized cash daily revenue (CASH + cash upfront on split CREDIT) so Today's bar matches Today's Sales KPI identically
        const total = roundMoney(
            sales.reduce((sum, s) => {
                if (s.paymentType === 'CREDIT') return sum + Math.max(0, Number(s.paidAmount || 0));
                return sum + Number(s.paidAmount ?? s.totalAmount ?? 0);
            }, 0)
        );
        days.push({ dayIndex: date.getDay(), date: formatLocalDateKey(date), value: total });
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
            existing.value = roundMoney(existing.value + Number(item.quantity || 0));
        } else {
            productMap.set(key, {
                name: item.product.name,
                value: roundMoney(Number(item.quantity || 0)),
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
            const cashPart = Math.max(0, Number(sale.paidAmount || 0));
            const creditPart = Math.max(0, roundMoney(Number(sale.totalAmount || 0) - cashPart));
            if (cashPart > 0) cashTotal = roundMoney(cashTotal + cashPart);
            creditTotal = roundMoney(creditTotal + creditPart);
        } else {
            cashTotal = roundMoney(cashTotal + Number(sale.paidAmount ?? sale.totalAmount ?? 0));
        }
    }
    const paymentMethods = [
        { key: 'cash', value: cashTotal },
        { key: 'credit', value: creditTotal }
    ];

    return { topProducts, paymentMethods };
});

// GET SUPPLIERS — includes purchases & audited facture items (with live product stock/price refs)
ipcMain.handle("get-suppliers", async () => {
    return await prisma.supplier.findMany({
        include: {
            purchases: {
                orderBy: { createdAt: 'desc' },
                include: {
                    items: {
                        orderBy: { id: 'asc' },
                        include: {
                            product: {
                                select: {
                                    id: true,
                                    name: true,
                                    barcode: true,
                                    imagePath: true,
                                    costPrice: true,
                                    sellingPrice: true,
                                    discountType: true,
                                    discountValue: true,
                                    stock: true,
                                    alertStock: true,
                                    isPinned: true,
                                }
                            }
                        }
                    },
                    batches: true
                }
            }
        }
    });
});
ipcMain.handle("create-supplier", async (event, data) => await prisma.supplier.create({ data }));
ipcMain.handle("update-supplier", async (event, rawData) => {
    const id = parseInt(rawData?.id, 10);
    if (!Number.isInteger(id)) throw new Error('Fournisseur invalide / مورد غير صالح');
    const name = String(rawData?.name || '').trim();
    if (!name) throw new Error('Le nom du fournisseur est obligatoire / اسم المورد مطلوب');
    const phone = rawData?.phone ? String(rawData.phone).trim() : null;
    const ALGERIAN_PHONE_REGEX = /^0[2-7]\d{7,8}$/;
    if (phone && !ALGERIAN_PHONE_REGEX.test(phone.replace(/\s/g, ''))) {
        throw new Error('Numéro invalide (Mobile: 05/06/07, Fixe: 02/03/04) / رقم الهاتف غير صحيح');
    }
    return await prisma.supplier.update({ where: { id }, data: { name, phone } });
});
ipcMain.handle("add-purchase", async (event, data) => await prisma.purchase.create({ data }));

// --- SHARED 3-CASE AUTOMATIC STOCK & FIFO BATCH ENGINE FOR SUPPLIER FACTURES ---
function normalizeFacturePayload(payload) {
    const supplierId = parseInt(payload?.supplierId, 10);
    if (!Number.isInteger(supplierId)) {
        throw new Error("Fournisseur invalide / مورد غير صالح");
    }

    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const discount = Math.max(0, roundMoney(Number(payload?.discount) || 0));
    const parsedPaperTotal =
        payload?.paperTotal !== null && payload?.paperTotal !== undefined && payload?.paperTotal !== ''
            ? roundMoney(Math.max(0, Number(payload.paperTotal) || 0))
            : null;
    const status = ['PAID', 'PARTIAL', 'UNPAID'].includes(payload?.status) ? payload.status : 'UNPAID';
    const invoiceNumber = payload?.invoiceNumber ? String(payload.invoiceNumber).trim() : null;
    const userId = payload?.userId ? parseInt(payload.userId, 10) : null;
    const updateStock = payload?.updateStock !== false; // Default ON

    const normalizedItems = [];
    let computedSubtotal = 0;

    for (const row of rawItems) {
        const mode = row?.mode === 'PACK' ? 'PACK' : 'UNIT';
        const qty = Math.max(0.01, Number(row?.quantity) || 0);
        const unitsPerPack = mode === 'PACK' ? Math.max(1, Number(row?.unitsPerPack) || 1) : 1;
        const totalUnits = roundMoney(qty * unitsPerPack);
        const invoiceLinePrice = Math.max(0, roundMoney(Number(row?.invoiceLinePrice) || 0));
        const invoiceUnitCost = mode === 'PACK'
            ? roundMoney(invoiceLinePrice / unitsPerPack)
            : invoiceLinePrice;
        const lineTotal = roundMoney(qty * invoiceLinePrice);
        const previousCostPrice = Math.max(0, roundMoney(Number(row?.previousCostPrice) || 0));
        const newSellingPrice =
            row?.newSellingPrice !== null && row?.newSellingPrice !== undefined && row?.newSellingPrice !== ''
                ? Math.max(0, roundMoney(Number(row.newSellingPrice) || 0))
                : null;
        const priceVariance = roundMoney((invoiceUnitCost - previousCostPrice) * totalUnits);

        computedSubtotal = roundMoney(computedSubtotal + lineTotal);
        normalizedItems.push({
            productId: row?.productId ? parseInt(row.productId, 10) : null,
            productName: String(row?.productName || 'Article').trim(),
            barcode: row?.barcode ? String(row.barcode).trim() : null,
            mode,
            quantity: qty,
            unitsPerPack,
            totalUnits,
            previousCostPrice,
            invoiceUnitCost,
            invoiceLinePrice,
            lineTotal,
            newSellingPrice,
            hasDiscountPayload: row?.discountType !== undefined || row?.discountValue !== undefined,
            ...sanitizeProductDiscount(row?.discountType, row?.discountValue),
            priceVariance,
            applyPriceUpdate: Boolean(row?.applyPriceUpdate),
            priceStrategy: row?.priceStrategy === 'IMMEDIATE' ? 'IMMEDIATE' : 'FIFO',
        });
    }

    const baseTotal = parsedPaperTotal !== null && parsedPaperTotal > 0 ? parsedPaperTotal : computedSubtotal;
    const netTotal = roundMoney(Math.max(0, baseTotal - discount));
    if (netTotal <= 0 && normalizedItems.length === 0) {
        throw new Error("Veuillez saisir le total facture ou scanner au moins un article");
    }

    let paidAmount = 0;
    if (status === 'PAID') {
        paidAmount = netTotal;
    } else if (status === 'PARTIAL') {
        paidAmount = Math.min(netTotal, Math.max(0, roundMoney(Number(payload?.paidAmount) || 0)));
    }

    return {
        supplierId,
        discount,
        parsedPaperTotal,
        status,
        invoiceNumber,
        userId,
        updateStock,
        normalizedItems,
        netTotal,
        paidAmount,
    };
}

// Reverses any unconsumed FIFO StockBatches & direct stockAdded created by a prior facture (for clean Modify / Delete)
async function rollbackFactureStockInTx(tx, purchaseId) {
    await tx.stockBatch.deleteMany({ where: { purchaseId } });
    const oldItems = await tx.purchaseItem.findMany({ where: { purchaseId } });
    for (const oldItem of oldItems) {
        const added = Number(oldItem.stockAdded || 0);
        if (oldItem.productId && added > 0) {
            const prod = await tx.product.findUnique({ where: { id: oldItem.productId } });
            if (prod) {
                const revertedStock = Math.max(0, roundMoney(Number(prod.stock || 0) - added));
                await tx.product.update({ where: { id: prod.id }, data: { stock: revertedStock } });
            }
        }
    }
}

// Executes the exact 3-case mathematical rule automatically per facture line item
async function applyFactureLinesInTx(tx, purchaseId, normalizedItems, updateStock) {
    let updatedPriceCount = 0;
    let directStockCount = 0;
    let queuedBatchCount = 0;
    const itemsToCreate = [];

    for (const item of normalizedItems) {
        let applied = false;
        let stockAction = 'NONE';
        let stockAdded = 0;

        if (item.productId) {
            const existingProd = await tx.product.findUnique({ where: { id: item.productId } });
            if (existingProd) {
                const curStock = Number(existingProd.stock || 0);
                const curCost = roundMoney(Number(existingProd.costPrice || 0));
                const curSell = roundMoney(Number(existingProd.sellingPrice || 0));
                const nextCost = Number.isFinite(item.invoiceUnitCost) && item.invoiceUnitCost >= 0 ? item.invoiceUnitCost : curCost;
                const nextSell = item.newSellingPrice !== null && Number.isFinite(item.newSellingPrice) && item.newSellingPrice >= 0
                    ? item.newSellingPrice
                    : curSell;

                const costChanged = Math.abs(nextCost - curCost) > 0.001;
                const sellChanged = Math.abs(nextSell - curSell) > 0.001;
                const priceChanged = costChanged || sellChanged;

                if (updateStock) {
                    if (curStock <= 0) {
                        // CASE 1: Old stock <= 0 -> Add quantity directly & update prices immediately (no batch needed)
                        const updateData = { stock: roundMoney(Math.max(0, curStock) + item.totalUnits) };
                        if (costChanged && (item.applyPriceUpdate || curCost === 0)) {
                            updateData.costPrice = nextCost;
                        }
                        if (sellChanged && (item.applyPriceUpdate || curSell === 0)) {
                            updateData.sellingPrice = nextSell;
                        }
                        if (item.hasDiscountPayload) {
                            updateData.discountType = item.discountType;
                            updateData.discountValue = item.discountValue;
                        }
                        await tx.product.update({ where: { id: existingProd.id }, data: updateData });
                        stockAction = 'DIRECT_RESTOCK';
                        stockAdded = item.totalUnits;
                        directStockCount++;
                        if (updateData.costPrice !== undefined || updateData.sellingPrice !== undefined) {
                            updatedPriceCount++;
                            applied = true;
                        }
                    } else if (!priceChanged || !item.applyPriceUpdate) {
                        // CASE 2: Old stock > 0 & prices unchanged -> Add quantity directly (e.g. 50 + 20 = 70)
                        const case2Data = { stock: roundMoney(curStock + item.totalUnits) };
                        if (item.hasDiscountPayload) {
                            case2Data.discountType = item.discountType;
                            case2Data.discountValue = item.discountValue;
                        }
                        await tx.product.update({
                            where: { id: existingProd.id },
                            data: case2Data,
                        });
                        stockAction = 'DIRECT_ADD';
                        stockAdded = item.totalUnits;
                        directStockCount++;
                    } else if (item.priceStrategy === 'IMMEDIATE') {
                        // CASE 3 Override: Owner explicitly chose immediate reprice
                        const immData = {
                            stock: roundMoney(curStock + item.totalUnits),
                            costPrice: nextCost,
                            sellingPrice: nextSell,
                        };
                        if (item.hasDiscountPayload) {
                            immData.discountType = item.discountType;
                            immData.discountValue = item.discountValue;
                        }
                        await tx.product.update({
                            where: { id: existingProd.id },
                            data: immData,
                        });
                        stockAction = 'IMMEDIATE_REPRICE';
                        stockAdded = item.totalUnits;
                        directStockCount++;
                        updatedPriceCount++;
                        applied = true;
                    } else {
                        // CASE 3 Default (FIFO Queue): Old stock > 0 & price changed ->
                        // Keep active shelf at old price until depleted; queue new batch in StockBatch!
                        await tx.stockBatch.create({
                            data: {
                                productId: existingProd.id,
                                purchaseId,
                                initialQty: item.totalUnits,
                                remainingQty: item.totalUnits,
                                costPrice: nextCost,
                                sellingPrice: nextSell,
                            },
                        });
                        if (item.hasDiscountPayload) {
                            await tx.product.update({
                                where: { id: existingProd.id },
                                data: {
                                    discountType: item.discountType,
                                    discountValue: item.discountValue,
                                },
                            });
                        }
                        stockAction = 'FIFO_BATCH';
                        stockAdded = 0;
                        queuedBatchCount++;
                        applied = true;
                    }
                } else if ((item.applyPriceUpdate && priceChanged) || item.hasDiscountPayload) {
                    // updateStock unchecked: price/remise-only update
                    const priceOnlyData = {};
                    if (item.applyPriceUpdate && costChanged) priceOnlyData.costPrice = nextCost;
                    if (item.applyPriceUpdate && sellChanged) priceOnlyData.sellingPrice = nextSell;
                    if (item.hasDiscountPayload) {
                        priceOnlyData.discountType = item.discountType;
                        priceOnlyData.discountValue = item.discountValue;
                    }
                    await tx.product.update({ where: { id: existingProd.id }, data: priceOnlyData });
                    stockAction = 'PRICE_ONLY';
                    if (priceOnlyData.costPrice !== undefined || priceOnlyData.sellingPrice !== undefined) {
                        updatedPriceCount++;
                        applied = true;
                    }
                }
            }
        }

        itemsToCreate.push({
            purchaseId,
            productId: item.productId,
            productName: item.productName,
            barcode: item.barcode,
            mode: item.mode,
            quantity: item.quantity,
            unitsPerPack: item.unitsPerPack,
            totalUnits: item.totalUnits,
            previousCostPrice: item.previousCostPrice,
            invoiceUnitCost: item.invoiceUnitCost,
            invoiceLinePrice: item.invoiceLinePrice,
            lineTotal: item.lineTotal,
            newSellingPrice: item.newSellingPrice,
            priceVariance: item.priceVariance,
            pricesApplied: applied,
            stockAction,
            stockAdded,
        });
    }

    if (itemsToCreate.length > 0) {
        await tx.purchaseItem.createMany({ data: itemsToCreate });
    }

    return { updatedPriceCount, directStockCount, queuedBatchCount, itemsCount: itemsToCreate.length };
}

// SAVE NEW SUPPLIER FACTURE (3-Case Auto Stock + FIFO Batch Engine)
ipcMain.handle("save-supplier-facture", async (event, payload) => {
    const parsed = normalizeFacturePayload(payload);

    return await prisma.$transaction(async (tx) => {
        const createdPurchase = await tx.purchase.create({
            data: {
                supplierId: parsed.supplierId,
                totalAmount: parsed.netTotal,
                paperTotal: parsed.parsedPaperTotal,
                discount: parsed.discount,
                paidAmount: parsed.paidAmount,
                status: parsed.status,
                invoiceNumber: parsed.invoiceNumber,
                updateStock: parsed.updateStock,
            },
        });

        const summary = await applyFactureLinesInTx(
            tx,
            createdPurchase.id,
            parsed.normalizedItems,
            parsed.updateStock
        );

        const purchase = await tx.purchase.findUnique({
            where: { id: createdPurchase.id },
            include: { items: true, batches: true },
        });

        await tx.auditLog.create({
            data: {
                action: 'SUPPLIER_FACTURE_AUDIT',
                details: `BL ${parsed.invoiceNumber || '#' + purchase.id} | Total: ${parsed.netTotal} DA | Articles: ${summary.itemsCount} | Stock direct: ${summary.directStockCount} | Lots FIFO: ${summary.queuedBatchCount} | Prix MAJ: ${summary.updatedPriceCount}`,
                userId: Number.isInteger(parsed.userId) ? parsed.userId : null,
            },
        });

        return { purchase, ...summary };
    });
});

// UPDATE EXISTING SUPPLIER FACTURE (Clean stock/batch rollback + re-apply 3-case engine — zero double-counting!)
ipcMain.handle("update-supplier-facture", async (event, payload) => {
    const purchaseId = parseInt(payload?.id, 10);
    if (!Number.isInteger(purchaseId)) throw new Error("Facture invalide");

    const existingPurchase = await prisma.purchase.findUnique({ where: { id: purchaseId } });
    if (!existingPurchase) throw new Error("Facture introuvable");
    if (existingPurchase.status === 'PAYMENT') {
        throw new Error("Les versements ne peuvent pas être modifiés comme facture");
    }

    const parsed = normalizeFacturePayload(payload);

    return await prisma.$transaction(async (tx) => {
        await rollbackFactureStockInTx(tx, purchaseId);
        await tx.purchaseItem.deleteMany({ where: { purchaseId } });

        await tx.purchase.update({
            where: { id: purchaseId },
            data: {
                supplierId: parsed.supplierId,
                totalAmount: parsed.netTotal,
                paperTotal: parsed.parsedPaperTotal,
                discount: parsed.discount,
                paidAmount: parsed.paidAmount,
                status: parsed.status,
                invoiceNumber: parsed.invoiceNumber,
                updateStock: parsed.updateStock,
            },
        });

        const summary = await applyFactureLinesInTx(
            tx,
            purchaseId,
            parsed.normalizedItems,
            parsed.updateStock
        );

        const purchase = await tx.purchase.findUnique({
            where: { id: purchaseId },
            include: { items: true, batches: true },
        });

        await tx.auditLog.create({
            data: {
                action: 'SUPPLIER_FACTURE_UPDATE',
                details: `Modification BL ${parsed.invoiceNumber || '#' + purchase.id} | ${existingPurchase.totalAmount} DA -> ${parsed.netTotal} DA | Stock direct: ${summary.directStockCount} | Lots FIFO: ${summary.queuedBatchCount}`,
                userId: Number.isInteger(parsed.userId) ? parsed.userId : null,
            },
        });

        return { purchase, ...summary };
    });
});

// DELETE PURCHASE / FACTURE (Reverses stock/unconsumed FIFO batches created by this facture!)
ipcMain.handle("delete-purchase", async (event, arg) => {
    const id = parseInt(typeof arg === 'object' ? arg.id : arg, 10);
    const userId = typeof arg === 'object' && arg.userId ? parseInt(arg.userId, 10) : null;
    if (!Number.isInteger(id)) throw new Error("Facture invalide");

    const existing = await prisma.purchase.findUnique({
        where: { id },
        include: { supplier: { select: { name: true } } },
    });
    if (!existing) return { success: false };

    await prisma.$transaction(async (tx) => {
        if (existing.status !== 'PAYMENT') {
            await rollbackFactureStockInTx(tx, id);
        }
        await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });
        await tx.purchase.delete({ where: { id } });
        await tx.auditLog.create({
            data: {
                action: 'DELETE_PURCHASE',
                details: `Suppression ${existing.status === 'PAYMENT' ? 'Versement' : 'Facture BL ' + (existing.invoiceNumber || '#' + id)} (${existing.supplier?.name || ''}) — ${existing.status === 'PAYMENT' ? existing.paidAmount : existing.totalAmount} DA`,
                userId: Number.isInteger(userId) ? userId : null,
            },
        });
    });

    return { success: true };
});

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
    const requestedDevice = opts.deviceName ? String(opts.deviceName).trim() : '';

    const printers = await event.sender.getPrintersAsync().catch(() => []);
    if (!printers || printers.length === 0) {
        return { success: false, reason: 'NO_PRINTERS' };
    }

    let resolvedDevice = requestedDevice;
    if (resolvedDevice) {
        const exists = printers.some((p) => p.name === resolvedDevice);
        if (!exists) {
            return { success: false, reason: 'PRINTER_NOT_FOUND', deviceName: resolvedDevice };
        }
    } else {
        const def = printers.find((p) => p.isDefault) || printers[0];
        resolvedDevice = def?.name || '';
    }

    const paperWidthMm = parseFloat(opts.paperWidthMm) === 58 ? 58 : 80;
    const printOpts = {
        silent: true,
        printBackground: true,
        deviceName: resolvedDevice || undefined,
        color: false,
        margins: { marginType: 'none' },
        landscape: false,
        header: '',
        footer: '',
        pageSize: {
            width: Math.round(paperWidthMm * 1000),
            height: 297000
        }
    };
    return new Promise((resolve) => {
        event.sender.print(printOpts, (success, failureReason) => {
            resolve({ success, reason: failureReason || '', deviceName: resolvedDevice });
        });
    });
});

ipcMain.handle("print-barcode", async (event, arg) => {
    const opts = typeof arg === 'string' ? { deviceName: arg } : (arg || {});
    const requestedDevice = opts.deviceName ? String(opts.deviceName).trim() : '';

    const printers = await event.sender.getPrintersAsync().catch(() => []);
    if (!printers || printers.length === 0) {
        return { success: false, reason: 'NO_PRINTERS' };
    }

    let resolvedDevice = requestedDevice;
    if (resolvedDevice) {
        const exists = printers.some((p) => p.name === resolvedDevice);
        if (!exists) {
            return { success: false, reason: 'PRINTER_NOT_FOUND', deviceName: resolvedDevice };
        }
    } else {
        const def = printers.find((p) => p.isDefault) || printers[0];
        resolvedDevice = def?.name || '';
    }

    const copies = Math.max(1, Math.min(100, parseInt(opts.copies, 10) || 1));
    const widthMm = parseFloat(opts.widthMm) || 40;
    const heightMm = parseFloat(opts.heightMm) || 30;
    const printOpts = {
        silent: true,
        printBackground: true,
        deviceName: resolvedDevice || undefined,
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
    return new Promise((resolve) => {
        event.sender.print(printOpts, (success, failureReason) => {
            resolve({ success, reason: failureReason || '', deviceName: resolvedDevice });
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

// ============================================================================
// AUTO-BARCODE GENERATOR (GS1 Internal In-Store EAN-13: 20XXXXXXXXXX + Check)
// ============================================================================
function computeEan13CheckDigit(first12) {
    let sum = 0;
    for (let i = 0; i < 12; i++) {
        const d = parseInt(first12[i], 10);
        sum += i % 2 === 0 ? d : d * 3;
    }
    return String((10 - (sum % 10)) % 10);
}

function buildRandomInternalEan13() {
    // Prefix '20' is GS1-reserved for internal store products (never conflicts with 613... commercial barcodes)
    const timePart = String(Date.now()).slice(-6);
    const randPart = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    const base12 = `20${timePart}${randPart}`;
    return `${base12}${computeEan13CheckDigit(base12)}`;
}

ipcMain.handle("generate-unique-barcode", async () => {
    for (let attempt = 0; attempt < 25; attempt++) {
        const candidate = buildRandomInternalEan13();
        const existing = await prisma.product.findUnique({
            where: { barcode: candidate },
            select: { id: true },
        });
        if (!existing) {
            return { barcode: candidate };
        }
    }
    throw new Error("Impossible de générer un code-barres unique");
});

// ============================================================================
// INVENTORY GLOBAL SUMMARY & STANDALONE MARW ALGERIA ZAKAT ENGINE (85g GOLD)
// ============================================================================
const MARW_NISAB_GOLD_GRAMS = 85; // Strictly 85g gold (20 dinars × 4.25g) — NEVER 87.48g
const MARW_DEFAULT_GOLD_PRICE_DA = 27000; // Official MARW 1447 H / June 18, 2026 AGENOR 18k rate
const MARW_DEFAULT_NISAB_DA = MARW_NISAB_GOLD_GRAMS * MARW_DEFAULT_GOLD_PRICE_DA; // 2,295,000 DA
const MARW_ZAKAT_RATE = 0.025; // 2.5% (ربع العشر)

function computeMarwZakatServer({
    goldPricePerGram = MARW_DEFAULT_GOLD_PRICE_DA,
    useCustomNisab = false,
    nisabDa = MARW_DEFAULT_NISAB_DA,
    valuationMode = 'selling',
    stockSellingValue = 0,
    stockBuyingValue = 0,
    cashAndBank = 0,
    customerCredits = 0,
    doubtfulCredits = 0,
    supplierDebts = 0,
    otherDueBills = 0,
    deductDebts = true,
}) {
    const safeGold = Math.max(0, roundMoney(goldPricePerGram));
    const computedNisab = roundMoney(MARW_NISAB_GOLD_GRAMS * safeGold);
    const nisabThreshold = useCustomNisab && Number(nisabDa) > 0 ? roundMoney(nisabDa) : computedNisab;
    const mode = valuationMode === 'buying' ? 'buying' : 'selling';
    const stockValue = Math.max(0, roundMoney(mode === 'buying' ? stockBuyingValue : stockSellingValue));
    const safeCash = Math.max(0, roundMoney(cashAndBank));
    const safeCredits = Math.max(0, roundMoney(customerCredits));
    const safeDoubtful = Math.max(0, roundMoney(doubtfulCredits));
    const collectableCredits = roundMoney(Math.max(0, safeCredits - safeDoubtful));
    const grossAssets = roundMoney(stockValue + safeCash + collectableCredits);
    const safeSupplierDebts = Math.max(0, roundMoney(supplierDebts));
    const safeOtherBills = Math.max(0, roundMoney(otherDueBills));
    const totalDeductions = deductDebts ? roundMoney(safeSupplierDebts + safeOtherBills) : 0;
    const netWealth = roundMoney(Math.max(0, grossAssets - totalDeductions));
    const isAboveNisab = nisabThreshold > 0 && netWealth >= nisabThreshold;
    const zakatDue = isAboveNisab ? roundMoney(netWealth * MARW_ZAKAT_RATE) : 0;

    return {
        nisabGoldGrams: MARW_NISAB_GOLD_GRAMS,
        goldPricePerGram: safeGold,
        nisabThreshold,
        valuationMode: mode,
        stockValue,
        cashAndBank: safeCash,
        customerCredits: safeCredits,
        doubtfulCredits: safeDoubtful,
        collectableCredits,
        grossAssets,
        supplierDebts: safeSupplierDebts,
        otherDueBills: safeOtherBills,
        deductDebts: Boolean(deductDebts),
        totalDeductions,
        netWealth,
        isAboveNisab,
        zakatDue,
    };
}

async function getOrCreateZakatSettings() {
    const existing = await prisma.zakatSettings.findUnique({ where: { id: 1 } });
    if (existing) return existing;
    try {
        return await prisma.zakatSettings.upsert({
            where: { id: 1 },
            update: {},
            create: {
                id: 1,
                goldPricePerGram: MARW_DEFAULT_GOLD_PRICE_DA,
                nisabDa: MARW_DEFAULT_NISAB_DA,
                useCustomNisab: false,
                valuationMode: 'selling',
                deductDebts: true,
                hawlDate: null,
            },
        });
    } catch (err) {
        if (err?.code === 'P2002') {
            return await prisma.zakatSettings.findUnique({ where: { id: 1 } });
        }
        throw err;
    }
}

async function fetchLiveStockAndDebtTotals() {
    // 1. Merchandise Stock: active shelf stock (WHERE stock > 0) + queued FIFO StockBatch (WHERE remainingQty > 0)
    const [activeRows, batchRows, customerCreditRows, supplierDebtRows] = await Promise.all([
        prisma.$queryRawUnsafe(`
            SELECT
                COALESCE(SUM(stock), 0) AS qty,
                COALESCE(SUM(stock * costPrice), 0) AS buying,
                COALESCE(SUM(stock * sellingPrice), 0) AS selling,
                COUNT(*) AS itemCount
            FROM Product
            WHERE stock > 0
        `),
        prisma.$queryRawUnsafe(`
            SELECT
                COALESCE(SUM(remainingQty), 0) AS qty,
                COALESCE(SUM(remainingQty * costPrice), 0) AS buying,
                COALESCE(SUM(remainingQty * sellingPrice), 0) AS selling,
                COUNT(*) AS batchCount
            FROM StockBatch
            WHERE remainingQty > 0
        `),
        prisma.$queryRawUnsafe(`
            SELECT
                COALESCE(SUM(balance), 0) AS totalCredits,
                COUNT(*) AS debtorCount
            FROM (
                SELECT
                    customerId,
                    SUM(CASE WHEN type = 'DEBT' THEN amount ELSE -amount END) AS balance
                FROM CreditDebt
                GROUP BY customerId
                HAVING balance > 0.0001
            )
        `),
        prisma.$queryRawUnsafe(`
            SELECT
                COALESCE(SUM(unpaid), 0) AS totalUnpaid,
                COUNT(*) AS creditorCount
            FROM (
                SELECT
                    supplierId,
                    SUM(totalAmount - paidAmount) AS unpaid
                FROM Purchase
                GROUP BY supplierId
                HAVING unpaid > 0.0001
            )
        `),
    ]);

    const activeQty = roundMoney(Number(activeRows[0]?.qty || 0));
    const activeBuying = roundMoney(Number(activeRows[0]?.buying || 0));
    const activeSelling = roundMoney(Number(activeRows[0]?.selling || 0));
    const activeItemCount = Number(activeRows[0]?.itemCount || 0);

    const queuedQty = roundMoney(Number(batchRows[0]?.qty || 0));
    const queuedBuying = roundMoney(Number(batchRows[0]?.buying || 0));
    const queuedSelling = roundMoney(Number(batchRows[0]?.selling || 0));
    const queuedBatchCount = Number(batchRows[0]?.batchCount || 0);

    const totalQty = roundMoney(activeQty + queuedQty);
    const totalBuying = roundMoney(activeBuying + queuedBuying);
    const totalSelling = roundMoney(activeSelling + queuedSelling);

    const customerCredits = roundMoney(Number(customerCreditRows[0]?.totalCredits || 0));
    const customerDebtorsCount = Number(customerCreditRows[0]?.debtorCount || 0);
    const supplierDebts = roundMoney(Number(supplierDebtRows[0]?.totalUnpaid || 0));
    const supplierCreditorsCount = Number(supplierDebtRows[0]?.creditorCount || 0);

    return {
        activeQty,
        activeBuying,
        activeSelling,
        activeItemCount,
        queuedQty,
        queuedBuying,
        queuedSelling,
        queuedBatchCount,
        totalQty,
        totalBuying,
        totalSelling,
        customerCredits,
        customerDebtorsCount,
        supplierDebts,
        supplierCreditorsCount,
    };
}

ipcMain.handle("get-inventory-summary", async () => {
    const [totals, settings] = await Promise.all([
        fetchLiveStockAndDebtTotals(),
        getOrCreateZakatSettings(),
    ]);
    const zakatPreview = computeMarwZakatServer({
        goldPricePerGram: settings.goldPricePerGram,
        useCustomNisab: settings.useCustomNisab,
        nisabDa: settings.nisabDa,
        valuationMode: settings.valuationMode,
        stockSellingValue: totals.totalSelling,
        stockBuyingValue: totals.totalBuying,
        cashAndBank: 0,
        customerCredits: totals.customerCredits,
        doubtfulCredits: 0,
        supplierDebts: totals.supplierDebts,
        otherDueBills: 0,
        deductDebts: settings.deductDebts,
    });
    return {
        ...totals,
        zakatPreview,
    };
});

ipcMain.handle("get-zakat-data", async () => {
    const [settings, liveAssets, snapshots] = await Promise.all([
        getOrCreateZakatSettings(),
        fetchLiveStockAndDebtTotals(),
        prisma.zakatSnapshot.findMany({
            orderBy: [{ snapshotDate: 'desc' }, { id: 'desc' }],
            take: 100,
        }),
    ]);
    return {
        nisabGoldGrams: MARW_NISAB_GOLD_GRAMS,
        defaultGoldPricePerGram: MARW_DEFAULT_GOLD_PRICE_DA,
        defaultNisabDa: MARW_DEFAULT_NISAB_DA,
        settings,
        liveAssets,
        snapshots,
    };
});

ipcMain.handle("save-zakat-settings", async (event, rawData = {}) => {
    const goldPricePerGram = roundMoney(Number(rawData.goldPricePerGram));
    if (!Number.isFinite(goldPricePerGram) || goldPricePerGram <= 0) {
        throw new Error("Prix du gramme d'or invalide / سعر غرام الذهب غير صالح");
    }
    const useCustomNisab = Boolean(rawData.useCustomNisab);
    const computedNisab = roundMoney(MARW_NISAB_GOLD_GRAMS * goldPricePerGram);
    const nisabDa = useCustomNisab
        ? roundMoney(Number(rawData.nisabDa))
        : computedNisab;
    if (!Number.isFinite(nisabDa) || nisabDa <= 0) {
        throw new Error("Seuil du Nisab invalide / قيمة النصاب غير صالحة");
    }
    const valuationMode = rawData.valuationMode === 'buying' ? 'buying' : 'selling';
    const deductDebts = rawData.deductDebts !== false;
    const hawlDate = rawData.hawlDate ? String(rawData.hawlDate).trim().slice(0, 40) : null;

    const saved = await prisma.zakatSettings.upsert({
        where: { id: 1 },
        update: {
            goldPricePerGram,
            nisabDa,
            useCustomNisab,
            valuationMode,
            deductDebts,
            hawlDate,
        },
        create: {
            id: 1,
            goldPricePerGram,
            nisabDa,
            useCustomNisab,
            valuationMode,
            deductDebts,
            hawlDate,
        },
    });
    return saved;
});

ipcMain.handle("save-zakat-snapshot", async (event, rawData = {}) => {
    const settings = await getOrCreateZakatSettings();
    const live = await fetchLiveStockAndDebtTotals();

    const goldPricePerGram = rawData.goldPricePerGram !== undefined
        ? roundMoney(Number(rawData.goldPricePerGram))
        : settings.goldPricePerGram;
    const useCustomNisab = rawData.useCustomNisab !== undefined
        ? Boolean(rawData.useCustomNisab)
        : settings.useCustomNisab;
    const customNisab = rawData.nisabDa !== undefined
        ? roundMoney(Number(rawData.nisabDa))
        : settings.nisabDa;
    const valuationMode = rawData.valuationMode === 'buying' ? 'buying' : 'selling';
    const deductDebts = rawData.deductDebts !== undefined ? Boolean(rawData.deductDebts) : settings.deductDebts;

    const cashAndBank = Math.max(0, roundMoney(Number(rawData.cashAndBank || 0)));
    const doubtfulCredits = Math.max(0, roundMoney(Number(rawData.doubtfulCredits || 0)));
    const otherDueBills = Math.max(0, roundMoney(Number(rawData.otherDueBills || 0)));

    const stockSellingValue = rawData.stockSellingValue !== undefined ? Math.max(0, roundMoney(Number(rawData.stockSellingValue))) : live.totalSelling;
    const stockBuyingValue = rawData.stockBuyingValue !== undefined ? Math.max(0, roundMoney(Number(rawData.stockBuyingValue))) : live.totalBuying;
    const customerCredits = rawData.customerCredits !== undefined ? Math.max(0, roundMoney(Number(rawData.customerCredits))) : live.customerCredits;
    const supplierDebts = rawData.supplierDebts !== undefined ? Math.max(0, roundMoney(Number(rawData.supplierDebts))) : live.supplierDebts;

    const calc = computeMarwZakatServer({
        goldPricePerGram,
        useCustomNisab,
        nisabDa: customNisab,
        valuationMode,
        stockSellingValue,
        stockBuyingValue,
        cashAndBank,
        customerCredits,
        doubtfulCredits,
        supplierDebts,
        otherDueBills,
        deductDebts,
    });

    const now = new Date();
    const gregorianYear = parseInt(rawData.gregorianYear, 10) || now.getFullYear();
    const hijriYear = rawData.hijriYear ? String(rawData.hijriYear).trim().slice(0, 30) : null;
    const note = rawData.note ? String(rawData.note).trim().slice(0, 300) : null;
    const userId = rawData.userId ? parseInt(rawData.userId, 10) : null;

    const created = await prisma.zakatSnapshot.create({
        data: {
            snapshotDate: now,
            hijriYear,
            gregorianYear,
            goldPricePerGram: calc.goldPricePerGram,
            nisabDa: calc.nisabThreshold,
            valuationMode: calc.valuationMode,
            stockValue: calc.stockValue,
            cashAndBank: calc.cashAndBank,
            customerCredits: calc.customerCredits,
            doubtfulCredits: calc.doubtfulCredits,
            collectableCredits: calc.collectableCredits,
            supplierDebts: calc.supplierDebts,
            otherDueBills: calc.otherDueBills,
            deductDebts: calc.deductDebts,
            totalDeductions: calc.totalDeductions,
            netWealth: calc.netWealth,
            isAboveNisab: calc.isAboveNisab,
            zakatDue: calc.zakatDue,
            isPaid: false,
            note,
        },
    });

    await prisma.auditLog.create({
        data: {
            action: 'ZAKAT_SNAPSHOT',
            details: `Bilan Zakat ${hijriYear || gregorianYear} — Assiette: ${calc.netWealth} DA | Nisab: ${calc.nisabThreshold} DA | Zakat due: ${calc.zakatDue} DA`,
            userId,
        },
    });

    return created;
});

ipcMain.handle("toggle-zakat-snapshot-paid", async (event, { id, isPaid, userId = null } = {}) => {
    const snapId = parseInt(id, 10);
    if (!Number.isInteger(snapId)) throw new Error("Bilan introuvable");
    const nextPaid = Boolean(isPaid);
    const updated = await prisma.zakatSnapshot.update({
        where: { id: snapId },
        data: {
            isPaid: nextPaid,
            paidAt: nextPaid ? new Date() : null,
        },
    });
    await prisma.auditLog.create({
        data: {
            action: 'ZAKAT_STATUS',
            details: `Bilan Zakat #${snapId} marqué comme ${nextPaid ? 'PAYÉE' : 'EN ATTENTE'} (${updated.zakatDue} DA)`,
            userId: userId ? parseInt(userId, 10) : null,
        },
    });
    return updated;
});

ipcMain.handle("delete-zakat-snapshot", async (event, arg) => {
    const snapId = typeof arg === 'object' ? parseInt(arg?.id, 10) : parseInt(arg, 10);
    const userId = typeof arg === 'object' && arg?.userId ? parseInt(arg.userId, 10) : null;
    if (!Number.isInteger(snapId)) throw new Error("Bilan introuvable");
    await prisma.zakatSnapshot.delete({ where: { id: snapId } });
    await prisma.auditLog.create({
        data: {
            action: 'DELETE_ZAKAT_SNAPSHOT',
            details: `Suppression du bilan Zakat #${snapId}`,
            userId,
        },
    });
    return true;
});

