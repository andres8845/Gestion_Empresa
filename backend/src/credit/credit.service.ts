
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { setAuditContext } from '../prisma/audit-context.js';
import { isTransactionConflict } from '../prisma/transaction-conflict.js';
import { readCashPayments } from './cash-payments.js';

@Injectable()
export class CreditService {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}

  async findAll(token?: string) {
    await this.auth.validateSession(token);

    const customers = await this.prisma.creditCustomer.findMany({
      orderBy: { aliasName: 'asc' },
      select: {
        id: true,
        aliasName: true,
        balance: true,
        lastCreditAt: true,
        lastMovementAt: true,
        createdAt: true,
      },
    });

    return customers.map((customer) => ({
      ...customer,
      balance: customer.balance.toNumber(),
    }));
  }

  async payments(token?: string) {
    await this.auth.validateSession(token);
    const payments = await this.prisma.creditPayment.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return payments.map((payment) => ({ ...payment, amount: payment.amount.toNumber() }));
  }

  async cashPayments(token?: string) {
    await this.auth.validateSession(token);
    // Una sola instantánea evita contar dos veces un cliente borrado durante la lectura.
    return this.prisma.$transaction(async (tx) => {
      const payments = await readCashPayments(tx);
      return payments.map((payment) => ({ ...payment, amount: payment.amount.toNumber() }));
    }, { isolationLevel: 'RepeatableRead' });
  }

  async pay(token: string | undefined, id: number, amount: unknown, paymentMethod: unknown) {
    const { id: userId } = await this.auth.validateSession(token);
    this.validateId(id);
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 ||
      amount > 99999999.99 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
      throw new BadRequestException({ success: false, message: 'El abono debe ser mayor a cero, con máximo dos decimales.' });
    }
    if (paymentMethod !== 'efectivo' && paymentMethod !== 'tarjeta') {
      throw new BadRequestException({ success: false, message: 'Forma de pago inválida.' });
    }
    return this.mutate(async (tx) => {
      const cash = await tx.cashRegisterSession.findFirst({
        where: { status: 'abierta' }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
      });
      if (!cash) throw new ConflictException({ success: false, message: 'Abra la caja antes de registrar un abono.' });
      // La nueva versión de la fila evita que un cierre concurrente utilice
      // una instantánea anterior a este abono.
      await tx.$queryRaw`UPDATE cash_register_sessions SET status = status WHERE id = ${cash.id} RETURNING id`;
      const currentCash = await tx.cashRegisterSession.findUnique({ where: { id: cash.id } });
      if (currentCash?.status !== 'abierta') throw new ConflictException({ success: false, message: 'La caja ya no está abierta.' });
      await tx.$queryRaw`SELECT id FROM credit_customers WHERE id = ${id} FOR UPDATE`;
      const customer = await tx.creditCustomer.findUnique({ where: { id } });
      if (!customer) throw new NotFoundException({ success: false, message: 'El cliente ya no existe.' });
      if (customer.balance.lessThan(amount)) {
        throw new ConflictException({ success: false, message: 'El abono no puede pasar del saldo actual del cliente.' });
      }
      await setAuditContext(tx, userId, 'abono_fiado');
      const payment = await tx.creditPayment.create({ data: {
        customerId: id, cashRegisterSessionId: cash.id, userId,
        amount, paymentMethod,
      } });
      await tx.creditCustomer.update({ where: { id }, data: {
        balance: { decrement: amount }, lastMovementAt: payment.createdAt,
      } });
      return { ...payment, amount: payment.amount.toNumber() };
    });
  }

  async remove(token: string | undefined, id: number) {
    const { id: userId } = await this.auth.validateSession(token);
    this.validateId(id);
    await this.mutate(async (tx) => {
      await tx.$queryRaw`SELECT id FROM credit_customers WHERE id = ${id} FOR UPDATE`;
      const customer = await tx.creditCustomer.findUnique({ where: { id } });
      if (!customer) throw new NotFoundException({ success: false, message: 'El cliente ya no existe.' });
      if (!customer.balance.isZero()) {
        throw new ConflictException({ success: false, message: 'Solo se puede borrar un cliente con saldo cero.' });
      }
      // Conservar los importes por caja sin guardar el alias ni el historial personal.
      const payments = await tx.creditPayment.findMany({
        where: { customerId: id }, select: {
          cashRegisterSessionId: true, paymentMethod: true, amount: true, createdAt: true,
        },
      });
      const details = JSON.stringify({ version: 1, payments: payments.map((payment) => ({
        ...payment, amount: payment.amount.toNumber(),
      })) });
      await setAuditContext(tx, userId, 'eliminacion_fiado', details);
      await tx.creditCustomer.delete({ where: { id } });
    });
  }

  private validateId(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new BadRequestException({ success: false, message: 'El ID del cliente es inválido.' });
    }
  }

  private async mutate<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (isTransactionConflict(error)) {
        throw new ConflictException({ success: false, message: 'El saldo cambió durante la operación. Actualice la pantalla e intente nuevamente.' });
      }
      throw error;
    }
  }
}
