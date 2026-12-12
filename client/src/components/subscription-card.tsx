import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreHorizontal,
  Play,
  Pause,
  Trash2,
  ExternalLink,
  TrendingDown,
  TrendingUp,
  ActivitySquare,
  Clock,
  Mail,
  CheckCircle2,
  History,
} from "lucide-react";
import { SubscriptionHistoryDialog } from "@/components/intelligence/subscription-history-dialog";
import { matchCatalogService } from "@shared/intelligence/catalog";
import { UsageLoggerModal } from "@/components/usage-logger-modal";
import { ScheduleCancellationReminderModal } from "@/components/schedule-cancellation-modal";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { PER_PAGE as PER_PAGE_CONST } from "@/lib/constants";
import type { Subscription, SubscriptionStatus } from "@shared/schema";
import { useFamilyDataMode } from "@/hooks/use-family-data";
import { getAccountMonthKey } from "@/lib/account-time-zone";
import { getCategoryIcon, getStatusColor, formatDate, isSubscriptionDeleted } from "@/lib/utils";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";

interface SubscriptionCardProps {
  subscription: Subscription;
  onStatusChange: (id: string, status: SubscriptionStatus) => void;
  isPremium?: boolean;
  onEdit?: (subscription: Subscription) => void;
  canManageSubscription?: boolean;
}

const cancellationGuideSlugs: Record<string, string> = {
  Netflix: "cancel-netflix",
  "Spotify Premium": "cancel-spotify",
  "Amazon Prime": "cancel-amazon-prime",
  "Disney Plus": "cancel-disney-plus",
  "YouTube Premium": "cancel-youtube-premium",
  "HBO Max": "cancel-hbo-max",
  "Tinder Gold": "cancel-tinder-gold",
  "LinkedIn Premium": "cancel-linkedin-premium",
  HelloFresh: "cancel-hellofresh",
  iCloud: "cancel-icloud",
  "Canva Pro": "cancel-canva-pro",
  "Microsoft 365": "cancel-microsoft-365",
  NordVPN: "cancel-nordvpn",
  "PlayStation Plus": "cancel-playstation-plus",
  "Xbox Game Pass": "cancel-xbox-game-pass",
  Audible: "cancel-audible",
  Readly: "cancel-readly",
  "Duolingo Plus": "cancel-duolingo",
  Viaplay: "cancel-viaplay",
  Adobe: "cancel-adobe",
};


export function invalidateAfterUsage(showFamilyData: boolean, familyGroupId?: string) {
  queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"] });
  queryClient.invalidateQueries({ queryKey: ["/api/subscriptions", PER_PAGE_CONST] });
  queryClient.invalidateQueries({ queryKey: ["/api/metrics"] });
  // always invalidate personal cost-per-use; if family mode also invalidate family query
  queryClient.invalidateQueries({ queryKey: ["/api/analysis/cost-per-use"] });
  if (showFamilyData && familyGroupId) {
    queryClient.invalidateQueries({ queryKey: [`/api/analysis/cost-per-use?familyGroupId=${familyGroupId}`] });
    // also refresh the cached family-data itself so computed analytics update
    queryClient.invalidateQueries({ queryKey: ["/api/family-groups", familyGroupId, "family-data"] });
  }
}

export function SubscriptionCard({
  subscription,
  onStatusChange,
  isPremium = false,
  onEdit,
  canManageSubscription: canManageSubscriptionOverride,
}: SubscriptionCardProps) {
  const { formatAmount } = useCurrency();
  const { user, getToken } = useAuth();
  const { toast } = useToast();
  const [usageModalOpen, setUsageModalOpen] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [isSendingReminder, setIsSendingReminder] = useState(false);
  const [isConfirmingCancellation, setIsConfirmingCancellation] = useState(false);
  
  const { familyGroupId, showFamilyData, isFamilyGroupOwner } = useFamilyDataMode();

  const isOwnedByCurrentUser = Boolean(
    user?.id &&
    (subscription.userId === user.id || (subscription as any).user_id === user.id)
  );
  
  // Allow management if:
  // 1. User owns the subscription, OR
  // 2. User is a family owner AND is viewing family data (member subscriptions in family mode)
  const canManageSubscription = isOwnedByCurrentUser
    || canManageSubscriptionOverride === true
    || (showFamilyData && isFamilyGroupOwner);

  const isDeletedSubscription = isSubscriptionDeleted(subscription);
  const effectiveStatus = isDeletedSubscription ? 'deleted' : subscription.status;
  // Recognise the service (e.g. "Spotify Family" → Spotify) for its guide and direct cancel link.
  const catalogService = matchCatalogService(subscription.name, subscription.websiteDomain || (subscription as any).website_domain || null);
  const cancellationGuideSlug = cancellationGuideSlugs[subscription.name] || catalogService?.guidePath?.replace(/^\//, "");
  const providerWebsiteUrl = subscription.websiteUrl || (subscription as any).website_url;
  const providerCancelUrl = catalogService?.cancellationUrl || null;
  const guideUrl = cancellationGuideSlug
    ? `/${cancellationGuideSlug}`
    : `/cancel-custom?name=${encodeURIComponent(subscription.name)}${providerWebsiteUrl ? `&url=${encodeURIComponent(providerWebsiteUrl)}` : ""}`;
  const [historyOpen, setHistoryOpen] = useState(false);

  const handleUsageUpdated = () => {
    invalidateAfterUsage(Boolean(showFamilyData), familyGroupId);
  };

  const handleScheduled = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"] });
    queryClient.invalidateQueries({ queryKey: ["/api/subscriptions", PER_PAGE_CONST] });
  };

  const handleSendReminder = async () => {
    setIsSendingReminder(true);
    try {
      const token = await getToken();
      const response = await fetch(
        `/api/subscriptions/${subscription.id}/send-cancellation-reminder`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to send reminder");
      }

      toast({
        title: "Reminder sent",
        description: `Cancellation reminder sent for ${subscription.name}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to send reminder",
        variant: "destructive",
      });
    } finally {
      setIsSendingReminder(false);
    }
  };

  const handleConfirmCancellation = async () => {
    setIsConfirmingCancellation(true);
    try {
      const token = await getToken();
      const response = await fetch(`/api/subscriptions/${subscription.id}/confirm-cancellation`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to confirm cancellation");

      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/metrics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/insights"] });
      queryClient.invalidateQueries({ queryKey: ["/api/analytics/monthly-savings"], exact: false });
      toast({
        title: "Cancellation recorded",
        description: `Estimated savings: ${formatAmount(data.confirmedSavings?.annual || 0, subscription.currency as Currency)} per year.`,
      });
    } catch (error) {
      toast({
        title: "Could not confirm cancellation",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsConfirmingCancellation(false);
    }
  };

  const CategoryIcon = getCategoryIcon(subscription.category);
  const statusColors = getStatusColor(subscription.status);
  
  const monthlyAmount = subscription.frequency === "yearly" 
    ? subscription.amount / 12 
    : subscription.frequency === "quarterly"
    ? subscription.amount / 3
    : subscription.frequency === "weekly"
    ? subscription.amount * 4
    : subscription.amount;

  const storedMonthlyUsageCount = Number(
    (subscription as any).monthlyUsageCount ?? (subscription as any).monthly_usage_count ?? 0
  );
  const usageMonth = String(
    (subscription as any).usageMonth ?? (subscription as any).usage_month ?? ""
  ).slice(0, 7);
  const currentUsageMonth = getAccountMonthKey();
  const monthlyUsageCount = usageMonth && usageMonth !== currentUsageMonth
    ? 0
    : storedMonthlyUsageCount;
  const costPerUse = monthlyUsageCount > 0 
    ? monthlyAmount / monthlyUsageCount
    : monthlyAmount;

  const valueRating = costPerUse <= 2 ? "excellent" : costPerUse <= 5 ? "good" : costPerUse <= 10 ? "fair" : "poor";
  const lastUsedAt = (subscription as any).lastUsedDate || (subscription as any).last_used_at;
  const activityLabel = (() => {
    if (!lastUsedAt) return "No usage recorded";
    const rawLastUsed = String(lastUsedAt).trim();
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawLastUsed);
    const lastUsed = dateOnlyMatch
      ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
      : new Date(rawLastUsed);
    if (Number.isNaN(lastUsed.getTime())) return "No usage recorded";

    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const lastUsedStart = new Date(lastUsed.getFullYear(), lastUsed.getMonth(), lastUsed.getDate());
    const daysSinceUse = Math.max(0, Math.round((todayStart.getTime() - lastUsedStart.getTime()) / 86400000));
    if (daysSinceUse === 0) return "Used today";
    if (daysSinceUse === 1) return "Used yesterday";
    return `Inactive for ${daysSinceUse} day${daysSinceUse === 1 ? "" : "s"}`;
  })();
  const isInactive = activityLabel.startsWith("Inactive") || activityLabel === "No usage recorded";

  return (
    <>
      <Card 
        className="hover-elevate group"
        data-testid={`subscription-card-${subscription.id}`}
      >
      <CardContent className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
              <CategoryIcon className="h-6 w-6 text-muted-foreground" />
            </div>
            <div>
              <h3 className="font-semibold">{subscription.name}</h3>
              <p className="text-sm text-muted-foreground capitalize">
                {subscription.category.replace("-", " ")}
              </p>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                data-testid={`subscription-menu-${subscription.id}`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {onEdit && canManageSubscription && !isDeletedSubscription && (
                <DropdownMenuItem
                  onClick={() => onEdit(subscription)}
                  data-testid={`action-edit-subscription-${subscription.id}`}
                >
                  Edit subscription
                </DropdownMenuItem>
              )}
              {guideUrl && !isDeletedSubscription && (
                <DropdownMenuItem
                  onClick={() => window.open(guideUrl, "_blank", "noopener,noreferrer")}
                  data-testid={`action-view-cancellation-guide-${subscription.id}`}
                >
                  <ExternalLink className="mr-2 h-4 w-4" />
                  View Cancellation Guide
                </DropdownMenuItem>
              )}
              {providerCancelUrl && !isDeletedSubscription && canManageSubscription && (
                <DropdownMenuItem
                  onClick={() => window.open(providerCancelUrl, "_blank", "noopener,noreferrer")}
                  data-testid={`action-provider-cancel-${subscription.id}`}
                >
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Cancel on {catalogService?.name}&apos;s site
                </DropdownMenuItem>
              )}
              {isOwnedByCurrentUser && (
                <DropdownMenuItem
                  onClick={() => setHistoryOpen(true)}
                  data-testid={`action-history-${subscription.id}`}
                >
                  <History className="mr-2 h-4 w-4" />
                  Price & status history
                </DropdownMenuItem>
              )}
              {canManageSubscription ? (
                <>
                  {!isDeletedSubscription && (
                    <DropdownMenuItem
                      onClick={() => setUsageModalOpen(true)}
                      data-testid={`action-log-usage-${subscription.id}`}
                    >
                      <ActivitySquare className="mr-2 h-4 w-4" />
                      Log Usage
                    </DropdownMenuItem>
                  )}
                  {isDeletedSubscription && (
                    <DropdownMenuItem disabled>
                      <ActivitySquare className="mr-2 h-4 w-4" />
                      Log Usage (deleted)
                    </DropdownMenuItem>
                  )}
                  {isPremium && !subscription.scheduledCancellationDate && (
                    <DropdownMenuItem
                      onClick={() => setScheduleModalOpen(true)}
                      data-testid={`action-schedule-cancel-${subscription.id}`}
                    >
                      <Clock className="mr-2 h-4 w-4" />
                      Schedule Cancellation
                    </DropdownMenuItem>
                  )}
                  {subscription.scheduledCancellationDate && (
                    <DropdownMenuItem
                      onClick={handleSendReminder}
                      disabled={isSendingReminder}
                      data-testid={`action-send-reminder-${subscription.id}`}
                    >
                      <Mail className="mr-2 h-4 w-4" />
                      {isSendingReminder ? "Sending..." : "Send Reminder Email"}
                    </DropdownMenuItem>
                  )}
                  {canManageSubscription && (effectiveStatus === "to-cancel" || effectiveStatus === "cancelling") && (
                    <DropdownMenuItem
                      onClick={handleConfirmCancellation}
                      disabled={isConfirmingCancellation}
                      data-testid={`action-confirm-cancellation-${subscription.id}`}
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      {isConfirmingCancellation ? "Recording..." : "Confirm Cancellation Complete"}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  {effectiveStatus !== "active" && (
                    <DropdownMenuItem
                      onClick={() => onStatusChange(subscription.id, "active")}
                      data-testid={`action-activate-${subscription.id}`}
                    >
                      <Play className="mr-2 h-4 w-4" />
                      Mark as Active
                    </DropdownMenuItem>
                  )}
                  {effectiveStatus !== "unused" && (
                    <DropdownMenuItem
                      onClick={() => onStatusChange(subscription.id, "unused")}
                      data-testid={`action-unused-${subscription.id}`}
                    >
                      <Pause className="mr-2 h-4 w-4" />
                      Mark as Unused
                    </DropdownMenuItem>
                  )}
                  {effectiveStatus !== "to-cancel" && (
                    <DropdownMenuItem
                      onClick={() => onStatusChange(subscription.id, "to-cancel")}
                      data-testid={`action-cancel-${subscription.id}`}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Mark to Cancel
                    </DropdownMenuItem>
                  )}
                  {!isDeletedSubscription && (
                    <DropdownMenuItem
                      onClick={() => onStatusChange(subscription.id, "deleted")}
                      data-testid={`action-mark-deleted-${subscription.id}`}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Mark as Deleted
                    </DropdownMenuItem>
                  )}
                </>
              ) : (
                <DropdownMenuItem disabled>
                  <Trash2 className="mr-2 h-4 w-4" />
                  View only: only the subscription owner can update status
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="mt-4 flex items-end justify-between">
          <div>
            <div className="text-2xl font-bold">
              {formatAmount(subscription.amount, subscription.currency as Currency)}
              <span className="text-sm font-normal text-muted-foreground">
                /{subscription.frequency === "yearly" ? "yr" : subscription.frequency === "monthly" ? "mo" : subscription.frequency === "quarterly" ? "qtr" : "wk"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Next billing: {
                (() => {
                  const raw = (subscription as any).nextBillingDate || (subscription as any).next_billing_at || (subscription as any).next_billing_date;
                  if (!raw) return '—';
                  const formatted = formatDate(raw);
                  return formatted || '—';
                })()
              }
            </p>
            <p className={`text-xs mt-1 font-medium ${isInactive ? "text-chart-5" : "text-chart-2"}`}>
              Activity: {activityLabel}
            </p>
            {subscription.scheduledCancellationDate && (
              <p className="text-xs text-chart-5 mt-1 font-medium">
                Scheduled to cancel: {
                  (() => {
                    const raw = (subscription as any).scheduledCancellationDate || (subscription as any).scheduled_cancellation_date;
                    if (!raw) return '—';
                    const d = new Date(raw);
                    if (!isNaN(d.getTime())) return d.toLocaleDateString();
                    try {
                      const dateOnly = typeof raw === 'string' ? raw.split('T')[0] : null;
                      if (dateOnly) {
                        const d2 = new Date(dateOnly);
                        if (!isNaN(d2.getTime())) return d2.toLocaleDateString();
                      }
                    } catch (e) {}
                    return '—';
                  })()
                }
              </p>
            )}
            {isDeletedSubscription && (
              <p className="text-xs text-muted-foreground mt-2">
                This subscription is marked deleted and is automatically removed on the first day of the next month.
              </p>
            )}
          </div>
          <Badge className={statusColors}>
            {effectiveStatus === "to-cancel" ? "To Cancel" : effectiveStatus === "deleted" ? "Deleted" : effectiveStatus.charAt(0).toUpperCase() + effectiveStatus.slice(1)}
          </Badge>
        </div>

        <div className="mt-4 pt-4 border-t border-border">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="text-muted-foreground">Active days:</span>
              <span className="font-medium">{monthlyUsageCount} this month</span>
            </div>
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="text-muted-foreground">Cost/active day:</span>
              <span className={`font-medium tabular-nums ${
                valueRating === "excellent" || valueRating === "good" 
                  ? "text-chart-2" 
                  : valueRating === "fair" 
                  ? "text-chart-4" 
                  : "text-chart-5"
              }`}>
                {formatAmount(costPerUse, subscription.currency as Currency)}
              </span>
              {valueRating === "poor" && (
                <TrendingDown className="h-3 w-3 text-chart-5" />
              )}
              {(valueRating === "excellent" || valueRating === "good") && (
                <TrendingUp className="h-3 w-3 text-chart-2" />
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
    {historyOpen ? (
      <SubscriptionHistoryDialog subscriptionId={subscription.id} name={subscription.name} open={historyOpen} onOpenChange={setHistoryOpen} />
    ) : null}
    <UsageLoggerModal
      subscription={subscription}
      isOpen={usageModalOpen}
      onOpenChange={setUsageModalOpen}
      onUsageUpdated={handleUsageUpdated}
    />
    <ScheduleCancellationReminderModal
      subscription={subscription}
      isOpen={scheduleModalOpen}
      onOpenChange={setScheduleModalOpen}
      onScheduled={handleScheduled}
    />
    </>
  );
}
