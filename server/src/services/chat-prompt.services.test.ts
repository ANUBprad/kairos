import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
    buildEnhancePromptInstructions,
    enhancementFailureStatus,
    normalizeEnhancedPrompt,
} from "./chat-prompt.services.js";

const source = readFileSync(
    new URL("./chat-prompt.services.ts", import.meta.url),
    "utf8",
);

describe("chat prompt enhancement", () => {
    it("preserves intent and forbids invented facts", () => {
        const { system, prompt } = buildEnhancePromptInstructions(
            "  tell me what this says  ",
            "Marks card",
        );
        assert.match(
            system,
            /summarization, comparison, explanation, question answering, extraction, analysis, technical investigation, or a follow-up question/,
        );
        assert.match(system, /Preserve that intent, language, scope, and any requested format/);
        assert.match(system, /Do not answer the query, add new facts, assumptions, sources, requirements, or conclusions/);
        assert.match(system, /Exactly one notebook source is active/);
        assert.match(system, /the selected source/);
        assert.match(prompt, /tell me what this says/);

        const noSources = buildEnhancePromptInstructions("compare A and B");
        assert.match(noSources.system, /No notebook source is selected/);
        assert.doesNotMatch(noSources.system, /Exactly one notebook source/);
    });

    it("normalizes wrappers without changing the query substance", () => {
        assert.equal(
            normalizeEnhancedPrompt('"Summarize the key findings."\n'),
            "Summarize the key findings.",
        );
        assert.equal(
            normalizeEnhancedPrompt("Enhanced query: Compare the two approaches"),
            "Compare the two approaches",
        );
        assert.equal(
            normalizeEnhancedPrompt("Here's the improved query: Explain the error"),
            "Explain the error",
        );
        assert.equal(normalizeEnhancedPrompt("First\n\n\n\nSecond"), "First\n\nSecond");
    });

    it("maps provider rate limits to 429 and hides all other provider details", () => {
        assert.equal(enhancementFailureStatus({ statusCode: 429 }), 429);
        assert.equal(enhancementFailureStatus({ statusCode: 500 }), 502);
        assert.equal(enhancementFailureStatus(new Error("quota exhausted")), 502);
        assert.equal(enhancementFailureStatus(undefined), 502);
    });

    it("uses the active chat model and does not charge credits", () => {
        assert.match(source, /generateText\(\{/);
        assert.match(source, /model: getChatModel\(FAST_CHAT_MODEL\)/);
        assert.doesNotMatch(source, /gemini-3\.|gpt-4/);
        assert.doesNotMatch(source, /deductCredits|CREDIT_COSTS/);
    });
});
