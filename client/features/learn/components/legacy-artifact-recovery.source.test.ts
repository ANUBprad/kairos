import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

function read(relative: string): string {
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), relative), "utf8");
}

const dialog = read("legacy-artifact-recovery-dialog.tsx");
const studio = read("studio-panel.tsx");
const hook = read("../hooks/use-artifacts.ts");
const types = read("../types.ts");
const detailPage = read(
  "../../../app/(protected)/workspace/[workspaceId]/learn/[artifactId]/page.tsx",
);
const learnPage = read(
  "../../../app/(protected)/workspace/[workspaceId]/learn/page.tsx",
);
const workspaceLayout = read(
  "../../workspaces/components/workspace-layout.tsx",
);

describe("legacy artifact recovery", () => {
  it("shows legacy artifacts as viewable but blocks in-place regeneration", () => {
    assert.match(studio, /Legacy · recovery required/);
    assert.match(studio, /Historical artifacts/);
    assert.match(studio, /View them as-is/);
    assert.match(studio, /Recover/);
    assert.match(detailPage, /Legacy artifact · read only/);
    assert.match(detailPage, /regeneration is\s+blocked/);
  });

  it("requires an explicit single READY source and uses the recovery endpoint", () => {
    assert.match(dialog, /Choose one READY source/);
    assert.match(dialog, /type="radio"/);
    assert.match(dialog, /Choose exactly one READY source\./);
    assert.match(hook, /\/artifacts\/\$\{artifactId\}\/recover/);
    assert.match(hook, /body: JSON\.stringify\(\{ sourceId \}\)/);
    assert.doesNotMatch(hook, /sourceIds: \[sourceId\]/);
  });

  it("creates a new artifact and never copies old content or citations", () => {
    assert.match(dialog, /creates a NEW artifact from exactly\s+one READY source/);
    assert.match(dialog, /old artifact stays unchanged/);
    assert.match(dialog, /Existing content and citations are never copied/);
    assert.match(dialog, /normal artifact charge, quota checks, and durable\s+job path still apply/);
    assert.match(types, /LegacyArtifact = LearningArtifact/);
  });

  it("invalidates artifact and usage queries after recovery", () => {
    assert.match(hook, /queryKey: \["artifacts", workspaceId\]/);
    assert.match(hook, /queryKey: \["user-usage"\]/);
  });

  it("switches to the selected recovery source instead of rebinding", () => {
    assert.match(
      workspaceLayout,
      /const recoverArtifactIntoSource = useCallback\(/,
    );
    assert.match(workspaceLayout, /applyActiveSourceId\(sourceId\)/);
    assert.match(learnPage, /const recoverArtifactIntoSource = async \(/);
    assert.match(learnPage, /setActiveSourceId\(sourceId\)/);
    assert.match(learnPage, /localStorage\.setItem\(storageKey/);
    assert.match(detailPage, /const recoverIntoSource = async \(/);
    assert.match(detailPage, /router\.push\(/);
    assert.match(detailPage, /encodeURIComponent\(recovered\.id\)/);
  });
});
