import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useLocation } from "wouter";
import { Star } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import {
  FEEDBACK_OPEN_EVENT,
  RATING_LABELS,
  activeTimeForTick,
  changeQuestion,
  loadFeedbackState,
  markFeedbackReviewed,
  recordUse,
  saveFeedbackState,
  serverAllowsPrompt,
  shouldPromptForFeedback,
  snoozeFeedback,
} from "@/lib/feedback-prompt";

const TICK_MS = 15_000;
const MESSAGE_MAX = 2000;

type Source = "popup" | "menu";

function browserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function anotherDialogIsOpen() {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]'));
}

export function FeedbackPrompt({
  userId,
  accountCreatedAt,
  paused = false,
}: {
  userId: string;
  accountCreatedAt?: string | null;
  paused?: boolean;
}) {
  const [location] = useLocation();
  const { toast } = useToast();
  const [source, setSource] = useState<Source | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visitActiveMs = useRef(0);
  const lastTick = useRef(Date.now());
  const statusChecked = useRef(false);
  const submitted = useRef(false);
  const createdAtMs = accountCreatedAt ? Date.parse(accountCreatedAt) : NaN;
  const latest = useRef({ location, paused, source, createdAt: Number.isFinite(createdAtMs) ? createdAtMs : null });
  latest.current = { location, paused, source, createdAt: Number.isFinite(createdAtMs) ? createdAtMs : null };

  const resetForm = () => {
    setRating(null);
    setHovered(null);
    setMessage("");
    setError(null);
    submitted.current = false;
  };

  const open = useCallback((how: Source) => {
    resetForm();
    setSource(how);
  }, []);

  // Count visible time in the app and ask once the rules in lib/feedback-prompt.ts allow it.
  useEffect(() => {
    visitActiveMs.current = 0;
    lastTick.current = Date.now();
    statusChecked.current = false;

    const tick = async () => {
      const now = Date.now();
      const elapsed = now - lastTick.current;
      lastTick.current = now;
      if (document.visibilityState !== "visible") return;

      const storage = browserStorage();
      const add = activeTimeForTick(elapsed);
      const updated = recordUse(loadFeedbackState(userId, storage), add, now);
      visitActiveMs.current += add;
      saveFeedbackState(userId, updated, storage);

      const { location: path, paused: isPaused, source: openSource, createdAt } = latest.current;
      if (openSource || isPaused || statusChecked.current) return;
      if (!shouldPromptForFeedback(updated, { now, visitActiveMs: visitActiveMs.current, path, accountCreatedAt: createdAt })) return;
      if (anotherDialogIsOpen()) return;

      // Ask the server once per visit, so a review sent from another device counts too.
      statusChecked.current = true;
      try {
        const response = await apiRequest("GET", "/api/feedback/status");
        const status = await response.json();
        if (status?.hasReviewed) {
          saveFeedbackState(userId, markFeedbackReviewed(loadFeedbackState(userId, storage), now), storage);
          return;
        }
        // Server not updated yet (no table), or no subscriptions tracked yet: don't ask this visit.
        if (!serverAllowsPrompt(status)) return;
      } catch {
        return; // offline or signed out: try again on the next visit
      }
      if (latest.current.source || latest.current.paused || anotherDialogIsOpen()) return;
      open("popup");
    };

    const timer = window.setInterval(() => { void tick(); }, TICK_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") lastTick.current = Date.now();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [userId, open]);

  // The account menu opens the dialog at any time.
  useEffect(() => {
    const onOpen = () => open("menu");
    window.addEventListener(FEEDBACK_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(FEEDBACK_OPEN_EVENT, onOpen);
  }, [open]);

  const close = () => {
    if (source === "popup" && !submitted.current) {
      const storage = browserStorage();
      saveFeedbackState(userId, snoozeFeedback(loadFeedbackState(userId, storage), Date.now()), storage);
    }
    setSource(null);
  };

  const send = async () => {
    if (rating === null || sending) return;
    setSending(true);
    setError(null);
    try {
      await apiRequest("POST", "/api/feedback", {
        rating,
        whatToChange: message.trim() || null,
        source: source ?? "menu",
        page: location,
      });
      submitted.current = true;
      const storage = browserStorage();
      saveFeedbackState(userId, markFeedbackReviewed(loadFeedbackState(userId, storage), Date.now()), storage);
      setSource(null);
      toast({ title: "Thanks for your review", description: "It helps decide what to improve next." });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Your review could not be sent. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const onStarKey = (event: KeyboardEvent<HTMLButtonElement>, value: number) => {
    const next =
      event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(5, value + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(1, value - 1)
      : event.key === "Home" ? 1
      : event.key === "End" ? 5
      : null;
    if (next === null) return;
    event.preventDefault();
    setRating(next);
    const group = event.currentTarget.parentElement;
    (group?.querySelector(`[data-star="${next}"]`) as HTMLButtonElement | null)?.focus();
  };

  const shown = hovered ?? rating;
  const question = changeQuestion(rating);

  return (
    <Dialog open={source !== null} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="sm:max-w-md" data-testid="feedback-dialog">
        <DialogHeader>
          <DialogTitle>How is Subveris working for you?</DialogTitle>
          <DialogDescription>
            Rate it and tell us what to change. Every review is read and helps decide what gets built next.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-1">
          <div className="space-y-2">
            <p id="feedback-rating-label" className="text-sm font-medium">Your rating</p>
            <div
              role="radiogroup"
              aria-labelledby="feedback-rating-label"
              className="flex items-center gap-1"
              onMouseLeave={() => setHovered(null)}
            >
              {[1, 2, 3, 4, 5].map((value) => {
                const filled = shown !== null && value <= shown;
                const tabbable = rating === null ? value === 1 : value === rating;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    data-star={value}
                    aria-checked={rating === value}
                    aria-label={`${value} star${value === 1 ? "" : "s"}: ${RATING_LABELS[value - 1]}`}
                    tabIndex={tabbable ? 0 : -1}
                    onClick={() => setRating(value)}
                    onMouseEnter={() => setHovered(value)}
                    onKeyDown={(event) => onStarKey(event, value)}
                    className="rounded-md p-1.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid={`feedback-star-${value}`}
                  >
                    <Star
                      aria-hidden="true"
                      className={cn(
                        "h-8 w-8 transition-colors",
                        filled ? "fill-amber-400 text-amber-400" : "text-muted-foreground/50",
                      )}
                    />
                  </button>
                );
              })}
              <span className="ml-2 min-w-[3.5rem] text-sm text-muted-foreground" aria-live="polite">
                {shown !== null ? RATING_LABELS[shown - 1] : ""}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="feedback-message">
              {question} <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id="feedback-message"
              value={message}
              maxLength={MESSAGE_MAX}
              rows={4}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="For example: a feature you miss, something confusing, or a subscription it didn't find"
              data-testid="feedback-message"
            />
            <p className="text-right text-xs text-muted-foreground">{message.length}/{MESSAGE_MAX}</p>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">{error}</p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="ghost" onClick={close} data-testid="feedback-later">
            {source === "popup" ? "Not now" : "Cancel"}
          </Button>
          <Button type="button" onClick={send} disabled={rating === null || sending} data-testid="feedback-send">
            {sending ? "Sending…" : "Send review"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
