import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseRetryAfterSeconds,
  readRetryAfterSeconds,
} from "./retry-after.js";

describe("Retry-After parsing", () => {
  it("accepts delta-seconds and ignores invalid values", () => {
    assert.equal(parseRetryAfterSeconds("874"), 874);
    assert.equal(parseRetryAfterSeconds(" 12 "), 12);
    assert.equal(parseRetryAfterSeconds(null), null);
    assert.equal(parseRetryAfterSeconds("not-a-date"), null);
  });

  it("accepts HTTP-date and never returns a negative delay", () => {
    const now = Date.parse("2026-11-30T12:00:00.000Z");
    assert.equal(
      parseRetryAfterSeconds("Mon, 30 Nov 2026 12:00:45 GMT", now),
      45,
    );
    assert.equal(
      parseRetryAfterSeconds("Mon, 30 Nov 2026 11:59:00 GMT", now),
      0,
    );
  });

  it("prefers Retry-After and falls back to X-Retry-After", () => {
    const standard = new Headers({ "Retry-After": "30", "X-Retry-After": "9" });
    const compat = new Headers({ "X-Retry-After": "9" });
    assert.equal(readRetryAfterSeconds(standard), 30);
    assert.equal(readRetryAfterSeconds(compat), 9);
  });
});
