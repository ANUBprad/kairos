import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Request } from "express";
import { isSessionReadPath } from "./rate-limit.middleware.js";

function reqWithPath(path: string): Request {
  return { path } as Request;
}

describe("auth rate limiter scope", () => {
  it("does not charge read-only session checks to the brute-force bucket", () => {
    assert.equal(isSessionReadPath(reqWithPath("/get-session")), true);
    assert.equal(isSessionReadPath(reqWithPath("/get-session/")), true);
    assert.equal(isSessionReadPath(reqWithPath("/sign-in/email")), false);
    assert.equal(isSessionReadPath(reqWithPath("/sign-up/email")), false);
    assert.equal(isSessionReadPath(reqWithPath("/sign-in/social")), false);
  });

  it("keeps the 20-request brute-force rule on credential endpoints", () => {
    const source = readFileSync(
      new URL("./rate-limit.middleware.ts", import.meta.url),
      "utf8",
    );
    assert.match(source, /export const authLimiter = rateLimit\(/);
    assert.match(source, /windowMs: 15 \* 60 \* 1000/);
    assert.match(source, /limit: 20/);
    assert.match(source, /skip: isSessionReadPath/);
  });
});
