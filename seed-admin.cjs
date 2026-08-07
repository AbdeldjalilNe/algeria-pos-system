const { PrismaClient } = require('./prisma/client');
const prisma = new PrismaClient();

async function main() {
    try {
        const username = process.env.INITIAL_ADMIN_USERNAME || 'admin';
        const password = process.env.INITIAL_ADMIN_PASSWORD || 'admin123';
        const admin = await prisma.user.create({
            data: {
                username,
                password,
                role: 'ADMIN'
            }
        });
        console.log('Admin user created successfully:', admin.username);
    } catch (error) {
        console.error('Error seeding admin:', error);
    } finally {
        await prisma.$disconnect();
    }
}

main();
