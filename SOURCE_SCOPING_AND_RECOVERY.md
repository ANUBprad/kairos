# Source scoping, streaming, and legacy recovery

Kairos grounds chat and learning artifacts in exactly one source. This document
describes the enforced contract, the adaptive reasoning path, the streaming
failure rules, and the explicit recovery flow for records created before source
scoping existed.

## Single-source contract

Every document-grounded operation sends one scalar `sourceId`:

- Chat conversations persist that id on the conversation.
- Learning artifacts persist it in their stored source binding.
- Retrieval, prompt construction, citations, generation, retries, and recovery
  all resolve the same source through
  `resolveSingleSourceScope(workspaceId, requestedSourceId)`.

The resolver rejects arrays, objects, blank ids, unsafe id shapes, ids from a
different workspace, and sources that are not `READY`. Legacy plural payloads
such as `sourceIds` are rejected rather than normalized. There is no
"all sources", "first selected source", or workspace-wide fallback.

The active source is selected explicitly in the client and persisted per
workspace. The UI does not auto-select the first source.

## Adaptive reasoning and streaming

Chat requests are routed to System 1 or System 2 without changing document
scope:

- **System 1** uses the fast chat model for direct extraction, lookups, yes/no
  questions, numeric facts, short requests, and short summaries.
- **System 2** uses the deep chat model for comparisons, analysis, synthesis,
  calculations, detailed summaries, takeaways, reports, and long multi-part
  requests.

Obvious cases are classified deterministically. Ambiguous requests may use a
small classifier call; if that call is unavailable, routing falls back
deterministically instead of failing the chat request.

A streamed answer is treated as complete only when the provider reports a
normal stop. Rate limits, upstream errors, timeouts, malformed frames,
mid-stream provider failures, and truncated streams are surfaced as an error
chunk. Partial assistant text is not persisted, the attempt is refunded through
the ledger, and the user message remains available for an idempotent retry.
Client disconnects cancel the provider stream, refund the abandoned attempt, and
block persistence.

## Legacy conversations

Conversations created before source scoping have `sourceId = null`. They remain
available as read-only history:

- The client lists them separately from source-scoped conversations.
- Opening one never enters grounded chat and never silently binds it to a
  source.
- The normal source-scoped history endpoints only serve conversations bound to
  the requested source.

Recovery is an explicit new-record flow:

1. The user chooses exactly one `READY` source.
2. The server validates that source through the same single-source boundary.
3. A NEW conversation is created with a persisted
   `recoveredFromConversationId` link.
4. The original conversation and all of its messages and citations are left
   unchanged.
5. No assistant messages, citations, or retrieved evidence are copied. When
   requested, only the user's own message text is copied.
6. Repeated or concurrent recovery requests return the same new conversation
   instead of creating duplicates.

The client switches to the selected source after recovery. It does not rebind
the legacy conversation or auto-open the recovered record in the old context.

## Legacy artifacts

An artifact is safely bound only when its stored binding contains exactly one
id, that id still exists in the workspace, and the source is `READY`. Artifacts
with zero ids, multiple ids, a deleted source, or a non-`READY` source are
listed as legacy artifacts and remain viewable.

Legacy artifacts cannot be regenerated in place:

- Retry is rejected with an instruction to recover first.
- Recovery requires one explicitly selected `READY` source.
- The server creates a NEW artifact with a persisted
  `recoveredFromArtifactId` link.
- The original artifact's content, metadata, citations, and binding are
  preserved unchanged.
- No old content or citations are copied into the new artifact.
- Generation reuses the existing artifact creation transaction, so the normal
  charge, quota checks, ledger keys, and durable-job outbox apply.
- Repeated and concurrent recovery requests return the same new artifact
  without a second charge or a second durable job.

After recovery the client switches to the selected source so the new artifact is
visible there. The legacy artifact remains available for historical reference.

## Live Groq certification

`npm run eval:live-chat --prefix server` drives the real Express application
over HTTP with the real authentication, retrieval, database, Ollama embeddings,
Pinecone namespace, and Groq streaming API. It is an end-to-end certification,
not a mocked unit test.

Prerequisites:

- Disposable PostgreSQL database whose name contains `test`, supplied through
  `TEST_DATABASE_URL`.
- `CHAT_PROVIDER=groq` and `GROQ_API_KEY`.
- `EMBEDDING_PROVIDER=ollama`, a running Ollama server, and an available
  `OLLAMA_EMBEDDING_MODEL` (default `nomic-embed-text`).
- `PINECONE_API_KEY` and the intended test-compatible `PINECONE_INDEX`.

The run creates synthetic users, workspaces, and sources, writes vectors only to
the synthetic workspace namespace, and deletes that namespace and the synthetic
rows at the end. It never uses production data, credits, or the legacy
`kairos-local` index.

Coverage:

- System 1 direct extraction using the fast model.
- System 2 takeaways using the deep model.
- An unsupported question that must not leak unrelated source facts.
- A source switch that must use only the new source's evidence and citations.
- Rate limit, upstream failure, timeout, mid-stream failure, malformed frame,
  and truncated stream scenarios. Only the Groq `fetch` call is replaced for
  these cases; authentication, retrieval, the database, and Pinecone remain
  real.

The run also checks stream integrity, citation source ids, persisted message
counts, conversation binding, and ledger charges so a retried attempt is not
charged twice.

## Quality commands

```bash
npm run typecheck --prefix server
npm run test:unit --prefix server
npm run test:integration --prefix server
npm run build --prefix server
npm run lint --prefix client
npm run build --prefix client
npm run eval:live-chat --prefix server
```

Integration tests require `TEST_DATABASE_URL` and must never target a shared or
production database. The live certification requires real provider credentials
and is therefore separate from the unit and integration suites.

## Limitations

- Live certification is only as current as the configured providers, models,
  credentials, and network. It does not certify hosted staging or production.
- The live failure cases exercise provider-side failures by replacing only the
  Groq HTTP call. They do not simulate every possible proxy or network failure.
- Legacy recovery deliberately does not reconstruct the original grounding for
  old records. It creates a new, explicitly scoped record instead.
- Strict single-source behavior intentionally rejects multi-source requests;
  there is no compatibility mode that widens scope.
