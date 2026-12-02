import { z } from "zod";
import { SOURCE_ID_PATTERN } from "../lib/rag/source-scope.js";
import { workspaceIdParamSchema } from "./workspace.validator.js";

export const artifactTypes = [
    "SUMMARY",
    "TAKEAWAYS",
    "FLASHCARDS",
    "QUIZ",
    "MINDMAP",
    "REPORT",
    "PODCAST",
] as const;


export const artifactIdParamSchema = workspaceIdParamSchema.extend({
    artifactId: z.string().trim().min(1, "Artifact id is required"),
});

export const createArtifactSchema = z
    .object({
        type: z.enum(artifactTypes),
        title: z.string().trim().min(1).max(120).optional(),
        sourceId: z
            .string()
            .trim()
            .regex(SOURCE_ID_PATTERN, "Select exactly one source"),
        // Legacy multi-source payloads are rejected, never silently reduced.
        sourceIds: z.unknown().optional(),
    })
    .superRefine((value, ctx) => {
        if (value.sourceIds !== undefined) {
            ctx.addIssue({
                code: "custom",
                path: ["sourceIds"],
                message:
                    "Multiple-source selection is not supported. Send exactly one sourceId.",
            });
        }
    });

export const podcastInterruptionSchema = z.object({
    question: z.string().trim().min(1, "Question is required").max(2000),
    timestamp: z.number().finite().min(0).max(24 * 60 * 60),
});

export type CreateArtifactInput = z.infer<typeof createArtifactSchema>;

export const recoverArtifactSchema = z
    .object({
        sourceId: z
            .string()
            .trim()
            .regex(SOURCE_ID_PATTERN, "Select exactly one source"),
        // Legacy plural payloads are rejected by recovery too.
        sourceIds: z.unknown().optional(),
    })
    .superRefine((value, ctx) => {
        if (value.sourceIds !== undefined) {
            ctx.addIssue({
                code: "custom",
                path: ["sourceIds"],
                message:
                    "Multiple-source selection is not supported. Send exactly one sourceId.",
            });
        }
    });

export type RecoverArtifactInput = z.infer<typeof recoverArtifactSchema>;