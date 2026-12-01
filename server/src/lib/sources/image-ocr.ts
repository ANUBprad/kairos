import { GROQ_OCR_MODEL, OCR_PROVIDER } from "../ai-config.js";
import { getSignedCloudinaryDownloadUrl } from "../cloudinary.js";
import { providerFetch } from "../provider-http.js";
import { safeFetchBuffer } from "../safe-fetch.js";

const OCR_INSTRUCTIONS = `You extract information from images for a research notebook used in Q&A.

Return plain text (markdown lists/headings allowed).
- Transcribe all readable text verbatim, preserving structure.
- For charts, diagrams, slides, or UI screenshots, describe labels, axes, and relationships clearly.
- For photos, explain the key visual content relevant to understanding.
- Do not wrap the whole answer in a code fence.
- If no text or useful visual information exists, say: "No readable text or visual information found in this image."`;

const GROQ_OCR_TIMEOUT_MS = 60_000;

export type ImageOcrResult = {
    text: string;
    model?: string;
};

export class ImageOcrError extends Error {
    code: "CONFIGURATION" | "UNAVAILABLE" | "PROVIDER" | "UNSUPPORTED";

    constructor(
        message: string,
        code: "CONFIGURATION" | "UNAVAILABLE" | "PROVIDER" | "UNSUPPORTED",
        cause?: unknown,
    ) {
        super(message, { cause });
        this.name = "ImageOcrError";
        this.code = code;
    }
}

function toDataUrl(buffer: Buffer, mimeType: string): string {
    const safeMime = mimeType || "image/png";
    return `data:${safeMime};base64,${buffer.toString("base64")}`;
}

async function downloadImage(
    fileUrl: string,
    publicId?: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
    try {
        const result = await safeFetchBuffer(fileUrl, {
            timeoutMs: 20_000,
            maxBytes: 10 * 1024 * 1024,
            allowedContentTypes: ["image/"],
        });
        return { buffer: result.buffer, mimeType: result.contentType };
    } catch (error) {
        if (!publicId) throw error;
        const signedUrl = getSignedCloudinaryDownloadUrl(publicId, "image");
        if (!signedUrl) throw error;
        const result = await safeFetchBuffer(signedUrl, {
            timeoutMs: 20_000,
            maxBytes: 10 * 1024 * 1024,
            allowedContentTypes: ["image/"],
        });
        return { buffer: result.buffer, mimeType: result.contentType };
    }
}

async function ocrWithGroq(buffer: Buffer, mimeType: string): Promise<ImageOcrResult> {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
        throw new ImageOcrError(
            "GROQ_API_KEY is not configured. Set GROQ_API_KEY to enable Groq image OCR/analysis.",
            "CONFIGURATION",
        );
    }

    const dataUrl = toDataUrl(buffer, mimeType);
    const response = await providerFetch(
        "https://api.groq.com/openai/v1/chat/completions",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            signal: AbortSignal.timeout(GROQ_OCR_TIMEOUT_MS),
            body: JSON.stringify({
                model: GROQ_OCR_MODEL,
                temperature: 0.1,
                max_completion_tokens: 2048,
                messages: [
                    {
                        role: "user",
                        content: [
                            { type: "text", text: OCR_INSTRUCTIONS },
                            {
                                type: "image_url",
                                image_url: { url: dataUrl },
                            },
                        ],
                    },
                ],
            }),
        },
    );

    if (!response.ok) {
        const safeDetail =
            response.status === 401 || response.status === 403
                ? "Check GROQ_API_KEY."
                : response.status === 429
                  ? "Groq rate limit reached. Try again shortly."
                  : response.status >= 500
                    ? "Groq OCR is temporarily unavailable. Try again shortly."
                    : "Groq OCR could not process this image.";
        throw new ImageOcrError(
            `Groq image OCR failed (${response.status}): ${safeDetail}`,
            response.status === 429 || response.status >= 500 ? "UNAVAILABLE" : "PROVIDER",
        );
    }

    const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
    };
    const text = payload.choices?.[0]?.message?.content?.trim() ?? "";
    return { text, model: GROQ_OCR_MODEL };
}

function assertGroqOcrProvider(): void {
    if (OCR_PROVIDER === "gemini" || OCR_PROVIDER === "openai") {
        throw new ImageOcrError(
            `OCR_PROVIDER="${OCR_PROVIDER}" is disabled for this Groq-first migration. Use OCR_PROVIDER=groq with GROQ_API_KEY.`,
            "CONFIGURATION",
        );
    }
    if (OCR_PROVIDER !== "groq") {
        throw new ImageOcrError(
            `Unsupported OCR_PROVIDER "${String(OCR_PROVIDER)}". Use OCR_PROVIDER=groq.`,
            "CONFIGURATION",
        );
    }
}

export async function extractTextFromImageBuffer(
    buffer: Buffer,
    mimeType: string,
): Promise<ImageOcrResult> {
    assertGroqOcrProvider();
    return ocrWithGroq(buffer, mimeType);
}

export async function extractTextFromCloudinaryImage(input: {
    fileUrl: string;
    publicId?: string;
    mimeType?: string;
}): Promise<ImageOcrResult> {
    assertGroqOcrProvider();
    const { buffer, mimeType } = await downloadImage(input.fileUrl, input.publicId);
    return ocrWithGroq(buffer, mimeType);
}