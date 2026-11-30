import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    reimportChargeKeys,
    sourceChargeKeys,
} from "./charge-keys.js";

describe("source ledger key derivation", () => {
    it("falls back to deterministic first-import keys for legacy metadata", () => {
        assert.deepEqual(sourceChargeKeys("s1"), {
            chargeIdempotencyKey: "source-charge:s1",
            refundIdempotencyKey: "source-refund:s1",
        });
        assert.deepEqual(sourceChargeKeys("s1", { chunkCount: 3 }), {
            chargeIdempotencyKey: "source-charge:s1",
            refundIdempotencyKey: "source-refund:s1",
        });
    });

    it("keeps valid stored keys from the current charge", () => {
        const keys = reimportChargeKeys("s1", "attempt-1");
        assert.deepEqual(sourceChargeKeys("s1", keys), keys);
    });

    it("ignores malformed metadata instead of trusting arbitrary strings", () => {
        assert.deepEqual(
            sourceChargeKeys("s1", {
                chargeIdempotencyKey: "attacker-controlled",
                refundIdempotencyKey: 42,
            }),
            {
                chargeIdempotencyKey: "source-charge:s1",
                refundIdempotencyKey: "source-refund:s1",
            },
        );
    });

    it("issues unique keys for each paid re-import", () => {
        const first = reimportChargeKeys("s1", "11111111-1111-4111-8111-111111111111");
        const second = reimportChargeKeys("s1", "22222222-2222-4222-8222-222222222222");
        assert.notEqual(first.chargeIdempotencyKey, second.chargeIdempotencyKey);
        assert.notEqual(first.refundIdempotencyKey, second.refundIdempotencyKey);
        assert.match(first.chargeIdempotencyKey, /^source-charge:s1:reimport:/);
        assert.match(first.refundIdempotencyKey, /^source-refund:s1:reimport:/);
        assert.notEqual(first.chargeIdempotencyKey, "source-charge:s1");
        assert.notEqual(first.refundIdempotencyKey, "source-refund:s1");
    });
});
