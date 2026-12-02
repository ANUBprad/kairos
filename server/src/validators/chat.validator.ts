import { z } from "zod";
import { workspaceIdParamSchema } from "./workspace.validator.js";

export const conversationIdParamSchema = workspaceIdParamSchema.extend({
    conversationId: z.string().trim().min(1, "Conversation id is required"),
});

const MAX_CHAT_MESSAGES = 200;
const MAX_CHAT_BODY_BYTES = 256 * 1024;
const MAX_SINGLE_MESSAGE_BYTES = 32 * 1024;

const sourceIdField = z
    .string()
    .trim()
    .min(1, "Select exactly one source")
    .max(128);

export const sourceScopeQuerySchema = z.object({
    sourceId: sourceIdField,
});

export const chatBodySchema = z
    .object({
        conversationId: z.string().trim().min(1).optional(),
        sourceId: sourceIdField,
        // Explicitly rejected instead of silently reduced to one source.
        sourceIds: z.unknown().optional(),
        messages: z
            .array(z.record(z.string(), z.unknown()))
            .min(1)
            .max(MAX_CHAT_MESSAGES, "Too many messages in one request"),
        webSearch: z.boolean().optional(),
        // Bounded idempotency key for retrying a chat request without charging
        // or consuming quota twice. Clients may omit it for normal traffic.
        requestKey: z.string().trim().min(1).max(128).optional(),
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

        let total = 0;
        for (const message of value.messages) {
            const size = Buffer.byteLength(JSON.stringify(message), "utf8");
            total += size;
            if (size > MAX_SINGLE_MESSAGE_BYTES) {
                ctx.addIssue({
                    code: "custom",
                    path: ["messages"],
                    message: "A chat message exceeds the size limit",
                });
                return;
            }
        }
        if (total > MAX_CHAT_BODY_BYTES) {
            ctx.addIssue({
                code: "custom",
                path: ["messages"],
                message: "Chat request is too large",
            });
        }
    });

export type ChatBody = z.infer<typeof chatBodySchema>;

export const createConversationSchema = z
    .object({
        title: z.string().trim().min(1).max(120).optional(),
        sourceId: sourceIdField,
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

export type CreateConversationInput = z.infer<typeof createConversationSchema>;

export const recoverConversationSchema = z
    .object({
        sourceId: sourceIdField,
        sourceIds: z.unknown().optional(),
        copyUserMessages: z.boolean().optional(),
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

export type RecoverConversationInput = z.infer<
    typeof recoverConversationSchema
>;

export const enhancePromptSchema = z
    .object({
        prompt: z.string().trim().min(1).max(8000),
        sourceId: sourceIdField,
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

export type EnhancePromptInput = z.infer<typeof enhancePromptSchema>;