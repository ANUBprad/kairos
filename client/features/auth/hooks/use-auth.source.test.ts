import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("./use-auth.ts", import.meta.url), "utf8");

describe("auth hook mutation discipline", () => {
  it("only calls sign-in and sign-up inside explicit mutations", () => {
    const signInCalls = source.match(/signIn\.email\(/g) ?? [];
    const signUpCalls = source.match(/signUp\.email\(/g) ?? [];
    assert.equal(signInCalls.length, 1);
    assert.equal(signUpCalls.length, 1);
    assert.match(source, /"use client"/);
  });

  it("never automatically retries rate-limited mutations", () => {
    assert.equal((source.match(/retry: false/g) ?? []).length >= 3, true);
    assert.match(source, /readRetryAfterSeconds\(context\.response\.headers\)/);
    assert.match(source, /rateLimitMessage\(localRetryAfter\)/);
    assert.equal(source.includes("setTimeout"), false);
  });

  it("exposes 429 state so protected pages cannot treat it as logout", () => {
    assert.match(source, /errorStatus\(session\.error\) === 429/);
    assert.match(source, /isRateLimited: sessionRateLimited/);
  });
});
