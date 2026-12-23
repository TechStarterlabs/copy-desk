// Recognising database errors that the app turns into friendly messages.
import { Prisma } from './prisma.js';

/** A unique constraint was violated (Prisma P2002, or Postgres 23505 coming through the driver adapter). */
export function isUniqueViolation(e) {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return true;
  const cause = e?.meta?.driverAdapterError?.cause ?? e?.cause;
  return cause?.originalCode === '23505' || cause?.code === '23505' || cause?.kind === 'UniqueConstraintViolation';
}

/** The table doesn't exist: the database hasn't been migrated yet (Prisma P2021). */
export const isMissingTable = (e) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2021';
