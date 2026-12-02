import { generateText } from "ai";
import { CHAT_PROVIDER, FAST_CHAT_MODEL } from "../lib/ai-config.js";

import { getChatModel } from "../lib/ai-model.js";
import { logger } from "../lib/logger.js";
import { resolveSingleSourceScope } from "../lib/rag/source-scope.js";
import { ProviderError, ValidationError } from "../types/app-error.js";
import { getWorkspaceByIdForUser } from "./workspace.services.js";

const MAX_ENHANCED_LENGTH = 2000;

/** Builds provider-neutral instructions for the active chat model. */
export function buildEnhancePromptInstructions(
    prompt: string,
    sourceTitle?: string,
): { system: string; prompt: string } {
    const trimmed = prompt.trim();
    const sourceContext = sourceTitle?.trim()
        ? `Exactly one notebook source is active: "${sourceTitle.trim()}". Refer to it only as "the selected source"; do not name, invent or add facts from it.`
        : "No notebook source is selected. Keep the query self-contained and do not imply grounded sources.";

    const system = [
        "You rewrite user queries for Kairos, a research notebook assistant.",
        sourceContext,
        "First infer the user's intent: summarization, comparison, explanation, question answering, extraction, analysis, technical investigation, or a follow-up question.",
        "Preserve that intent, language, scope, and any requested format.",
        "Improve clarity, specificity, and context using only information already present in the query.",
        "Do not answer the query, add new facts, assumptions, sources, requirements, or conclusions.",
        "If the query is already clear, tighten it lightly instead of expanding it.",
        "Keep the result concise and actionable, normally one or two sentences.",
        "Return only the rewritten query. No markdown, quotes, labels, or preamble.",
    ].join("\n");

    return {
        system,
        prompt: `User query:\n${trimmed}\n\nReturn only the improved query.`,
    };
}

/** Removes common model wrappers without altering the substance of the query. */
export function normalizeEnhancedPrompt(text: string): string {
    return text
        .trim()
        .replace(/^(?:enhanced|improved)\s+query:\s*/i, "")
        .replace(/^here(?:'s| is) (?:the )?(?:enhanced|improved) query:\s*/i, "")
        .replace(/^["'`]|["'`]$/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** Maps provider failures to safe HTTP statuses without leaking upstream bodies. */
export function enhancementFailureStatus(error: unknown): 429 | 502 {
    const statusCode =
        typeof error === "object" && error !== null && "statusCode" in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : undefined;
    return statusCode === 429 ? 429 : 502;
}

function enhancementError(error: unknown): ProviderError {
    const status = enhancementFailureStatus(error);
    logger.warn("Prompt enhancement failed", {
        error: error instanceof Error ? error.name : "UnknownError",
        status,
    });

    if (status === 429) {
        return new ProviderError(
            CHAT_PROVIDER.toUpperCase(),
            429,
            "Enhancement is rate limited right now. Please wait a moment and try again.",
        );
    }

    return new ProviderError(
        CHAT_PROVIDER.toUpperCase(),
        502,
        "Enhancement is unavailable right now. Your query is unchanged.",
    );
}

/**
 * Rewrites a query with the centrally configured chat provider/model.
 *
 * Prompt enhancement is a pre-send convenience, not a billable chat message.
 * It is intentionally not charged to credits; abuse is bounded by the existing
 * workspace AI operation rate limiter and the bounded prompt/response lengths.
 */
export async function enhanceChatPromptForWorkspace(
    workspaceId: string,
    userId: string,
    prompt: string,
    sourceId: unknown,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(workspaceId, sourceId);

    const trimmed = prompt.trim();
    if (!trimmed) {
        throw new ValidationError("Prompt cannot be empty");
    }

    const messages = buildEnhancePromptInstructions(trimmed, source.title);

    try {
        const { text } = await generateText({
            model: getChatModel(FAST_CHAT_MODEL),
            system: messages.system,
            prompt: messages.prompt,
            temperature: 0.25,
            maxOutputTokens: 512,
        });

        const enhanced = normalizeEnhancedPrompt(text);
        if (!enhanced || enhanced.length > MAX_ENHANCED_LENGTH) {
            throw new ValidationError("Enhancement returned an unusable result");
        }

        return { enhanced };
    } catch (error) {
        if (error instanceof ValidationError) throw error;
        throw enhancementError(error);
    }
}
