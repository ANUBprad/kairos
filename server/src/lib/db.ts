import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
};

function safeDbTarget(databaseUrl?: string): string {
    if (!databaseUrl) return "unset:unset";
    try {
        const parsed = new URL(databaseUrl);
        return `${parsed.hostname || "unknown"}:${parsed.port || "5432"}`;
    } catch {
        return "invalid:invalid";
    }
}

function readDotEnvDatabaseUrl(): string | undefined {
    for (const file of [
        path.resolve(process.cwd(), ".env"),
        path.resolve(process.cwd(), "server/.env"),
    ]) {
        if (!fs.existsSync(file)) continue;
        for (const rawLine of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || line.startsWith("#") || !line.startsWith("DATABASE_URL=")) continue;
            let v = line.slice("DATABASE_URL=".length).trim();
            if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
            return v;
        }
    }
    return undefined;
}

function resolveDatabaseUrl(): string | undefined {
    const dotenvValue = readDotEnvDatabaseUrl();
    const processValue = process.env.DATABASE_URL;
    if (dotenvValue && processValue && dotenvValue.trim() !== processValue.trim()) {
        const deployment = (process.env.DEPLOYMENT_ENV ?? "").trim().toLowerCase();
        const nodeEnv = (process.env.NODE_ENV ?? "development").trim().toLowerCase();
        const deployed = deployment === "staging" || deployment === "production" || nodeEnv === "production";
        const msg = `DATABASE_URL mismatch detected (process ${safeDbTarget(processValue)} vs .env ${safeDbTarget(dotenvValue)}).`;
        if (deployed) {
            throw new Error(`${msg} Refusing unintended database in deployed environment.`);
        }
        const isTestIntentional =
            nodeEnv === "test" ||
            (process.env.TEST_DATABASE_URL &&
                process.env.TEST_DATABASE_URL.trim() === processValue.trim());
        if (isTestIntentional) {
            console.warn(`[db] ${msg} Keeping explicit test DATABASE_URL.`);
        } else {
            process.env.DATABASE_URL = dotenvValue;
            console.warn(`[db] ${msg} Using .env DATABASE_URL for local/dev.`);
        }
    }
    return process.env.DATABASE_URL;
}

function createPrismaClient(): PrismaClient {
    const connectionString = resolveDatabaseUrl();
    const pool = new Pool({ connectionString });
    const adapter = new PrismaPg(pool);
    return new PrismaClient({ adapter });
}

const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
}

export default prisma;