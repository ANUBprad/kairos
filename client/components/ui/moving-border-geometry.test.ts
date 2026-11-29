import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    getPathPoint,
    hasUsablePath,
    type MeasurablePath,
} from "./moving-border-geometry.js";

describe("MovingBorder geometry", () => {
    it("rejects a missing or empty path without calling getPointAtLength", () => {
        let pointCalls = 0;
        const emptyPath: MeasurablePath = {
            getTotalLength: () => 0,
            getPointAtLength: () => {
                pointCalls += 1;
                throw new Error("The element's path is empty.");
            },
        };

        assert.equal(hasUsablePath(null), false);
        assert.equal(hasUsablePath(emptyPath), false);
        assert.equal(getPathPoint(null, 0), null);
        assert.equal(getPathPoint(emptyPath, 0), null);
        assert.equal(pointCalls, 0);
    });

    it("handles zero-length, non-finite, and throwing geometry safely", () => {
        const nonFinitePath: MeasurablePath = {
            getTotalLength: () => Number.NaN,
            getPointAtLength: () => ({ x: 0, y: 0 }),
        };
        const throwingPath: MeasurablePath = {
            getTotalLength: () => {
                throw new Error("not laid out");
            },
            getPointAtLength: () => ({ x: 0, y: 0 }),
        };

        assert.equal(hasUsablePath(nonFinitePath), false);
        assert.equal(getPathPoint(nonFinitePath, 10), null);
        assert.equal(getPathPoint(throwingPath, 10), null);
        assert.equal(getPathPoint(undefined, Number.NaN), null);
    });

    it("clamps valid path coordinates to the measurable length", () => {
        const validPath: MeasurablePath = {
            getTotalLength: () => 100,
            getPointAtLength: (distance) => ({ x: distance, y: distance * 2 }),
        };

        assert.equal(hasUsablePath(validPath), true);
        assert.deepEqual(getPathPoint(validPath, 25), { x: 25, y: 50 });
        assert.deepEqual(getPathPoint(validPath, -10), { x: 0, y: 0 });
        assert.deepEqual(getPathPoint(validPath, 150), { x: 100, y: 200 });
    });
});
