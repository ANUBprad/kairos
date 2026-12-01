import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const placeholderPattern = /^(your_|sk-proj-your|fc-your|tvly-|m0-your|rzp_test_your)/i;

function isPlaceholder(value: string | undefined): boolean {
    if (!value) return true;
    const trimmed = value.trim();
    if (!trimmed) return true;
    return placeholderPattern.test(trimmed);
}

export type SafeDatabaseTarget = { host: string; port: string; source: "env" | "unset" };

export function getSafeDatabaseTarget(databaseUrl?: string): SafeDatabaseTarget {
    const value = databaseUrl ?? process.env.DATABASE_URL;
    if (!value) return { host: "unset", port: "unset", source: "unset" };
    try {
        const parsed = new URL(value);
        return {
            host: parsed.hostname || "unknown",
            port: parsed.port || (parsed.protocol === "postgresql:" ? "5432" : "unknown"),
            source: "env",
        };
    } catch {
        return { host: "invalid", port: "invalid", source: "env" };
    }
}

function readDotEnvValue(key: string): string | undefined {
    const candidates = [
        path.resolve(process.cwd(), ".env"),
        path.resolve(process.cwd(), "server/.env"),
        path.resolve(process.cwd(), "../.env"),
    ];
    for (const file of candidates) {
        if (!fs.existsSync(file)) continue;
        const content = fs.readFileSync(file, "utf8");
        for (const rawLine of content.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || line.startsWith("#")) continue;
            const idx = line.indexOf("=");
            if (idx <= 0) continue;
            const k = line.slice(0, idx).trim();
            if (k !== key) continue;
            let v = line.slice(idx + 1).trim();
            if (
                (v.startsWith('"') && v.endsWith('"')) ||
                (v.startsWith("'") && v.endsWith("'"))
            ) {
                v = v.slice(1, -1);
            }
            return v;
        }
    }
    return undefined;
}

function reconcileDatabaseUrlEnv(): void {
    if (process.env.KAIROS_SKIP_DB_RECONCILE === "1") return;
    const dotenvValue = readDotEnvValue("DATABASE_URL");
    const processValue = process.env.DATABASE_URL;
    if (!dotenvValue || !processValue) return;
    if (dotenvValue.trim() === processValue.trim()) return;

    const processTarget = getSafeDatabaseTarget(processValue);
    const dotenvTarget = getSafeDatabaseTarget(dotenvValue);
    const deployment = (process.env.DEPLOYMENT_ENV ?? "").trim().toLowerCase();
    const nodeEnv = (process.env.NODE_ENV ?? "development").trim().toLowerCase();
    const isDeployed = deployment === "staging" || deployment === "production" || nodeEnv === "production";

    const message =
        `DATABASE_URL mismatch detected. process env points to ${processTarget.host}:${processTarget.port}, ` +
        `.env points to ${dotenvTarget.host}:${dotenvTarget.port}. ` +
        `Refusing to silently use an unintended database.`;

    if (isDeployed) {
        throw new Error(message + " Set DEPLOYMENT_ENV/NODE_ENV and DATABASE_URL intentionally for deployed environments.");
    }

    const isTestIntentional =
        nodeEnv === "test" ||
        (process.env.TEST_DATABASE_URL &&
            process.env.TEST_DATABASE_URL.trim() === processValue.trim());
    if (isTestIntentional) {
        console.warn(`[env] ${message} Keeping explicit test DATABASE_URL.`);
        return;
    }

    // Dev/local: prefer .env to avoid stale inherited shell values (tsx watch/child processes).
    process.env.DATABASE_URL = dotenvValue;
    console.warn(
        `[env] ${message} Using server .env DATABASE_URL for local/dev. Unset the inherited DATABASE_URL or align it to avoid confusion.`,
    );
}

const baseSchema = z.object({
    NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),
    PORT: z.coerce.number().int().positive().default(8081),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    CLIENT_URL: z.string().min(1, "CLIENT_URL is required"),
    SERVER_URL: z.string().url().optional(),
    BETTER_AUTH_SECRET: z
        .string()
        .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: z.string().url().optional(),
    /** Better Auth social sign-in. Separate from source-integration OAuth apps. */
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    /** Workspace source integrations (never reuse the sign-in credentials). */
    GOOGLE_REDIRECT_URI: z.string().url().optional(),
    GITHUB_INTEGRATION_CLIENT_ID: z.string().optional(),
    GITHUB_INTEGRATION_CLIENT_SECRET: z.string().optional(),
    GITHUB_INTEGRATION_REDIRECT_URI: z.string().url().optional(),
    GROQ_API_KEY: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    GEMINI_API_KEY: z.string().optional(),
    CHAT_PROVIDER: z.enum(["groq", "gemini", "openai"]).default("groq"),
    EMBEDDING_PROVIDER: z.enum(["ollama", "gemini", "openai"]).default("ollama"),
    OCR_PROVIDER: z.enum(["groq", "gemini", "openai"]).optional(),
    GROQ_CHAT_MODEL: z.string().min(1).optional(),
    GROQ_FAST_CHAT_MODEL: z.string().min(1).optional(),
    GROQ_OCR_MODEL: z.string().min(1).optional(),
    OLLAMA_BASE_URL: z.string().url().optional(),
    OLLAMA_EMBEDDING_MODEL: z.string().min(1).optional(),
    GEMINI_CHAT_MODEL: z.string().min(1).optional(),
    GEMINI_SECONDARY_CHAT_MODEL: z.string().min(1).optional(),
    GEMINI_OCR_MODEL: z.string().min(1).optional(),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).optional(),
    OPENAI_CHAT_MODEL: z.string().min(1).optional(),
    OPENAI_PRO_CHAT_MODEL: z.string().min(1).optional(),
    OPENAI_OCR_MODEL: z.string().min(1).optional(),
    OPENAI_EMBEDDING_MODEL: z.string().min(1).optional(),
    EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(512),
    PINECONE_API_KEY: z.string().optional(),
    PINECONE_INDEX: z.string().optional(),
    ELEVENLABS_API_KEY: z.string().optional(),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    CLOUDINARY_UPLOAD_PRESET: z.string().optional(),
    FIRECRAWL_API_KEY: z.string().optional(),
    /**
     * Razorpay credentials are optional at startup but all three are required
     * at payment-operation time. Use test-mode keys outside production. Only
     * KEY_ID is public; the secret and webhook secret stay server-side. The
     * signed webhook target is POST /api/payment/webhook.
     */
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    /** Explicit deployment identity; never inferred from credentials. */
    DEPLOYMENT_ENV: z.enum(["local", "staging", "production"]).optional(),
    OAUTH_STATE_SECRET: z
        .string()
        .min(32, "OAUTH_STATE_SECRET must be at least 32 characters")
        .optional(),
    TRUST_PROXY: z.string().optional(),
    /** Required marker proving the staging DB belongs to the staging environment. */
    STAGING_DATABASE_ID: z.string().min(4).optional(),
    /** Required marker for staging-owned storage buckets / upload presets. */
    STAGING_RESOURCE_PREFIX: z.string().min(4).optional(),
    /** Exact-match developer email allowlist (comma-separated, normalized). */
    DEVELOPER_EMAILS: z.string().optional(),
    /** Optional explicit denylist of production URLs, hosts, or database names. */
    STAGING_FORBIDDEN_ENDPOINTS: z.string().optional(),
    /** If set, staging may never use this exact database URL. */
    PRODUCTION_DATABASE_URL: z.string().optional(),
});

export type ServerEnv = z.infer<typeof baseSchema>;

let cached: ServerEnv | null = null;

/** @internal Test helper */
export function resetServerEnvCacheForTests(): void {
    cached = null;
}

function deploymentEnvOf(env: ServerEnv): "local" | "staging" | "production" {
    return (
        env.DEPLOYMENT_ENV ??
        (env.NODE_ENV === "production" ? "production" : "local")
    );
}

function looksStaging(value: string | undefined): boolean {
    return /stage|staging|sandbox|test/i.test(value ?? "");
}

function looksProduction(value: string | undefined): boolean {
    const normalized = (value ?? "").toLowerCase();
    return /prod(uction)?/.test(normalized) && !looksStaging(normalized);
}

function forbiddenEndpoints(env: ServerEnv): string[] {
    return (env.STAGING_FORBIDDEN_ENDPOINTS ?? "")
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
}

function activeAiProviders(env: ServerEnv): Set<"groq" | "gemini" | "openai" | "ollama"> {
    return new Set([
        env.CHAT_PROVIDER,
        env.EMBEDDING_PROVIDER,
        env.OCR_PROVIDER ?? env.CHAT_PROVIDER,
    ]);
}

function requiredAiCredentials(
    env: ServerEnv,
): ("GROQ_API_KEY" | "GEMINI_API_KEY" | "OPENAI_API_KEY")[] {
    const providers = activeAiProviders(env);
    const keys: ("GROQ_API_KEY" | "GEMINI_API_KEY" | "OPENAI_API_KEY")[] = [];
    if (providers.has("groq")) keys.push("GROQ_API_KEY");
    if (providers.has("gemini")) keys.push("GEMINI_API_KEY");
    if (providers.has("openai")) keys.push("OPENAI_API_KEY");
    return keys;
}

/** Rejects unsupported embedding model/dimension combinations before startup. */
function assertEmbeddingConfig(env: ServerEnv): void {
    if (env.EMBEDDING_PROVIDER === "ollama") {
        const model = env.OLLAMA_EMBEDDING_MODEL?.trim() || "nomic-embed-text";
        if (!model) {
            throw new Error(
                "OLLAMA_EMBEDDING_MODEL is required when EMBEDDING_PROVIDER=ollama.",
            );
        }
        // Ollama models have model-specific dimensions; we only enforce the
        // configured dimension is positive (schema) and warn at runtime through
        // identity checks. Common: nomic-embed-text=768, mxbai-embed-large=1024.
        return;
    }

    if (env.EMBEDDING_PROVIDER === "gemini") {
        const model = env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001";
        if (!/^gemini-embedding/.test(model)) {
            throw new Error(
                `Unsupported GEMINI_EMBEDDING_MODEL "${model}". Use a Gemini embedding model.`,
            );
        }
        if (env.EMBEDDING_DIMENSIONS > 3072) {
            throw new Error(
                "EMBEDDING_DIMENSIONS must be 3072 or less for Gemini embedding models.",
            );
        }
        return;
    }

    if (env.EMBEDDING_PROVIDER === "openai") {
        const model = env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small";
        if (!model.startsWith("text-embedding-")) {
            throw new Error(
                `Unsupported OPENAI_EMBEDDING_MODEL "${model}". Use an OpenAI text-embedding model.`,
            );
        }
        if (env.EMBEDDING_DIMENSIONS > 1536) {
            throw new Error(
                "EMBEDDING_DIMENSIONS must be 1536 or less for OpenAI text-embedding-3 models.",
            );
        }
        return;
    }

    throw new Error(
        `Unsupported EMBEDDING_PROVIDER "${String(env.EMBEDDING_PROVIDER)}". Groq does not provide embeddings; use EMBEDDING_PROVIDER=ollama for local embeddings.`,
    );
}

function assertStagingIsolation(env: ServerEnv): void {
    if (env.NODE_ENV !== "production") {
        throw new Error(
            "DEPLOYMENT_ENV=staging requires NODE_ENV=production so production middleware and secure cookies are used.",
        );
    }

    // Never allow live payment credentials outside an explicitly production
    // deployment. A staging service must fail closed if a live key is copied.
    if (/^rzp_live_/i.test(env.RAZORPAY_KEY_ID?.trim() ?? "")) {
        throw new Error(
            "Live Razorpay credentials are not allowed in local or staging deployments.",
        );
    }

    const required: (keyof ServerEnv)[] = [
        "SERVER_URL",
        "OAUTH_STATE_SECRET",
        "STAGING_DATABASE_ID",
        "STAGING_RESOURCE_PREFIX",
    ];
    const missing = required.filter((key) => isPlaceholder(env[key] as string | undefined));
    if (!isPlaceholder(env.RAZORPAY_KEY_ID)) {
        if (!/^rzp_test_/i.test(env.RAZORPAY_KEY_ID!.trim())) {
            throw new Error(
                "Only Razorpay test-mode keys (rzp_test_*) are allowed in staging.",
            );
        }
        required.push("RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET");
        for (const key of ["RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"] as const) {
            if (isPlaceholder(env[key])) missing.push(key);
        }
    }
    if (missing.length > 0) {
        throw new Error(
            `Missing or placeholder staging configuration: ${[...new Set(missing)].join(", ")}`,
        );
    }

    if (env.OAUTH_STATE_SECRET === env.BETTER_AUTH_SECRET) {
        throw new Error(
            "Staging OAUTH_STATE_SECRET must be distinct from BETTER_AUTH_SECRET.",
        );
    }

    // CORS is derived from CLIENT_URL, so the staging backend must only accept
    // its dedicated staging frontend. SERVER_URL is the public staging API
    // identity. Both must be https, staging-owned and never production-like.
    for (const [key, value] of [
        ["CLIENT_URL", env.CLIENT_URL],
        ["SERVER_URL", env.SERVER_URL as string],
    ] as const) {
        let parsed: URL;
        try {
            parsed = new URL(value);
        } catch {
            throw new Error(`${key} must be a valid URL in staging.`);
        }
        if (parsed.protocol !== "https:") {
            throw new Error(`${key} must use https in staging.`);
        }
        if (parsed.username || parsed.password) {
            throw new Error(`${key} must not contain credentials.`);
        }
        const target = `${parsed.hostname}${parsed.pathname}`.toLowerCase();
        if (looksProduction(target)) {
            throw new Error(`${key} looks like a production endpoint; refusing staging startup.`);
        }
        if (!looksStaging(target)) {
            throw new Error(`${key} is not marked as staging-owned; refusing staging startup.`);
        }
    }

    const dbIdentity = `${env.DATABASE_URL}`;
    const stagingDbId = env.STAGING_DATABASE_ID!.trim().toLowerCase();
    if (!dbIdentity.toLowerCase().includes(stagingDbId)) {
        throw new Error(
            "Staging DATABASE_URL must contain STAGING_DATABASE_ID; refusing an unidentified or production database.",
        );
    }
    let parsedDb: URL;
    try {
        parsedDb = new URL(env.DATABASE_URL);
    } catch {
        throw new Error("Staging DATABASE_URL must be a valid URL.");
    }
    const dbHost = parsedDb.hostname.toLowerCase();
    const dbName = decodeURIComponent(parsedDb.pathname.replace(/^\//, "")).toLowerCase();
    if (looksProduction(dbHost) || looksProduction(dbName)) {
        throw new Error(
            "Staging DATABASE_URL looks like a production endpoint; refusing to start.",
        );
    }
    if (
        env.PRODUCTION_DATABASE_URL &&
        env.PRODUCTION_DATABASE_URL.trim() === env.DATABASE_URL.trim()
    ) {
        throw new Error(
            "Staging DATABASE_URL matches PRODUCTION_DATABASE_URL; refusing to start.",
        );
    }

    const endpoints = [
        env.DATABASE_URL,
        env.CLIENT_URL,
        env.SERVER_URL,
        env.BETTER_AUTH_URL,
        env.CLOUDINARY_CLOUD_NAME,
    ].map((value) => (value ?? "").toLowerCase());
    for (const forbidden of forbiddenEndpoints(env)) {
        if (endpoints.some((value) => value.includes(forbidden))) {
            throw new Error(
                "Staging configuration contains an explicitly forbidden production endpoint.",
            );
        }
    }

    const prefix = env.STAGING_RESOURCE_PREFIX!.trim().toLowerCase();
    const storage = [env.CLOUDINARY_CLOUD_NAME, env.CLOUDINARY_UPLOAD_PRESET]
        .filter((value): value is string => !!value && !isPlaceholder(value))
        .map((value) => value.toLowerCase());
    for (const value of storage) {
        if (!value.includes(prefix) && !looksStaging(value)) {
            throw new Error(
                "Staging Cloudinary configuration is not marked as staging-owned; refusing possible production storage writes.",
            );
        }
        if (looksProduction(value)) {
            throw new Error(
                "Staging Cloudinary configuration looks like a production resource; refusing to start.",
            );
        }
    }
}

/**
 * Validates process.env at startup. Production requires real AI/storage credentials.
 * Validated values are cached only after every environment gate passes: a failed
 * validation must not leave a usable cached config behind.
 */
export function getServerEnv(): ServerEnv {
    if (cached) return cached;
    reconcileDatabaseUrlEnv();

    const parsed = baseSchema.safeParse(process.env);
    if (!parsed.success) {
        const message = parsed.error.issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
            .join("\n");
        throw new Error(`Invalid server environment:\n${message}`);
    }

    const env = parsed.data;
    const deploymentEnv = deploymentEnvOf(env);
    assertEmbeddingConfig(env);

    // A production-labelled deployment must never run with development-grade
    // middleware/cookies. This closes the split-identity downgrade path.
    if (deploymentEnv === "production" && env.NODE_ENV !== "production") {
        throw new Error(
            "DEPLOYMENT_ENV=production requires NODE_ENV=production; refusing a downgraded production deployment.",
        );
    }

    if (deploymentEnv === "staging") {
        assertStagingIsolation(env);
    } else if (
        deploymentEnv !== "production" &&
        /^rzp_live_/i.test(env.RAZORPAY_KEY_ID?.trim() ?? "")
    ) {
        throw new Error(
            "Live Razorpay credentials are not allowed in local or staging deployments.",
        );
    }

    if (env.NODE_ENV === "production") {
        const requiredInProd: (keyof ServerEnv)[] = [
            ...requiredAiCredentials(env),
            "PINECONE_API_KEY",
            "PINECONE_INDEX",
            "CLOUDINARY_CLOUD_NAME",
            "CLOUDINARY_API_KEY",
            "CLOUDINARY_API_SECRET",
            "BETTER_AUTH_URL",
            "SERVER_URL",
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "GITHUB_CLIENT_ID",
            "GITHUB_CLIENT_SECRET",
            "GITHUB_INTEGRATION_CLIENT_ID",
            "GITHUB_INTEGRATION_CLIENT_SECRET",
            "GOOGLE_REDIRECT_URI",
            "GITHUB_INTEGRATION_REDIRECT_URI",
        ];
        const missing = requiredInProd.filter((key) =>
            isPlaceholder(env[key] as string | undefined),
        );
        // Payments are optional, but when Razorpay is enabled the webhook secret
        // is mandatory or every genuine webhook fails HMAC verification.
        if (!isPlaceholder(env.RAZORPAY_KEY_ID)) {
            for (const key of [
                "RAZORPAY_KEY_SECRET",
                "RAZORPAY_WEBHOOK_SECRET",
            ] as const) {
                if (isPlaceholder(env[key])) missing.push(key);
            }
        }
        if (missing.length > 0) {
            throw new Error(
                `Missing or placeholder production env: ${missing.join(", ")}`,
            );
        }
        for (const key of ["BETTER_AUTH_URL", "SERVER_URL"] as const) {
            let parsedUrl: URL;
            try {
                parsedUrl = new URL(env[key] as string);
            } catch {
                throw new Error(`${key} must be a valid URL in production.`);
            }
            if (
                parsedUrl.protocol !== "https:" ||
                parsedUrl.username ||
                parsedUrl.password ||
                /^(localhost|127\.|\[::1\]|0\.0\.0\.0)$/i.test(parsedUrl.hostname)
            ) {
                throw new Error(`${key} must be an https URL without credentials or loopback host in production.`);
            }
        }
    } else {
        const optionalWarnings: (keyof ServerEnv)[] = [
            ...requiredAiCredentials(env),
            "PINECONE_API_KEY",
        ];
        for (const key of optionalWarnings) {
            if (isPlaceholder(process.env[key])) {
                console.warn(
                    `[env] ${key} is unset or placeholder — related features may fail.`,
                );
            }
        }
    }

    cached = env;
    return env;
}

/** Call once before the HTTP server listens. */
export function assertServerEnv(): ServerEnv {
    return getServerEnv();
}
