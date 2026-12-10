import { AlertTriangle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { matchCatalogService } from "@shared/intelligence/catalog";

interface ExistingSubscription {
  id: string;
  name: string;
  amount: number | string;
  currency?: string | null;
  frequency?: string | null;
  status?: string | null;
  websiteDomain?: string | null;
  website_domain?: string | null;
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Shown under the service name while adding a subscription:
 * - recognises the service and offers its category and website (which turns on usage tracking)
 * - warns when the same service is already tracked, before a duplicate is created
 */
export function SubscriptionNameAssist({
  name,
  category,
  websiteDomain,
  existing,
  editingId,
  onApply,
}: {
  name: string;
  category: string;
  websiteDomain: string;
  existing: ExistingSubscription[];
  editingId?: string | null;
  onApply: (values: { category?: string; websiteDomain?: string }) => void;
}) {
  const { formatAmount } = useCurrency();
  const trimmed = name.trim();
  if (trimmed.length < 3) return null;

  const service = matchCatalogService(trimmed, websiteDomain || null);
  const ownName = normalize(trimmed);
  const duplicates = existing.filter((item) => {
    if (!item?.id || item.id === editingId) return false;
    if (["deleted", "canceled", "cancelled"].includes(String(item.status || "").toLowerCase())) return false;
    if (normalize(item.name) === ownName) return true;
    if (!service) return false;
    const other = matchCatalogService(item.name, item.websiteDomain || item.website_domain || null);
    return other?.id === service.id;
  });

  const suggestedDomain = service?.domains[0] ?? "";
  const canApplyCategory = Boolean(service && service.category !== category);
  const canApplyDomain = Boolean(service && suggestedDomain && !websiteDomain.trim());

  if (!duplicates.length && !canApplyCategory && !canApplyDomain) return null;

  return (
    <div className="space-y-2">
      {duplicates.length > 0 ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100" role="alert">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p>
            You already track{" "}
            {duplicates.slice(0, 2).map((item, index) => (
              <span key={item.id}>
                {index > 0 ? " and " : ""}
                <span className="font-semibold">{item.name}</span> ({formatAmount(Number(item.amount) || 0, (item.currency || "USD") as Currency)}/{item.frequency === "yearly" ? "yr" : item.frequency === "weekly" ? "wk" : item.frequency === "quarterly" ? "qtr" : "mo"})
              </span>
            ))}
            . Adding it again counts it twice — edit the existing one if the price or plan changed.
          </p>
        </div>
      ) : null}
      {service && (canApplyCategory || canApplyDomain) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 p-2.5 text-xs">
          <p className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            Recognised as <span className="font-semibold">{service.name}</span>
            {canApplyCategory ? <> · category {service.category.replace("-", " ")}</> : null}
            {canApplyDomain ? <> · website {suggestedDomain} (needed for usage tracking)</> : null}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => onApply({
              ...(canApplyCategory ? { category: service.category } : {}),
              ...(canApplyDomain ? { websiteDomain: suggestedDomain } : {}),
            })}
          >
            Use these
          </Button>
        </div>
      ) : null}
    </div>
  );
}
