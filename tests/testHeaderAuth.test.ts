import { describe, expect, it, vi } from "vitest";
import { extractVerifiedBearerUserId } from "../supabase/functions/api/auth.ts";

describe("Edge API bearer authentication", () => {
  it("rejects a request that only supplies x-test-user-id with 401", async () => {
    const getUser = vi.fn();
    const authClient = { auth: { getUser } };
    const req = new Request("https://subveris.com/functions/v1/api/subscriptions", {
      method: "POST",
      headers: { "x-test-user-id": "someone-else" },
    });

    const userId = await extractVerifiedBearerUserId(req, authClient);
    const status = userId ? 200 : 401;

    expect(status).toBe(401);
    expect(getUser).not.toHaveBeenCalled();
  });

  it("returns the Supabase-verified bearer user id", async () => {
    const authClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "verified-user" } }, error: null }),
      },
    };
    const req = new Request("https://subveris.com/functions/v1/api/subscriptions", {
      headers: { Authorization: "Bearer real-token" },
    });

    await expect(extractVerifiedBearerUserId(req, authClient)).resolves.toBe("verified-user");
  });
});
