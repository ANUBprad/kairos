import {
    CHAT_MODEL,
    GEMINI_CHAT_MODEL,
    GEMINI_SECONDARY_CHAT_MODEL,
} from "./ai-config.js";

/** Rough USD estimate for chat tokens (dev observability only). */
export function estimateChatCostUsd(
    model: string,
    input: { promptTokens?: number; completionTokens?: number; embedTokens?: number },
): number | undefined {
    const prompt = input.promptTokens ?? 0;
    const completion = input.completionTokens ?? 0;
    const embed = input.embedTokens ?? 0;

    if (prompt + completion + embed === 0) {
        return undefined;
    }

    // Legacy Gemini billing varies by plan/free tier; do not report a misleading figure.
    if (model === GEMINI_CHAT_MODEL || model === GEMINI_SECONDARY_CHAT_MODEL) {
        return undefined;
    }

    // Groq pricing changes over time and can vary by model; return undefined
    // rather than a misleading estimate unless we have a known rate.
    const groqRates: Record<string, { in: number; out: number }> = {
        "llama-3.3-70b-versatile": { in: 0.59 / 1_000_000, out: 0.79 / 1_000_000 },
        "llama-3.1-8b-instant": { in: 0.05 / 1_000_000, out: 0.08 / 1_000_000 },
        "openai/gpt-oss-120b": { in: 0.15 / 1_000_000, out: 0.60 / 1_000_000 },
        "openai/gpt-oss-20b": { in: 0.075 / 1_000_000, out: 0.30 / 1_000_000 },
    };

    const openAiRates: Record<string, { in: number; out: number }> = {
        "gpt-4o-mini": { in: 0.15 / 1_000_000, out: 0.6 / 1_000_000 },
        "gpt-4o": { in: 2.5 / 1_000_000, out: 10 / 1_000_000 },
    };

    const rate = groqRates[model] ?? openAiRates[model];
    if (!rate) return undefined;

    const embedRate = 0.02 / 1_000_000; // legacy rough estimate, only if embed tokens reported
    return prompt * rate.in + completion * rate.out + embed * embedRate;
}