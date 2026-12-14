import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const databaseUrl = process.env.COMMERCE_TEST_DATABASE_URL;
if (
  databaseUrl &&
  !/(?:^|[_-])test(?:$|[_-])/i.test(new URL(databaseUrl).pathname.slice(1))
) {
  throw new Error(
    'Las pruebas de cierre requieren una base aislada con test en su nombre.',
  );
}

describe.skipIf(!databaseUrl)('Cierre real de caja con PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let userId: number;
  let categoryId: number;
  let productId: number;
  let cookie: string;
  const customers: number[] = [];

  async function boot() {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  }
  const http = () => request(app.getHttpServer());
  const open = async (initialAmount = 100) =>
    (
      await http()
        .post('/caja/abrir')
        .set('Cookie', cookie)
        .send({ initialAmount })
        .expect(201)
    ).body.data;
  const close = (sessionId: number, actualAmount = 100) =>
    http()
      .post('/caja/cerrar')
      .set('Cookie', cookie)
      .send({ sessionId, actualAmount });
  const sale = (card = 0) =>
    http()
      .post('/ventas')
      .set('Cookie', cookie)
      .send({
        lineas: [{ productoId: productId, cantidad: 1 }],
        edadVerificada: false,
        cliente: null,
        pago: {
          tarjeta: card,
          fiado: 0,
          efectivoRecibido: 20,
          ...(card
            ? { tarjetaUltimos4: '1234', tarjetaTitular: 'Prueba de caja' }
            : {}),
        },
      });
  async function customer(balance: number) {
    const row = await prisma.creditCustomer.create({
      data: { aliasName: randomUUID(), balance },
    });
    customers.push(row.id);
    return row.id;
  }
  async function fixtureSale(
    sessionId: number,
    method: 'efectivo' | 'tarjeta' | 'fiado',
    amount: number,
    status: 'activa' | 'anulada' = 'activa',
  ) {
    return prisma.sale.create({
      data: {
        userId,
        cashRegisterSessionId: sessionId,
        invoiceNumber: randomUUID(),
        total: amount,
        status,
        payments: { create: { paymentMethod: method, amount } },
      },
    });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl!;
    await boot();
    const username = `cash.test.${randomUUID()}`;
    const user = await prisma.user.create({
      data: { username, passwordHash: await hash('prueba-de-caja', 4) },
    });
    userId = user.id;
    const category = await prisma.category.create({
      data: { name: randomUUID() },
    });
    categoryId = category.id;
    const product = await prisma.product.create({
      data: {
        code: randomUUID(),
        name: 'Producto de prueba',
        categoryId,
        salePrice: 10,
        stock: 1000,
      },
    });
    productId = product.id;
    const login = await http()
      .post('/auth/login')
      .send({ username, password: 'prueba-de-caja' })
      .expect(200);
    cookie = login.headers['set-cookie'][0].split(';')[0];
  });
  afterEach(async () => {
    if (!prisma || !userId) return;
    await prisma.creditCharge.deleteMany({ where: { sale: { userId } } });
    await prisma.creditPayment.deleteMany({ where: { userId } });
    await prisma.stockMovement.deleteMany({ where: { userId } });
    await prisma.saleDetail.deleteMany({ where: { sale: { userId } } });
    await prisma.payment.deleteMany({ where: { sale: { userId } } });
    await prisma.sale.deleteMany({ where: { userId } });
    await prisma.cashRegisterSession.deleteMany({ where: { userId } });
    await prisma.auditLog.deleteMany({ where: { userId } });
    await prisma.creditCustomer.deleteMany({
      where: { id: { in: customers.splice(0) } },
    });
  });
  afterAll(async () => {
    try {
      if (prisma && userId) {
        await prisma.product.deleteMany({ where: { categoryId } });
        await prisma.category.delete({ where: { id: categoryId } });
        await prisma.user.delete({ where: { id: userId } });
      }
    } finally {
      await app?.close();
    }
  });

  it('exige autenticación para consultar y cerrar, sin modificar la caja', async () => {
    const cash = await open();
    await http().get('/caja/resumen').expect(401);
    await http().get('/caja/ultimo-cierre').expect(401);
    await http()
      .post('/caja/cerrar')
      .send({ sessionId: cash.id, actualAmount: 100 })
      .expect(401);
    expect(
      (
        await prisma.cashRegisterSession.findUniqueOrThrow({
          where: { id: cash.id },
        })
      ).status,
    ).toBe('abierta');
  });

  it('rechaza datos inválidos y totales enviados por el navegador sin cerrar', async () => {
    const cash = await open();
    for (const body of [
      {},
      { actualAmount: 10 },
      { sessionId: cash.id, actualAmount: -1 },
      { sessionId: cash.id, actualAmount: 1.001 },
      { sessionId: cash.id, actualAmount: null },
      { sessionId: cash.id, actualAmount: '100' },
      { sessionId: 0, actualAmount: 10 },
      { sessionId: cash.id, actualAmount: 1000001 },
      { sessionId: cash.id, actualAmount: 100, expectedAmount: 0 },
    ]) {
      await http()
        .post('/caja/cerrar')
        .set('Cookie', cookie)
        .send(body)
        .expect(400);
    }
    expect(
      (
        await prisma.cashRegisterSession.findUniqueOrThrow({
          where: { id: cash.id },
        })
      ).closedAt,
    ).toBeNull();
  });

  it('no inventa una caja ni un último cierre cuando no existen', async () => {
    expect(
      (await http().get('/caja/resumen').set('Cookie', cookie).expect(200)).body
        .data,
    ).toBeNull();
    expect(
      (
        await http()
          .get('/caja/ultimo-cierre')
          .set('Cookie', cookie)
          .expect(200)
      ).body.data,
    ).toBeNull();
    await close(2147483647).expect(409);
  });

  it('incluye más de 100 ventas y guarda el cuadre exacto con auditoría', async () => {
    const cash = await open(500);
    const invoices = Array.from({ length: 125 }, () => randomUUID());
    await prisma.sale.createMany({
      data: invoices.map((invoiceNumber) => ({
        invoiceNumber,
        userId,
        cashRegisterSessionId: cash.id,
        total: 1.25,
      })),
    });
    const sales = await prisma.sale.findMany({
      where: { invoiceNumber: { in: invoices } },
      select: { id: true },
    });
    await prisma.payment.createMany({
      data: sales.map((s) => ({
        saleId: s.id,
        paymentMethod: 'efectivo',
        amount: 1.25,
      })),
    });
    const summary = (
      await http().get('/caja/resumen').set('Cookie', cookie).expect(200)
    ).body.data;
    expect(summary).toMatchObject({
      ventas: 125,
      ventasEfectivo: 156.25,
      esperado: 656.25,
    });
    const result = (await close(cash.id, 656.25).expect(200)).body.data;
    expect(result).toMatchObject({
      id: cash.id,
      status: 'cerrada',
      expectedAmount: 656.25,
      actualAmount: 656.25,
      difference: 0,
    });
    expect(result.closedAt).toBeTruthy();
    const stored = await prisma.cashRegisterSession.findUniqueOrThrow({
      where: { id: cash.id },
    });
    expect(stored.expectedAmount?.toString()).toBe('656.25');
    expect(stored.actualAmount?.toString()).toBe('656.25');
    expect(stored.difference?.toString()).toBe('0');
    const audit = await prisma.auditLog.findMany({
      where: { userId, action: 'cierre_caja', targetId: cash.id },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0].changes).toMatchObject({
      before: { status: 'abierta' },
      after: { status: 'cerrada', actual_amount: 656.25 },
    });
    expect(
      (await http().get('/caja/abierta').set('Cookie', cookie).expect(200)).body
        .data,
    ).toBeNull();
    await sale().expect(409);
  });

  it('cuenta efectivo neto, abonos archivados, tarjeta y fiado; excluye anulaciones y otras cajas', async () => {
    const cash = await open();
    const mixed = (await sale(4).expect(201)).body.data;
    expect(mixed.changeGiven).toBe(14);
    await fixtureSale(cash.id, 'fiado', 10);
    await fixtureSale(cash.id, 'efectivo', 500, 'anulada');
    const other = await prisma.cashRegisterSession.create({
      data: {
        userId,
        status: 'cerrada',
        closedAt: new Date(),
        initialAmount: 999,
      },
    });
    await fixtureSale(other.id, 'efectivo', 200);
    const id = await customer(30);
    await http()
      .post(`/fiado/clientes/${id}/abonos`)
      .set('Cookie', cookie)
      .send({ amount: 20, paymentMethod: 'efectivo' })
      .expect(201);
    await http()
      .post(`/fiado/clientes/${id}/abonos`)
      .set('Cookie', cookie)
      .send({ amount: 10, paymentMethod: 'tarjeta', cardLast4: '1234', cardHolder: 'Ana Pérez' })
      .expect(201);
    await http()
      .delete(`/fiado/clientes/${id}`)
      .set('Cookie', cookie)
      .expect(200);
    const summary = (
      await http().get('/caja/resumen').set('Cookie', cookie).expect(200)
    ).body.data;
    expect(summary).toMatchObject({
      ventas: 2,
      ventasEfectivo: 6,
      ventasTarjeta: 4,
      ventasFiado: 10,
      abonosEfectivo: 20,
      abonosTarjeta: 10,
      esperado: 126,
    });
    expect((await close(cash.id, 125).expect(200)).body.data).toMatchObject({
      expectedAmount: 126,
      actualAmount: 125,
      difference: -1,
    });
    const cashCopy = (
      await http().get('/fiado/abonos/caja').set('Cookie', cookie).expect(200)
    ).body.data;
    expect(cashCopy).toHaveLength(2);
  });

  it('solo permite un cierre cuando se confirma varias veces al mismo tiempo', async () => {
    const cash = await open();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => close(cash.id)),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(
      await prisma.auditLog.count({ where: { userId, action: 'cierre_caja' } }),
    ).toBe(1);
  });

  it('abre una sesión nueva y no deja que un formulario viejo la cierre', async () => {
    const first = await open(0.29);
    expect((await close(first.id, 0.3).expect(200)).body.data.difference).toBe(
      0.01,
    );
    const second = await open(250);
    expect(second.id).not.toBe(first.id);
    await close(first.id).expect(409);
    expect(
      (
        await prisma.cashRegisterSession.findUniqueOrThrow({
          where: { id: second.id },
        })
      ).status,
    ).toBe('abierta');
  });

  it('resuelve la carrera con una venta sin omitir efectivo confirmado', async () => {
    const cash = await open();
    const [created, closed] = await Promise.all([sale(), close(cash.id)]);
    expect([201, 409]).toContain(created.status);
    expect([200, 409]).toContain(closed.status);
    if (closed.status === 409) await close(cash.id).expect(200);
    const stored = await prisma.cashRegisterSession.findUniqueOrThrow({
      where: { id: cash.id },
    });
    expect(stored.expectedAmount?.toNumber()).toBe(
      created.status === 201 ? 110 : 100,
    );
  });

  it('resuelve la carrera con un abono y bloquea abonos posteriores al cierre', async () => {
    const cash = await open();
    const id = await customer(20);
    const [paid, closed] = await Promise.all([
      http()
        .post(`/fiado/clientes/${id}/abonos`)
        .set('Cookie', cookie)
        .send({ amount: 5, paymentMethod: 'efectivo' }),
      close(cash.id),
    ]);
    expect([201, 409]).toContain(paid.status);
    expect([200, 409]).toContain(closed.status);
    if (closed.status === 409) await close(cash.id).expect(200);
    const stored = await prisma.cashRegisterSession.findUniqueOrThrow({
      where: { id: cash.id },
    });
    expect(stored.expectedAmount?.toNumber()).toBe(
      paid.status === 201 ? 105 : 100,
    );
    await http()
      .post(`/fiado/clientes/${id}/abonos`)
      .set('Cookie', cookie)
      .send({ amount: 5, paymentMethod: 'efectivo' })
      .expect(409);
  });

  it('recupera el cierre desde PostgreSQL después de reiniciar la aplicación', async () => {
    const cash = await open(250);
    const expected = (await close(cash.id, 255).expect(200)).body.data;
    await app.close();
    await boot();
    const recovered = (
      await http().get('/caja/ultimo-cierre').set('Cookie', cookie).expect(200)
    ).body.data;
    expect(recovered).toEqual(expected);
    expect(recovered).toMatchObject({
      expectedAmount: 250,
      actualAmount: 255,
      difference: 5,
    });
  });
});
