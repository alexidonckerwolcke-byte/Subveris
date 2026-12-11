import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTutorialSteps } from "../client/src/components/onboarding-tutorial";

const freePlanLimits = {
  maxSubscriptions: 3,
  maxCostPerUseSubscriptions: 2,
};

describe("plan-aware onboarding tutorial", () => {
  it("keeps Free users on routes available to their plan", () => {
    const steps = createTutorialSteps("free", freePlanLimits);
    const routes = steps.map((step) => step.route);

    expect(routes).toContain("/subscriptions");
    expect(routes).toContain("/usage");
    expect(routes).not.toContain("/detected-subscriptions");
    expect(routes).not.toContain("/savings-engine");
    expect(routes).not.toContain("/family-sharing");
    expect(steps.at(-1)?.action).toBe("Add my first subscription");
    expect(renderToStaticMarkup(steps[1].content)).toContain("Free plan: add up to 3 subscriptions");
    expect(renderToStaticMarkup(steps[2].content)).toContain("log uses yourself");
  });

  it("includes Premium features without Family Sharing", () => {
    const steps = createTutorialSteps("premium", freePlanLimits);
    const routes = steps.map((step) => step.route);

    expect(routes).toContain("/detected-subscriptions");
    expect(routes).toContain("/savings-engine");
    expect(routes).not.toContain("/family-sharing");
    expect(renderToStaticMarkup(steps[1].content)).toContain("unlimited subscriptions");
  });

  it("includes Family features for Family users", () => {
    const routes = createTutorialSteps("family", freePlanLimits).map((step) => step.route);

    expect(routes).toContain("/detected-subscriptions");
    expect(routes).toContain("/savings-engine");
    expect(routes).toContain("/family-sharing");
  });
});
