import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    chatBodySchema,
    createConversationSchema,
    enhancePromptSchema,
    sourceScopeQuerySchema,
} from "./chat.validator.js";

const message = {
    id: "m1",
    role: "user",
    parts: [{ type: "text", text: "What is my score?" }],
};

describe("single-source chat validation", () => {
    it("requires exactly one scalar sourceId", () => {
        assert.equal(
            chatBodySchema.safeParse({
                sourceId: "source-a",
                messages: [message],
            }).success,
            true,
        );

        for (const body of [
            { messages: [message] },
            { sourceId: "", messages: [message] },
            { sourceId: ["source-a"], messages: [message] },
            { sourceId: ["source-a", "source-b"], messages: [message] },
        ]) {
            assert.equal(chatBodySchema.safeParse(body).success, false);
        }
    });

    it("rejects legacy sourceIds instead of silently reducing them", () => {
        const parsed = chatBodySchema.safeParse({
            sourceId: "source-a",
            sourceIds: ["source-a", "source-b"],
            messages: [message],
        });
        assert.equal(parsed.success, false);
        if (!parsed.success) {
            assert.ok(
                parsed.error.issues.some((issue) => issue.path.includes("sourceIds")),
            );
        }
    });

    it("binds conversations, enhancement and history queries to a source", () => {
        assert.equal(
            createConversationSchema.safeParse({ sourceId: "source-a" }).success,
            true,
        );
        assert.equal(createConversationSchema.safeParse({}).success, false);
        assert.equal(
            createConversationSchema.safeParse({
                sourceId: "source-a",
                sourceIds: ["source-a"],
            }).success,
            false,
        );

        assert.equal(
            enhancePromptSchema.safeParse({
                sourceId: "source-a",
                prompt: "Compare the two semesters",
            }).success,
            true,
        );
        assert.equal(
            enhancePromptSchema.safeParse({
                prompt: "Compare the two semesters",
            }).success,
            false,
        );
        assert.equal(
            enhancePromptSchema.safeParse({
                sourceId: "source-a",
                sourceIds: ["source-a", "source-b"],
                prompt: "Compare",
            }).success,
            false,
        );

        assert.equal(
            sourceScopeQuerySchema.safeParse({ sourceId: "source-a" }).success,
            true,
        );
        assert.equal(sourceScopeQuerySchema.safeParse({}).success, false);
    });
});
