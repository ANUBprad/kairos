import { generateText } from "ai";
import {
    CHAT_PROVIDER,
    FAST_CHAT_MODEL,
    type ChatReasoningMode,
} from "../ai-config.js";
import { getChatModel } from "../ai-model.js";
import { logger } from "../logger.js";

export type ReasoningSource = "heuristic" | "classifier" | "fallback";

export type ReasoningDecision = {
    mode: ChatReasoningMode;
    source: ReasoningSource;
    reason: string;
};

export type ReasoningClassifier = (
    query: string,
) => Promise<ChatReasoningMode | null>;

const DEEP_PATTERNS: ReadonlyArray<[RegExp, string]> = [
    [/\b(compare|comparing|comparison|contrast|versus|\bvs\.?\b)\b/i, "comparison"],
    [
        /\b(analy[sz]e|analysis|synthesi[sz]e|synthesis|evaluate|assessment|critique|critically|implications?)\b/i,
        "analysis",
    ],
    [
        /\b(calculate|calculation|compute|sum|summation|derive|derivation|recalculate|convert)\b/i,
        "calculation",
    ],
    [
        /\b(percent(?:age)?|ratio|average|mean|median)\b\s+(?:of|from|out\s+of|across|between)\b/i,
        "calculation",
    ],
    [
        /\b(difference|increase|decrease|change|growth)\b\s+(?:between|from|over|in)\b/i,
        "calculation",
    ],
    [/\bout\s+of\b/i, "calculation"],
    [
        /\b(takeaways?|insights?|recommendations?|strategy|root cause|trade-?offs?|multi-?step|step[- ]by[- ]step)\b/i,
        "synthesis",
    ],
    [
        /\b(detailed|comprehensive|thorough|in-depth|deep|full)\b.*\b(summary|summari[sz]e|report|overview|analysis|explain|explanation)\b/i,
        "detailed analysis",
    ],
    [
        /\b(summary|summari[sz]e|report|overview)\b.*\b(detailed|comprehensive|thorough|in-depth|deep|full)\b/i,
        "detailed analysis",
    ],
    [/\b(walk me through|break (?:this|it|that) down|how does .* relate|connections?|themes?|patterns?)\b/i, "synthesis"],
];

const FAST_PATTERNS: ReadonlyArray<[RegExp, string]> = [
    [
        /^\s*(is|are|was|were|does|do|did|can|could|has|have|had|will|would|should)\b/i,
        "yes/no question",
    ],
    [
        /\b(what is|what's|who is|who was|when is|when was|where is|where was|which is|which one|how many|how much is)\b/i,
        "direct extraction",
    ],
    [
        /\b(list|extract|find|locate|state|quote|give me|show me|name|date|roll number|registration number|marks?|score|grade|cgpa|gpa)\b/i,
        "factual extraction",
    ],
    [/\b(summarize|summary)\b/i, "short summary"],
];

const WORD_SPLIT = /\s+/;

function wordCount(query: string): number {
    return query.trim().split(WORD_SPLIT).filter(Boolean).length;
}

/**
 * Deterministic first pass. Obvious deep or quick requests never call a model.
 * A medium-length request with no strong signal is deliberately left to the
 * lightweight classifier so routing does not become a hidden second model call
 * on every message.
 */
export function classifyReasoningHeuristically(
    query: string,
): ReasoningDecision | null {
    const normalized = query.trim();
    if (!normalized) {
        return null;
    }

    for (const [pattern, reason] of DEEP_PATTERNS) {
        if (pattern.test(normalized)) {
            return { mode: "SYSTEM_2", source: "heuristic", reason };
        }
    }

    for (const [pattern, reason] of FAST_PATTERNS) {
        if (pattern.test(normalized)) {
            return { mode: "SYSTEM_1", source: "heuristic", reason };
        }
    }

    const words = wordCount(normalized);
    if (words <= 20) {
        return { mode: "SYSTEM_1", source: "heuristic", reason: "short request" };
    }
    if (words >= 70) {
        return { mode: "SYSTEM_2", source: "heuristic", reason: "long multi-part request" };
    }

    return null;
}

function configuredClassifierKeyPresent(): boolean {
    if (CHAT_PROVIDER === "groq") return !!process.env.GROQ_API_KEY?.trim();
    if (CHAT_PROVIDER === "openai") return !!process.env.OPENAI_API_KEY?.trim();
    if (CHAT_PROVIDER === "gemini") return !!process.env.GEMINI_API_KEY?.trim();
    return false;
}

async function classifyWithFastModel(query: string): Promise<ChatReasoningMode> {
    if (!configuredClassifierKeyPresent()) {
        throw new Error("Classifier model credentials are not configured");
    }

    const { text } = await generateText({
        model: getChatModel(FAST_CHAT_MODEL),
        system: [
            "Classify the user's document question into one mode.",
            "SYSTEM_1: simple lookup, extraction, single fact, numeric value, yes/no, or a short summary.",
            "SYSTEM_2: multi-step analysis, comparison, detailed summary, takeaways, insights, calculation, report, or synthesis.",
            "Return only SYSTEM_1 or SYSTEM_2.",
        ].join("\n"),
        prompt: query,
        temperature: 0,
        maxOutputTokens: 12,
        abortSignal: AbortSignal.timeout(2500),
    });

    const normalized = text.trim().toUpperCase();
    if (normalized.includes("SYSTEM_2")) return "SYSTEM_2";
    if (normalized.includes("SYSTEM_1")) return "SYSTEM_1";
    throw new Error("Classifier returned an unusable mode");
}

/**
 * Chooses System 1 or System 2 without changing document scope. The optional
 * classifier is injectable so tests do not make provider calls.
 */
export async function resolveReasoningMode(
    query: string,
    options: { classifier?: ReasoningClassifier } = {},
): Promise<ReasoningDecision> {
    const heuristic = classifyReasoningHeuristically(query);
    if (heuristic) {
        return heuristic;
    }

    try {
        const classified = await (options.classifier ?? classifyWithFastModel)(
            query,
        );
        if (classified) {
            return {
                mode: classified,
                source: "classifier",
                reason: "ambiguous request",
            };
        }
    } catch (error) {
        logger.warn("Adaptive reasoning classifier unavailable", {
            error: error instanceof Error ? error.name : "UnknownError",
        });
    }

    return {
        mode: wordCount(query) >= 40 ? "SYSTEM_2" : "SYSTEM_1",
        source: "fallback",
        reason: "classifier unavailable",
    };
}
