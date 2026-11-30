import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "source-details.tsx"),
  "utf8",
);

describe("source detail processing states", () => {
  it("prefers the server-reported stage and falls back to legacy metadata", () => {
    assert.match(source, /source\.processingStage \?\? metadata\.processingStage/);
    assert.match(source, /normalizeSourceProcessingStage\(/);
    assert.match(source, /activeStageIndex\(reportedStage\)/);
  });

  it("renders only real pipeline stages and marks the reported step", () => {
    assert.match(source, /ACTIVE_SOURCE_PROCESSING_STAGES\.map\(/);
    assert.match(source, /aria-label="Processing stages"/);
    assert.match(source, /aria-current=\{current \? "step" : undefined\}/);
    assert.match(source, /Stages come from the processing worker/);
    assert.match(source, /Waiting for the worker to report its current step/);
  });

  it("does not synthesize a percentage or timer-based progress", () => {
    assert.doesNotMatch(source, /progressPercent|progressValue|percentComplete/);
    assert.doesNotMatch(source, /Math\.random/);
    assert.doesNotMatch(source, /setInterval|setTimeout/);
  });

  it("keeps the real failure and retry controls", () => {
    assert.match(source, /canRetrySource\(source\)/);
    assert.match(source, /reprocessMutation\.mutate\(source\.id\)/);
    assert.match(source, /canReimportSource\(source\)/);
    assert.match(source, /reimportMutation\.mutate\(source\.id\)/);
  });

  it("renders sanitized failure explanations and action errors", () => {
    assert.match(source, /describeSourceFailure\(source\)/);
    assert.match(source, /failure\?\.message/);
    assert.match(source, /hasActionError &&/);
    assert.match(source, /\{actionMessage\}/);
    assert.doesNotMatch(source, /processingError \|\|/);
    assert.doesNotMatch(source, /reimportMessage/);
    assert.doesNotMatch(source, /isRefunded &&/);
  });
});
