/**
 * Pre-build release helper: checkpoints SQLite WAL cleanly into prisma/dev.db
 * so electron-builder bundles a 100% self-contained database inside the Windows .exe installer.
 */
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('../prisma/client');

const dbPath = path.join(__dirname, '..', 'prisma', 'dev.db');

async function main() {
  if (!fs.existsSync(dbPath)) {
    console.error('prisma/dev.db not found! Run: npx prisma db push && npm run db:seed && npm run db:import-dz');
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    // Ensure bundled release DB NEVER ships with a developer firstRunDate baked in
    const cols = await prisma.$queryRawUnsafe('PRAGMA table_info(StoreSettings)').catch(() => []);
    if (cols.some((c) => c.name === 'firstRunDate')) {
      await prisma.$executeRawUnsafe('UPDATE StoreSettings SET firstRunDate = NULL WHERE id = 1').catch(() => {});
    }
    await prisma.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE);');
    const count = await prisma.product.count();
    const users = await prisma.user.count();
    console.log(`[prebuild] prisma/dev.db checkpointed cleanly: ${count} products, ${users} user(s)`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[prebuild] failed:', err);
  process.exit(1);
});
