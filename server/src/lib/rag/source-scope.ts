import {
    findSourceByIdAndWorkspaceId,
    type SourceRecord,
} from "../../repository/source.repository.js";
import { ValidationError } from "../../types/app-error.js";

/**
 * Source ids are database-generated cuids today, but this deliberately accepts
 * any bounded opaque id shape so imports and tests can use stable ids without
 * losing the important guards: a non-empty scalar string with no path/JSON
 * characters. Arrays, objects and blank ids are rejected before any DB access.
 */
export const SOURCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const SELECT_SOURCE_MESSAGE =
    "Select exactly one source before using document-grounded chat or generation.";

/** Validates the shape of a source id without trusting any other client field. */
export function parseSourceId(value: unknown): string {
    if (typeof value !== "string") {
        throw new ValidationError(SELECT_SOURCE_MESSAGE);
    }

    const sourceId = value.trim();
    if (!sourceId || !SOURCE_ID_PATTERN.test(sourceId)) {
        throw new ValidationError(SELECT_SOURCE_MESSAGE);
    }

    return sourceId;
}

/**
 * Central single-source authorization boundary.
 *
 * The requested id must be a scalar with a safe format, belong to the
 * authenticated workspace, and be READY. Everything that reads source content
 * must use the result of this function so an unselected source can never enter
 * retrieval, prompt construction, generation or citations.
 */
export async function resolveSingleSourceScope(
    workspaceId: string,
    requestedSourceId: unknown,
): Promise<SourceRecord> {
    const sourceId = parseSourceId(requestedSourceId);
    const source = await findSourceByIdAndWorkspaceId(sourceId, workspaceId);

    if (!source) {
        throw new ValidationError(
            "The selected source is not available in this workspace. Select one accessible source and try again.",
        );
    }

    if (source.status !== "READY") {
        throw new ValidationError(
            "The selected source is not ready yet. Wait for processing to finish, then try again.",
        );
    }

    return source;
}

/**
 * Artifacts persist their source ids for durable generation and retries. Legacy
 * rows may carry zero or many ids; neither is allowed to widen scope silently.
 */
export function assertSingleStoredSourceId(
    sourceIds: readonly string[] | null | undefined,
): string {
    const unique = [
        ...new Set(
            (sourceIds ?? [])
                .map((sourceId) => sourceId.trim())
                .filter((sourceId) => sourceId.length > 0),
        ),
    ];

    if (unique.length !== 1) {
        throw new ValidationError(
            "This artifact is not bound to exactly one source. Create a new artifact from one selected source.",
        );
    }

    return parseSourceId(unique[0]);
}
