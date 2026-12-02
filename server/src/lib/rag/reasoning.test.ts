import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.DATABASE_URL ??= "postgresql://localhost:5432/kairos_test";

const { classifyReasoningHeuristically, resolveReasoningMode } = await import(
    "./reasoning.js"
);

const AMBIGUOUS =
    "Please help me understand the material in this document and explain what it says about the subject in a useful way for my studies today okay";

describe("adaptive reasoning routing", () => {
    it("routes obvious extraction questions to System 1 without a model call", async () => {
        let calls = 0;
        const result = await resolveReasoningMode("What is my roll number?", {
            classifier: async () => {
                calls += 1;
                return "SYSTEM_2";
            },
        });
        assert.equal(result.mode, "SYSTEM_1");
        assert.equal(result.source, "heuristic");
        assert.equal(calls, 0);
    });

    it("routes direct extraction and simple totals to System 1", () => {
        for (const query of [
            "What is the roll number?",
            "Which board?",
            "What year is mentioned?",
            "What is the total?",
            "What is the total percentage?",
            "What is the overall result?",
        ]) {
            const result = classifyReasoningHeuristically(query);
            assert.equal(result?.mode, "SYSTEM_1", query);
            assert.equal(result?.source, "heuristic");
        }
    });

    it("routes comparison, calculation and detailed analysis to System 2", () => {
        for (const query of [
            "Compare the two semesters and calculate the percentage difference.",
            "Give me detailed takeaways and a comprehensive analysis of this document.",
            "Walk me through the trade-offs and root cause step by step.",
        ]) {
            const result = classifyReasoningHeuristically(query);
            assert.equal(result?.mode, "SYSTEM_2", query);
            assert.equal(result?.source, "heuristic");
        }
    });

    it("routes short questions that require a calculation to System 2", () => {
        for (const query of [
            "What is the percentage of 45 out of 60?",
            "Sum these marks.",
            "What is the difference between the two totals?",
        ]) {
            const result = classifyReasoningHeuristically(query);
            assert.equal(result?.mode, "SYSTEM_2", query);
            assert.equal(result?.source, "heuristic");
        }
    });

    it("routes long multi-part requests to System 2", async () => {
        const long = Array.from({ length: 70 }, (_, index) => `token${index}`).join(" ");
        const result = await resolveReasoningMode(long, {
            classifier: async () => {
                throw new Error("classifier should not be called");
            },
        });
        assert.equal(result.mode, "SYSTEM_2");
        assert.equal(result.source, "heuristic");
    });

    it("uses the lightweight classifier only for ambiguous requests", async () => {
        let calls = 0;
        const result = await resolveReasoningMode(AMBIGUOUS, {
            classifier: async (query) => {
                calls += 1;
                assert.equal(query, AMBIGUOUS);
                return "SYSTEM_2";
            },
        });
        assert.equal(result.mode, "SYSTEM_2");
        assert.equal(result.source, "classifier");
        assert.equal(calls, 1);
    });

    it("falls back safely when the classifier is unavailable or returns nothing", async () => {
        const failed = await resolveReasoningMode(AMBIGUOUS, {
            classifier: async () => {
                throw new Error("offline");
            },
        });
        assert.equal(failed.source, "fallback");
        assert.equal(failed.mode, "SYSTEM_1");

        const empty = await resolveReasoningMode(AMBIGUOUS, {
            classifier: async () => null,
        });
        assert.equal(empty.source, "fallback");
        assert.equal(empty.mode, "SYSTEM_1");
    });
});
