import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Lock, RefreshCw, Sparkles } from "lucide-react";
import type { AIRecommendation } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { findSubscription, type IntelligenceOverview } from "@/lib/intelligence";

const TYPE_LABEL: Record<AIRecommendation["type"], string> = {
  alternative: "Switch",
  cancel: "Cancel",
  negotiate: "Negotiate",
  downgrade: "Downgrade",
};

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Written advice from Gemini, next to the calculated suggestions.
 * Gemini only writes the explanation; amounts on this page always come from the
 * Savings Engine's own calculations. Called on demand because every call costs money.
 */
export function GeminiAdvice({ overview, paid }: { overview: IntelligenceOverview; paid: boolean }) {
  const path = `/api/recommendations?timeZone=${encodeURIComponent(browserTimeZone())}`;
  const query = useQuery<AIRecommendation[]>({
    queryKey: ["/api/recommendations", "savings-engine"],
    queryFn: async () => {
      const response = await apiRequest("GET", path);
      const data = await response.json();
      return Array.isArray(data) ? data : [];
    },
    enabled: false,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });

  const hasResult = query.data !== undefined;

  return (
    <Card className="rounded-2xl border-indigo-200 dark:border-indigo-900" data-testid="gemini-advice">
      <CardHeader className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <CardTitle className="text-lg">AI advice</CardTitle>
            <p className="text-sm text-muted-foreground">
              Gemini reads your subscriptions and usage and writes personal advice. The amounts above stay calculated by Subveris.
            </p>
          </div>
        </div>
        {paid ? (
          <Button
            variant={hasResult ? "outline" : "default"}
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            className="shrink-0"
          >
            {hasResult ? <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" /> : <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />}
            {query.isFetching ? "Thinking…" : hasResult ? "Refresh advice" : "Get AI advice"}
          </Button>
        ) : (
          <Button asChild variant="outline" className="shrink-0">
            <Link href="/pricing"><Lock className="mr-2 h-4 w-4" aria-hidden="true" />Premium</Link>
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {!paid ? (
          <p className="text-sm text-muted-foreground">AI advice is included in Premium and Family.</p>
        ) : query.isFetching ? (
          <div className="space-y-3">
            {[0, 1].map((index) => (
              <div key={index} className="rounded-xl border p-4">
                <Skeleton className="mb-2 h-4 w-1/2" />
                <Skeleton className="h-4 w-full" />
              </div>
            ))}
          </div>
        ) : query.isError ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {query.error instanceof Error && query.error.message.length < 200
              ? query.error.message
              : "AI advice is temporarily unavailable."}{" "}
            The calculated suggestions above still work.
          </p>
        ) : !hasResult ? (
          <p className="text-sm text-muted-foreground">
            Click <span className="font-medium text-foreground">Get AI advice</span> for a written review of your subscriptions. Your email and Gmail content are never sent.
          </p>
        ) : query.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Gemini found nothing to add right now. That usually means your subscriptions look reasonable.</p>
        ) : (
          <>
            <ul className="space-y-3">
              {query.data.map((item) => {
                const name = findSubscription(overview, item.subscriptionId)?.subscription.name;
                return (
                  <li key={item.id} className="rounded-xl border p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-200">
                        {TYPE_LABEL[item.type] ?? "Advice"}
                      </span>
                      {name ? <span className="text-xs font-medium text-muted-foreground">{name}</span> : null}
                    </div>
                    <p className="mt-2 font-semibold">{item.title}</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.description}</p>
                    {item.alternativeName ? <p className="mt-1 text-xs text-muted-foreground">Alternative: {item.alternativeName}</p> : null}
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">Written by AI (Gemini) from your Subveris data. Double-check before you cancel anything.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
