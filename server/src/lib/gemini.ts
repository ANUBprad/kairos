/**
 * Fast title generation for learning artifacts.
 *
 * Uses the centrally configured chat provider's fast model. No provider is
 * implicitly switched and no fallback API key is attempted; failures return a
 * deterministic title so a title request can never widen document scope.
 */

import { generateText } from "ai";
import { FAST_CHAT_MODEL } from "./ai-config.js";
import { getChatModel } from "./ai-model.js";
import { logger } from "./logger.js";

const TITLE_TIMEOUT_MS = 15_000;

/**
 * Generates a descriptive, context-aware title (3-7 words) for a learning artifact.
 */
export async function generateArtifactTitle(
    artifactType: string,
    sourceText: string,
    fallbackTitle?: string,
): Promise<string> {
    const typeLabel =
        {
            SUMMARY: "Summary",
            TAKEAWAYS: "Key Takeaways",
            FLASHCARDS: "Flashcards",
            QUIZ: "Quiz",
            MINDMAP: "Mind Map",
            REPORT: "AI Report",
            PODCAST: "Audio Debate & Podcast",
        }[artifactType] || artifactType;

    const defaultFallback =
        fallbackTitle || `${typeLabel} · ${new Date().toLocaleDateString()}`;

    if (!sourceText?.trim()) {
        return defaultFallback;
    }

    const prompt = [
        "You are a concise, smart title generator for an AI learning workbench.",
        `The user is creating a "${typeLabel}" artifact from one explicitly selected document.`,
        "Generate a specific, descriptive, and engaging title (3 to 7 words max) that accurately reflects the core subject/topic of the document.",
        "Guidelines:",
        "- Be specific to the subject.",
        "- Do NOT wrap in quotation marks.",
        '- Do NOT include words like "Title:", "A Summary of", or markdown asterisks.',
        "- Return ONLY the clean, raw title string.",
        "",
        "Selected document excerpt:",
        sourceText.slice(0, 5000),
    ].join("\n");

    try {
        const { text } = await generateText({
            model: getChatModel(FAST_CHAT_MODEL),
            prompt,
            temperature: 0.2,
            maxOutputTokens: 80,
            abortSignal: AbortSignal.timeout(TITLE_TIMEOUT_MS),
        });

        const clean = text
            .trim()
            .replace(/^["'`]|["'`]$/g, "")
            .replace(/^\*\*|\*\*$/g, "")
            .replace(/^Title:\s*/i, "")
            .trim();
        return clean.length > 2 ? clean : defaultFallback;
    } catch (error) {
        logger.warn("Artifact title generation failed", {
            error: error instanceof Error ? error.name : "UnknownError",
        });
        return defaultFallback;
    }
}

/** @deprecated Use generateArtifactTitle. Kept as a temporary compatibility alias. */
export const generateArtifactTitleWithGemini = generateArtifactTitle;
