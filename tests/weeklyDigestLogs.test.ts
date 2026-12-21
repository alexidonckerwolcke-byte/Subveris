import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The weekly digest runs in public GitHub Actions logs.
const source = readFileSync(resolve(__dirname, "../script/send-weekly-digests.ts"), "utf8");
const logCalls = Array.from(source.matchAll(/console\.(?:log|warn|error)\(([\s\S]*?)\);/g), (match) => match[1]);

describe("weekly digest logs", () => {
  it("never print an email address, a user id or a raw error object", () => {
    expect(logCalls.length).toBeGreaterThan(10);
    for (const args of logCalls) {
      expect(args).not.toMatch(/\$\{\s*(userEmail|testUserEmail|userId|email)\s*\}/);
      // Errors go through reason(), which removes addresses and ids.
      expect(args).not.toMatch(/,\s*(err|error|\w+Error|result\.error)\s*$/);
    }
  });

  it("marks the GitHub run as failed when digests could not be sent", () => {
    expect(source.match(/process\.exitCode = 1/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
  });
});
