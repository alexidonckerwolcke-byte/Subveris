import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTutorialSteps } from "../client/src/components/onboarding-tutorial";

const freePlanLimits = {
  maxSubscriptions: 3,
  maxCostPerUseSubscriptions: 2,
};

const text = (steps: ReturnType<typeof createTutorialSteps>) =>
  steps.map((step) => renderToStaticMarkup(step.content)).join(" ");

describe("plan-aware onboarding tutorial", () => {
  it("walks every plan through pay, use and change, ending on adding a subscription", () => {
    for (const tier of ["free", "premium", "family"] as const) {
      const steps = createTutorialSteps(tier, freePlanLimits);
      const titles = steps.map((step) => step.title);
      expect(titles.slice(0, 4)).toEqual(["Welcome to Subveris", "Know what you pay", "Know what you use", "Know what to change"]);
      expect(steps.map((step) => step.route)).toEqual(expect.arrayContaining(["/", "/subscriptions", "/usage", "/savings-engine"]));
      expect(steps.at(-1)?.action).toBe("Add my first subscription");
    }
  });

  it("keeps Free users on pages their plan includes and explains manual logging", () => {
    const steps = createTutorialSteps("free", freePlanLimits);
    const routes = steps.map((step) => step.route);

    expect(routes).not.toContain("/scores");
    expect(routes).not.toContain("/family-sharing");
    expect(text(steps)).toContain("Free plan: up to 3 subscriptions");
    expect(text(steps)).toContain("log uses yourself");
    expect(text(steps)).toContain("top 3 savings");
  });

  it("shows Premium the extension and the deeper features, without Family Sharing", () => {
    const steps = createTutorialSteps("premium", freePlanLimits);
    const routes = steps.map((step) => step.route);

    expect(routes).toContain("/scores");
    expect(routes).not.toContain("/family-sharing");
    expect(text(steps)).toContain("unlimited subscriptions");
    expect(text(steps)).toContain("browser extension");
    expect(text(steps)).toMatch(/Value Scores.*Price Watch.*Assistant/s);
  });

  it("includes the household step for Family users", () => {
    const steps = createTutorialSteps("family", freePlanLimits);
    expect(steps.map((step) => step.route)).toContain("/family-sharing");
    expect(text(steps)).toContain("Family Insights");
  });
});
