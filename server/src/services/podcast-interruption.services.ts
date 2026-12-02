import { generateText, Output } from "ai";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/client.js";
import { getChatModel } from "../lib/ai-model.js";
import { logger } from "../lib/logger.js";
import { assertSingleStoredSourceId } from "../lib/rag/source-scope.js";
import { getWorkspaceByIdForUser } from "./workspace.services.js";
import {
    findArtifactByIdAndWorkspaceId,
    updateArtifactRecord,
} from "../repository/artifact.repository.js";
import { gatherSourceContext } from "./artifact-generation.services.js";
import {
    generateMultiSpeakerPodcastAudio,
    savePodcastAudioLocally,
} from "../lib/elevenlabs.js";
import { uploadAudioToCloudinary } from "../lib/cloudinary.js";
import { NotFoundError, ValidationError, ForbiddenError } from "../types/app-error.js";
import { getUserPlan } from "./usage.services.js";



const interruptionSchema = z.object({
    dialogue: z
        .array(
            z.object({
                speaker: z.enum(["Alex", "Jordan"]),
                text: z.string(),
            }),
        )
        .min(2)
        .max(3),
});

export interface InterruptPodcastInput {
    artifactId: string;
    workspaceId: string;
    userId: string;
    question: string;
    timestamp: number;
}

export interface InterruptionItem {
    id: string;
    timestamp: number;
    userQuestion: string;
    audioUrl: string | null;
    audioBase64?: string;
    dialogue: Array<{
        speaker: "Alex" | "Jordan";
        text: string;
    }>;
    createdAt: string;
}

/**
 * Generates an on-the-fly conversational host response to a user's question,
 * synthesizes dual-speaker audio via ElevenLabs, and appends the interruption
 * to the podcast artifact.
 */
export async function processPodcastInterruption({
    artifactId,
    workspaceId,
    userId,
    question,
    timestamp,
}: InterruptPodcastInput): Promise<InterruptionItem> {
    if (!question || question.trim().length === 0) {
        throw new ValidationError("Please provide a question to ask the hosts.");
    }

    // 1. Verify workspace access & Pro subscription tier
    await getWorkspaceByIdForUser(workspaceId, userId);
    const { isPro } = await getUserPlan(userId);
    if (!isPro) {
        throw new ForbiddenError(
            "Podcast interruptions are exclusive to Pro and Pro+ members. Upgrade to unlock interactive AI co-host discussions.",
        );
    }

    // 2. Fetch artifact and verify ownership & type
    const artifact = await findArtifactByIdAndWorkspaceId(
        artifactId,
        workspaceId,
    );
    if (!artifact) {
        throw new NotFoundError("Podcast artifact not found.");
    }

    if (artifact.type !== "PODCAST") {
        throw new ValidationError("Only podcast artifacts support interruptions.");
    }

    // 3. Generate host dialogue response from the artifact's one source
    const sourceId = assertSingleStoredSourceId(artifact.sourceIds);
    const context = await gatherSourceContext(workspaceId, sourceId);

    const result = await generateText({
        model: getChatModel(),
        system: [
            "You are the executive producer and scriptwriter for the live debate podcast hosted by Alex and Jordan.",
            "A listener just pressed 'Interrupt & Ask' while listening to the episode and asked a question.",
            "Generate a snappy, natural 2-turn dialogue (~30-40 words total) where Alex and Jordan directly address the listener's question based only on the selected document below.",
            "Never use another document, prior conversation or general knowledge as evidence. If the document does not answer the question, say so plainly.",
            "- Turn 1 (Alex): Acknowledges the question with analytical insight.",
            "- Turn 2 (Jordan): Expands with a vivid takeaway or contrasting angle, and smoothly hands back to the show.",
            "CRITICAL: Keep it extremely short (under 40 words total) so audio generation is instant and does not stall the listener.",
        ].join("\n"),
        output: Output.object({ schema: interruptionSchema }),
        prompt: `Listener Question: "${question}"\n\nShow Background Context:\n${context.text.slice(0, 4000)}`,
    });

    const dialogueData = result.output;

    // 4. Generate audio with ElevenLabs
    let audioUrl: string | null = null;
    let audioBase64: string | null = null;
    try {
        const mp3Buffer = await generateMultiSpeakerPodcastAudio(
            dialogueData.dialogue,
        );
        const filename = `interruption_${Date.now()}.mp3`;
        audioBase64 = mp3Buffer.toString("base64");

        // Try uploading to Cloudinary
        try {
            const cloudResult = await uploadAudioToCloudinary(mp3Buffer, filename);
            if (cloudResult?.secureUrl) audioUrl = cloudResult.secureUrl;
        } catch (cloudErr) {
            logger.warn("Cloudinary upload fallback for interruption", { err: cloudErr });
        }

        // Local save fallback
        if (!audioUrl) {
            try {
                audioUrl = savePodcastAudioLocally(mp3Buffer, filename);
            } catch (e) {
                logger.warn("Local save failed for interruption", { err: e });
            }
        }
    } catch (audioErr) {
        logger.error("Failed to generate audio for podcast interruption", { err: audioErr });
    }

    // 5. Construct interruption record
    const interruptionItem: InterruptionItem = {
        id: `int_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        timestamp: Math.max(0, Math.round(timestamp * 10) / 10),
        userQuestion: question.trim(),
        audioUrl,
        audioBase64: audioBase64 || undefined,
        dialogue: dialogueData.dialogue,
        createdAt: new Date().toISOString(),
    };

    // 6. Update artifact content in database
    const existingContent = (artifact.content as Record<string, unknown>) || {};
    const existingPodcast =
        (existingContent.podcast as Record<string, unknown>) || {};
    const existingInterruptions =
        (existingPodcast.interruptions as InterruptionItem[]) || [];

    const updatedContent = {
        ...existingContent,
        podcast: {
            ...existingPodcast,
            interruptions: [...existingInterruptions, interruptionItem],
        },
    };

    await updateArtifactRecord(artifactId, {
        content: updatedContent as unknown as Prisma.InputJsonValue,
    });


    return interruptionItem;
}
