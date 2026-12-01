import { createGoogle } from "@ai-sdk/google";
import { createOpenAI, openai as openAiProvider } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import {
    CHAT_PROVIDER,
    resolveChatModelId,
    type AiProvider,
} from "./ai-config.js";

type GoogleProvider = ReturnType<typeof createGoogle>;
type GroqProvider = ReturnType<typeof createOpenAI>;
type OpenAiProvider = typeof openAiProvider;

let googleProvider: GoogleProvider | null = null;
let groqProvider: GroqProvider | null = null;

function credentialError(provider: AiProvider): Error {
    if (provider === "groq") {
        return new Error(
            "GROQ_API_KEY is not configured. Set GROQ_API_KEY to use Groq chat inference.",
        );
    }
    if (provider === "gemini") {
        return new Error(
            "GEMINI_API_KEY is not configured. Gemini is a legacy explicit provider; use CHAT_PROVIDER=groq with GROQ_API_KEY for normal operation.",
        );
    }
    if (provider === "openai") {
        return new Error(
            "OPENAI_API_KEY is not configured. OpenAI is a legacy explicit provider; use CHAT_PROVIDER=groq with GROQ_API_KEY for normal operation.",
        );
    }
    return new Error(
        `Provider "${provider}" is not configured for chat inference. Use CHAT_PROVIDER=groq with GROQ_API_KEY.`,
    );
}

function getGroqProvider(): GroqProvider {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) throw credentialError("groq");

    if (!groqProvider) {
        groqProvider = createOpenAI({
            apiKey,
            baseURL: "https://api.groq.com/openai/v1",
        });
    }
    return groqProvider;
}

function getGoogleProvider(): GoogleProvider {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) throw credentialError("gemini");

    if (!googleProvider) {
        googleProvider = createGoogle({ apiKey });
    }
    return googleProvider;
}

function getOpenAiProvider(): OpenAiProvider {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) throw credentialError("openai");
    return openAiProvider;
}

/** Returns the configured provider model for a validated client model id. */
export function getChatModel(requestedModel?: string): LanguageModel {
    const modelId = resolveChatModelId(requestedModel);
    if (CHAT_PROVIDER === "groq") return getGroqProvider()(modelId);
    if (CHAT_PROVIDER === "gemini") return getGoogleProvider()(modelId);
    if (CHAT_PROVIDER === "openai") return getOpenAiProvider()(modelId);
    throw new Error(
        `Unsupported CHAT_PROVIDER "${String(CHAT_PROVIDER)}". Use CHAT_PROVIDER=groq.`,
    );
}

/** @internal Test helper for clearing cached provider clients. */
export function resetAiModelCacheForTests(): void {
    googleProvider = null;
    groqProvider = null;
}
