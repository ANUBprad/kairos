import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parsePersistedSourceId,
  pruneSelectedSourceId,
  selectedSourceStorageKey,
  toggleSelectedSourceId,
} from "./source-selection.js";

describe("active source storage key", () => {
  it("is workspace-scoped, singular, and stable", () => {
    assert.equal(
      selectedSourceStorageKey("ws_1"),
      "kairos_selected_source_ws_1",
    );
  });
});

describe("parsePersistedSourceId", () => {
  it("returns null when nothing is stored", () => {
    assert.equal(parsePersistedSourceId(null), null);
  });

  it("returns the one persisted source id", () => {
    assert.equal(parsePersistedSourceId('"source-a"'), "source-a");
    assert.equal(parsePersistedSourceId('  "source-b"  '), "source-b");
  });

  it("rejects malformed and non-string values", () => {
    assert.equal(parsePersistedSourceId("not json"), null);
    assert.equal(parsePersistedSourceId("{}"), null);
    assert.equal(parsePersistedSourceId("42"), null);
    assert.equal(parsePersistedSourceId("null"), null);
    assert.equal(parsePersistedSourceId('""'), null);
    assert.equal(parsePersistedSourceId('"   "'), null);
  });

  it("rejects legacy multi-source arrays instead of taking the first id", () => {
    assert.equal(parsePersistedSourceId('["source-a"]'), null);
    assert.equal(parsePersistedSourceId('["source-a", "source-b"]'), null);
    assert.equal(parsePersistedSourceId("[]"), null);
  });
});

describe("pruneSelectedSourceId", () => {
  it("clears a deleted or stale source", () => {
    assert.equal(pruneSelectedSourceId("gone", ["a", "b"]), null);
    assert.equal(pruneSelectedSourceId("a", []), null);
  });

  it("keeps an id that still exists", () => {
    assert.equal(pruneSelectedSourceId("b", ["a", "b"]), "b");
  });

  it("keeps no active source when nothing was selected", () => {
    assert.equal(pruneSelectedSourceId(null, ["a", "b"]), null);
  });
});

describe("toggleSelectedSourceId", () => {
  it("selects a source when none is active", () => {
    assert.equal(toggleSelectedSourceId(null, "a"), "a");
  });

  it("replaces the active source when another is clicked", () => {
    assert.equal(toggleSelectedSourceId("a", "b"), "b");
  });

  it("clears the active source when it is clicked again", () => {
    assert.equal(toggleSelectedSourceId("a", "a"), null);
  });
});
