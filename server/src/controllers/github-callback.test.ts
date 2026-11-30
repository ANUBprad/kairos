import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { getIntegrationCallbackRedirect } from "./integration.controller.js";

const originalClientUrl = process.env.CLIENT_URL;

after(() => {
  if (originalClientUrl === undefined) delete process.env.CLIENT_URL;
  else process.env.CLIENT_URL = originalClientUrl;
});

describe("GitHub integration callback redirect", () => {
  it("returns to the original workspace on the client origin, never to sign-in", () => {
    process.env.CLIENT_URL = "http://localhost:3000";
    const target = getIntegrationCallbackRedirect("/workspace/ws-1?tab=github", {
      connected: "github",
    });
    const url = new URL(target);

    assert.equal(url.origin, "http://localhost:3000");
    assert.equal(url.pathname, "/workspace/ws-1");
    assert.equal(url.searchParams.get("tab"), "github");
    assert.equal(url.searchParams.get("connected"), "github");
    assert.notEqual(url.pathname, "/login");
  });

  it("associates the token with the verified Kairos user and reports success", () => {
    const source = readFileSync(
      new URL("./integration.controller.ts", import.meta.url),
      "utf8",
    );
    assert.match(
      source,
      /handleGithubCallback\(\{ code: trimmedCode, userId: verified\.userId \}\)/,
    );
    assert.match(source, /getIntegrationCallbackRedirect\(verified\.returnTo, \{\s*connected: "github",\s*\}\)/);
    assert.equal(source.includes("authRoutes.login"), false);
    assert.equal(source.includes('"/login"'), false);
  });
});
