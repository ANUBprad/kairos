import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import express, { type NextFunction, type Request } from "express";
import { errorHandler } from "../middleware/error-handler.middleware.js";
import { ProviderError } from "../types/app-error.js";
import { asyncHandler } from "../utils/async-handler.js";
import { createListGithubReposHandler } from "./integration.controller.js";

type Handler = ReturnType<typeof createListGithubReposHandler>;

/**
 * Exercises the actual Express request parsing and global error middleware for
 * GET /api/integrations/github/repos with an injected service, so the HTTP
 * contract is verified without provider credentials or a live database.
 */
function buildApp(handler: Handler) {
    const app = express();
    app.get(
        "/api/integrations/github/repos",
        (req: Request, _res, next: NextFunction) => {
            req.session = {
                user: { id: "user-1" },
            } as unknown as Request["session"];
            next();
        },
        asyncHandler(handler),
    );
    app.use(errorHandler);
    return app;
}

async function withServer(
    handler: Handler,
    run: (origin: string) => Promise<void>,
): Promise<void> {
    const server = buildApp(handler).listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const { port } = server.address() as AddressInfo;
    try {
        await run(`http://127.0.0.1:${port}`);
    } finally {
        await new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
        );
    }
}

describe("GET /api/integrations/github/repos", () => {
    it("returns repository results for an authenticated page=1 request", async () => {
        let received: unknown = null;
        const handler = createListGithubReposHandler(async (userId, options) => {
            received = { userId, options };
            return {
                repos: [
                    {
                        id: 10,
                        name: "notes",
                        fullName: "octocat/notes",
                        owner: "octocat",
                        htmlUrl: "https://github.com/octocat/notes",
                        description: null,
                        isPrivate: true,
                        defaultBranch: "main",
                        language: null,
                        stargazersCount: 0,
                        updatedAt: "2026-11-01T00:00:00Z",
                    },
                ],
                nextPage: 2,
                hasMore: true,
            };
        });

        await withServer(handler, async (origin) => {
            const response = await fetch(
                `${origin}/api/integrations/github/repos?page=1`,
            );
            assert.equal(response.status, 200);
            const body = (await response.json()) as { repos: Array<{ fullName: string }> };
            assert.equal(body.repos[0]?.fullName, "octocat/notes");
            assert.deepEqual(received, {
                userId: "user-1",
                options: { search: undefined, page: 1, perPage: undefined },
            });
        });
    });

    it("rejects an invalid page before calling the service", async () => {
        let called = false;
        const handler = createListGithubReposHandler(async () => {
            called = true;
            return { repos: [], nextPage: null, hasMore: false };
        });

        await withServer(handler, async (origin) => {
            const response = await fetch(
                `${origin}/api/integrations/github/repos?page=abc`,
            );
            assert.equal(response.status, 400);
            const body = (await response.json()) as {
                error: string;
                details: { page?: unknown };
            };
            assert.equal(body.error, "Invalid GitHub repository query");
            assert.ok(body.details.page);
            assert.equal(called, false);
        });
    });

    it("preserves a provider status and action through the HTTP error handler", async () => {
        const handler = createListGithubReposHandler(async () => {
            throw new ProviderError(
                "GITHUB",
                403,
                "GitHub denied access. Reconnect GitHub and grant the requested repository access.",
                { action: "reconnect" },
            );
        });

        await withServer(handler, async (origin) => {
            const response = await fetch(
                `${origin}/api/integrations/github/repos?page=1`,
            );
            assert.equal(response.status, 403);
            const body = (await response.json()) as {
                error: string;
                details: { action: string; provider: string; status: number };
            };
            assert.match(body.error, /reconnect/i);
            assert.equal(body.details.action, "reconnect");
            assert.equal(body.details.provider, "GITHUB");
            assert.equal(body.details.status, 403);
        });
    });

    it("returns a retryable 503 instead of a 500 for integration unavailability", async () => {
        const handler = createListGithubReposHandler(async () => {
            throw new ProviderError(
                "GITHUB",
                503,
                "GitHub list is temporarily unavailable. Please try again.",
                { action: "retry" },
            );
        });

        await withServer(handler, async (origin) => {
            const response = await fetch(
                `${origin}/api/integrations/github/repos?page=1`,
            );
            assert.equal(response.status, 503);
            const body = (await response.json()) as {
                error: string;
                details: { action: string };
            };
            assert.match(body.error, /temporarily unavailable/i);
            assert.equal(body.details.action, "retry");
        });
    });
});
