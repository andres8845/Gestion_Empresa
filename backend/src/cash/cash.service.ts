import {
  Injectable,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { setAuditContext } from '../prisma/audit-context.js';
import { AuthService } from '../auth/auth.service.js';
import {
  Prisma,
  type CashRegisterSession,
} from '../generated/prisma/client.js';
import { isTransactionConflict } from '../prisma/transaction-conflict.js';
import { readCashPayments } from '../credit/cash-payments.js';

@Injectable()
export class CashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  private serialize(session: CashRegisterSession) {
    return {
      ...session,
      initialAmount: session.initialAmount.toNumber(),
      expectedAmount: session.expectedAmount?.toNumber() ?? null,
      actualAmount: session.actualAmount?.toNumber() ?? null,
      difference: session.difference?.toNumber() ?? null,
    };
  }

  private async summarize(
    tx: Prisma.TransactionClient,
    session: CashRegisterSession,
  ) {
    const where = {
      cashRegisterSessionId: session.id,
      status: 'activa' as const,
    };
    const sales = await tx.sale.count({ where });
    const payments = await tx.payment.groupBy({
      by: ['paymentMethod'],
      where: { sale: where },
      _sum: { amount: true },
    });
    const amount = (method: 'efectivo' | 'tarjeta' | 'fiado') =>
      payments.find((p) => p.paymentMethod === method)?._sum.amount ??
      new Prisma.Decimal(0);
    const creditPayments = await readCashPayments(tx, session.id);
    const creditAmount = (method: 'efectivo' | 'tarjeta') =>
      creditPayments
        .filter((p) => p.paymentMethod === method)
        .reduce((sum, p) => sum.add(p.amount), new Prisma.Decimal(0));
    const cashSales = amount('efectivo');
    const cashCredits = creditAmount('efectivo');
    return {
      caja: this.serialize(session),
      ventas: sales,
      ventasEfectivo: cashSales.toNumber(),
      ventasTarjeta: amount('tarjeta').toNumber(),
      ventasFiado: amount('fiado').toNumber(),
      abonosEfectivo: cashCredits.toNumber(),
      abonosTarjeta: creditAmount('tarjeta').toNumber(),
      esperado: session.initialAmount
        .add(cashSales)
        .add(cashCredits)
        .toNumber(),
    };
  }

  async getSummary(token: string | undefined) {
    await this.auth.currentUser(token);
    const data = await this.prisma.$transaction(
      async (tx) => {
        const session = await tx.cashRegisterSession.findFirst({
          where: { status: 'abierta' },
          orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
        });
        return session ? this.summarize(tx, session) : null;
      },
      { isolationLevel: 'RepeatableRead' },
    );
    return { success: true, data };
  }

  async getLastClosed(token: string | undefined) {
    await this.auth.currentUser(token);
    const session = await this.prisma.cashRegisterSession.findFirst({
      where: { status: 'cerrada', closedAt: { not: null } },
      orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
    });
    return { success: true, data: session ? this.serialize(session) : null };
  }

  async close(
    token: string | undefined,
    sessionId: number,
    actualAmount: number,
  ) {
    const user = await this.auth.currentUser(token);
    // Validación adicional para llamadas internas fuera del controlador.
    if (
      !Number.isSafeInteger(sessionId) ||
      sessionId <= 0 ||
      typeof actualAmount !== 'number' ||
      !Number.isFinite(actualAmount) ||
      actualAmount < 0 ||
      actualAmount > 1_000_000 ||
      Math.abs(actualAmount * 100 - Math.round(actualAmount * 100)) > 0.000001
    ) {
      throw new BadRequestException({
        success: false,
        message:
          'Indique la caja y un efectivo contado válido, con máximo dos decimales.',
      });
    }
    try {
      const session = await this.prisma.$transaction(
        async (tx) => {
          // Comparte la fila de bloqueo con ventas y abonos. El ID recibido
          // evita que un reintento cierre una caja nueva desde un formulario viejo.
          await tx.$queryRaw`SELECT id FROM cash_register_sessions WHERE id = ${sessionId} FOR UPDATE`;
          const current = await tx.cashRegisterSession.findUnique({
            where: { id: sessionId },
          });
          if (!current || current.status !== 'abierta') {
            throw new ConflictException({
              success: false,
              message:
                'Esta caja ya está cerrada o no existe. Actualice la pantalla.',
            });
          }
          const summary = await this.summarize(tx, current);
          if (summary.esperado > 99999999.99)
            throw new BadRequestException({
              success: false,
              message:
                'El efectivo esperado supera el límite de almacenamiento de la caja.',
            });
          await setAuditContext(tx, user.id, 'cierre_caja');
          return tx.cashRegisterSession.update({
            where: { id: sessionId },
            data: {
              status: 'cerrada',
              closedAt: new Date(),
              expectedAmount: summary.esperado,
              actualAmount,
              difference: new Prisma.Decimal(actualAmount).minus(
                summary.esperado,
              ),
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      return {
        success: true,
        data: this.serialize(session),
        message: 'Caja cerrada y guardada correctamente.',
      };
    } catch (error) {
      if (isTransactionConflict(error))
        throw new ConflictException({
          success: false,
          message:
            'La caja cambió durante el cierre. Actualice los totales y vuelva a confirmar el efectivo contado.',
        });
      throw error;
    }
  }

  async open(token: string | undefined, initialAmount: unknown) {
    // 1. Validar sesión del usuario.
    const user = await this.auth.currentUser(token);

    // 2. Validar monto inicial.
    if (
      typeof initialAmount !== 'number' ||
      !Number.isFinite(initialAmount) ||
      initialAmount < 0 ||
      initialAmount > 99999999.99 ||
      Math.abs(initialAmount * 100 - Math.round(initialAmount * 100)) > 0.000001
    ) {
      throw new BadRequestException({
        success: false,
        message:
          'El monto inicial debe ser válido y tener máximo dos decimales.',
      });
    }

    // 3. Comprobar y registrar la apertura en una transacción.
    try {
      const session = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.cashRegisterSession.findFirst({
            where: { status: 'abierta' },
            select: { id: true },
          });

          if (existing) {
            throw new ConflictException({
              success: false,
              message: 'Ya existe una caja abierta.',
            });
          }

          await setAuditContext(tx, user.id, 'apertura_caja');
          return tx.cashRegisterSession.create({
            data: {
              userId: user.id,
              initialAmount,
              status: 'abierta',
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );

      return {
        success: true,
        data: {
          ...session,
          initialAmount: session.initialAmount.toNumber(),
          expectedAmount: session.expectedAmount?.toNumber() ?? null,
          actualAmount: session.actualAmount?.toNumber() ?? null,
          difference: session.difference?.toNumber() ?? null,
        },
        message: 'Caja abierta exitosamente.',
      };
    } catch (error) {
      if (error instanceof ConflictException) {
        throw error;
      }

      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2034'
      ) {
        throw new ConflictException({
          success: false,
          message:
            'No se pudo abrir la caja porque otra operación la abrió simultáneamente.',
        });
      }

      throw error;
    }
  }

  async getOpen(token: string | undefined) {
    // 1. Validar sesión.
    await this.auth.currentUser(token);

    // 2. Consultar caja abierta.
    const session = await this.prisma.cashRegisterSession.findFirst({
      where: { status: 'abierta' },
      orderBy: { openedAt: 'desc' },
    });

    if (!session) {
      return {
        success: true,
        data: null,
      };
    }

    // 3. Convertir Decimal a number para JSON.
    return {
      success: true,
      data: {
        ...session,
        initialAmount: session.initialAmount.toNumber(),
        expectedAmount: session.expectedAmount?.toNumber() ?? null,
        actualAmount: session.actualAmount?.toNumber() ?? null,
        difference: session.difference?.toNumber() ?? null,
      },
    };
  }
}
