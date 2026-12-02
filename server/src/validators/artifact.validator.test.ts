import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createArtifactSchema } from "./artifact.validator.js";

describe("single-source artifact validation", () => {
    it("requires exactly one scalar sourceId", () => {
        assert.equal(
            createArtifactSchema.safeParse({
                type: "SUMMARY",
                sourceId: "source-a",
            }).success,
            true,
        );

        for (const body of [
            { type: "SUMMARY" },
            { type: "SUMMARY", sourceId: "" },
            { type: "SUMMARY", sourceId: "   " },
            { type: "SUMMARY", sourceId: ["source-a"] },
            { type: "SUMMARY", sourceId: ["source-a", "source-b"] },
            { type: "SUMMARY", sourceId: "../etc/passwd" },
        ]) {
            assert.equal(createArtifactSchema.safeParse(body).success, false);
        }
    });

    it("rejects legacy sourceIds instead of silently reducing them", () => {
        const parsed = createArtifactSchema.safeParse({
            type: "TAKEAWAYS",
            sourceId: "source-a",
            sourceIds: ["source-a", "source-b"],
        });
        assert.equal(parsed.success, false);
        if (!parsed.success) {
            assert.ok(
                parsed.error.issues.some((issue) =>
                    issue.path.includes("sourceIds"),
                ),
            );
        }
    });
});
