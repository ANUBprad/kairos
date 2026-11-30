import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canReimportSource,
  canRetrySource,
  isSourceRefunded,
} from "./retry-eligibility.js";

describe("source retry eligibility", () => {
    const base = {
        status: "FAILED" as const,
        type: "WEBSITE" as const,
        metadata: {},
        refunded: false,
        canReprocess: true,
    };

    it("offers Retry for an ordinary failed source", () => {
        assert.equal(canRetrySource(base), true);
    });

    it("hides Retry for a refunded source from the ledger", () => {
        const refunded = { ...base, refunded: true, canReprocess: false };
        assert.equal(isSourceRefunded(refunded), true);
        assert.equal(canRetrySource(refunded), false);
    });

    it("hides Retry for legacy refund metadata even without the new flags", () => {
        const legacy = {
            status: "FAILED" as const,
            type: "WEBSITE" as const,
            metadata: { refundedAt: "2026-11-25T00:00:00.000Z" },
        };
        assert.equal(isSourceRefunded(legacy), true);
        assert.equal(canRetrySource(legacy), false);
    });

    it("never offers Retry for a ready source", () => {
        assert.equal(canRetrySource({ ...base, status: "READY" }), false);
    });

    it("hides Retry for permanent credential and configuration failures", () => {
        assert.equal(
            canRetrySource({
                ...base,
                metadata: { processingErrorCode: "AUTH" },
            }),
            false,
        );
        assert.equal(
            canRetrySource({
                ...base,
                metadata: { processingErrorCode: "CONFIGURATION" },
            }),
            false,
        );
        assert.equal(
            canRetrySource({
                ...base,
                metadata: { processingErrorCode: "RATE_LIMIT" },
            }),
            true,
        );
    });

    it("offers Re-import only for a refunded website", () => {
        assert.equal(
            canReimportSource({ ...base, refunded: true, canReprocess: false }),
            true,
        );
        assert.equal(canReimportSource(base), false);
        assert.equal(
            canReimportSource({ ...base, refunded: true, type: "PDF" }),
            false,
        );
        assert.equal(
            canReimportSource({ ...base, refunded: true, status: "PROCESSING" }),
            false,
        );
    });
});
