import { Prisma } from '../generated/prisma/client.js';

export function isTransactionConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2034') return true;
  if (error.code !== 'P2010') return false;

  // Los bloqueos con SQL directo pueden envolver el error de PostgreSQL.
  const adapterError = error.meta?.driverAdapterError;
  const cause = adapterError instanceof Error ? adapterError.cause : undefined;
  const sqlState = typeof cause === 'object' && cause !== null && 'originalCode' in cause
    ? cause.originalCode
    : error.meta?.code;
  return sqlState === '40001' || sqlState === '40P01';
}
