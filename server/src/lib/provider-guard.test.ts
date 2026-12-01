import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function read(rel: string): string {
    return readFileSync(new URL(rel, import.meta.url), "utf8");
}

describe("Groq-first provider guard", () => {
    it("keeps Groq/Ollama as defaults in ai-config", () => {
        const aiConfig = read("./ai-config.ts");
        assert.match(aiConfig, /CHAT_PROVIDER[\s\S]*?"groq"/);
        assert.match(aiConfig, /EMBEDDING_PROVIDER[\s\S]*?"ollama"/);
    });

    it("does not instantiate Gemini/OpenAI embedding clients in embeddings implementation", () => {
        const embeddings = read("./embeddings.ts");
        assert.doesNotMatch(embeddings, /new OpenAI\(/);
        assert.doesNotMatch(embeddings, /GoogleGenerativeAI|@google\/genai|generativelanguage/);
        assert.match(embeddings, /Groq does not provide embeddings/);
    });

    it("does not route image OCR to Gemini/OpenAI", () => {
        const ocr = read("./sources/image-ocr.ts");
        assert.doesNotMatch(ocr, /generativelanguage|api\.openai\.com\/v1\/responses|new OpenAI\(/);
        assert.match(ocr, /api\.groq\.com\/openai\/v1\/chat\/completions/);
    });

    it("does not route scanned PDF OCR to Gemini/OpenAI", () => {
        const pdf = read("./sources/pdf.ts");
        assert.doesNotMatch(pdf, /generativelanguage|OPENAI_API_KEY|new OpenAI\(/);
        assert.match(pdf, /No Gemini\/OpenAI OCR fallback|Groq-first migration/);
    });
});