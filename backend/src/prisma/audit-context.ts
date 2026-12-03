import type { Prisma } from '../generated/prisma/client.js';
import type { AuditAction } from '../generated/prisma/enums.js';

export async function setAuditContext(
  tx: Prisma.TransactionClient,
  userId: number | null,
  action: AuditAction,
  details?: string,
) {
  const context = JSON.stringify({ userId, action, details });
  await tx.$queryRaw`SELECT set_config('app.audit_context', ${context}, true)`;
}
