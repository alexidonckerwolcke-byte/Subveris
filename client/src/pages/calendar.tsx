import { SubscriptionCalendar } from "@/components/subscription-calendar";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useFamilyDataMode } from "@/hooks/use-family-data";
import type { Subscription, CalendarEvent } from "@shared/schema";
import { useMemo } from "react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api";
import { apiRequest } from "@/lib/queryClient";
import { getVisibleFamilySubscriptions, isSubscriptionOwnedByUser } from "@/lib/family-data";
import { dedupeById, isSubscriptionDeleted } from "@/lib/utils";
import { accountTodayKey, addDaysToKey, buildRenewalEvents } from "@/lib/renewal-calendar";

export default function Calendar() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { familyGroupId, showFamilyData } = useFamilyDataMode();

  // Personal subscriptions (always load)
  const { data: personalSubscriptions = [] } = useQuery<Subscription[]>({
    queryKey: ["/api/subscriptions"],
    queryFn: async () => {
      const res = await apiFetch("/api/subscriptions");
      if (!res.ok) throw new Error("Failed to fetch subscriptions");
      return res.json();
    },
  });

  // Family data (load if in family group)
  const { data: familyData } = useQuery<any>({
    queryKey: ["/api/family-groups", familyGroupId, "family-data"],
    enabled: !!familyGroupId,
  });

  // Build the subscriptions list. For family mode include the current user's
  // personal subscriptions plus any visible family subscriptions.
  let subscriptions: Subscription[] = personalSubscriptions;
  if (showFamilyData && familyData) {
    const visibleFamilySubscriptions = getVisibleFamilySubscriptions(familyData, user?.id);
    subscriptions = dedupeById([...personalSubscriptions, ...visibleFamilySubscriptions]);
  }

  // Normalize subscription objects to ensure `nextBillingDate` is available
  subscriptions = subscriptions.filter((s: any) =>
    s && !isSubscriptionDeleted(s) && s.isDetected !== true && s.is_detected !== true
  ).map((s: any) => {
    if (!s) return s;
    const nextBillingDate = s.nextBillingDate || s.next_billing_date || s.next_billing_at || s.next_billing || s.next_billingDate || null;
    return {
      ...s,
      nextBillingDate,
    } as Subscription;
  });

  // Deduplicate subscriptions by id before generating calendar events to avoid
  // duplicate renewal event IDs when the same subscription appears twice.
  subscriptions = dedupeById(subscriptions);

  // Personal calendar events (always load)
  const { data: personalCalendarEvents = [] } = useQuery<CalendarEvent[]>({
    queryKey: ["/api/calendar-events"],
    queryFn: async () => {
      const res = await apiFetch("/api/calendar-events");
      if (!res.ok) throw new Error("Failed to fetch calendar events");
      return res.json();
    },
  });

  const approvedSubscriptionIds = new Set(subscriptions.map((subscription) => String(subscription.id)));
  const calendarEvents = personalCalendarEvents.filter((event) =>
    !event.subscriptionId || approvedSubscriptionIds.has(String(event.subscriptionId))
  );

  // Update renewal date for a subscription
  const updateRenewalDateMutation = useMutation({
    mutationFn: async ({ subscriptionId, newDate, autoAdvanced }: { subscriptionId: string; newDate: string; autoAdvanced?: boolean }) => {
      const body: any = { nextBillingDate: newDate };
      if (autoAdvanced) body.autoAdvanced = true;
      const res = await apiRequest("PATCH", `/api/subscriptions/${subscriptionId}`, body);
      return res.json();
    },
    // Optimistic update so UI reflects change immediately
    onMutate: async ({ subscriptionId, newDate }: { subscriptionId: string; newDate: string; autoAdvanced?: boolean }) => {
      await queryClient.cancelQueries({ queryKey: ["/api/subscriptions"] });
      const previous = queryClient.getQueryData<Subscription[]>(["/api/subscriptions"]);
      queryClient.setQueryData(["/api/subscriptions"], (old?: Subscription[]) => {
        if (!old) return old;
        return old.map(s => s.id === subscriptionId ? { ...s, nextBillingDate: newDate } : s);
      });
      return { previous };
    },
    onError: (err, variables, context: any) => {
      console.error('[calendar] update error', err);
      if (context?.previous) {
        queryClient.setQueryData(["/api/subscriptions"], context.previous);
      }
    },
    onSuccess: () => {
      // invalidate both normal and paginated subscriptions queries
      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"], exact: false });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar-events"] });
      // Also invalidate family-data if we're viewing a family group so shared
      // member subscriptions reflect the updated renewal date.
      if (familyGroupId) {
        queryClient.invalidateQueries({ queryKey: ["/api/family-groups", familyGroupId, "family-data"] });
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"], exact: false });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar-events"] });
    },
  });

  // Past renewal dates are moved forward by the server whenever subscriptions
  // load, and the calendar draws every charge on each subscription's own
  // schedule, so nothing here needs to write dates on page open.
  const upcomingRenewalCount = useMemo(() => {
    const todayKey = accountTodayKey();
    return buildRenewalEvents(subscriptions, todayKey, addDaysToKey(todayKey, 29)).length;
  }, [subscriptions]);

  const handleRenewalDateChange = (subscriptionId: string, newDate: string) => {
    updateRenewalDateMutation.mutate({ subscriptionId, newDate });
  };

  return (
    <div className="flex-1 space-y-4 p-4 md:p-8 pt-6">
      <div className="flex items-center justify-between space-y-2">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Renewal Calendar</h1>
          <p className="text-muted-foreground">Every upcoming charge, by date.</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Upcoming renewals</p>
          <p className="mt-4 text-4xl font-bold">{upcomingRenewalCount}</p>
          <p className="mt-2 text-sm text-muted-foreground">Charges in the next 30 days</p>
        </div>
        <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Subscriptions visible</p>
          <p className="mt-4 text-4xl font-bold">{subscriptions.length}</p>
          <p className="mt-2 text-sm text-muted-foreground">Total active and visible subscriptions</p>
        </div>
      </div>

      <SubscriptionCalendar
        subscriptions={subscriptions}
        calendarEvents={calendarEvents}
        onRenewalDateChange={handleRenewalDateChange}
        canEditSubscription={(subscription) => isSubscriptionOwnedByUser(subscription, user?.id)}
      />
    </div>
  );
}
