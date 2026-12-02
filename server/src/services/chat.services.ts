import type { Response } from "express";
import { z } from "zod";
import {
    convertToModelMessages,
    createUIMessageStream,
    isStepCount,
    pipeUIMessageStreamToResponse,
    streamText,
    toUIMessageStream,
    tool,
    type UIMessage,
} from "ai";
import { getChatModel } from "../lib/ai-model.js";
import {
    CONVERSATION_SUMMARY_INTERVAL,
    RECENT_MESSAGE_WINDOW,
    RERANK_ENABLED,
    resolveReasoningModelId,
} from "../lib/ai-config.js";
import { enqueueConversationSummarize } from "../lib/events/conversation-events.js";
import {
    applyCitationFallback,
    parseWebCitationIndices,
    parseWorkspaceCitationIndices,
    resolveCitationsFromRetrieval,
    resolveWebCitationsFromResults,
} from "../lib/rag/citation-parse.js";
import {
    buildChatSystemPrompt,
    retrieveWorkspaceContext,
} from "../lib/rag/retrieve.js";
import { reconcileWorkspaceCitations } from "../lib/rag/reconcile.js";
import { resolveReasoningMode } from "../lib/rag/reasoning.js";
import { resolveSingleSourceScope } from "../lib/rag/source-scope.js";
import {
    conversationSelect,
    createConversationRecord,
    findConversationByIdAndWorkspaceId,
    findConversationByRecoveredFromId,
    findConversationsByWorkspaceId,
    findLegacyConversationsByWorkspaceId,
    touchConversation,
    updateConversationRecord,
    deleteConversationRecord,
    resetConversationSummary,
} from "../repository/conversation.repository.js";
import {
    createMessageRecord,
    countMessagesByConversationId,
    deleteMessageRecord,
    deleteMessagesByConversationId,
    findMessagesByConversationId,
    findMessageByRequestKey,
} from "../repository/message.repository.js";

import {
    formatTavilyResultsForPrompt,
    searchWeb,
    type TavilySearchResponse,
} from "../lib/sources/tavily.js";
import { NotFoundError, ValidationError } from "../types/app-error.js";
import {
    buildConversationTitle,
    getLastUserMessageText,
    getTextFromUIMessage,
} from "../utils/chat-message.js";
import { getWorkspaceByIdForUser } from "./workspace.services.js";
import {
    chargeForChatMessage,
    reserveChatMessageInTransaction,
} from "./usage.services.js";
import prisma from "../lib/db.js";
import {
    refundCreditCharge,
    type RefundChargeInput,
} from "./credit.services.js";
import { logger } from "../lib/logger.js";
import { acquireTransactionLock } from "../lib/postgres-lock.js";
import { createRequestMetrics } from "../lib/observability/request-metrics.js";
import { estimateChatCostUsd } from "../lib/openai.js";
import { createMessageMetricsRecord } from "../repository/message-metrics.repository.js";
import type { RetrieveTiming } from "../lib/rag/retrieve.js";

export interface ChatFailureCompensationInput {
    messageId: string;
    userId: string;
    reason: string;
    /** Overrides for the attempt being compensated; defaults to the first. */
    chargeIdempotencyKey?: string;
    refundIdempotencyKey?: string;
    refund?: (input: RefundChargeInput) => Promise<boolean>;
    deleteMessage?: (messageId: string) => Promise<void>;
}

/**
 * Refunds exactly one recorded chat debit and removes the orphaned user
 * message. Both operations are idempotent, so duplicate failure reports cannot
 * credit the user twice. Used for setup failures before a stream exists.
 */
export async function compensateChatFailure(
    input: ChatFailureCompensationInput,
): Promise<void> {
    const refund = input.refund ?? refundCreditCharge;
    const deleteMessage = input.deleteMessage ?? deleteMessageRecord;

    await refund({
        chargeIdempotencyKey:
            input.chargeIdempotencyKey ?? `chat-charge:${input.messageId}`,
        refundIdempotencyKey:
            input.refundIdempotencyKey ?? `chat-refund:${input.messageId}`,
        expectedUserId: input.userId,
        reason: input.reason,
    });

    await deleteMessage(input.messageId).catch((error) => {
        logger.error("Failed to clean up uncharged chat message", {
            messageId: input.messageId,
            err: error,
        });
    });
}

/**
 * Lists all conversations in a workspace for the sidebar/history UI.
 *
 * @param workspaceId - Workspace to list conversations from
 * @param userId - Authenticated user's id
 * @returns Conversation records ordered by most recent activity
 *
 */
export async function listConversationsForWorkspace(
    workspaceId: string,
    userId: string,
    sourceId: unknown,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(workspaceId, sourceId);
    return findConversationsByWorkspaceId(workspaceId, source.id);
}

/**
 * Lists pre-source-scoping conversations. They stay viewable as read-only
 * history; recovery is always an explicit new-conversation flow.
 */
export async function listLegacyConversationsForWorkspace(
    workspaceId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    return findLegacyConversationsByWorkspaceId(workspaceId);
}

/**
 * Loads messages for a legacy conversation without requiring a source.
 *
 * This endpoint only serves conversations whose `sourceId` is null. A
 * source-bound conversation must continue to be read through the strict
 * single-source history endpoint.
 */
export async function getLegacyConversationMessagesForWorkspace(
    workspaceId: string,
    conversationId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);

    const conversation = await findConversationByIdAndWorkspaceId(
        conversationId,
        workspaceId,
    );
    if (!conversation || conversation.sourceId !== null) {
        throw new NotFoundError("Legacy conversation not found");
    }

    return findMessagesByConversationId(conversationId);
}

/**
 * Recovers a legacy conversation into a NEW conversation bound to exactly one
 * READY source. The legacy row is never mutated or rebound.
 *
 * Only USER question text can optionally be copied; assistant answers and
 * their citations are intentionally not carried across because they were not
 * grounded in the newly selected source.
 */
export async function recoverConversationForWorkspace(
    workspaceId: string,
    conversationId: string,
    userId: string,
    requestedSourceId: unknown,
    copyUserMessages: boolean,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(
        workspaceId,
        requestedSourceId,
    );

    const legacyConversation = await findConversationByIdAndWorkspaceId(
        conversationId,
        workspaceId,
    );
    if (!legacyConversation) {
        throw new NotFoundError("Conversation not found");
    }
    if (legacyConversation.sourceId !== null) {
        throw new ValidationError(
            "Only legacy conversations without a source can be recovered. Continue this conversation normally.",
        );
    }

    const existing =
        await findConversationByRecoveredFromId(conversationId);
    if (existing) {
        if (existing.sourceId !== source.id) {
            throw new ValidationError(
                "This conversation was already recovered to a different source.",
            );
        }
        return existing;
    }

    return prisma.$transaction(async (tx) => {
        await acquireTransactionLock(
            tx,
            "conversation-recovery",
            conversationId,
        );

        // Re-check under the transaction lock so a concurrent request returns
        // the same recovered conversation instead of creating a second one.
        const alreadyRecovered = await tx.conversation.findUnique({
            where: { recoveredFromConversationId: conversationId },
            select: conversationSelect,
        });
        if (alreadyRecovered) {
            if (alreadyRecovered.sourceId !== source.id) {
                throw new ValidationError(
                    "This conversation was already recovered to a different source.",
                );
            }
            return alreadyRecovered;
        }

        const recovered = await createConversationRecord(
            workspaceId,
            legacyConversation.title ?? undefined,
            source.id,
            conversationId,
            tx,
        );

        if (copyUserMessages) {
            const questions = await tx.message.findMany({
                where: {
                    conversationId,
                    role: "USER",
                },
                select: { content: true },
                orderBy: { createdAt: "asc" },
                take: 200,
            });
            if (questions.length > 0) {
                await tx.message.createMany({
                    data: questions.map((question) => ({
                        conversationId: recovered.id,
                        role: "USER" as const,
                        content: question.content,
                    })),
                });
            }
        }

        return recovered;
    });
}

/**
 * Creates an empty conversation (optional title).
 *
 * Most chats are created implicitly on first message via {@link streamWorkspaceChat};
 * this endpoint supports explicit "new chat" actions from the UI.
 *
 * @param workspaceId - Workspace to attach the conversation to
 * @param userId - Authenticated user's id
 * @param title - Optional display title
 * @returns New conversation record
 *
 */
export async function createConversationForWorkspace(
    workspaceId: string,
    userId: string,
    sourceId: unknown,
    title?: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(workspaceId, sourceId);
    return createConversationRecord(workspaceId, title, source.id);
}

/**
 * Loads persisted message history for a conversation.
 *
 * @param workspaceId - Workspace the conversation belongs to
 * @param conversationId - Conversation to load messages for
 * @param userId - Authenticated user's id
 * @returns Message rows with role, content, citations, and timestamps
 * @throws {NotFoundError} When the conversation does not exist in this workspace
 *
 */
export async function getConversationMessagesForWorkspace(
    workspaceId: string,
    conversationId: string,
    userId: string,
    requestedSourceId: unknown,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(
        workspaceId,
        requestedSourceId,
    );

    const conversation = await findConversationByIdAndWorkspaceId(
        conversationId,
        workspaceId,
    );

    if (!conversation || conversation.sourceId !== source.id) {
        throw new NotFoundError("Conversation not found for the selected source");
    }

    const messages = await findMessagesByConversationId(conversationId);

    return Promise.all(
        messages.map(async (message) => {
            if (!message.citations || !Array.isArray(message.citations)) {
                return message;
            }

            const citations = await reconcileWorkspaceCitations(
                workspaceId,
                message.citations as {
                    sourceId?: string;
                    sourceTitle: string;
                    sourceType: string;
                }[],
                source.id,
            );

            return {
                ...message,
                citations,
            };
        }),
    );
}

/**
 * Deletes a conversation and all its messages (cascade).
 *
 * @param workspaceId - Workspace the conversation belongs to
 * @param conversationId - Conversation to delete
 * @param userId - Authenticated user's id
 * @returns Resolves when the conversation row is deleted
 * @throws {NotFoundError} When the conversation does not exist
 *
 */
export async function deleteConversationForWorkspace(
    workspaceId: string,
    conversationId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);

    const conversation = await findConversationByIdAndWorkspaceId(
        conversationId,
        workspaceId,
    );

    if (!conversation) {
        throw new NotFoundError("Conversation not found");
    }

    await deleteConversationRecord(conversationId);
}

/**
 * Clears all messages in a conversation but keeps the conversation in the sidebar.
 */
export async function clearConversationMessagesForWorkspace(
    workspaceId: string,
    conversationId: string,
    userId: string,
) {
    await getWorkspaceByIdForUser(workspaceId, userId);

    const conversation = await findConversationByIdAndWorkspaceId(
        conversationId,
        workspaceId,
    );

    if (!conversation) {
        throw new NotFoundError("Conversation not found");
    }

    await deleteMessagesByConversationId(conversationId);
    await resetConversationSummary(conversationId);
}

/**
 * Finds an existing conversation or creates one from the first user message.
 *
 * @param workspaceId - Workspace scope
 * @param conversationId - Existing id from client, or undefined for a new chat
 * @param firstMessage - User text used to auto-generate a title for new conversations
 * @returns Conversation record (existing or newly created)
 * @throws {NotFoundError} When `conversationId` is provided but not found
 *
 *
 */
async function resolveConversation(
    workspaceId: string,
    conversationId: string | undefined,
    firstMessage: string,
    sourceId: string,
) {
    if (conversationId) {
        const existing = await findConversationByIdAndWorkspaceId(
            conversationId,
            workspaceId,
        );

        if (!existing) {
            throw new NotFoundError("Conversation not found");
        }

        if (existing.sourceId !== sourceId) {
            throw new ValidationError(
                "This conversation belongs to a different source. Start a new chat for the selected source.",
            );
        }

        return existing;
    }

    return createConversationRecord(
        workspaceId,
        buildConversationTitle(firstMessage),
        sourceId,
    );
}

/**
 * Main RAG chat endpoint: streams an AI reply from exactly one selected source.
 *
 * **Pipeline:**
 * 1. Validate the source and bind/create a conversation for that source
 * 2. Save the user message to Postgres and derive model history from that conversation
 * 3. Retrieve only chunks from the selected source
 * 4. Build the single-source system prompt and stream the model response
 * 5. On finish: save the assistant message, source-checked citations and summary job
 *
 * @param res - Express response (streamed via `pipeUIMessageStreamToResponse`)
 * @param workspaceId - Workspace whose sources to search
 * @param userId - Authenticated user's id
 * @param input - Client chat payload from `useChat`
 * @returns Writes UI message stream to `res`; sets `X-Conversation-Id` header
 * @throws {ValidationError} When no user message text is present
 * @throws {NotFoundError} When conversation or workspace is not found
 *
 *
 */
export async function streamWorkspaceChat(
    res: Response,
    workspaceId: string,
    userId: string,
    input: {
        conversationId?: string;
        sourceId: unknown;
        messages: UIMessage[];
        webSearch?: boolean;
        requestKey?: string;
    },
) {
    await getWorkspaceByIdForUser(workspaceId, userId);
    const source = await resolveSingleSourceScope(workspaceId, input.sourceId);
    const webSearchEnabled =
        input.webSearch === true && !!process.env.TAVILY_API_KEY?.trim();

    const userText = getLastUserMessageText(input.messages);
    if (!userText) {
        throw new ValidationError("A user message is required");
    }

    const reasoning = await resolveReasoningMode(userText);
    const chatModel = resolveReasoningModelId(reasoning.mode);

    // A retry may arrive without the conversation id (for example after the
    // first stream failed before the client learned it). Resolve the winning
    // conversation from the request key before creating a new empty one, so
    // the retried prompt is grounded in the same message history.
    const retriedMessage = input.requestKey
        ? await findMessageByRequestKey(input.requestKey)
        : null;
    const resolvedConversation = retriedMessage
        ? await findConversationByIdAndWorkspaceId(
              retriedMessage.conversationId,
              workspaceId,
          )
        : await resolveConversation(
              workspaceId,
              input.conversationId,
              userText,
              source.id,
          );
    if (!resolvedConversation) {
        throw new NotFoundError("Conversation not found");
    }
    let conversation = resolvedConversation;
    if (retriedMessage && conversation.sourceId !== source.id) {
        throw new ValidationError(
            "This request key belongs to a different source conversation.",
        );
    }

    // Authoritative quota check + user-message persistence in one transaction.
    // The per-user advisory lock serializes concurrent requests, and a request
    // key makes client retries idempotent. Expensive retrieval starts only
    // after this transaction commits.
    const { message: userMessage } =
        await prisma.$transaction((tx) =>
            reserveChatMessageInTransaction(tx, {
                userId,
                conversationId: conversation.id,
                content: userText,
                requestKey: input.requestKey,
            }),
        );

    // A concurrent request with the same key may have won between the lookup
    // above and the reservation. Follow the message to its real conversation
    // rather than continuing with an empty conversation created for this retry.
    if (userMessage.conversationId !== conversation.id) {
        const winningConversation = await findConversationByIdAndWorkspaceId(
            userMessage.conversationId,
            workspaceId,
        );
        if (!winningConversation || winningConversation.sourceId !== source.id) {
            throw new ValidationError(
                "This request key belongs to a different source conversation.",
            );
        }
        logger.warn("chat_retry_rebound_to_winning_conversation", {
            workspaceId,
            attemptedConversationId: conversation.id,
            winningConversationId: winningConversation.id,
        });
        conversation = winningConversation;
    }

    // The charge key is per attempt: a retry that reuses this message after a
    // refunded failure starts a new attempt instead of silently skipping the
    // debit, while an in-flight retry reuses the active charge.
    let chatCharge: Awaited<ReturnType<typeof chargeForChatMessage>>;
    try {
        chatCharge = await chargeForChatMessage(userId, userMessage.id);
    } catch (error) {
        await deleteMessageRecord(userMessage.id).catch((cleanupError) => {
            logger.error("Failed to clean up uncharged chat message", {
                messageId: userMessage.id,
                err: cleanupError,
            });
        });
        throw error;
    }

    const refundChatCharge = async (reason: string) => {
        try {
            await refundCreditCharge({
                chargeIdempotencyKey: chatCharge.chargeIdempotencyKey,
                refundIdempotencyKey: chatCharge.refundIdempotencyKey,
                expectedUserId: userId,
                reason,
            });
        } catch (error) {
            logger.error("Failed to refund chat charge", {
                messageId: userMessage.id,
                err: error,
            });
        }
    };

    // Once an assistant message exists the charge is earned; later housekeeping
    // failures must never trigger a refund.
    let assistantPersisted = false;
    // A provider stream can close cleanly without a terminal finish event. The
    // partial text must not be treated as a complete, billable answer.
    let streamFailed = false;
    // `onError` cannot be async in this AI SDK version; keep its promise so the
    // refund is guaranteed to complete before this function returns.
    let streamErrorRefund: Promise<void> | null = null;

    // A browser that navigates away mid-answer must stop provider work, refund
    // the message, and never persist the partial answer. Without this the SDK
    // keeps consuming tokens into a closed socket and can save a message the
    // user never saw.
    let clientDisconnected = false;
    const streamAbort = new AbortController();
    const onClientClose = () => {
        if (res.writableEnded || clientDisconnected) return;
        clientDisconnected = true;
        streamAbort.abort(new Error("client disconnected"));
        streamErrorRefund = refundChatCharge("client disconnected");
    };
    res.once("close", onClientClose);

    try {
        const requestMetrics = createRequestMetrics();
        const retrieveTiming: RetrieveTiming = {};

        const retrievedChunks = await retrieveWorkspaceContext(
            workspaceId,
            source.id,
            userText,
            retrieveTiming,
        );
        if (retrieveTiming.embedQueryMs !== undefined) {
            requestMetrics.setStage("embed_query", retrieveTiming.embedQueryMs);
        }
        if (retrieveTiming.pineconeQueryMs !== undefined) {
            requestMetrics.setStage("pinecone_query", retrieveTiming.pineconeQueryMs);
        }
        if (retrieveTiming.rerankMs !== undefined) {
            requestMetrics.setStage("rerank", retrieveTiming.rerankMs);
            requestMetrics.setRerankCalls(RERANK_ENABLED ? 1 : 0);
        }
        if (retrieveTiming.embedCacheHit !== undefined) {
            requestMetrics.setEmbedCacheHit(retrieveTiming.embedCacheHit);
        }
        if (retrieveTiming.embedTokens !== undefined) {
            requestMetrics.setEmbedTokens(retrieveTiming.embedTokens);
        }

        const pendingStreamCitations = retrievedChunks.map((chunk, index) => ({
            index: index + 1,
            sourceId: chunk.sourceId,
            sourceTitle: chunk.sourceTitle,
            sourceType: chunk.sourceType,
            chunkId: chunk.chunkId,
            chunkIndex: chunk.chunkIndex,
            page: chunk.page,
            timestamp: chunk.timestamp,
            videoId: chunk.videoId,
            url: chunk.url,
            excerpt: chunk.text.slice(0, 280),
            score: chunk.score,
        }));

        // Final pre-model isolation assertion. Retrieval is already source
        // filtered and reconciled, so a violation means a bug or tampering:
        // refuse to invoke the model rather than answer from mixed context.
        const rejectedChunks = retrievedChunks.filter(
            (chunk) => chunk.sourceId !== source.id,
        );
        if (rejectedChunks.length > 0) {
            logger.error(
                "Security: source-scope violation rejected before model invocation",
                {
                    workspaceId,
                    sourceId: source.id,
                    rejectedChunkCount: rejectedChunks.length,
                    rejectedSourceIds: [
                        ...new Set(rejectedChunks.map((chunk) => chunk.sourceId)),
                    ],
                },
            );
            throw new ValidationError(
                "Retrieved context did not match the selected source. Select the source again and retry.",
            );
        }

        logger.info("document_scope_retrieval", {
            workspaceId,
            sourceId: source.id,
            sourceType: source.type,
            retrievalSourceFilter: `sourceId=${source.id}`,
            retrievedChunkCount: retrievedChunks.length,
            rejectedChunkCount: rejectedChunks.length,
            reasoningMode: reasoning.mode,
            reasoningSource: reasoning.source,
            model: chatModel,
            citationSourceIds: [
                ...new Set(
                    pendingStreamCitations
                        .map((citation) => citation.sourceId)
                        .filter((sourceId): sourceId is string => Boolean(sourceId)),
                ),
            ],
            fallbackAttempted:
                retrieveTiming.pineconeQueryMs === undefined &&
                retrievedChunks.length > 0,
        });

        const systemPrompt = buildChatSystemPrompt({
            source: {
                id: source.id,
                title: source.title,
                type: source.type,
            },
            reasoningMode: reasoning.mode,
            chunks: retrievedChunks,
            webSearchEnabled,
        });

        // Client-supplied message arrays are kept only for UI stream continuity.
        // Model context comes from this source-bound conversation's persisted
        // messages, so a stale answer about another document cannot be replayed
        // as evidence after the user switches sources.
        const persistedMessages = await findMessagesByConversationId(
            conversation.id,
        );
        const groundedMessages: UIMessage[] = persistedMessages.map((message) => ({
            id: message.id,
            role: message.role === "USER" ? "user" : "assistant",
            parts: [{ type: "text", text: message.content }],
        }));
        const contextMessages = groundedMessages.slice(-RECENT_MESSAGE_WINDOW);

        let webSearchResults: TavilySearchResponse | null = null;
        const stream = createUIMessageStream({
            originalMessages: input.messages,
            onError: (error) => {
                logger.error("Chat stream failed", {
                    workspaceId,
                    conversationId: conversation.id,
                    messageId: userMessage.id,
                    err: error,
                });
                streamFailed = true;
                streamErrorRefund = refundChatCharge("generation error");
                return "The assistant could not complete this response.";
            },
            execute: async ({ writer }) => {
                if (pendingStreamCitations.length > 0) {
                    writer.write({
                        type: "data-rag-citations",
                        data: pendingStreamCitations,
                    } as Parameters<typeof writer.write>[0]);
                }

                const llmStart = performance.now();
                const tools =
                    webSearchEnabled
                        ? {
                            web_search: tool({
                                description:
                                    "Search the web for up-to-date information outside the workspace sources.",
                                inputSchema: z.object({
                                    query: z
                                        .string()
                                        .describe(
                                            "The search query for current web information",
                                        ),
                                }),
                                execute: async ({ query }) => {
                                    const results = await searchWeb(query);
                                    webSearchResults = results;
                                    return formatTavilyResultsForPrompt(results);
                                },
                            }),
                        }
                        : undefined;

                const result = streamText({
                    model: getChatModel(chatModel),
                    system: systemPrompt,
                    messages: await convertToModelMessages(contextMessages),
                    tools,
                    stopWhen: webSearchEnabled ? isStepCount(3) : undefined,
                    abortSignal: streamAbort.signal,
                    onFinish: ({ usage }) => {
                        requestMetrics.setLlmUsage({
                            promptTokens: usage?.inputTokens,
                            completionTokens: usage?.outputTokens,
                        });
                        requestMetrics.setStage(
                            "llm_stream",
                            Math.round(performance.now() - llmStart),
                        );
                    },
                });

                const uiStream = toUIMessageStream({
                    stream: result.stream,
                    onError: (error) => {
                        logger.error("Chat provider stream failed", {
                            workspaceId,
                            conversationId: conversation.id,
                            messageId: userMessage.id,
                            err: error,
                        });
                        return "The assistant could not complete this response.";
                    },
                });

                // The model SDK retains partial output when a provider stream
                // closes without a terminal event. Treat that (and explicit
                // error finishes) as a failed answer so nothing is persisted or
                // billed, and surface an error instead of a normal finish.
                writer.merge(
                    uiStream.pipeThrough(
                        new TransformStream({
                            transform(chunk, controller) {
                                if (chunk.type === "error") {
                                    streamFailed = true;
                                    controller.enqueue(chunk);
                                    return;
                                }
                                // Only a natural "stop" is a complete answer.
                                // Truncation ("length"), provider errors,
                                // content filtering and unrecognized/absent
                                // finish reasons all leave partial text that must
                                // never be persisted or billed as an answer.
                                if (
                                    chunk.type === "finish" &&
                                    chunk.finishReason !== "stop"
                                ) {
                                    streamFailed = true;
                                    controller.enqueue({
                                        type: "error",
                                        errorText:
                                            "The assistant could not complete this response.",
                                    });
                                    return;
                                }
                                controller.enqueue(chunk);
                            },
                        }),
                    ),
                );
            },
            onFinish: async ({ responseMessage, isAborted, finishReason }) => {
                if (clientDisconnected) {
                    await refundChatCharge("client disconnected");
                    return;
                }

                if (isAborted) {
                    await refundChatCharge("stream aborted");
                    return;
                }

                if (streamFailed || finishReason !== "stop") {
                    await refundChatCharge("incomplete model stream");
                    return;
                }

                const assistantText = getTextFromUIMessage(responseMessage).trim();
                if (!assistantText) {
                    await refundChatCharge("empty assistant response");
                    return;
                }

                const workspaceIndices = parseWorkspaceCitationIndices(assistantText);
                let workspaceCitations = resolveCitationsFromRetrieval(
                    retrievedChunks,
                    workspaceIndices,
                );
                workspaceCitations = applyCitationFallback(
                    retrievedChunks,
                    workspaceCitations,
                );

                const webCitations =
                    webSearchResults
                        ? resolveWebCitationsFromResults(
                            webSearchResults.results,
                            parseWebCitationIndices(assistantText),
                        )
                        : [];

                const allCitations = await reconcileWorkspaceCitations(
                    workspaceId,
                    [...workspaceCitations, ...webCitations],
                    source.id,
                );

                // Final pre-serialization assertion: no workspace citation may
                // reference any source other than the selected one. Web citations
                // are a separate, explicitly labelled channel.
                const foreignCitation = allCitations.find(
                    (citation) =>
                        "sourceId" in citation &&
                        citation.sourceId !== source.id,
                );
                if (foreignCitation) {
                    logger.error(
                        "Security: source-scope violation rejected before citation serialization",
                        {
                            workspaceId,
                            sourceId: source.id,
                            citationSourceId:
                                "sourceId" in foreignCitation
                                    ? foreignCitation.sourceId
                                    : null,
                        },
                    );
                    throw new ValidationError(
                        "Citation scope validation failed for the selected source.",
                    );
                }

                logger.info("document_scope_citations", {
                    workspaceId,
                    sourceId: source.id,
                    citationCount: allCitations.length,
                    citationSourceIds: [
                        ...new Set(
                            allCitations.flatMap((citation) =>
                                "sourceId" in citation
                                    ? [citation.sourceId]
                                    : [],
                            ),
                        ),
                    ],
                    hasWebCitations: allCitations.some(
                        (citation) => citation.sourceType === "WEB",
                    ),
                });

                const savedMessage = await createMessageRecord({
                    conversationId: conversation.id,
                    role: "ASSISTANT",
                    content: assistantText,
                    citations: allCitations,
                });
                assistantPersisted = true;

                const metricsSnapshot = requestMetrics.finish();
                const estimatedCostUsd = estimateChatCostUsd(chatModel, {
                    promptTokens: metricsSnapshot.llmPromptTokens,
                    completionTokens: metricsSnapshot.llmCompletionTokens,
                    embedTokens: metricsSnapshot.embedTokens,
                });

                await createMessageMetricsRecord({
                    messageId: savedMessage.id,
                    embedTokens: metricsSnapshot.embedTokens,
                    llmPromptTokens: metricsSnapshot.llmPromptTokens,
                    llmCompletionTokens: metricsSnapshot.llmCompletionTokens,
                    rerankCalls: metricsSnapshot.rerankCalls,
                    embedCacheHit: metricsSnapshot.embedCacheHit,
                    stagesMs: metricsSnapshot.stagesMs,
                    estimatedCostUsd,
                }).catch((error) => {
                    logger.error("Failed to persist message metrics", { err: error });
                });

                logger.info("chat_request_metrics", {
                    workspaceId,
                    conversationId: conversation.id,
                    retrieveK: retrievedChunks.length,
                    citationCount: allCitations.length,
                    stagesMs: metricsSnapshot.stagesMs,
                    tokens: {
                        embed: metricsSnapshot.embedTokens,
                        llmPrompt: metricsSnapshot.llmPromptTokens,
                        llmCompletion: metricsSnapshot.llmCompletionTokens,
                    },
                    embedCacheHit: metricsSnapshot.embedCacheHit,
                });

                await touchConversation(conversation.id);

                if (!conversation.title) {
                    await updateConversationRecord(conversation.id, {
                        title: buildConversationTitle(userText),
                    });
                }

                const messageCount = await countMessagesByConversationId(
                    conversation.id,
                );

                if (messageCount % CONVERSATION_SUMMARY_INTERVAL === 0) {
                    await enqueueConversationSummarize({
                        conversationId: conversation.id,
                        userId,
                    });
                }

                // Global user memories are intentionally not written from a
                // source-scoped chat: a fact learned about one document must not
                // become evidence for another document later.
            },
        });

        await pipeUIMessageStreamToResponse({
            response: res,
            stream,
            headers: {
                "X-Conversation-Id": conversation.id,
                "Access-Control-Expose-Headers": "X-Conversation-Id, x-conversation-id",
            },
        });
        res.off("close", onClientClose);

        if (streamErrorRefund) {
            await streamErrorRefund;
        }
    } catch (error) {
        res.off("close", onClientClose);
        // Retrieval, prompt construction, stream creation or piping failed
        // before an assistant message could be persisted: undo the charge.
        if (!assistantPersisted) {
            if (clientDisconnected) {
                // The user message is intentionally kept so a retry with the
                // same request key stays idempotent; only the charge is undone.
                await refundChatCharge("client disconnected");
            } else {
                await compensateChatFailure({
                    messageId: userMessage.id,
                    userId,
                    reason: "chat request failed before completion",
                    chargeIdempotencyKey: chatCharge.chargeIdempotencyKey,
                    refundIdempotencyKey: chatCharge.refundIdempotencyKey,
                });
            }
        }
        throw error;
    }
}
