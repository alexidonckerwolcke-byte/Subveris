import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useSubscription } from "@/lib/subscription-context";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { invalidateIntelligence, useIntelligence } from "@/lib/intelligence";
import { onOpenTour, onTourEvent } from "@/lib/tour-events";
import { ADD_STEP, buildTourSteps, pickTourSubscription, tourStepIds, type TourStep } from "@/lib/guided-tour-steps";

type Phase = "off" | "starting" | "add" | "loading" | "walk";

interface Box { top: number; left: number; width: number; height: number }

const PAD = 8;
const GAP = 14;
const EDGE = 12;
const CARD_WIDTH = 368;

/** A dialog of the page itself (for example the add form), not the tour card. */
function pageDialogOpen() {
  return Boolean(document.querySelector('[role="dialog"]:not([data-guided-tour])'));
}

function findTarget(selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const element = document.querySelector<HTMLElement>(selector);
    const rect = element?.getBoundingClientRect();
    if (element && rect && rect.width > 0 && rect.height > 0) return element;
  }
  return null;
}

function samePath(location: string, route: string) {
  return location === route.split("?")[0];
}

/**
 * Interactive product tour. It starts by having the user add a real
 * subscription, then walks through each page with that subscription:
 * it opens the page, highlights the element that matters and, on some
 * steps, waits for the user to do the action (log a use, ask a question).
 */
export function GuidedTour({ paused = false }: { paused?: boolean }) {
  const { user, isNewUser, tutorialCompleted, completeTutorial, justSignedUp } = useAuth();
  const { tier, isLoading: planLoading } = useSubscription();
  const { formatAmount } = useCurrency();
  const { data: overview } = useIntelligence();
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();

  const [phase, setPhase] = useState<Phase>("off");
  const [index, setIndex] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [doneSteps, setDoneSteps] = useState<Set<string>>(() => new Set());
  const [target, setTarget] = useState<Box | null>(null);
  const [searching, setSearching] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [cardHeight, setCardHeight] = useState(240);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 1280 : window.innerWidth,
    height: typeof window === "undefined" ? 800 : window.innerHeight,
  }));
  const knownIds = useRef<Set<string>>(new Set());
  const addedId = useRef<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const money = useCallback((amount: number, currency: string) => formatAmount(amount, currency as Currency), [formatAmount]);

  const start = useCallback(() => {
    setIndex(0);
    setDoneSteps(new Set());
    setFocusId(null);
    addedId.current = null;
    setPhase("starting");
  }, []);

  // New users get the tour once; the dashboard and Settings can replay it.
  useEffect(() => {
    if (!user || planLoading || paused || phase !== "off") return;
    if ((isNewUser || justSignedUp) && !tutorialCompleted) start();
  }, [user, planLoading, paused, phase, isNewUser, justSignedUp, tutorialCompleted, start]);

  useEffect(() => {
    if (!user || planLoading || paused) return;
    if (localStorage.getItem("showTutorial") === "true") {
      localStorage.removeItem("showTutorial");
      start();
    }
  }, [user, planLoading, paused, start]);

  useEffect(() => onOpenTour(start), [start]);

  // Decide where to begin once the user's data is known.
  useEffect(() => {
    if (phase !== "starting" || !overview) return;
    knownIds.current = new Set(overview.subscriptions.map((item) => item.subscription.id));
    if (overview.subscriptions.length === 0) {
      setPhase("add");
      setLocation(ADD_STEP.route);
    } else {
      setFocusId(pickTourSubscription(overview));
      setPhase("walk");
    }
  }, [phase, overview, setLocation]);

  // Actions the user does on the page itself.
  useEffect(() => onTourEvent((event) => {
    if (event.type === "subscription-added") {
      addedId.current = event.subscriptionId ?? null;
      setPhase((current) => (current === "add" ? "loading" : current));
      void invalidateIntelligence(queryClient);
      return;
    }
    setDoneSteps((current) => new Set(current).add(event.type));
  }), [queryClient]);

  // After adding, wait for the refreshed data that includes the new subscription.
  useEffect(() => {
    if (phase !== "loading" || !overview) return;
    const ids = overview.subscriptions.map((item) => item.subscription.id);
    const added = (addedId.current && ids.includes(addedId.current) ? addedId.current : null)
      ?? ids.find((id) => !knownIds.current.has(id))
      ?? null;
    if (!added) return;
    setFocusId(added);
    setIndex(0);
    setPhase("walk");
  }, [phase, overview]);

  const focus = overview?.subscriptions.find((item) => item.subscription.id === focusId) ?? null;
  const steps = useMemo<TourStep[]>(
    () => (overview && focus ? buildTourSteps({ tier, overview: { ...overview, plan: tier }, focus, money }) : []),
    [overview, focus, tier, money],
  );
  const addsFirst = knownIds.current.size === 0;
  const total = tourStepIds(tier).length + (addsFirst ? 1 : 0);

  const step: TourStep | null = phase === "add" || phase === "loading"
    ? ADD_STEP
    : phase === "walk" ? steps[Math.min(index, steps.length - 1)] ?? null : null;
  const position = phase === "walk" ? Math.min(index, steps.length - 1) + 1 + (addsFirst ? 1 : 0) : 1;
  const isLast = phase === "walk" && index >= steps.length - 1;
  const done = step?.waitFor ? doneSteps.has(step.waitFor) : false;

  // The focused subscription disappeared (deleted during the tour): pick another one.
  useEffect(() => {
    if (phase !== "walk" || !overview || focus) return;
    const next = pickTourSubscription(overview);
    if (next) setFocusId(next);
    else start();
  }, [phase, overview, focus, start]);

  // Open the step's page.
  const stepId = step?.id;
  const stepRoute = step?.route;
  useEffect(() => {
    if (phase !== "walk" || !stepRoute) return;
    setLocation(stepRoute);
    // Only when the step changes, not when the user moves around on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, stepId]);

  // Find the highlighted element and keep the spotlight on it.
  const targetKey = step?.targets.join("|") ?? "";
  useEffect(() => {
    if (!step) return;
    setTarget(null);
    if (step.targets.length === 0) {
      setSearching(false);
      return;
    }
    setSearching(true);
    let element: HTMLElement | null = null;
    let scrolled = false;
    const startedAt = Date.now();

    const measure = () => {
      if (!element || !element.isConnected) {
        element = findTarget(step.targets);
        scrolled = false;
      }
      if (!element) {
        if (Date.now() - startedAt > 5000) setSearching(false);
        setTarget(null);
        return;
      }
      if (!scrolled) {
        scrolled = true;
        if (window.innerWidth < 640) {
          // Phones: put the element at the top, under the header; the card docks at the bottom.
          const previous = element.style.scrollMarginTop;
          element.style.scrollMarginTop = "72px";
          element.scrollIntoView({ block: "start", behavior: "smooth" });
          const scrolledElement = element;
          window.setTimeout(() => { scrolledElement.style.scrollMarginTop = previous; }, 1000);
        } else {
          element.scrollIntoView({ block: "center", behavior: "smooth" });
        }
      }
      setSearching(false);
      const rect = element.getBoundingClientRect();
      setTarget((current) => (
        current && current.top === rect.top && current.left === rect.left && current.width === rect.width && current.height === rect.height
          ? current
          : { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
      ));
    };

    measure();
    const timer = window.setInterval(measure, 150);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", measure, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId, targetKey, location]);

  // Follow the add form while the user fills it in.
  useEffect(() => {
    if (phase !== "add" && phase !== "loading") return;
    const check = () => setDialogOpen(pageDialogOpen());
    check();
    const timer = window.setInterval(check, 300);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === "off") return;
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [phase]);

  useLayoutEffect(() => {
    if (cardRef.current) setCardHeight(cardRef.current.offsetHeight);
  });

  const finish = () => {
    completeTutorial();
    setPhase("off");
    setTarget(null);
  };

  const next = () => {
    if (isLast) {
      finish();
      return;
    }
    setIndex((current) => current + 1);
  };

  const back = () => setIndex((current) => Math.max(0, current - 1));

  if (phase === "off" || phase === "starting" || !step) return null;

  const mobile = viewport.width < 640;
  const width = Math.min(CARD_WIDTH, viewport.width - EDGE * 2);
  const adding = phase === "add" || phase === "loading";
  const onStepPage = samePath(location, step.route);

  // While the add form is open it already explains each field; stay small and out of its way.
  if (adding && dialogOpen) {
    if (viewport.width < 1100) return null;
    return (
      <div
        data-guided-tour
        role="status"
        className="fixed bottom-4 left-4 z-[60] w-72 rounded-xl border bg-card p-4 text-sm shadow-lg"
        style={{ pointerEvents: "auto" }}
      >
        <p className="text-xs font-semibold text-muted-foreground">Tour · step 1 of {total}</p>
        <p className="mt-1 font-semibold">{phase === "loading" ? "Saving your subscription…" : ADD_STEP.title}</p>
        <p className="mt-1 text-muted-foreground">{ADD_STEP.instruction}</p>
      </div>
    );
  }

  const spot = target
    ? {
      top: target.top - PAD,
      left: target.left - PAD,
      width: target.width + PAD * 2,
      height: target.height + PAD * 2,
    }
    : null;

  let cardStyle: React.CSSProperties;
  if (mobile) {
    // Dock at the bottom or the top, whichever covers less of the highlighted element.
    const coversAtBottom = spot ? Math.max(0, spot.top + spot.height - (viewport.height - cardHeight - EDGE)) : 0;
    const coversAtTop = spot ? Math.max(0, EDGE + cardHeight - spot.top) : 0;
    cardStyle = coversAtTop < coversAtBottom ? { top: EDGE, left: EDGE, right: EDGE } : { bottom: EDGE, left: EDGE, right: EDGE };
  } else if (spot) {
    const clampLeft = (left: number) => Math.max(EDGE, Math.min(left, viewport.width - width - EDGE));
    const clampTop = (top: number) => Math.max(EDGE, Math.min(top, viewport.height - cardHeight - EDGE));
    const below = spot.top + spot.height + GAP;
    const above = spot.top - GAP - cardHeight;
    const right = spot.left + spot.width + GAP;
    const left = spot.left - GAP - width;
    if (below + cardHeight <= viewport.height - EDGE) cardStyle = { top: below, left: clampLeft(spot.left) };
    else if (above >= EDGE) cardStyle = { top: above, left: clampLeft(spot.left) };
    else if (right + width <= viewport.width - EDGE) cardStyle = { top: clampTop(spot.top), left: right };
    else if (left >= EDGE) cardStyle = { top: clampTop(spot.top), left };
    // No side has room: use the side with the most space, so the card covers as little as possible.
    else if (spot.top > viewport.height - (spot.top + spot.height)) cardStyle = { top: Math.max(EDGE, above), left: clampLeft(spot.left) };
    else cardStyle = { top: clampTop(below), left: clampLeft(spot.left) };
  } else {
    cardStyle = { top: Math.max(EDGE, (viewport.height - cardHeight) / 2), left: (viewport.width - width) / 2 };
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" data-guided-tour>
      {spot ? (
        <div
          aria-hidden="true"
          className="fixed rounded-xl ring-2 ring-primary transition-all duration-200 ease-out motion-reduce:transition-none"
          style={{ ...spot, boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.5)" }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-slate-900/40" />
      )}

      <div
        ref={cardRef}
        data-guided-tour
        role="dialog"
        aria-modal="false"
        aria-labelledby="guided-tour-title"
        aria-describedby="guided-tour-body"
        data-testid="guided-tour"
        className="fixed rounded-xl border bg-card p-5 text-card-foreground shadow-xl"
        style={{ ...cardStyle, width: mobile ? undefined : width, pointerEvents: "auto" }}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span data-testid="guided-tour-progress">Step {position} of {total}</span>
            {step.locked && (
              <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-foreground">
                <Lock className="h-3 w-3" aria-hidden="true" />
                {step.locked === "family" ? "Family plan" : "Premium"}
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={finish}
            className="-m-2 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="End tour"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <h2 id="guided-tour-title" className="mt-1 text-lg font-semibold leading-snug" aria-live="polite">
          {phase === "loading" ? "Saving your subscription…" : step.title}
        </h2>
        <p id="guided-tour-body" className="mt-2 text-sm leading-6 text-muted-foreground">{step.body}</p>

        {done && step.doneText ? (
          <p className="mt-3 flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm leading-6 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" role="status">
            <Check className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            {step.doneText}
          </p>
        ) : step.instruction ? (
          <p className={`mt-3 rounded-lg border p-3 text-sm leading-6 ${step.waitFor ? "border-primary/30 bg-primary/5 text-foreground" : "bg-muted/40 text-muted-foreground"}`}>
            {step.instruction}
          </p>
        ) : null}

        {!onStepPage && !adding && (
          <p className="mt-3 text-sm text-muted-foreground">
            You left this step's page.{" "}
            <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => setLocation(step.route)}>
              Go back
            </button>
          </p>
        )}
        {onStepPage && !target && !searching && !done && step.targets.length > 0 && step.id !== "finish" && (
          <p className="mt-3 text-sm text-muted-foreground">This part isn't on screen right now; the text above still applies.</p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          {adding ? (
            <>
              <Button variant="ghost" size="sm" onClick={finish}>End tour</Button>
              <Button size="sm" onClick={() => setLocation(ADD_STEP.route)} disabled={phase === "loading"}>
                {phase === "loading" ? "Saving…" : "Open the form"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={back} disabled={index === 0}>
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                Back
              </Button>
              <Button size="sm" variant={step.waitFor && !done ? "outline" : "default"} onClick={next} data-testid="guided-tour-next">
                {isLast ? "Finish" : step.waitFor && !done ? "Skip this step" : "Next"}
                {!isLast && <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
