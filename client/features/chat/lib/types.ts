export type ChatCitation = {
    /** 1-based index into the numbered context blocks ([1], [2], …) or web blocks ([W1]). */
    index?: number;
    sourceId?: string;
    sourceTitle: string;
    sourceType: string;
    chunkId?: string;
    chunkIndex?: number;
    page?: number;
    timestamp?: string;
    videoId?: string;
    excerpt: string;
    score?: number;
    url?: string;
};

export type Conversation = {
    id: string;
    workspaceId: string;
    /** Every conversation is bound to exactly one source. */
    sourceId: string;
    title: string | null;
    createdAt: string;
    updatedAt: string;
};

/**
 * Pre-source-scope conversation. It remains viewable as read-only history and
 * can only be continued by explicitly recovering it into a NEW source-bound
 * conversation.
 */
export type LegacyConversation = Omit<Conversation, "sourceId"> & {
    sourceId: null;
    recoveredFromConversationId?: string | null;
};

export type RecoverConversationInput = {
    sourceId: string;
    copyUserMessages?: boolean;
};

export type ChatMessage = {
    id: string;
    conversationId: string;
    role: "USER" | "ASSISTANT" | "user" | "assistant";
    content: string;
    citations?: ChatCitation[] | null;
    createdAt: string;
};
