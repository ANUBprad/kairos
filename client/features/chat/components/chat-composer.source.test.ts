import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

function read(relative: string): string {
    return readFileSync(join(dirname(fileURLToPath(import.meta.url)), relative), "utf8");
}

const composer = read("chat-input.tsx");
const preferences = read("../stores/chat-preferences.ts");
const useChat = read("../hooks/use-chat.ts");
const settingsPage = read(
    "../../../app/(protected)/workspace/[workspaceId]/settings/page.tsx",
);
const workspaceHeader = read(
    "../../workspaces/components/workspace-header.tsx",
);
const sharedPreferences = read("../../../shared/store/use-preferences.ts");

describe("chat composer redesign", () => {
    it("keeps accessible textarea, send, stop and web-search controls", () => {
        assert.match(composer, /aria-label="Chat message"/);
        assert.match(composer, /aria-label="Send message"/);
        assert.match(composer, /aria-label="Stop generating"/);
        assert.match(composer, /aria-pressed=\{webSearchEnabled\}/);
        assert.match(composer, /min-h-14/);
        assert.match(composer, /Math\.max\(56, textarea\.scrollHeight\)/);
    });

    it("preserves Enter-to-send and Shift+Enter for newlines", () => {
        assert.match(composer, /e\.key === "Enter" && !e\.shiftKey/);
        assert.match(composer, /e\.preventDefault\(\);\s*\n\s*handleSubmit\(\);/);
    });

    it("renders Enhance with AI as an italic text action with no filled container", () => {
        assert.match(composer, /Enhance with AI/);
        assert.match(
            composer,
            /rounded-sm text-\[12px\] font-normal italic text-muted-foreground/,
        );
        const action = composer.match(
            /\{showEnhanceAction && \(\s*<button[\s\S]*?Enhance with AI\s*<\/button>\s*\)\}/,
        );
        assert.ok(action, "enhance action button must exist");
        assert.doesNotMatch(action[0], /bg-/);
        assert.doesNotMatch(action[0], /border/);
        assert.match(action[0], /hover:text-brand/);
        assert.match(action[0], /focus-visible:ring-2/);
    });

    it("shows a small accessible loading state instead of duplicate actions", () => {
        assert.match(composer, /role="status"/);
        assert.match(composer, /aria-label="Enhancing query"/);
        assert.match(composer, /aria-live="polite"/);
        assert.match(composer, /<CircularLoader/);
        assert.match(
            composer,
            /if \(\s*!current \|\|\s*isEnhancing \|\|\s*isStreaming \|\|\s*isOutOfCredits \|\|\s*!activeSourceId\s*\) \{?\s*return;/,
        );
    });

    it("uses theme tokens and responsive spacing for light/dark and small screens", () => {
        assert.match(composer, /border-t border-border bg-panel/);
        assert.match(composer, /rounded-2xl border border-border bg-surface/);
        assert.match(composer, /px-3 pb-3 pt-3 sm:px-4 sm:pb-4 sm:pt-4/);
        assert.match(composer, /flex flex-wrap items-center justify-between/);
        assert.match(composer, /text-foreground placeholder:text-muted-foreground/);
    });
});

describe("Enhance with AI behavior", () => {
    it("hides the action for empty, whitespace, disabled and submitting states", () => {
        assert.match(
            composer,
            /input\.trim\(\)\.length > 0 &&\s*!isStreaming &&\s*!isOutOfCredits &&\s*Boolean\(activeSourceId\)/,
        );
        assert.match(composer, /const showEnhanceAction = canEnhance && !isEnhancing;/);
        assert.match(composer, /disabled=\{isEnhancing\}/);
        assert.match(
            composer,
            /!input\.trim\(\) \|\|\s*isStreaming \|\|\s*isOutOfCredits \|\|\s*isEnhancing \|\|\s*!activeSourceId/,
        );
    });

    it("replaces text only after a successful response and ignores stale edits", () => {
        assert.match(
            composer,
            /const \{ enhanced \} = await enhanceChatPrompt\([\s\S]{0,600}updateInput\(enhanced\);/,
        );
        assert.match(composer, /inputRef\.current\.trim\(\) !== current/);
        assert.match(composer, /requestId !== enhanceRequestRef\.current/);
        assert.doesNotMatch(composer, /onSendMessage\(enhanced\)/);
        const enhanceHandler = composer.match(
            /const handleEnhance = async \(\) => \{[\s\S]*?\n  \};/,
        );
        assert.ok(enhanceHandler, "enhance handler must exist");
        assert.doesNotMatch(enhanceHandler[0], /onSendMessage/);
    });

    it("handles rate limits safely without changing the query", () => {
        assert.match(composer, /err instanceof ApiError && err\.status === 429/);
        assert.match(composer, /Enhancement is rate limited/);
        assert.match(composer, /Your query is unchanged\./);
    });
});

describe("central model configuration", () => {
    it("removes hardcoded client model labels and selectors", () => {
        assert.doesNotMatch(preferences, /gemini-/);
        assert.doesNotMatch(preferences, /CHAT_MODEL/);
        assert.doesNotMatch(preferences, /setModel/);
        assert.doesNotMatch(composer, /<select/);
        assert.doesNotMatch(composer, /CHAT_MODEL/);
        assert.doesNotMatch(composer, /Gemini/);
        assert.doesNotMatch(settingsPage, /Default AI model/);
        assert.doesNotMatch(settingsPage, /gemini-/);
        assert.doesNotMatch(workspaceHeader, /onUpdateModel/);
        assert.doesNotMatch(sharedPreferences, /selectedModel/);
        assert.doesNotMatch(sharedPreferences, /gemini-/);
    });

    it("stops sending a client-selected model to the backend", () => {
        assert.doesNotMatch(useChat, /defaultModel/);
        assert.doesNotMatch(useChat, /model:\s*currentPrefs/);
        assert.doesNotMatch(useChat, /model:\s*prefs/);
        assert.match(useChat, /webSearch: prefs\.webSearch/);
    });
});
