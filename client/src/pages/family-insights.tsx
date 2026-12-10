import { Link } from "wouter";
import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, EyeOff, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useSubscription } from "@/lib/subscription-context";
import { useFamilyDataMode } from "@/hooks/use-family-data";
import { cn } from "@/lib/utils";
import type { FamilyIntelligence } from "@/lib/intelligence";
import { EmptyState, FeatureHeader, FeaturePlanGate, LoadError, PageSkeleton } from "@/components/intelligence/feature-ui";

type FamilyInsightsResponse = FamilyIntelligence & { groupName: string; isOwner: boolean; schemaReady: boolean };

export default function FamilyInsightsPage() {
  const { familyGroupId } = useFamilyDataMode();
  const isLoading = useIsFetching({ queryKey: ["/api/family-groups"] }) > 0;
  const { tier } = useSubscription();

  return (
    <div className="flex-1 overflow-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 md:p-8">
        <FeatureHeader id="family" />
        {familyGroupId ? (
          <FamilyContent familyGroupId={familyGroupId} />
        ) : isLoading ? (
          <PageSkeleton />
        ) : tier === "family" ? (
          <EmptyState
            id="family"
            title="Create your family group first"
            body="Invite the people you share subscriptions with. Family Insights then shows your household's spend, duplicates and family-plan savings."
            action={<Button asChild><Link href="/family-sharing">Set up Family Sharing</Link></Button>}
          />
        ) : (
          <FeaturePlanGate
            id="family"
            unlocks={[
              "Total family spend and the share of each member",
              "Duplicate subscriptions across the household",
              "Family plans that are cheaper than separate accounts",
              "Privacy controls for what each member shares",
            ]}
          >
            {null}
          </FeaturePlanGate>
        )}
      </div>
    </div>
  );
}

function FamilyContent({ familyGroupId }: { familyGroupId: string }) {
  const { formatAmount } = useCurrency();
  const query = useQuery<FamilyInsightsResponse>({
    queryKey: ["/api/intelligence/family", familyGroupId],
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/intelligence/family?familyGroupId=${encodeURIComponent(familyGroupId)}`);
      return response.json();
    },
  });

  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !query.data) return <LoadError onRetry={() => query.refetch()} />;
  const data = query.data;
  const maxMember = Math.max(1, ...data.members.map((member) => member.monthlyUSD));

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Family totals">
        <div className="rounded-2xl bg-rose-600 p-4 text-white shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-rose-100">{data.groupName || "Family"} pays</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{formatAmount(data.totals.monthlyUSD)}/mo</p>
          <p className="text-xs text-rose-100">{formatAmount(data.totals.annualUSD)} per year</p>
        </div>
        <Stat label="Subscriptions" value={String(data.totals.subscriptionCount)} detail={`across ${data.totals.memberCount} members`} />
        <Stat label="Used in 30 days" value={`${data.totals.usedLast30Count} of ${data.totals.subscriptionCount}`} detail="by anyone in the family" />
        <Stat label="Family could save" value={`${formatAmount(data.savings.potentialMonthlyUSD)}/mo`} detail={`${formatAmount(data.savings.potentialAnnualUSD)} per year`} />
      </section>

      {data.hiddenMemberCount > 0 ? (
        <p className="flex items-center gap-2 rounded-2xl border bg-muted/40 p-3 text-sm text-muted-foreground">
          <EyeOff className="h-4 w-4" aria-hidden="true" />
          {data.hiddenMemberCount} member{data.hiddenMemberCount === 1 ? " keeps" : "s keep"} their subscriptions private. Totals only include what is shared.
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">Spend per member</CardTitle>
            <p className="text-sm text-muted-foreground">Monthly cost of the subscriptions each person pays for.</p>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {data.members.map((member) => (
                <li key={member.userId}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      {member.label}
                      {member.role === "owner" ? <span className="text-xs text-muted-foreground">(owner)</span> : null}
                    </span>
                    <span className="tabular-nums">
                      {member.sharesSubscriptions || member.isViewer ? `${formatAmount(member.monthlyUSD)}/mo · ${member.subscriptionCount}` : "Private"}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                    {member.sharesSubscriptions || member.isViewer ? <div className="h-full rounded-full bg-rose-500" style={{ width: `${(member.monthlyUSD / maxMember) * 100}%` }} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">Duplicates and family plans</CardTitle>
            <p className="text-sm text-muted-foreground">Services several of you pay for separately.</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.duplicates.length === 0 && data.familyPlanSuggestions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No duplicate subscriptions in your family.</p>
            ) : null}
            {data.duplicates.map((duplicate) => (
              <div key={duplicate.key} className="rounded-xl border border-rose-200 p-3 dark:border-rose-900">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 font-semibold"><Copy className="h-4 w-4 text-rose-600" aria-hidden="true" />{duplicate.serviceName}</p>
                    <p className="text-xs text-muted-foreground">Paid by {duplicate.members.join(", ")} · {formatAmount(duplicate.combinedMonthlyUSD)}/mo together</p>
                  </div>
                  {duplicate.monthlySavingsUSD > 0 ? <span className="shrink-0 font-semibold text-emerald-700 dark:text-emerald-300">−{formatAmount(duplicate.monthlySavingsUSD)}/mo</span> : null}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{duplicate.recommendation}</p>
              </div>
            ))}
            {data.familyPlanSuggestions
              .filter((suggestion) => !data.duplicates.some((duplicate) => duplicate.key.replace(/^family-duplicate:/, "") === suggestion.key.replace(/^family-plan:/, "")))
              .map((suggestion) => (
                <div key={suggestion.key} className="rounded-xl border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-semibold">{suggestion.serviceName} → {suggestion.planName}</p>
                    <span className="shrink-0 font-semibold text-emerald-700 dark:text-emerald-300">−{formatAmount(suggestion.monthlySavingsUSD)}/mo</span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{suggestion.reason}</p>
                </div>
              ))}
          </CardContent>
        </Card>
      </div>

      <Card className="rounded-2xl">
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">Who uses what</CardTitle>
          <p className="text-sm text-muted-foreground">Active days in the last 30 days for each family subscription. Members who keep their usage private show as “private”.</p>
        </CardHeader>
        <CardContent>
          {data.subscriptions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No shared subscriptions yet.</p>
          ) : (
            <ul className="divide-y">
              {data.subscriptions.map((sub) => (
                <li key={sub.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{sub.name}</p>
                    <p className="text-xs text-muted-foreground">{sub.ownerLabel} · {formatAmount(sub.monthlyCost, sub.currency as Currency)}/mo</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sub.usage.map((entry) => (
                      <span
                        key={entry.label}
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs",
                          entry.private ? "bg-muted text-muted-foreground" : entry.activeDays30 ? "bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200" : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-200",
                        )}
                      >
                        {entry.label}: {entry.private ? "private" : entry.activeDays30 === null ? "no data" : `${entry.activeDays30} days`}
                      </span>
                    ))}
                    {sub.usageStatus === "unused" ? <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white">Nobody used it</span> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {data.unused.length > 0 ? (
        <Card className="rounded-2xl border-rose-200 dark:border-rose-900">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">Unused across the family</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {data.unused.map((item) => (
                <li key={item.subscriptionId} className="flex items-center justify-between gap-3 py-2.5">
                  <div>
                    <p className="font-medium">{item.name} <span className="text-xs font-normal text-muted-foreground">· {item.ownerLabel}</span></p>
                    <p className="text-xs text-muted-foreground">{item.reason}</p>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">{formatAmount(item.monthlyUSD)}/mo</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <FamilyPrivacyCard />
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-rose-200 bg-card p-4 shadow-sm dark:border-rose-900">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-rose-700 dark:text-rose-300">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

export function FamilyPrivacyCard() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const query = useQuery<{ shareSubscriptions: boolean; shareUsage: boolean }>({
    queryKey: ["/api/account/family-privacy"],
    queryFn: async () => (await apiRequest("GET", "/api/account/family-privacy")).json(),
  });
  const save = useMutation({
    mutationFn: async (next: { shareSubscriptions: boolean; shareUsage: boolean }) =>
      (await apiRequest("PATCH", "/api/account/family-privacy", next)).json(),
    onSuccess: (data) => {
      queryClient.setQueryData(["/api/account/family-privacy"], data);
      void queryClient.invalidateQueries({ queryKey: ["/api/intelligence/family"] });
      toast({ title: "Privacy saved" });
    },
    onError: (error) => toast({ title: "Could not save", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" }),
  });
  const value = query.data ?? { shareSubscriptions: true, shareUsage: true };

  return (
    <Card className="rounded-2xl" id="family-privacy">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-4 w-4 text-rose-600" aria-hidden="true" />What you share with your family</CardTitle>
        <p className="text-sm text-muted-foreground">Subscriptions you explicitly share with the family are always visible to them.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="share-subscriptions" className="flex flex-col gap-0.5">
            <span>Show my own subscriptions in Family Insights</span>
            <span className="text-xs font-normal text-muted-foreground">Off: family totals only include subscriptions you shared.</span>
          </Label>
          <Switch
            id="share-subscriptions"
            checked={value.shareSubscriptions}
            disabled={query.isLoading || save.isPending}
            onCheckedChange={(checked) => save.mutate({ ...value, shareSubscriptions: checked })}
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="share-usage" className="flex flex-col gap-0.5">
            <span>Show how often I use shared subscriptions</span>
            <span className="text-xs font-normal text-muted-foreground">Off: your usage shows as “private”.</span>
          </Label>
          <Switch
            id="share-usage"
            checked={value.shareUsage}
            disabled={query.isLoading || save.isPending}
            onCheckedChange={(checked) => save.mutate({ ...value, shareUsage: checked })}
          />
        </div>
      </CardContent>
    </Card>
  );
}
