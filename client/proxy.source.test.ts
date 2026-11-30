import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("Next proxy session behavior", () => {
  it("does not perform full session fetches or auth redirects", () => {
    const source = readFileSync(new URL("./proxy.ts", import.meta.url), "utf8");
    assert.equal(source.includes("/api/auth/get-session"), false);
    assert.equal(source.includes("NextResponse.redirect"), false);
    assert.match(source, /export function proxy/);
    assert.match(source, /NextResponse\.next\(\)/);
  });
});
