import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

function read(relative: string): string {
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), relative), "utf8");
}

const dialog = read("legacy-conversation-recovery-dialog.tsx");
const chatPanel = read("chat-panel.tsx");
const useChat = read("../hooks/use-chat.ts");
const api = read("../lib/api.ts");
const types = read("../lib/types.ts");
const workspaceLayout = read(
  "../../workspaces/components/workspace-layout.tsx",
);

describe("legacy conversation recovery", () => {
  it("keeps legacy history read-only and routes continuation through recovery", () => {
    assert.match(chatPanel, /Legacy · read only/);
    assert.match(chatPanel, /Read-only legacy history/);
    assert.match(chatPanel, /Recover conversation/);
    assert.match(chatPanel, /isLegacyView \? \(/);
    assert.doesNotMatch(chatPanel, /onSendMessage=\{onSendMessage\}[\s\S]*isLegacyView/);
  });

  it("requires an explicit single READY source selection before recovery", () => {
    assert.match(dialog, /Choose one READY source/);
    assert.match(dialog, /type="radio"/);
    assert.match(dialog, /Choose exactly one READY source\./);
    assert.match(dialog, /disabled=\{isSubmitting \|\| !sourceId \|\| readySources\.length === 0\}/);
  });

  it("preserves the old record and never copies assistant evidence", () => {
    assert.match(dialog, /creates a\s+NEW conversation bound to one READY source/);
    assert.match(dialog, /original stays\s+unchanged/);
    assert.match(dialog, /Previous answers, citations, and document evidence will not be\s+copied/);
    assert.match(dialog, /Assistant\s+answers, citations, and retrieved evidence are never copied/);
    assert.match(useChat, /never become a source-scoped chat target without an explicit recovery/);
  });

  it("uses the explicit recovery endpoint with singular sourceId", () => {
    assert.match(api, /\/conversations\/legacy/);
    assert.match(api, /\/recover/);
    assert.match(api, /body: JSON\.stringify\(input\)/);
    assert.match(types, /sourceId: string;/);
    assert.match(types, /copyUserMessages\?: boolean;/);
    assert.doesNotMatch(api, /sourceIds/);
  });

  it("switches to the selected source instead of rebinding or auto-opening", () => {
    assert.match(
      workspaceLayout,
      /const recoverConversationIntoSource = useCallback\(/,
    );
    assert.match(workspaceLayout, /applyActiveSourceId\(sourceId\)/);
    assert.match(useChat, /currentConversationIdRef\.current = undefined/);
    assert.doesNotMatch(useChat, /setCurrentConversationId\(recovered\.id\)/);
    assert.match(
      useChat,
      /never become a source-scoped chat target without an explicit recovery/,
    );
  });
});
