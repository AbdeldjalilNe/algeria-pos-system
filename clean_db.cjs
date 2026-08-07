const { PrismaClient } = require("./prisma/client");
const prisma = new PrismaClient();

async function clean() {
  console.log("Cleaning database...");
  try {
    await prisma.saleItem.deleteMany();
    await prisma.sale.deleteMany();
    await prisma.product.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.supplier.deleteMany();
    await prisma.category.deleteMany();
    console.log("Database cleaned successfully! (Admin user preserved)");
  } catch (e) {
    console.error("Error during cleaning:", e);
  } finally {
    await prisma.$disconnect();
  }
}
clean();
