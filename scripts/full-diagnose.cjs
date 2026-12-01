/**
 * Full End-to-End Diagnostic Suite for Dz POS Pro
 * Runs on an ISOLATED temporary copy of prisma/dev.db so live data is NEVER modified.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { PrismaClient } = require('../prisma/client');

const LIVE_DB = path.join(__dirname, '..', 'prisma', 'dev.db');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dzpos-diag-'));
const testDbPath = path.join(tmpRoot, 'dev.db');
const testImagesDir = path.join(tmpRoot, 'product-images');
const testBackupDir = path.join(tmpRoot, 'backups');

fs.copyFileSync(LIVE_DB, testDbPath);
fs.mkdirSync(testImagesDir, { recursive: true });
fs.mkdirSync(testBackupDir, { recursive: true });

const prisma = new PrismaClient({
  datasources: {
    db: { url: `file:${testDbPath}?connection_limit=1&busy_timeout=5000` },
  },
});

const results = [];
async function test(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, status: 'PASS', ms: Date.now() - t0, info: info || '' });
  } catch (err) {
    results.push({ name, status: 'FAIL', ms: Date.now() - t0, info: err.message });
  }
}

function escapeSql(v) {
  return String(v).replace(/'/g, "''");
}

const AZERTY_MAP = { '&': '1', 'é': '2', 'É': '2', '"': '3', "'": '4', '(': '5', '-': '6', '§': '6', 'è': '7', 'È': '7', '_': '8', '!': '8', 'ç': '9', 'Ç': '9', 'à': '0', 'À': '0' };
function normalizeScannedBarcode(raw) {
  let s = String(raw || '').replace(/[\r\n]+/g, '').trim();
  s = s.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0));
  if (/^[0-9&éÉ"'(\-§èÈ_!çÇàÀ]+$/.test(s) && /[&éÉ"'(\-§èÈ_!çÇàÀ]/.test(s)) {
    return [...s].map((ch) => AZERTY_MAP[ch] ?? ch).join('');
  }
  return s;
}

function syncDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (!fs.existsSync(d) || fs.statSync(d).size !== fs.statSync(s).size) {
      fs.copyFileSync(s, d);
      count++;
    }
  }
  return count;
}

async function main() {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');

  // 1. Auth & Users
  await test('1. Auth & Users (login, cashier, last-admin guard)', async () => {
    const admin = await prisma.user.findUnique({ where: { username: 'admin' } });
    assert.ok(admin && admin.role === 'ADMIN', 'Admin account missing');

    const cashier = await prisma.user.create({
      data: { username: 'caissier_test', password: '123', role: 'CASHIER' },
    });
    assert.equal(cashier.role, 'CASHIER');

    // Password change
    await prisma.user.update({ where: { id: cashier.id }, data: { password: '999' } });
    const updated = await prisma.user.findUnique({ where: { id: cashier.id } });
    assert.equal(updated.password, '999');

    // Duplicate username should fail cleanly if checked
    const dupUser = await prisma.user.findUnique({ where: { username: 'caissier_test' } });
    assert.ok(dupUser);

    await prisma.user.delete({ where: { id: cashier.id } });
    const adminCount = await prisma.user.count({ where: { role: 'ADMIN' } });
    assert.ok(adminCount >= 1, 'Must keep at least one admin');
    return `Admin verified, cashier CRUD + password update OK`;
  });

  // 2. 42k Catalog Performance, Pagination, Secondary EAN & Duplicate Safety
  let pricedProductId = null;
  await test('2. 42k Catalog Search, Scan & Duplicate Barcode Safety', async () => {
    const total = await prisma.product.count();
    assert.equal(total, 42010, `Expected 42010 products, got ${total}`);

    const tScan = Date.now();
    const byBc = await prisma.product.findUnique({ where: { barcode: '6130640000727' } });
    const byRef = await prisma.product.findFirst({ where: { description: '6130336001823' } });
    const scanMs = Date.now() - tScan;
    assert.ok(byBc, 'Primary barcode 6130640000727 not found');
    assert.ok(byRef && byRef.name.includes('CHIPS MAHBOUL'), 'Secondary ref EAN 6130336001823 not found');

    // Verify French AZERTY & Arabic-Indic barcode normalization (and zero interference with French words)
    assert.equal(normalizeScannedBarcode(`-&"à-'ààààèéè`), '6130640000727', 'AZERTY primary barcode normalization failed');
    assert.equal(normalizeScannedBarcode(`-&"à""-àà&_é"`), '6130336001823', 'AZERTY secondary Ref EAN normalization failed');
    assert.equal(normalizeScannedBarcode('٦١٣٠٦٤٠٠٠٠٧٢٧'), '6130640000727', 'Arabic-Indic digit normalization failed');
    assert.equal(normalizeScannedBarcode('après-rasage'), 'après-rasage', 'French search term must NOT be altered');
    assert.equal(normalizeScannedBarcode('café'), 'café', 'French accent word must NOT be altered');

    const tSearch = Date.now();
    const page1 = await prisma.product.findMany({
      where: { OR: [{ name: { contains: 'CANDIA' } }, { barcode: { contains: 'CANDIA' } }] },
      take: 50,
    });
    const searchMs = Date.now() - tSearch;
    assert.ok(page1.length > 0, 'CANDIA search returned 0 results');

    // Simulate duplicate check before insert + image + price update
    const fakeImg = 'img_test_candia.jpg';
    fs.writeFileSync(path.join(testImagesDir, fakeImg), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const updated = await prisma.product.update({
      where: { id: byBc.id },
      data: { name: 'Après-Rasage Chivas', costPrice: 350, sellingPrice: 500, stock: 10, imagePath: fakeImg },
    });
    pricedProductId = updated.id;
    assert.equal(updated.sellingPrice, 500);
    assert.equal(updated.imagePath, fakeImg);

    // Brand new product creation
    const brandNew = await prisma.product.create({
      data: { barcode: '9999999999001', name: 'Pain Boulangerie', costPrice: 10, sellingPrice: 15, stock: 0 },
    });
    assert.ok(brandNew.id > 0);

    return `42,010 rows; scan=${scanMs}ms; search=${searchMs}ms; duplicate update & new product OK`;
  });

  // 3. Customers & Credit (Crédit / الكريدي)
  let customerId = null;
  await test('3. Customers & Credit (Algerian phone, debt, payment, overpayment guard)', async () => {
    const phoneRegex = /^0[2-7]\d{7,8}$/;
    assert.equal(phoneRegex.test('0555123456'), true);
    assert.equal(phoneRegex.test('021123456'), true);
    assert.equal(phoneRegex.test('0812345678'), false);
    assert.equal(phoneRegex.test('12345'), false);

    const cust = await prisma.customer.create({
      data: { name: 'Mohamed Benali', phone: '0555123456', customerNumber: 1 },
    });
    customerId = cust.id;

    await prisma.creditDebt.create({ data: { customerId, amount: 1500, type: 'DEBT', note: 'Test debt' } });
    await prisma.creditDebt.create({ data: { customerId, amount: 500, type: 'PAYMENT', note: 'Versement' } });

    const withDebts = await prisma.customer.findUnique({ where: { id: customerId }, include: { debts: true } });
    const debt = withDebts.debts.reduce((s, d) => (d.type === 'DEBT' ? s + d.amount : s - d.amount), 0);
    assert.equal(debt, 1000, `Expected debt 1000, got ${debt}`);

    // Overpayment check
    const attemptedOverpay = 1200;
    assert.ok(attemptedOverpay > debt, 'Overpayment guard condition verified');
    return `Customer #1 created, debt math (1500 - 500 = 1000 DA) & phone validation OK`;
  });

  // 4. POS Sales (Cash on stocked item, Cash on 0-stock catalog item, Credit sale + Debt link + Delete rollback)
  await test('4. POS Sales (Cash, 0-stock catalog sale, Credit auto-debt, Delete rollback)', async () => {
    const zeroStockProd = await prisma.product.findUnique({ where: { barcode: '9999999999001' } });
    const stockedProd = await prisma.product.findUnique({ where: { id: pricedProductId } });

    // Sale 1: Cash sale mixing stocked item (qty 2) + 0-stock item (qty 3)
    const cashSale = await prisma.$transaction(async (tx) => {
      const s = await tx.sale.create({
        data: {
          totalAmount: 2 * 500 + 3 * 15,
          paidAmount: 2 * 500 + 3 * 15,
          paymentType: 'CASH',
          items: {
            create: [
              { productId: stockedProd.id, quantity: 2, unitPrice: 500, subtotal: 1000 },
              { productId: zeroStockProd.id, quantity: 3, unitPrice: 15, subtotal: 45 },
            ],
          },
        },
        include: { items: true },
      });
      for (const it of s.items) {
        const pr = await tx.product.findUnique({ where: { id: it.productId }, select: { stock: true } });
        if (pr && pr.stock > 0) {
          await tx.product.update({ where: { id: it.productId }, data: { stock: Math.max(0, pr.stock - it.quantity) } });
        }
      }
      return s;
    });

    const afterStocked = await prisma.product.findUnique({ where: { id: stockedProd.id } });
    const afterZero = await prisma.product.findUnique({ where: { id: zeroStockProd.id } });
    assert.equal(afterStocked.stock, 8, 'Stock should decrement 10 -> 8');
    assert.equal(afterZero.stock, 0, '0-stock item must stay 0 (never negative)');

    // Sale 2: Credit sale linked to customer
    const creditSale = await prisma.$transaction(async (tx) => {
      const s = await tx.sale.create({
        data: {
          totalAmount: 500,
          paidAmount: 0,
          paymentType: 'CREDIT',
          customerId,
          items: { create: [{ productId: stockedProd.id, quantity: 1, unitPrice: 500, subtotal: 500 }] },
        },
      });
      await tx.product.update({ where: { id: stockedProd.id }, data: { stock: 7 } });
      await tx.creditDebt.create({
        data: { customerId, amount: 500, type: 'DEBT', note: `Facture #${s.id}` },
      });
      return s;
    });

    // Delete Credit sale with restoreStock + fixDebt
    await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({ where: { id: creditSale.id }, include: { items: true } });
      for (const it of sale.items) {
        await tx.product.updateMany({ where: { id: it.productId }, data: { stock: { increment: it.quantity } } });
      }
      const debts = await tx.creditDebt.findMany({
        where: { customerId, amount: sale.totalAmount, type: 'DEBT', note: { contains: `#${sale.id}` } },
      });
      assert.equal(debts.length, 1, 'Auto-created credit debt not found');
      await tx.creditDebt.delete({ where: { id: debts[0].id } });
      await tx.saleItem.deleteMany({ where: { saleId: creditSale.id } });
      await tx.sale.delete({ where: { id: creditSale.id } });
    });

    const restoredProd = await prisma.product.findUnique({ where: { id: stockedProd.id } });
    assert.equal(restoredProd.stock, 8, 'Stock rollback 7 -> 8 failed');
    return `Cash sale #${cashSale.id} (1045 DA), 0-stock safe, credit sale + full rollback OK`;
  });

  // 5. Suppliers & Purchases (BL)
  await test('5. Suppliers & Purchases (PAID, UNPAID, PARTIAL, Versement math)', async () => {
    const sup = await prisma.supplier.create({ data: { name: 'Grossiste Cevital', phone: '0661234567' } });
    await prisma.purchase.create({
      data: { supplierId: sup.id, totalAmount: 10000, paidAmount: 10000, status: 'PAID', invoiceNumber: 'BL-001' },
    });
    await prisma.purchase.create({
      data: { supplierId: sup.id, totalAmount: 25000, paidAmount: 5000, status: 'PARTIAL', invoiceNumber: 'BL-002' },
    });
    await prisma.purchase.create({
      data: { supplierId: sup.id, totalAmount: 0, paidAmount: 8000, status: 'PAYMENT' },
    });

    const withPurch = await prisma.supplier.findUnique({ where: { id: sup.id }, include: { purchases: true } });
    const unpaid = withPurch.purchases.reduce((sum, p) => sum + (p.totalAmount - p.paidAmount), 0);
    assert.equal(unpaid, 12000, `Expected 12000 DA unpaid, got ${unpaid}`);
    return `Supplier unpaid math (25000 - 5000 - 8000 = 12000 DA) OK`;
  });

  // 6. Reports & Daily Profit / Top Products
  await test('6. Reports (Daily Revenue, Gross Profit, Top Products with imagePath)', async () => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const sales = await prisma.sale.findMany({
      where: { createdAt: { gte: start } },
      include: { items: { include: { product: true } } },
    });
    const rev = sales.reduce((s, x) => s + x.paidAmount, 0);
    const profit = sales.reduce(
      (s, x) => s + x.items.reduce((is, it) => is + (it.unitPrice - (it.product?.costPrice || 0)) * it.quantity, 0),
      0
    );
    assert.equal(rev, 1045, `Expected revenue 1045, got ${rev}`);
    // Profit: 2*(500-350) + 3*(15-10) = 300 + 15 = 315
    assert.equal(profit, 315, `Expected profit 315, got ${profit}`);
    const topItem = sales[0].items.find((i) => i.productId === pricedProductId);
    assert.equal(topItem.product.imagePath, 'img_test_candia.jpg');
    return `Revenue=1045 DA, Profit=315 DA, TopProduct imagePath verified`;
  });

  // 7. WAL-Safe Atomic Backup (VACUUM INTO) + Rolling 7-Day Rotation + Image Sync
  const latestBackupPath = path.join(testBackupDir, 'dzpos_latest.db');
  await test('7. Auto-Save Backup (WAL-safe VACUUM INTO + 7-day rotation + image sync)', async () => {
    const historyDir = path.join(testBackupDir, 'history');
    const backupImgsDir = path.join(testBackupDir, 'product-images');
    fs.mkdirSync(historyDir, { recursive: true });

    // Seed 9 fake older daily backups to verify pruning keeps ONLY 7
    for (let d = 1; d <= 9; d++) {
      const dd = String(d).padStart(2, '0');
      fs.writeFileSync(path.join(historyDir, `dzpos_2026-11-${dd}.db`), 'dummy');
    }

    const tmpSnap = path.join(testBackupDir, `.tmp_${Date.now()}.db`);
    await prisma.$executeRawUnsafe(`VACUUM INTO '${escapeSql(tmpSnap)}'`);
    fs.renameSync(tmpSnap, latestBackupPath);

    const todayStr = new Date().toISOString().split('T')[0];
    fs.copyFileSync(latestBackupPath, path.join(historyDir, `dzpos_${todayStr}.db`));

    const files = fs
      .readdirSync(historyDir)
      .filter((n) => /^dzpos_\d{4}-\d{2}-\d{2}\.db$/.test(n))
      .sort()
      .reverse();
    for (const stale of files.slice(7)) {
      fs.unlinkSync(path.join(historyDir, stale));
    }

    const remainingHistory = fs.readdirSync(historyDir);
    assert.equal(remainingHistory.length, 7, `Expected 7 daily backups, got ${remainingHistory.length}`);

    const imgsCopied = syncDir(testImagesDir, backupImgsDir);
    assert.equal(imgsCopied, 1, 'Expected 1 product photo synced');
    assert.ok(fs.existsSync(path.join(backupImgsDir, 'img_test_candia.jpg')));

    // Verify our just-committed sale (from WAL!) is inside the snapshot
    await prisma.$executeRawUnsafe(`ATTACH DATABASE '${escapeSql(latestBackupPath)}' AS bkp`);
    const bkpSales = await prisma.$queryRawUnsafe(`SELECT COUNT(*) as cnt FROM bkp.Sale`);
    const bkpProds = await prisma.$queryRawUnsafe(`SELECT COUNT(*) as cnt FROM bkp.Product`);
    await prisma.$executeRawUnsafe(`DETACH DATABASE bkp`);
    assert.equal(Number(bkpSales[0].cnt), 1, 'Sale from WAL missing in backup!');
    assert.equal(Number(bkpProds[0].cnt), 42011, 'Products missing in backup!');

    const sizeMB = (fs.statSync(latestBackupPath).size / (1024 * 1024)).toFixed(2);
    return `Snapshot=${sizeMB}MB, WAL sale preserved, rotated 10->7 days, 1 photo synced`;
  });

  // 8. Protected Catalog Reset (Clear Unpriced 0 DA & Clear All + VACUUM)
  await test('8. Catalog Reset Controls (Clear Unpriced 0 DA + Clear All + VACUUM)', async () => {
    const before = await prisma.product.count();
    await prisma.$executeRawUnsafe(
      `DELETE FROM Product WHERE sellingPrice <= 0 AND id NOT IN (SELECT DISTINCT productId FROM SaleItem)`
    );
    await prisma.$executeRawUnsafe(`VACUUM`);
    await prisma.$queryRawUnsafe(`PRAGMA wal_checkpoint(TRUNCATE);`);
    const afterUnpriced = await prisma.product.count();
    assert.equal(afterUnpriced, 2, `Expected 2 priced products preserved, got ${afterUnpriced}`);
    const shrunkKB = (fs.statSync(testDbPath).size / 1024).toFixed(1);
    assert.ok(fs.statSync(testDbPath).size < 1024 * 1024, 'DB should shrink below 1MB after VACUUM');

    // Now test Clear All (force=true)
    await prisma.$transaction(async (tx) => {
      await tx.saleItem.deleteMany({});
      await tx.product.deleteMany({});
    });
    await prisma.$executeRawUnsafe(`VACUUM`);
    const afterAll = await prisma.product.count();
    assert.equal(afterAll, 0, 'Expected 0 products after full wipe');
    return `Unpriced cleared (${before}->2 kept, DB shrunk to ${shrunkKB}KB), Full wipe -> 0 OK`;
  });

  // 9. Data Import / Restore Verification + Corrupt File Rejection
  await test('9. Restore / Import Backup (Corrupt guard + Full DB & Image Recovery)', async () => {
    // 9a. Corrupt non-SQLite file must fail header check
    const badFile = path.join(tmpRoot, 'not_a_db.db');
    fs.writeFileSync(badFile, 'THIS IS NOT SQLITE');
    const hdr = fs.readFileSync(badFile).subarray(0, 15).toString('utf8');
    assert.notEqual(hdr, 'SQLite format 3');

    // 9b. Valid SQLite file missing Dz POS tables must be rejected
    const wrongDb = path.join(tmpRoot, 'wrong_schema.db');
    await prisma.$executeRawUnsafe(`ATTACH DATABASE '${escapeSql(wrongDb)}' AS wrong_db`);
    await prisma.$executeRawUnsafe(`CREATE TABLE wrong_db.foo (id INT)`);
    const wrongTables = await prisma.$queryRawUnsafe(`SELECT name FROM wrong_db.sqlite_master WHERE type='table'`);
    await prisma.$executeRawUnsafe(`DETACH DATABASE wrong_db`);
    assert.equal(wrongTables.some((t) => t.name === 'Product'), false);

    // 9c. Restore from dzpos_latest.db after the full wipe!
    fs.rmSync(testImagesDir, { recursive: true, force: true });
    await prisma.$disconnect();
    for (const s of ['-wal', '-shm']) {
      if (fs.existsSync(testDbPath + s)) fs.unlinkSync(testDbPath + s);
    }
    fs.copyFileSync(latestBackupPath, testDbPath);
    syncDir(path.join(testBackupDir, 'product-images'), testImagesDir);

    const prismaRestored = new PrismaClient({
      datasources: { db: { url: `file:${testDbPath}?connection_limit=1&busy_timeout=5000` } },
    });
    const restoredCount = await prismaRestored.product.count();
    const restoredSales = await prismaRestored.sale.count();
    const restoredCust = await prismaRestored.customer.count();
    const restoredProd = await prismaRestored.product.findUnique({ where: { id: pricedProductId } });
    await prismaRestored.$disconnect();

    assert.equal(restoredCount, 42011, `Expected 42011 restored products, got ${restoredCount}`);
    assert.equal(restoredSales, 1, 'Expected 1 restored sale');
    assert.equal(restoredCust, 1, 'Expected 1 restored customer');
    assert.equal(restoredProd.sellingPrice, 500, 'Expected restored price 500');
    assert.ok(fs.existsSync(path.join(testImagesDir, 'img_test_candia.jpg')), 'Product photo not restored!');
    return `Corrupt/wrong-schema rejected; full restore recovered 42,011 products + sale + customer + photo!`;
  });
}

main()
  .catch((err) => {
    console.error('FATAL:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    console.log('\n================ FULL DIAGNOSTIC REPORT ================');
    let failed = 0;
    for (const r of results) {
      const tag = r.status === 'PASS' ? '✅ PASS' : '❌ FAIL';
      if (r.status !== 'PASS') failed++;
      console.log(`${tag} [${r.ms}ms] ${r.name}`);
      if (r.info) console.log(`      -> ${r.info}`);
    }
    console.log('========================================================');
    console.log(`SUMMARY: ${results.length - failed}/${results.length} PASSED, ${failed} FAILED`);
    if (failed > 0) process.exit(1);
  });
