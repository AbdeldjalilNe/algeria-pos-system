const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('../prisma/client');

const prisma = new PrismaClient();
const csvPath = path.join(__dirname, '..', 'data', 'Stock.csv');

function parseFrNumber(val) {
  if (!val) return 0;
  const cleaned = String(val).trim().replace(/\s+/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

async function main() {
  if (!fs.existsSync(csvPath)) {
    console.error('CSV file not found at:', csvPath);
    process.exit(1);
  }

  const startTime = Date.now();
  const rawBuffer = fs.readFileSync(csvPath);
  const decoder = new TextDecoder('windows-1252');
  const text = decoder.decode(rawBuffer);
  const lines = text.split(/\r?\n/);

  const rows = [];
  const seenBarcodes = new Set();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const cols = line.split(';');
    const barcode = (cols[0] || '').trim();
    const reference = (cols[1] || '').trim();
    const costPrice = parseFrNumber(cols[2]);
    const name = (cols[3] || '').trim().replace(/\s+/g, ' ');
    const stock = parseFrNumber(cols[4]);
    const sellGros = parseFrNumber(cols[7]);
    const sellMin = parseFrNumber(cols[8]);
    const sellingPrice = sellMin > 0 ? sellMin : sellGros;

    if (!barcode || !name || seenBarcodes.has(barcode)) continue;
    seenBarcodes.add(barcode);

    rows.push({
      barcode,
      name,
      description: reference && reference !== barcode ? reference : null,
      costPrice,
      sellingPrice,
      stock,
      alertStock: 5,
    });
  }

  console.log(`Parsed ${rows.length} unique Algerian supermarket articles from Stock.csv`);

  await prisma.$queryRawUnsafe(`PRAGMA journal_mode = WAL;`);
  await prisma.$queryRawUnsafe(`PRAGMA synchronous = NORMAL;`);

  const nowIso = new Date().toISOString();
  const BATCH_SIZE = 500;
  let processed = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const placeholders = batch.map(() => `(?, ?, ?, ?, ?, ?, ?, ?, ?)`).join(', ');
    const params = [];
    for (const r of batch) {
      params.push(r.barcode, r.name, r.description, r.costPrice, r.sellingPrice, r.stock, r.alertStock, nowIso, nowIso);
    }
    await prisma.$executeRawUnsafe(
      `INSERT OR IGNORE INTO Product (barcode, name, description, costPrice, sellingPrice, stock, alertStock, createdAt, updatedAt) VALUES ${placeholders}`,
      ...params
    );
    processed += batch.length;
    if (processed % 10000 === 0 || processed === rows.length) {
      console.log(`Imported ${processed} / ${rows.length}...`);
    }
  }

  // Ensure indexes exist and run ANALYZE for SQLite query planner
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_name_idx ON Product(name)`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_description_idx ON Product(description)`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS Product_sellingPrice_idx ON Product(sellingPrice)`);
  await prisma.$executeRawUnsafe(`ANALYZE`);

  const totalCount = await prisma.product.count();

  // Quick benchmark: barcode lookup & name search
  const t1 = Date.now();
  const sampleBarcode = await prisma.product.findUnique({ where: { barcode: '6130640000727' } });
  const barcodeMs = Date.now() - t1;

  const t2 = Date.now();
  const sampleSearch = await prisma.product.findMany({
    where: { OR: [{ name: { contains: 'CHIPS' } }, { barcode: { contains: 'CHIPS' } }] },
    take: 50,
  });
  const searchMs = Date.now() - t2;

  console.log(`Done in ${((Date.now() - startTime) / 1000).toFixed(2)}s!`);
  console.log(`Total products in SQLite: ${totalCount}`);
  console.log(`Exact barcode lookup: ${barcodeMs}ms (${sampleBarcode?.name})`);
  console.log(`Name search ("CHIPS", ${sampleSearch.length} hits): ${searchMs}ms`);
}

main()
  .catch((err) => {
    console.error('Import failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
