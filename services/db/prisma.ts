/**
 * Prisma client singleton.
 *
 * Next.js hot-reloads modules in development, which would create a new
 * PrismaClient on every reload and exhaust the connection pool. We pin the
 * instance to `globalThis` so it survives hot-reloads while still getting
 * garbage-collected when the process exits.
 */

import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      process.env.NODE_ENV === "development"
        ? ["query", "warn", "error"]
        : ["warn", "error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
