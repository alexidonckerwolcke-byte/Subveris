import { describe, expect, it, vi } from "vitest";
import { canFallBack, fallbackModels, withGeminiFallback } from "../supabase/functions/api/gemini-fallback";
import { describeAiError } from "../supabase/functions/api/marketing";

const overloaded = Object.assign(new Error("503 gemini-4-hydrogen is currently experiencing high demand, spikes in demand are usually temporary."), { status: 503 });
const quota = new Error('{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}');

describe("Gemini fallback model", () => {
  it("asks the second model when the first is overloaded or out of quota", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const failure of [overloaded, quota]) {
      const asked: string[] = [];
      const answer = await withGeminiFallback("gemini-4-hydrogen", "gemini-flash-latest", async (model) => {
        asked.push(model);
        if (model === "gemini-4-hydrogen") throw failure;
        return "ok";
      });
      expect(answer).toEqual({ result: "ok", model: "gemini-flash-latest" });
      expect(asked).toEqual(["gemini-4-hydrogen", "gemini-flash-latest"]);
    }
  });

  it("does not switch models for errors another model would not fix", async () => {
    const call = vi.fn(async () => { throw new Error("400 API key not valid"); });
    await expect(withGeminiFallback("a", "b", call)).rejects.toThrow("API key not valid");
    expect(call).toHaveBeenCalledTimes(1);
    expect(canFallBack(new Error("Gemini returned an invalid recommendation response"))).toBe(false);
  });

  it("keeps the main error when the fallback model does not exist, and can be turned off", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(withGeminiFallback("a", "b", async (model) => { throw model === "a" ? overloaded : new Error("404 models/b is not found"); })).rejects.toBe(overloaded);
    expect(fallbackModels("a", "off")).toEqual(["a"]);
    expect(fallbackModels("a", "a")).toEqual(["a"]);
    expect(fallbackModels("a", "")).toEqual(["a"]);
  });

  it("names the quota problem without guessing per minute", () => {
    expect(describeAiError(quota).reason).toContain("free quota for this API key is used up for now");
    expect(describeAiError(new Error("429 Quota exceeded for metric generate_content_free_tier_requests, limit: 10, GenerateRequestsPerMinutePerProjectPerModel")).reason).toContain("in one minute");
    expect(describeAiError(new Error("429 RESOURCE_EXHAUSTED GenerateRequestsPerDayPerProjectPerModel")).reason).toContain("daily free limit");
  });
});
