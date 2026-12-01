const { app, BrowserWindow, ipcMain, dialog, nativeImage, protocol } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { PrismaClient } = require("./prisma/client");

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

app.whenReady().then(async () => {
    await seedAdmin();
    registerImageProtocol();
    createWindow();
    await restartAutoBackupDaemon();
    setTimeout(runScheduledBackup, 8000);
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

    (async () => {
        try {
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
            `SELECT id, barcode, name, description, imagePath, costPrice, sellingPrice, stock, alertStock, categoryId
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

// O(log N) exact barcode scan lookup (matches Code Barre OR secondary Référence EAN; AZERTY + Arabic-digit safe)
ipcMain.handle("get-product-by-barcode", async (event, rawCode) => {
    const raw = (rawCode || '').trim();
    if (!raw) return null;
    const normalized = normalizeScannedBarcode(raw, 1);
    const candidates = normalized && normalized !== raw ? [normalized, raw] : [raw];
    for (const code of candidates) {
        const byBarcode = await prisma.product.findUnique({ where: { barcode: code } });
        if (byBarcode) return byBarcode;
        const byRef = await prisma.product.findFirst({ where: { description: code } });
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

// Duplicate-safe product creation: if barcode already exists in the 42k catalog,
// either updates cleanly when updateIfExists=true or returns structured { duplicate: true, existing }.
ipcMain.handle("create-product", async (event, rawData) => {
    const { updateIfExists, ...data } = rawData || {};
    const cleanBarcode = data.barcode ? (normalizeScannedBarcode(data.barcode, 1) || null) : null;
    const payload = { ...data, barcode: cleanBarcode };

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
        prisma.$queryRawUnsafe(`SELECT COUNT(DISTINCT productId) as cnt FROM SaleItem`),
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
        `DELETE FROM Product WHERE sellingPrice <= 0 AND id NOT IN (SELECT DISTINCT productId FROM SaleItem)`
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
            `DELETE FROM Product WHERE id NOT IN (SELECT DISTINCT productId FROM SaleItem)`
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

    if (product.imagePath) {
        safeRemoveImageFile(product.imagePath);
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

// CREATE SALE — auto-registers credit debt when payment is CREDIT
ipcMain.handle("create-sale", async (event, data) => {
    if (!data?.items || data.items.length === 0) {
        throw new Error("Panier vide / السلة فارغة");
    }
    return await prisma.$transaction(async (tx) => {
        const sale = await tx.sale.create({
            data: {
                totalAmount: data.totalAmount,
                paidAmount: data.paidAmount,
                paymentType: data.paymentType,
                customerId: data.customerId || null,
                userId: data.userId || null,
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

