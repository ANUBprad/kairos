/**
 * Active-source selection helpers for the sources sidebar.
 *
 * A workspace may have exactly one active source, or none. The persisted value
 * is only a cache: it is always validated against the sources that actually
 * exist in the workspace so a deleted source or a stale workspace value can
 * never leak into chat or artifact requests.
 *
 * There is deliberately no "select the first source" fallback. Selecting a
 * source is always an explicit user action.
 */

/** Stable localStorage key for a workspace's active source. */
export function selectedSourceStorageKey(workspaceId: string): string {
  return `kairos_selected_source_${workspaceId}`;
}

/**
 * Parses a persisted active source id.
 *
 * Only a single JSON string is accepted. Malformed values, empty ids, and the
 * legacy multi-source array format are rejected instead of silently taking the
 * first entry.
 */
export function parsePersistedSourceId(raw: string | null): string | null {
  if (raw === null) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "string") return null;

    const id = parsed.trim();
    return id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the selected id only while it still exists in the workspace.
 * Guarantees the result is either one of `sourceIds` or `null`.
 */
export function pruneSelectedSourceId(
  selected: string | null,
  sourceIds: readonly string[],
): string | null {
  if (selected === null) return null;
  return sourceIds.includes(selected) ? selected : null;
}

/**
 * Clicking the active source clears it. Clicking any other source replaces the
 * active source. At most one id is ever returned.
 */
export function toggleSelectedSourceId(
  current: string | null,
  clicked: string,
): string | null {
  return current === clicked ? null : clicked;
}
