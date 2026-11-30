import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    ACTIVE_SOURCE_PROCESSING_STAGES,
    SOURCE_PROCESSING_STAGES,
    SOURCE_PROCESSING_STAGE_LABELS,
    activeStageIndex,
    normalizeSourceProcessingStage,
} from "./processing-stage.js";

describe("source processing stage mapping", () => {
    it("accepts only stages the worker actually reports", () => {
        for (const stage of SOURCE_PROCESSING_STAGES) {
            assert.equal(normalizeSourceProcessingStage(stage), stage);
        }
        for (const value of [undefined, null, "Working", "50%", 1, {}]) {
            assert.equal(normalizeSourceProcessingStage(value), null);
        }
    });

    it("orders active stages by real pipeline execution order", () => {
        assert.deepEqual([...ACTIVE_SOURCE_PROCESSING_STAGES], [
            "queued",
            "extracting",
            "chunking",
            "indexing",
        ]);
        assert.equal(activeStageIndex(null), -1);
        assert.equal(activeStageIndex("ready"), -1);
        assert.equal(activeStageIndex("failed"), -1);
        SOURCE_PROCESSING_STAGES.forEach((stage, index) => {
            if (index < ACTIVE_SOURCE_PROCESSING_STAGES.length) {
                assert.equal(activeStageIndex(stage), index);
            }
        });
    });

    it("labels every stage without inventing progress values", () => {
        assert.equal(
            Object.keys(SOURCE_PROCESSING_STAGE_LABELS).length,
            SOURCE_PROCESSING_STAGES.length,
        );
        assert.equal(SOURCE_PROCESSING_STAGE_LABELS.indexing, "Indexing");
        assert.equal(SOURCE_PROCESSING_STAGE_LABELS.queued, "Queued");
    });
});
