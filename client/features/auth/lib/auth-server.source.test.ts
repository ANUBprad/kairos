import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function source(name: string): string {
  return readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
}

describe("server session source of truth", () => {
  it("deduplicates session reads and classifies 429 separately from logout", () => {
    const authServer = source("auth-server.ts");
    assert.match(authServer, /import \{ cache \} from "react"/);
    assert.match(authServer, /export const getSessionState = cache\(/);
    assert.match(authServer, /if \(response\.status === 429\)/);
    assert.match(authServer, /rateLimited: true/);
    assert.match(authServer, /readRetryAfterSeconds\(response\.headers\)/);
    assert.equal(authServer.includes("redirect("), false);
  });

  it("does not redirect auth-route visitors when the session check is rate limited", () => {
    const unauth = source("unauth.ts");
    assert.match(unauth, /if \(session\) \{[\s\S]*redirect/);
    assert.match(unauth, /if \(rateLimited\) return/);
  });
});
