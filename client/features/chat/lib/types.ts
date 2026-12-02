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

export type ChatMessage = {
    id: string;
    conversationId: string;
    role: "USER" | "ASSISTANT" | "user" | "assistant";
    content: string;
    citations?: ChatCitation[] | null;
    createdAt: string;
};
