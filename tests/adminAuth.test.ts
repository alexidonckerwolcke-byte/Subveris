import { describe, expect, it } from "vitest";
import { isAdminRequest } from "../supabase/functions/api/admin-auth.ts";

function request(headers: HeadersInit = {}): Request {
  return new Request("https://subveris.com/functions/v1/api/admin/renewal-checks", {
    method: "POST",
    headers,
  });
}

describe("admin API key authentication", () => {
  it("rejects a wrong key", () => {
    expect(isAdminRequest(request({ "x-api-key": "wrong-key" }), "expected-key")).toBe(false);
  });

  it("rejects a missing key", () => {
    expect(isAdminRequest(request(), "expected-key")).toBe(false);
  });

  it("rejects requests when the server key is unset or empty", () => {
    expect(isAdminRequest(request({ "x-api-key": "expected-key" }), undefined)).toBe(false);
    expect(isAdminRequest(request({ "x-api-key": "expected-key" }), "  ")).toBe(false);
    expect(isAdminRequest(request({ "x-api-key": "" }), "")).toBe(false);
  });

  it("rejects the key in Authorization", () => {
    expect(isAdminRequest(request({ Authorization: "Bearer expected-key" }), "expected-key")).toBe(false);
  });

  it("accepts the correct x-api-key", () => {
    expect(isAdminRequest(request({ "x-api-key": "expected-key" }), "expected-key")).toBe(true);
  });
});
