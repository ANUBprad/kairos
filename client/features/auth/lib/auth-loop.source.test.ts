import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function source(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

describe("auth request loop regressions", () => {
  it("does not redirect to login on a rate-limited session check", () => {
    const dashboard = source(
      "../../../app/(protected)/dashboard/page.tsx",
    );
    assert.match(
      dashboard,
      /if \(!isAuthPending && !session && !isRateLimited\)/,
    );
    assert.match(dashboard, /if \(isRateLimited\) \{[\s\S]*SessionRateLimitNotice/);
  });

  it("disables browser session focus refetch and polling", () => {
    const authClient = source("./auth-client.ts");
    assert.match(authClient, /sessionOptions:/);
    assert.match(authClient, /refetchOnWindowFocus: false/);
    assert.match(authClient, /refetchInterval: 0/);
  });

  it("never lets React Query automatically retry a 429", () => {
    const provider = source(
      "../../../components/providers/query-provider.tsx",
    );
    assert.match(provider, /status === 429/);
    assert.match(provider, /failureCount < 3 && !isRateLimitError\(error\)/);
    assert.match(provider, /mutations: \{ retry: false \}/);
  });
});
