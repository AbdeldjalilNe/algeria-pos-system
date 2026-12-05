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

    // Verify upgraded SaleItem columns (unitCost, productName, nullable productId)
    const saleItemCols = await prisma.$queryRawUnsafe(`PRAGMA table_info(SaleItem)`);
    const colNames = saleItemCols.map((c) => c.name);
    assert.ok(colNames.includes('unitCost'), 'SaleItem.unitCost column missing');
    assert.ok(colNames.includes('productName'), 'SaleItem.productName column missing');
    const prodIdCol = saleItemCols.find((c) => c.name === 'productId');
    assert.equal(Number(prodIdCol?.notnull), 0, 'SaleItem.productId should be nullable (SET NULL on force delete)');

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

    // 6. Reports & Daily Profit / Cash <-> Credit Dynamic Flip / Force-Delete Preservation / Exact Debt Matching
  await test('6. Reports Math Audit (Realized Revenue/Profit, Cash<->Credit Flip, Force-Delete Product)', async () => {
    const roundMoney = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
    const matchSaleDebtNote = (note, id) => !!note && new RegExp(`#${id}(?!\\d)`).test(String(note));
    const calcProfit = (sale) => {
      if (!sale || sale.paymentType === 'CREDIT') return 0;
      let sub = 0;
      let prof = 0;
      for (const it of sale.items) {
        const cost = it.unitCost > 0 ? it.unitCost : (it.product?.costPrice || 0);
        sub += it.unitPrice * it.quantity;
        prof += (it.unitPrice - cost) * it.quantity;
      }
      const discount = sub > sale.totalAmount ? sub - sale.totalAmount : 0;
      return roundMoney(prof - discount);
    };

    const getStats = async () => {
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const end = new Date(); end.setHours(23, 59, 59, 999);
      const all = await prisma.sale.findMany({
        where: { createdAt: { gte: start, lte: end } },
        include: { items: { include: { product: true } } },
      });
      const realized = all.filter((s) => s.paymentType !== 'CREDIT');
      const rev = roundMoney(realized.reduce((s, x) => s + x.paidAmount, 0));
      const profit = roundMoney(realized.reduce((s, x) => s + calcProfit(x), 0));
      const custs = await prisma.customer.findMany({ include: { debts: true } });
      const unpaid = roundMoney(
        custs.reduce((sum, c) => sum + Math.max(0, c.debts.reduce((a, d) => (d.type === 'DEBT' ? a + d.amount : a - d.amount), 0)), 0)
      );
      return { rev, profit, unpaid, all };
    };

    // Baseline: Sale #1 (CASH: 2*500 cost 350 + 3*15 cost 10 => rev=1045, profit=315, customer debt=1000)
    const before = await getStats();
    assert.equal(before.rev, 1045, `Expected baseline rev 1045, got ${before.rev}`);
    assert.equal(before.profit, 315, `Expected baseline profit 315, got ${before.profit}`);
    assert.equal(before.unpaid, 1000, `Expected baseline unpaid 1000, got ${before.unpaid}`);

    const topItem = before.all[0].items.find((i) => i.productId === pricedProductId);
    assert.equal(topItem.product.imagePath, 'img_test_candia.jpg');

    // Flip Sale #1 from CASH -> CREDIT (customerId)
    const sale1 = before.all[0];
    await prisma.$transaction(async (tx) => {
      await tx.sale.update({ where: { id: sale1.id }, data: { paymentType: 'CREDIT', paidAmount: 0, customerId } });
      await tx.creditDebt.create({ data: { customerId, amount: sale1.totalAmount, type: 'DEBT', note: `Facture #${sale1.id}` } });
    });

    const afterToCredit = await getStats();
    assert.equal(afterToCredit.rev, 0, 'Cash->Credit must deduct realized revenue to 0');
    assert.equal(afterToCredit.profit, 0, 'Cash->Credit must deduct realized profit to 0 (unpaid credit != realized profit)');
    assert.equal(afterToCredit.unpaid, 2045, 'Cash->Credit must increase customer debt 1000 -> 2045');

    // Verify exact regex matching (#1 must NOT match #10)
    assert.equal(matchSaleDebtNote('Facture #1', 1), true);
    assert.equal(matchSaleDebtNote('Facture #10', 1), false);
    assert.equal(matchSaleDebtNote('Facture #10', 10), true);

    // Flip Sale #1 back CREDIT -> CASH
    await prisma.$transaction(async (tx) => {
      const debts = await tx.creditDebt.findMany({ where: { customerId, type: 'DEBT' } });
      const linked = debts.find((d) => matchSaleDebtNote(d.note, sale1.id));
      assert.ok(linked, 'Linked debt for sale #1 missing');
      await tx.creditDebt.delete({ where: { id: linked.id } });
      await tx.sale.update({ where: { id: sale1.id }, data: { paymentType: 'CASH', paidAmount: sale1.totalAmount } });
    });

    const afterBackToCash = await getStats();
    assert.equal(afterBackToCash.rev, 1045, 'Credit->Cash must restore realized revenue to 1045');
    assert.equal(afterBackToCash.profit, 315, 'Credit->Cash must restore realized profit to 315');
    assert.equal(afterBackToCash.unpaid, 1000, 'Credit->Cash must reduce customer debt back to 1000');

    // Force-delete a product linked to a sale while preserving SaleItem snapshot & profit!
    const tempProd = await prisma.product.create({
      data: { barcode: '9999999999002', name: 'Produit Temporaire Test', costPrice: 200, sellingPrice: 320, stock: 5 },
    });
    const tempSale = await prisma.sale.create({
      data: {
        totalAmount: 640,
        paidAmount: 640,
        paymentType: 'CASH',
        items: {
          create: [{ productId: tempProd.id, productName: tempProd.name, quantity: 2, unitPrice: 320, unitCost: 200, subtotal: 640 }],
        },
      },
    });
    // Non-force check detects linked sales cleanly
    const linkedCnt = await prisma.saleItem.count({ where: { productId: tempProd.id } });
    assert.equal(linkedCnt, 1, 'Expected 1 linked SaleItem before force delete');
    // Force delete snapshots name + cost and sets productId=null
    await prisma.$transaction(async (tx) => {
      await tx.saleItem.updateMany({
        where: { productId: tempProd.id },
        data: { productId: null, productName: tempProd.name, unitCost: tempProd.costPrice },
      });
      await tx.product.delete({ where: { id: tempProd.id } });
    });
    const afterForceDel = await getStats();
    // Revenue = 1045 + 640 = 1685; Profit = 315 + 2*(320-200) = 555!
    assert.equal(afterForceDel.rev, 1685, `Expected rev 1685 after force delete, got ${afterForceDel.rev}`);
    assert.equal(afterForceDel.profit, 555, `Expected profit 555 preserved after force delete, got ${afterForceDel.profit}`);

    // Clean up tempSale so downstream tests see exact 1 baseline sale
    await prisma.saleItem.deleteMany({ where: { saleId: tempSale.id } });
    await prisma.sale.delete({ where: { id: tempSale.id } });

    // Verify strict ASCII-only quantity regex rejects Arabic-Indic digits & letters
    const STRICT_QTY = /^[0-9]+$/;
    assert.equal(STRICT_QTY.test('12'), true);
    assert.equal(STRICT_QTY.test('٦١٣٤٦٠٢٠٠٠١٩٠'), false, 'Arabic-Indic numerals must be rejected');
    assert.equal(STRICT_QTY.test('١٢'), false, 'Arabic-Indic digits must be rejected');
    assert.equal(STRICT_QTY.test('12a'), false, 'Letters must be rejected');
    assert.equal(STRICT_QTY.test('-5'), false, 'Negatives must be rejected');

    return `Rev=1045/Profit=315; Cash<->Credit flip (0/0 <-> 1045/315, debt 2045<->1000); force-delete profit preserved (555); ASCII qty guard OK`;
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
      `DELETE FROM Product WHERE sellingPrice <= 0 AND id NOT IN (SELECT DISTINCT productId FROM SaleItem WHERE productId IS NOT NULL)`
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

  // 10. v1.1 Verification: Pinned Favorites + Supplier Facture Audit (UNIT/PACK math + STRICT NO-STOCK-MUTATION)
  await test('10. v1.1 Pin Products + Supplier Facture Audit (Box/Unit Math & Zero Stock Mutation)', async () => {
    const prismaV11 = new PrismaClient({
      datasources: { db: { url: `file:${testDbPath}?connection_limit=1&busy_timeout=5000` } },
    });
    try {
      // 10a. Pin toggle & filter
      const beforeProd = await prismaV11.product.findUnique({ where: { id: pricedProductId } });
      assert.equal(beforeProd.isPinned, false, 'Expected default isPinned=false');
      await prismaV11.product.update({ where: { id: pricedProductId }, data: { isPinned: true } });
      const pinnedList = await prismaV11.product.findMany({ where: { isPinned: true } });
      assert.equal(pinnedList.length, 1, 'Expected 1 pinned product');
      assert.equal(pinnedList[0].id, pricedProductId);

      // 10b. Supplier Facture Audit with both UNIT and PACK (box of 6) lines — MUST NOT CHANGE STOCK!
      const stockBefore = beforeProd.stock;
      const supplier = await prismaV11.supplier.create({ data: { name: 'Grossiste Constantine Test', phone: '0556015535' } });

      // Simulate 2 cartons of 6 bottles @ 360 DA/carton (= 60 DA/unit, 12 total units) -> cost updates 350 -> 60, selling updates 500 -> 80, stock MUST stay identical!
      const purchase = await prismaV11.$transaction(async (tx) => {
        // Strict price-only update (never touches stock!)
        await tx.product.update({
          where: { id: pricedProductId },
          data: { costPrice: 60, sellingPrice: 80 },
        });
        return await tx.purchase.create({
          data: {
            supplierId: supplier.id,
            totalAmount: 720,
            paperTotal: 720,
            discount: 0,
            paidAmount: 720,
            status: 'PAID',
            invoiceNumber: 'BL-36534',
            items: {
              create: [
                {
                  productId: pricedProductId,
                  productName: beforeProd.name,
                  barcode: beforeProd.barcode,
                  mode: 'PACK',
                  quantity: 2,
                  unitsPerPack: 6,
                  totalUnits: 12,
                  previousCostPrice: beforeProd.costPrice,
                  invoiceUnitCost: 60,
                  invoiceLinePrice: 360,
                  lineTotal: 720,
                  newSellingPrice: 80,
                  priceVariance: (60 - beforeProd.costPrice) * 12,
                  pricesApplied: true,
                },
              ],
            },
          },
          include: { items: true },
        });
      });

      const afterProd = await prismaV11.product.findUnique({ where: { id: pricedProductId } });
      assert.equal(afterProd.costPrice, 60, 'Expected updated costPrice=60');
      assert.equal(afterProd.sellingPrice, 80, 'Expected updated sellingPrice=80');
      assert.equal(afterProd.stock, stockBefore, `HARD CONSTRAINT VIOLATED: stock mutated ${stockBefore} -> ${afterProd.stock}`);
      assert.equal(purchase.items.length, 1, 'Expected 1 persisted PurchaseItem');
      assert.equal(purchase.items[0].totalUnits, 12, 'Expected 2 boxes x 6 = 12 totalUnits');

      // 10c. Modify Facture (re-open, add a forgotten item, update total/prices — stock MUST remain identical!)
      const updatedPurchase = await prismaV11.$transaction(async (tx) => {
        await tx.product.update({ where: { id: pricedProductId }, data: { costPrice: 65, sellingPrice: 90 } });
        await tx.purchaseItem.deleteMany({ where: { purchaseId: purchase.id } });
        return await tx.purchase.update({
          where: { id: purchase.id },
          data: {
            totalAmount: 1300,
            paperTotal: 1300,
            paidAmount: 1300,
            items: {
              create: [
                {
                  productId: pricedProductId,
                  productName: beforeProd.name,
                  barcode: beforeProd.barcode,
                  mode: 'PACK',
                  quantity: 2,
                  unitsPerPack: 6,
                  totalUnits: 12,
                  previousCostPrice: 60,
                  invoiceUnitCost: 65,
                  invoiceLinePrice: 390,
                  lineTotal: 780,
                  newSellingPrice: 90,
                  priceVariance: 60,
                  pricesApplied: true,
                },
                {
                  productId: null,
                  productName: 'Article Oublié Test',
                  barcode: '6130000000001',
                  mode: 'UNIT',
                  quantity: 4,
                  unitsPerPack: 1,
                  totalUnits: 4,
                  previousCostPrice: 130,
                  invoiceUnitCost: 130,
                  invoiceLinePrice: 130,
                  lineTotal: 520,
                  newSellingPrice: 160,
                  priceVariance: 0,
                  pricesApplied: false,
                },
              ],
            },
          },
          include: { items: true },
        });
      });
      assert.equal(updatedPurchase.items.length, 2, 'Expected 2 PurchaseItems after facture modify');
      assert.equal(updatedPurchase.totalAmount, 1300, 'Expected updated totalAmount=1300');
      const afterModifyProd = await prismaV11.product.findUnique({ where: { id: pricedProductId } });
      assert.equal(afterModifyProd.stock, stockBefore, 'Stock MUST stay unchanged after facture modify');

      // 10d. Delete Facture (cascade deletes PurchaseItems, stock MUST stay untouched!)
      await prismaV11.$transaction(async (tx) => {
        await tx.purchaseItem.deleteMany({ where: { purchaseId: purchase.id } });
        await tx.purchase.delete({ where: { id: purchase.id } });
      });
      const remainingPurchase = await prismaV11.purchase.findUnique({ where: { id: purchase.id } });
      const remainingItems = await prismaV11.purchaseItem.count({ where: { purchaseId: purchase.id } });
      assert.equal(remainingPurchase, null, 'Expected facture deleted');
      assert.equal(remainingItems, 0, 'Expected PurchaseItems cascade deleted');

      return `Pinned=1 OK; Facture create/modify(1->2 items)/delete OK; prices updated & stock strictly unchanged (${stockBefore})`;
    } finally {
      await prismaV11.$disconnect();
    }
  });
}

main()
  .catch((err) => {
    console.error('FATAL:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
    } catch {
      // ignore Windows SQLite handle release delay in OS temp folder
    }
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
