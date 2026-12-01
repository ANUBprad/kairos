/**
 * Fast title generation for learning artifacts.
 *
 * Uses the configured Groq chat model. No Gemini/OpenAI fallback is performed;
 * failures return the deterministic fallback title.
 */

import { GROQ_FAST_CHAT_MODEL } from "./ai-config.js";
import { logger } from "./logger.js";

const GROQ_TITLE_TIMEOUT_MS = 15_000;

function groqHeaders(apiKey: string): Record<string, string> {
    return {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
    };
}

/**
 * Generates a descriptive, context-aware title (3-7 words) for a learning artifact.
 */
export async function generateArtifactTitle(
    artifactType: string,
    sourceText: string,
    fallbackTitle?: string,
): Promise<string> {
    const apiKey = process.env.GROQ_API_KEY?.trim();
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

    if (!apiKey || !sourceText?.trim()) {
        return defaultFallback;
    }

    const prompt = [
        "You are a concise, smart title generator for an AI learning workbench.",
        `The user is creating a "${typeLabel}" artifact from their study materials.`,
        "Generate a specific, descriptive, and engaging title (3 to 7 words max) that accurately reflects the core subject/topic of the source content.",
        "Guidelines:",
        "- Be specific to the subject.",
        "- Do NOT wrap in quotation marks.",
        '- Do NOT include words like "Title:", "A Summary of", or markdown asterisks.',
        "- Return ONLY the clean, raw title string.",
        "",
        "Source Excerpt:",
        sourceText.slice(0, 5000),
    ].join("\n");

    try {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: groqHeaders(apiKey),
            signal: AbortSignal.timeout(GROQ_TITLE_TIMEOUT_MS),
            body: JSON.stringify({
                model: GROQ_FAST_CHAT_MODEL,
                messages: [{ role: "user", content: prompt }],
                temperature: 0.2,
                max_tokens: 80,
            }),
        });

        if (!response.ok) {
            logger.warn("Groq title generation request failed", {
                status: response.status,
                model: GROQ_FAST_CHAT_MODEL,
            });
            return defaultFallback;
        }

        const data = (await response.json()) as {
            choices?: Array<{ message?: { content?: string | null } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim() ?? "";
        if (!text) return defaultFallback;

        const clean = text
            .replace(/^["'`]|["'`]$/g, "")
            .replace(/^\*\*|\*\*$/g, "")
            .replace(/^Title:\s*/i, "")
            .trim();
        return clean.length > 2 ? clean : defaultFallback;
    } catch (error) {
        logger.warn("Groq title generation failed", {
            error: error instanceof Error ? error.name : "UnknownError",
        });
        return defaultFallback;
    }
}

/** @deprecated Use generateArtifactTitle. Kept as a temporary compatibility alias. */
export const generateArtifactTitleWithGemini = generateArtifactTitle;
