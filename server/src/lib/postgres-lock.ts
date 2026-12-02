import type { Prisma } from "../generated/prisma/client.js";

/**
 * Serializes a PostgreSQL transaction on a stable application key.
 *
 * Recovery flows use this to make "check the link, then create the new row"
 * atomic even when two requests arrive together. The two-argument form keeps
 * unrelated namespaces from colliding in the same transaction.
 */
export async function acquireTransactionLock(
    tx: Prisma.TransactionClient,
    namespace: string,
    key: string,
): Promise<void> {
    const client = tx as unknown as {
        $executeRaw?: (
            strings: TemplateStringsArray,
            ...values: unknown[]
        ) => Promise<number>;
    };
    // A fake transaction client (unit tests) may not implement raw SQL. Real
    // recovery always runs against PostgreSQL, where the unique link is still
    // the final idempotency guard.
    if (typeof client.$executeRaw !== "function") return;

    const executeRaw = client.$executeRaw.bind(client);
    await executeRaw`SELECT pg_advisory_xact_lock(hashtext(${namespace}::text), hashtext(${key}::text))`;
}
