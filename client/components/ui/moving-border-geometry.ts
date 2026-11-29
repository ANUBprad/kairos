/** Minimal geometry surface used by MovingBorder; safe to test without a DOM. */
export interface MeasurablePath {
    getTotalLength(): number;
    getPointAtLength(distance: number): { x: number; y: number };
}

export function getUsablePathLength(path: MeasurablePath | null | undefined): number | null {
    if (!path) return null;
    try {
        const length = path.getTotalLength();
        return Number.isFinite(length) && length > 0 ? length : null;
    } catch {
        return null;
    }
}

export function hasUsablePath(path: MeasurablePath | null | undefined): boolean {
    return getUsablePathLength(path) !== null;
}

/**
 * Returns a clamped point only when the SVG path has measurable geometry.
 * Empty, zero-length, throwing, or non-finite paths return null instead of
 * letting `getPointAtLength` throw during animation setup.
 */
export function getPathPoint(
    path: MeasurablePath | null | undefined,
    distance: number,
): { x: number; y: number } | null {
    const length = getUsablePathLength(path);
    if (length === null || !path || !Number.isFinite(distance)) return null;

    const bounded = Math.min(Math.max(distance, 0), length);
    try {
        const point = path.getPointAtLength(bounded);
        return Number.isFinite(point.x) && Number.isFinite(point.y)
            ? { x: point.x, y: point.y }
            : null;
    } catch {
        return null;
    }
}
