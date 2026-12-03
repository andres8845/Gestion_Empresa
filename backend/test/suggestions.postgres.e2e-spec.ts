import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { SuggestionsService } from '../src/suggestions/suggestions.service.js';
import type { AuthService } from '../src/auth/auth.service.js';
import type { GeminiService } from '../src/suggestions/gemini.service.js';

const databaseUrl = process.env.COMMERCE_TEST_DATABASE_URL;
if (
  databaseUrl &&
  !/(?:^|[_-])test(?:$|[_-])/i.test(new URL(databaseUrl).pathname.slice(1))
)
  throw new Error('Se requiere una base aislada con test en su nombre.');

describe.skipIf(!databaseUrl)('Reposición con PostgreSQL aislado', () => {
  let prisma: PrismaService;
  let userId: number;
  let categoryId: number;
  let productId: number;
  let packageId: number;
  let service: SuggestionsService;
  const settings = { coverageDays: 7, leadDays: 2, safetyPercent: 20 };
  const explain = vi.fn(async () => ({ summary: 'Reposición', insights: [] }));

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl!;
    vi.stubEnv('GEMINI_DAILY_REQUEST_LIMIT', '50');
    prisma = new PrismaService();
    await prisma.$connect();
    const suffix = randomUUID();
    const now = new Date();
    const date = (days: number) => new Date(now.getTime() - days * 86400000);
    const user = await prisma.user.create({
      data: {
        username: `suggestions.test.${suffix}`,
        passwordHash: 'test-only',
      },
    });
    userId = user.id;
    const category = await prisma.category.create({
      data: { name: `suggestions.${suffix}` },
    });
    categoryId = category.id;
    const product = await prisma.product.create({
      data: {
        code: `base.${suffix}`,
        name: 'Agua prueba',
        categoryId,
        salePrice: 10,
        cost: 5,
        stock: 1,
        createdAt: date(90),
      },
    });
    productId = product.id;
    const pack = await prisma.product.create({
      data: {
        code: `pack.${suffix}`,
        name: 'Paquete prueba',
        categoryId,
        salePrice: 60,
        parentProductId: productId,
        unitsPerPackage: 6,
        createdAt: date(90),
      },
    });
    packageId = pack.id;
    const session = await prisma.cashRegisterSession.create({
      data: { userId, initialAmount: 0 },
    });
    for (const [index, spec] of [
      {
        id: packageId,
        quantity: 2,
        units: 12,
        age: 5,
        status: 'activa',
        movement: true,
      },
      {
        id: productId,
        quantity: 3,
        units: 3,
        age: 5,
        status: 'activa',
        movement: true,
      },
      {
        id: productId,
        quantity: 50,
        units: 50,
        age: 5,
        status: 'anulada',
        movement: true,
      },
      {
        id: packageId,
        quantity: 3,
        units: 18,
        age: 5,
        status: 'activa',
        movement: false,
      },
      {
        id: productId,
        quantity: 14,
        units: 14,
        age: 20,
        status: 'activa',
        movement: true,
      },
    ].entries()) {
      const sale = await prisma.sale.create({
        data: {
          invoiceNumber: `${suffix}.${index}`,
          userId,
          cashRegisterSessionId: session.id,
          total: 10,
          status: spec.status as 'activa' | 'anulada',
          createdAt: date(spec.age),
          details: {
            create: {
              productId: spec.id,
              quantity: spec.quantity,
              unitPrice: 10,
              isvRate: 15,
              subtotal: 10,
            },
          },
        },
      });
      if (spec.movement)
        await prisma.stockMovement.create({
          data: {
            productId,
            userId,
            saleId: sale.id,
            movementType: 'venta',
            quantity: -spec.units,
            previousStock: 100,
            newStock: 100 - spec.units,
            createdAt: date(spec.age),
          },
        });
    }
    service = new SuggestionsService(
      prisma,
      { currentUser: async () => ({ id: userId }) } as unknown as AuthService,
      {
        configured: true,
        model: 'mock-gemini',
        explain,
      } as unknown as GeminiService,
    );
  });
  afterAll(async () => {
    if (prisma) {
      if (userId) {
        await prisma.suggestionAnalysis.deleteMany({ where: { userId } });
        await prisma.stockMovement.deleteMany({ where: { userId } });
        await prisma.saleDetail.deleteMany({ where: { sale: { userId } } });
        await prisma.sale.deleteMany({ where: { userId } });
        await prisma.cashRegisterSession.deleteMany({ where: { userId } });
        await prisma.product.deleteMany({
          where: { categoryId, parentProductId: { not: null } },
        });
        await prisma.product.deleteMany({ where: { categoryId } });
        await prisma.category.delete({ where: { id: categoryId } });
        await prisma.user.delete({ where: { id: userId } });
      }
      await prisma.$disconnect();
    }
    vi.unstubAllEnvs();
  });

  it('incluye ventas antiguas, excluye anulaciones y no duplica paquetes ni movimientos', async () => {
    const result = await service.analyze('test', settings, false);
    expect(result.items.filter((p) => p.productId === packageId)).toHaveLength(
      0,
    );
    expect(result.items.find((p) => p.productId === productId)).toMatchObject({
      totalSold: 47,
      recentSold: 33,
      previousSold: 14,
      stock: 1,
    });
    expect(explain).not.toHaveBeenCalled();
  });
  it('la conversión histórica de movimientos no cambia al editar el paquete', async () => {
    await prisma.product.update({
      where: { id: packageId },
      data: { unitsPerPackage: 7 },
    });
    const result = await service.analyze('test', settings, false);
    // 12 + 3 + 14 de movimientos históricos y 3*7 de la venta antigua sin movimientos.
    expect(result.items.find((p) => p.productId === productId)?.totalSold).toBe(
      50,
    );
  });
  it('reserva una sola llamada concurrente, reutiliza cache y lo invalida al cambiar stock', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => service.analyze('test', settings, true)),
    );
    expect(explain).toHaveBeenCalledTimes(1);
    expect(results.some((r) => r.ai.status === 'generated')).toBe(true);
    const cached = await service.analyze('test', settings, true);
    expect(cached.ai.status).toBe('cached');
    expect(explain).toHaveBeenCalledTimes(1);
    await prisma.product.update({
      where: { id: productId },
      data: { stock: 50 },
    });
    const changed = await service.analyze('test', settings, false);
    expect(changed.ai.status).toBe('not_generated');
    expect(changed.items.find((p) => p.productId === productId)?.stock).toBe(
      50,
    );
    expect(explain).toHaveBeenCalledTimes(1);
  });
});
