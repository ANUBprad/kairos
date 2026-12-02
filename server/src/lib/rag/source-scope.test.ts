import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

const WORKSPACE_ID = "workspace-scope";
const SOURCE_ID = "source-ready";
const FOREIGN_SOURCE_ID = "source-foreign";
const PENDING_SOURCE_ID = "source-pending";

type Row = {
    id: string;
    workspaceId: string;
    type: string;
    title: string;
    content: string | null;
    url: string | null;
    status: "READY" | "PENDING";
    metadata: null;
    createdAt: Date;
    updatedAt: Date;
};

const rows: Row[] = [
    {
        id: SOURCE_ID,
        workspaceId: WORKSPACE_ID,
        type: "PDF",
        title: "Marks card",
        content: "Mathematics 91",
        url: null,
        status: "READY",
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    },
    {
        id: PENDING_SOURCE_ID,
        workspaceId: WORKSPACE_ID,
        type: "PDF",
        title: "Still processing",
        content: null,
        url: null,
        status: "PENDING",
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    },
    {
        id: FOREIGN_SOURCE_ID,
        workspaceId: "another-workspace",
        type: "PDF",
        title: "Foreign",
        content: "Not yours",
        url: null,
        status: "READY",
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    },
];

before(() => {
    process.env.DATABASE_URL ??= "postgresql://localhost:5432/kairos_test";
    (globalThis as any).prisma = {
        source: {
            findFirst: async (args: any) =>
                rows.find(
                    (row) =>
                        row.id === args.where?.id &&
                        row.workspaceId === args.where?.workspaceId,
                ) ?? null,
        },
    };
});

after(() => {
    delete (globalThis as any).prisma;
});

const {
    assertSingleStoredSourceId,
    parseSourceId,
    resolveSingleSourceScope,
    SOURCE_ID_PATTERN,
} = await import("./source-scope.js");

describe("source id validation", () => {
    it("accepts only one bounded opaque scalar id", () => {
        assert.equal(parseSourceId(" source-ready "), "source-ready");
        assert.equal(parseSourceId("abc_123-xyz"), "abc_123-xyz");
        assert.equal(SOURCE_ID_PATTERN.test("source-ready"), true);

        for (const invalid of [undefined, null, "", "   ", ["a"], { id: "a" }, "../etc", "a/b"]) {
            assert.throws(() => parseSourceId(invalid), /Select exactly one source/);
        }
    });

    it("rejects stored artifacts that are not bound to exactly one source", () => {
        assert.equal(assertSingleStoredSourceId(["source-a"]), "source-a");
        assert.equal(assertSingleStoredSourceId(["source-a", "source-a"]), "source-a");
        assert.throws(() => assertSingleStoredSourceId([]), /exactly one source/);
        assert.throws(
            () => assertSingleStoredSourceId(["source-a", "source-b"]),
            /exactly one source/,
        );
    });
});

describe("single-source authorization", () => {
    it("accepts a READY source owned by the workspace", async () => {
        const source = await resolveSingleSourceScope(WORKSPACE_ID, SOURCE_ID);
        assert.equal(source.id, SOURCE_ID);
    });

    it("rejects a source from another workspace", async () => {
        await assert.rejects(
            resolveSingleSourceScope(WORKSPACE_ID, FOREIGN_SOURCE_ID),
            /not available in this workspace/,
        );
    });

    it("rejects a source that is not READY", async () => {
        await assert.rejects(
            resolveSingleSourceScope(WORKSPACE_ID, PENDING_SOURCE_ID),
            /not ready yet/,
        );
    });

    it("rejects missing or multiple source ids before any retrieval", async () => {
        await assert.rejects(
            resolveSingleSourceScope(WORKSPACE_ID, undefined),
            /Select exactly one source/,
        );
        await assert.rejects(
            resolveSingleSourceScope(WORKSPACE_ID, [SOURCE_ID]),
            /Select exactly one source/,
        );
    });
});
