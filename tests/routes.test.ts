import express from "express";
import { createServer } from "http";
import request from "supertest";
import { vi } from "vitest";

const fakeClient = {
  auth: {
    getUser: vi.fn(async (token: string) => {
      if (token === "forged-token") return { data: null, error: { message: "invalid signature" } };
      if (token === "valid-token") return { data: { user: { id: "user-123" } }, error: null };
      return { data: null, error: { message: "invalid token" } };
    }),
  },
  from: vi.fn(() => {
    const result = { data: null, error: null };
    const chain: any = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => result),
    };
    return chain;
  }),
};

vi.mock("../server/supabase.js", () => ({
  getSupabaseClient: () => fakeClient,
}));

import { registerRoutes } from "../server/routes";

describe("server route registration", () => {
  it("should register membership endpoint", async () => {
    const app = express();
    const server = createServer(app);
    // register routes without starting the server
    await registerRoutes(server, app);

    // inspect the Express router stack to find registered paths
    const paths = (app as any)._router.stack
      .filter((layer: any) => layer.route)
      .map((layer: any) => layer.route.path);

    expect(paths).toContain("/api/family-groups/me/membership");
  });

  it("rejects a structurally valid JWT with a wrong signature", async () => {
    const app = express();
    app.use(express.json());
    await registerRoutes(createServer(app), app);

    const forged = Buffer.from(JSON.stringify({ sub: "attacker" })).toString("base64url");
    const response = await request(app)
      .post("/api/family-groups")
      .set("Authorization", `Bearer header.${forged}.wrong-signature`)
      .send({ name: "Forged group" });

    expect(fakeClient.auth.getUser).toHaveBeenCalled();
    expect(response.status).toBe(401);
  });

  it("rejects a forged JWT on the welcome-email route", async () => {
    const app = express();
    app.use(express.json());
    await registerRoutes(createServer(app), app);

    const forged = Buffer.from(JSON.stringify({ sub: "attacker" })).toString("base64url");
    const response = await request(app)
      .post("/api/send-welcome-email")
      .set("Authorization", `Bearer header.${forged}.wrong-signature`)
      .send({});

    expect(fakeClient.auth.getUser).toHaveBeenCalled();
    expect(response.status).toBe(401);
  });

  it("requires authentication for membership lookup", async () => {
    const app = express();
    await registerRoutes(createServer(app), app);

    const response = await request(app).get("/api/family-groups/me/membership");

    expect(response.status).toBe(401);
  });

  it("returns membership for a Supabase-verified token", async () => {
    const app = express();
    await registerRoutes(createServer(app), app);

    const response = await request(app)
      .get("/api/family-groups/me/membership")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(fakeClient.auth.getUser).toHaveBeenCalledWith("valid-token");
  });
});
