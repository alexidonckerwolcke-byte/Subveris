import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, CalendarClock, CirclePlus, PencilLine, RefreshCw, ToggleLeft } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { formatDateLabel } from "@/lib/intelligence";

interface HistoryEvent {
  event_type: "created" | "price_change" | "billing_change" | "status_change" | "renamed";
  old_amount: number | null;
  new_amount: number | null;
  old_currency: string | null;
  new_currency: string | null;
  old_frequency: string | null;
  new_frequency: string | null;
  old_status: string | null;
  new_status: string | null;
  old_name: string | null;
  new_name: string | null;
  occurred_at: string;
}

interface HistoryResponse {
  subscription: { id: string; name: string; monthlyCost: number; currency: string };
  events: HistoryEvent[];
  lastUsageDate: string | null;
  schemaReady: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  unused: "Unused",
  "to-cancel": "To cancel",
  deleted: "Deleted",
  canceled: "Cancelled",
  cancelled: "Cancelled",
};

/** Timeline of everything that changed on one subscription: price, billing, status, name. */
export function SubscriptionHistoryDialog({ subscriptionId, name, open, onOpenChange }: { subscriptionId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { formatAmount } = useCurrency();
  const query = useQuery<HistoryResponse>({
    queryKey: ["/api/subscriptions", subscriptionId, "history"],
    enabled: open,
    queryFn: async () => (await apiRequest("GET", `/api/subscriptions/${subscriptionId}/history`)).json(),
  });

  const money = (amount: number | null, currency: string | null) => (amount === null ? "—" : formatAmount(Number(amount), (currency || "USD") as Currency));

  const describe = (event: HistoryEvent) => {
    switch (event.event_type) {
      case "created":
        return { Icon: CirclePlus, tone: "text-sky-600", title: "Added to Subveris", body: event.new_amount !== null ? `${money(event.new_amount, event.new_currency)} ${event.new_frequency ?? ""}`.trim() : "" };
      case "price_change": {
        const up = Number(event.new_amount) > Number(event.old_amount);
        const pct = Number(event.old_amount) > 0 ? ((Number(event.new_amount) - Number(event.old_amount)) / Number(event.old_amount)) * 100 : null;
        return {
          Icon: up ? ArrowUpRight : ArrowDownRight,
          tone: up ? "text-rose-600" : "text-emerald-600",
          title: up ? "Price went up" : "Price went down",
          body: `${money(event.old_amount, event.old_currency)} → ${money(event.new_amount, event.new_currency)}${pct !== null && Number.isFinite(pct) ? ` (${pct > 0 ? "+" : ""}${pct.toFixed(1)}%)` : ""}`,
        };
      }
      case "billing_change":
        return { Icon: RefreshCw, tone: "text-amber-600", title: "Billing period changed", body: `${event.old_frequency ?? "—"} → ${event.new_frequency ?? "—"}` };
      case "status_change":
        return { Icon: ToggleLeft, tone: "text-violet-600", title: "Status changed", body: `${STATUS_LABEL[event.old_status ?? ""] ?? event.old_status ?? "—"} → ${STATUS_LABEL[event.new_status ?? ""] ?? event.new_status ?? "—"}` };
      case "renamed":
        return { Icon: PencilLine, tone: "text-slate-600", title: "Renamed", body: `${event.old_name ?? "—"} → ${event.new_name ?? "—"}` };
      default:
        return { Icon: CalendarClock, tone: "text-slate-600", title: "Changed", body: "" };
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>History — {name}</DialogTitle>
          <DialogDescription>Every price, billing and status change Subveris has recorded.</DialogDescription>
        </DialogHeader>
        {query.isLoading ? (
          <div className="space-y-3"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        ) : query.isError || !query.data ? (
          <p className="text-sm text-rose-600">The history could not be loaded.</p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Last use recorded: {query.data.lastUsageDate ? formatDateLabel(query.data.lastUsageDate, { month: "short", day: "numeric", year: "numeric" }) : "none yet"}
            </p>
            {query.data.events.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                {query.data.schemaReady ? "No changes recorded yet. Changes appear here from now on." : "History tracking is still being set up."}
              </p>
            ) : (
              <ol className="relative space-y-4 border-l pl-6">
                {query.data.events.map((event, index) => {
                  const { Icon, tone, title, body } = describe(event);
                  return (
                    <li key={`${event.occurred_at}-${index}`} className="relative">
                      <span className="absolute -left-[34px] flex h-6 w-6 items-center justify-center rounded-full border bg-background">
                        <Icon className={`h-3.5 w-3.5 ${tone}`} aria-hidden="true" />
                      </span>
                      <p className="text-sm font-medium">{title}</p>
                      {body ? <p className="text-sm text-muted-foreground">{body}</p> : null}
                      <p className="text-xs text-muted-foreground">{formatDateLabel(event.occurred_at, { month: "short", day: "numeric", year: "numeric" })}</p>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
