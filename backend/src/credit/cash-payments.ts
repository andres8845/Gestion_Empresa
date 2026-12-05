import { Prisma } from '../generated/prisma/client.js';

// Los abonos de clientes eliminados quedan en la tabla sin cliente (customer_id NULL).
// Los borrados antes de esa migración se conservan, sin alias, en auditoría (versión 1).
// El llamador debe leer dentro de una instantánea consistente de PostgreSQL.
export async function readCashPayments(
  tx: Prisma.TransactionClient,
  sessionId?: number,
) {
  const payments = await tx.creditPayment.findMany({
    where: sessionId === undefined ? {} : { cashRegisterSessionId: sessionId },
    select: {
      cashRegisterSessionId: true,
      paymentMethod: true,
      amount: true,
      createdAt: true,
    },
  });
  const deletions = await tx.auditLog.findMany({
    where: { action: 'eliminacion_fiado', targetTable: 'credit_customers' },
    select: { details: true },
  });
  for (const deletion of deletions) {
    if (!deletion.details) continue;
    let archived;
    try {
      archived = JSON.parse(deletion.details);
    } catch {
      continue;
    }
    if (
      !archived ||
      archived.version !== 1 ||
      !Array.isArray(archived.payments)
    )
      continue;
    for (const payment of archived.payments) {
      if (
        !payment ||
        !Number.isSafeInteger(payment.cashRegisterSessionId) ||
        (sessionId !== undefined &&
          payment.cashRegisterSessionId !== sessionId) ||
        !['efectivo', 'tarjeta'].includes(payment.paymentMethod) ||
        typeof payment.amount !== 'number' ||
        !Number.isFinite(payment.amount) ||
        payment.amount < 0 ||
        typeof payment.createdAt !== 'string' ||
        !Number.isFinite(Date.parse(payment.createdAt))
      )
        continue;
      payments.push({
        cashRegisterSessionId: payment.cashRegisterSessionId,
        paymentMethod: payment.paymentMethod,
        amount: new Prisma.Decimal(payment.amount),
        createdAt: new Date(payment.createdAt),
      });
    }
  }
  return payments;
}
