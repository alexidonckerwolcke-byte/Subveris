import { useState, useMemo, useEffect, useRef } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { useSubscription } from "@/lib/subscription-context";
import { useFamilyDataMode } from "@/hooks/use-family-data";
import { useCurrency } from "@/lib/currency-context";
import { getVisibleFamilySubscriptions } from "@/lib/family-data";
import { isSubscriptionDeleted } from "@/lib/utils";
import { useQuery, useMutation, useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { SubscriptionCard } from "@/components/subscription-card";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { PER_PAGE } from "@/lib/constants";
import { useToast } from "@/hooks/use-toast";
import { Lock, Plus, Search, Filter } from "lucide-react";
import type { Subscription, SubscriptionStatus, SubscriptionCategory, BillingFrequency } from "@shared/schema";
import { useForm, type Resolver } from "react-hook-form";
import { SubscriptionNameAssist } from "@/components/intelligence/subscription-name-assist";
import { z } from "zod";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";

const addSubscriptionSchema = z.object({
  name: z.string().min(1, "Name is required"),
  category: z.string().min(1, "Category is required"),
  amount: z.string().min(1, "Amount is required").transform((val) => parseFloat(val)),
  frequency: z.string().min(1, "Frequency is required"),
  nextBillingDate: z.string().min(1, "Next billing date is required"),
  websiteDomain: z.string().optional(), // e.g., "netflix.com", "spotify.com"
  websiteUrl: z.string().url("Enter a valid URL").optional().or(z.literal("")),
});

type AddSubscriptionForm = z.infer<typeof addSubscriptionSchema>;

// Validates with zod 4 directly. @hookform/resolvers 3.x only understands
// zod 3 errors and throws on zod 4 ones, which left the form silent when a
// field was missing.
const addSubscriptionResolver: Resolver<AddSubscriptionForm> = async (values) => {
  const result = addSubscriptionSchema.safeParse(values);
  if (result.success) return { values: result.data, errors: {} };
  const errors: Record<string, { type: string; message: string }> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? "root");
    if (!errors[field]) errors[field] = { type: issue.code, message: issue.message };
  }
  return { values: {}, errors: errors as any };
};

export default function Subscriptions() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { currency } = useCurrency();
  const { limits, tier } = useSubscription();
  const { familyGroupId, showFamilyData } = useFamilyDataMode();
  const subscriptionSourceKey = `${showFamilyData}:${familyGroupId || ""}`;
  const previousSubscriptionSourceKey = useRef(subscriptionSourceKey);
  const [location, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [firstRunAdd, setFirstRunAdd] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<Subscription | null>(null);
  const [isSubmittingLocal, setIsSubmittingLocal] = useState(false);
  const [currentTab, setCurrentTab] = useState<string>("all");
  const submissionInFlightRef = useRef<boolean>(false);  // Track if submission is in progress

  // pagination state for personal subscriptions
  // PER_PAGE constant is imported from shared constants above.

  // Declare form early so it can be used in useEffect
  const form = useForm<AddSubscriptionForm>({
    resolver: addSubscriptionResolver,
    defaultValues: {
      name: "",
      category: "",
      amount: "" as any,
      frequency: "monthly",
      nextBillingDate: new Date().toISOString().split("T")[0],
      websiteUrl: "",
    },
  });

  // wouter's location has no query string; read it with useSearch.
  const search = useSearch();
  const tabFromUrl = useMemo(() => {
    const params = new URLSearchParams(search);
    return params.get("tab") || "all";
  }, [search]);

  useEffect(() => {
    setCurrentTab(tabFromUrl);
  }, [tabFromUrl]);

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get("onboarding") !== "add") return;

    setFirstRunAdd(true);
    setDialogOpen(true);
    setLocation("/subscriptions", { replace: true });
  }, [search, setLocation]);

  // Ensure form is cleared when dialog closes to prevent accidental resubmissions
  useEffect(() => {
    if (!dialogOpen) {
      // Clear form and submission flag when dialog closes
      form.reset();
      submissionInFlightRef.current = false;
      console.log('[Subscriptions] Dialog closed, form cleared and submission flag reset');
    }
  }, [dialogOpen]);

  // Only purge paginated cache when the data source changes.
  // Search and category filtering happen client-side, so they should not force a new server fetch.
  useEffect(() => {
    if (previousSubscriptionSourceKey.current === subscriptionSourceKey) return;
    previousSubscriptionSourceKey.current = subscriptionSourceKey;
    queryClient.removeQueries({ queryKey: ["/api/subscriptions", PER_PAGE] });
  }, [queryClient, subscriptionSourceKey]);

  // Personal subscriptions (paginated)
  interface SubscriptionsPage {
    items: Subscription[];
    total: number;
  }

  const {
    data: personalSubscriptionPages,
    isLoading: personalLoading,
    isFetchingNextPage,
    fetchNextPage,
    hasNextPage,
  } = useInfiniteQuery<SubscriptionsPage, Error, InfiniteData<SubscriptionsPage>, [string, number]>({
    queryKey: ["/api/subscriptions", PER_PAGE],
    initialPageParam: 1,
    queryFn: async ({ pageParam = 1 }) => {
      const res = await apiRequest("GET", `/api/subscriptions?page=${pageParam}&perPage=${PER_PAGE}&excludeDetected=true`);
      const items: Subscription[] = await res.json();
      const total = parseInt(res.headers.get("x-total-count") || "0", 10);
      return { items, total };
    },
    getNextPageParam: (lastPage, allPages) => {
      // if there are more items beyond what we've already loaded
      const alreadyLoaded = allPages.reduce((sum, p) => sum + p.items.length, 0);
      if (alreadyLoaded < lastPage.total) {
        return allPages.length + 1;
      }
      return undefined;
    },
  });

  // flatten pages into a single array for rendering
  const personalSubscriptions = useMemo(() => {
    if (!personalSubscriptionPages) return [] as Subscription[];
    return personalSubscriptionPages.pages.flatMap(p => p.items);
  }, [personalSubscriptionPages]);

  // Family subscriptions
  const { data: familyData, isLoading: familyLoading } = useQuery<any>({
    queryKey: ["/api/family-groups", familyGroupId, "family-data"],
    enabled: !!familyGroupId,
    refetchInterval: false,
    queryFn: async () => {
      if (!familyGroupId) return null;
      const response = await apiRequest('GET', `/api/family-groups/${familyGroupId}/family-data`);
      return response.json();
    },
  });

  // Use family subscriptions if enabled, otherwise personal (paginated)
  const rawSubscriptions = showFamilyData ? getVisibleFamilySubscriptions(familyData, user?.id) : personalSubscriptions;

  // dedupe subscriptions by id to avoid duplicate-key warnings and duplicated UI items
  const subscriptions = useMemo(() => {
    if (!rawSubscriptions) return [] as Subscription[];
    const map = new Map<string, Subscription>();
    for (const s of rawSubscriptions) {
      if (!s || !s.id) continue;
      if ((s as any).isDetected === true || (s as any).is_detected === true) continue;
      if (!map.has(s.id)) map.set(s.id, s);
    }
    const result = Array.from(map.values());
    
    // Debug logging - show ALL fields for first subscription
    if (result.length > 0) {
      console.log('[Subscriptions] First subscription object - ALL FIELDS:', {
        ...result[0],
        allKeys: Object.keys(result[0]),
      });
    }
    
    console.log('[Subscriptions] Subscriptions loaded:', {
      count: result.length,
      subscriptions: result.map(s => ({
        id: s.id,
        name: s.name,
        nextBillingDate: s.nextBillingDate,
        status: s.status,
      })),
    });
    
    return result;
  }, [rawSubscriptions, showFamilyData]);

  const totalSubscriptionCount = subscriptions.length;
  const activeSubscriptionCount = subscriptions.filter((s) => s.status === "active").length;
  const unusedSubscriptionCount = subscriptions.filter((s) => s.status === "unused").length;
  const toCancelSubscriptionCount = subscriptions.filter((s) => s.status === "to-cancel").length;
  const listModeLabel = showFamilyData ? "Family view" : "Personal view";

  const isLoading = showFamilyData ? familyLoading : personalLoading;

  const addMutation = useMutation({
    mutationFn: async (data: AddSubscriptionForm) => {
      if (!user?.id) {
        throw new Error("User not authenticated");
      }
      console.log('[Subscriptions] Starting subscription creation', { name: data.name, amount: data.amount, currency });
      const res = await apiRequest("POST", "/api/subscriptions", {
        ...data,
        currency,
        status: "active",
        usageCount: 0,
        isDetected: false,
      });
      return res.json();
    },
    onSuccess: () => {
      console.log('[Subscriptions] Subscription created successfully, clearing submission flag');
      submissionInFlightRef.current = false;
      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"] });
      // also invalidate paginated queries
      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions", PER_PAGE] });
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups"] });
      if (familyGroupId) {
        queryClient.invalidateQueries({ queryKey: ["/api/family-groups", familyGroupId, "family-data"] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/metrics"] });
      // refresh cost-per-use analytics for both personal and family views
      queryClient.invalidateQueries({ queryKey: ["/api/analysis/cost-per-use"] });
      if (showFamilyData && familyGroupId) {
        queryClient.invalidateQueries({ queryKey: [`/api/analysis/cost-per-use?familyGroupId=${familyGroupId}`] });
      }
      setDialogOpen(false);
      setFirstRunAdd(false);
      form.reset();
      toast({
        title: "Subscription added",
        description: "Your subscription has been added successfully.",
      });
    },
    onError: (error) => {
      console.error('[Subscriptions] Subscription creation failed:', error);
      submissionInFlightRef.current = false;
      toast({
        title: "Error",
        description: `Failed to add subscription: ${error instanceof Error ? error.message : "Unknown error"}`,
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (data: AddSubscriptionForm) => {
      if (!editingSubscription) throw new Error("No subscription selected");
      const res = await apiRequest("PATCH", `/api/subscriptions/${editingSubscription.id}`, {
        name: data.name.trim(),
        category: data.category,
        amount: data.amount,
        frequency: data.frequency,
        nextBillingDate: data.nextBillingDate,
        websiteDomain: data.websiteDomain?.trim() || null,
        websiteUrl: data.websiteUrl?.trim() || null,
        currency,
      });
      return res.json();
    },
    onSuccess: (updatedSubscription) => {
      queryClient.setQueryData<InfiniteData<SubscriptionsPage>>(["/api/subscriptions", PER_PAGE], (current) => {
        if (!current) return current;
        return {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            items: page.items.map((subscription) => subscription.id === updatedSubscription.id ? updatedSubscription : subscription),
          })),
        };
      });
      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/subscriptions", PER_PAGE] });
      queryClient.invalidateQueries({ queryKey: ["/api/metrics"] });
      if (familyGroupId) queryClient.invalidateQueries({ queryKey: ["/api/family-groups", familyGroupId, "family-data"] });
      setDialogOpen(false);
      setEditingSubscription(null);
      toast({ title: "Subscription updated", description: "Your subscription details have been saved." });
    },
    onError: (error) => toast({ title: "Error", description: `Failed to update subscription: ${error instanceof Error ? error.message : "Unknown error"}`, variant: "destructive" }),
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: SubscriptionStatus }) => {
      console.log(`[Subscriptions] Updating subscription ${id} status to ${status}`);
      const res = await apiRequest("PATCH", `/api/subscriptions/${id}/status`, { status });
      return res.json();
    },
    onSuccess: () => {
      console.log("[Subscriptions] Status update succeeded, refetching all caches");
      queryClient.refetchQueries({ queryKey: ["/api/subscriptions", PER_PAGE] });
      if (familyGroupId) {
        queryClient.invalidateQueries({ queryKey: ["/api/family-groups", familyGroupId, "family-data"] });
      }
      queryClient.refetchQueries({ queryKey: ["/api/metrics"] });
      queryClient.refetchQueries({ queryKey: ["/api/insights"] });
      queryClient.refetchQueries({ queryKey: ["/api/insights/behavioral"] });
      queryClient.refetchQueries({ queryKey: ["/api/analysis/cost-per-use"] });
      if (showFamilyData && familyGroupId) {
        queryClient.refetchQueries({ queryKey: [`/api/analysis/cost-per-use?familyGroupId=${familyGroupId}`] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/analytics/monthly-savings"], exact: false });
      queryClient.refetchQueries({ queryKey: ["/api/spending/monthly"] });
      queryClient.refetchQueries({ queryKey: ["/api/spending/category"] });
      queryClient.refetchQueries({ queryKey: ["/api/recommendations"] });
      toast({
        title: "Status updated",
        description: "Subscription status has been updated.",
      });
    },
    onError: (error) => {
      console.error("[Subscriptions] Status update failed:", error);
      toast({
        title: "Error",
        description: `Failed to update status: ${error instanceof Error ? error.message : "Unknown error"}`,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/subscriptions/${id}`);
      // 204 No Content has no body, so don't try to parse JSON
      if (res.status === 204) {
        return { success: true };
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.refetchQueries({ queryKey: ["/api/subscriptions", PER_PAGE] });
      if (familyGroupId) {
        queryClient.invalidateQueries({ queryKey: ["/api/family-groups", familyGroupId, "family-data"] });
      }
      queryClient.refetchQueries({ queryKey: ["/api/metrics"] });
      queryClient.refetchQueries({ queryKey: ["/api/insights"] });
      queryClient.refetchQueries({ queryKey: ["/api/insights/behavioral"] });
      queryClient.refetchQueries({ queryKey: ["/api/analysis/cost-per-use"] });
      if (showFamilyData && familyGroupId) {
        queryClient.refetchQueries({ queryKey: [`/api/analysis/cost-per-use?familyGroupId=${familyGroupId}`] });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/analytics/monthly-savings"], exact: false });
      queryClient.refetchQueries({ queryKey: ["/api/spending/monthly"] });
      queryClient.refetchQueries({ queryKey: ["/api/spending/category"] });
      queryClient.refetchQueries({ queryKey: ["/api/recommendations"] });
      toast({
        title: "Subscription deleted",
        description: "The subscription has been removed.",
      });
    },
  });



  const handleStatusChange = (id: string, status: SubscriptionStatus) => {
    updateStatusMutation.mutate({ id, status });
  };

  const openEditSubscription = (subscription: Subscription) => {
    setEditingSubscription(subscription);
    form.reset({
      name: subscription.name,
      category: subscription.category,
      amount: String(subscription.amount) as any,
      frequency: subscription.frequency,
      nextBillingDate: String((subscription as any).nextBillingDate || (subscription as any).next_billing_at || '').split('T')[0],
      websiteDomain: (subscription as any).websiteDomain || (subscription as any).website_domain || '',
      websiteUrl: (subscription as any).websiteUrl || (subscription as any).website_url || '',
    });
    setDialogOpen(true);
  };

  const onSubmit = async (data: AddSubscriptionForm) => {
    // Triple-check to prevent duplicate submissions
    if (isSubmittingLocal || addMutation.isPending || submissionInFlightRef.current) {
      console.warn('[Subscriptions] Blocking duplicate submission attempt', { 
        isSubmittingLocal, 
        isPending: addMutation.isPending, 
        inFlight: submissionInFlightRef.current 
      });
      return;
    }

    // Check subscription limit
    const activeCount = subscriptions?.filter((s: Subscription) => s.status === "active").length || 0;
    if (!editingSubscription && activeCount >= limits.maxSubscriptions) {
      toast({
        title: "Subscription limit reached",
        description: `You can only have ${limits.maxSubscriptions} active ${limits.maxSubscriptions === 1 ? "subscription" : "subscriptions"} on the free plan. Upgrade to Premium for unlimited subscriptions.`,
        variant: "destructive",
      });
      return;
    }

    try {
      setIsSubmittingLocal(true);
      submissionInFlightRef.current = true;
      console.log('[Subscriptions] Form submission started', { name: data.name });
      if (editingSubscription) {
        await updateMutation.mutateAsync(data);
      } else {
        await addMutation.mutateAsync(data);
      }
    } catch (error) {
      console.error('[Subscriptions] Form submission error:', error);
    } finally {
      setIsSubmittingLocal(false);
      // Note: submissionInFlightRef is cleared in the mutation callback
    }
  };

  const filteredSubscriptions = subscriptions?.filter((sub: Subscription) => {
    const matchesSearch = sub.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === "all" || sub.category === categoryFilter;
    return matchesSearch && matchesCategory;
  });

  const activeSubscriptions = filteredSubscriptions?.filter((s: Subscription) => !isSubscriptionDeleted(s) && s.status === "active") || [];
  const unusedSubscriptions = filteredSubscriptions?.filter((s: Subscription) => !isSubscriptionDeleted(s) && s.status === "unused") || [];
  const toCancelSubscriptions = filteredSubscriptions?.filter((s: Subscription) => !isSubscriptionDeleted(s) && s.status === "to-cancel") || [];
  const deletedSubscriptions = filteredSubscriptions?.filter((s: Subscription) => isSubscriptionDeleted(s)) || [];

  const categories: SubscriptionCategory[] = [
    "streaming", "software", "fitness", "cloud-storage", "news",
    "gaming", "productivity", "finance", "education", "other"
  ];

  return (
    <div className="flex-1 overflow-auto">
      <div className="p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
        <div className="rounded-3xl border border-slate-200/80 bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-100 p-6 text-slate-900 shadow-sm dark:border-slate-700 dark:from-slate-950 dark:via-slate-900 dark:to-slate-800 dark:text-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-600 dark:text-slate-300">Subscription hub</p>
            <h1 className="mt-2 text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">Subscriptions</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">
              Manage the services you keep, review the ones that are slipping, and stay ahead of renewals without the noise.
            </p>
          </div>
          <Dialog open={dialogOpen} onOpenChange={(open) => {
            setDialogOpen(open);
            if (!open) {
              setEditingSubscription(null);
              setFirstRunAdd(false);
            }
          }}>
            {tier === "free" && activeSubscriptionCount >= limits.maxSubscriptions ? (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
                <Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span className="text-sm text-muted-foreground">
                  Free plan limit reached ({limits.maxSubscriptions})
                </span>
                <Link href="/pricing">
                  <Button size="sm" variant="outline">Upgrade</Button>
                </Link>
              </div>
            ) : (
              <DialogTrigger asChild>
                <Button data-testid="button-add-subscription">
                  <Plus className="h-4 w-4 mr-2" />
                  Add Subscription
                </Button>
              </DialogTrigger>
            )}
            <DialogContent aria-describedby="add-subscription-desc">
              <DialogHeader>
                <DialogTitle>{editingSubscription ? "Edit Subscription" : "Add New Subscription"}</DialogTitle>
                <DialogDescription id="add-subscription-desc">
                  {editingSubscription ? "Update the details for this subscription." : "Manually add a subscription that wasn't automatically detected."}
                </DialogDescription>
              </DialogHeader>
              {firstRunAdd && !editingSubscription && (
                <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm">
                  <p className="font-semibold">Your first subscription</p>
                  <p className="mt-1 text-muted-foreground">
                    Add the service name, category, price for one billing period, billing frequency, and next charge date. The website fields are optional.
                  </p>
                  <p className="mt-2 text-muted-foreground">
                    Check these details against your provider account or receipt. Do not enter your password. You can edit this record later.
                  </p>
                </div>
              )}
              <Form {...form}>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    console.log('[Subscriptions] Form submit event fired, dialogOpen=', dialogOpen);
                    if (!dialogOpen) {
                      console.warn('[Subscriptions] Form submitted but dialog not open, ignoring');
                      return;
                    }
                    form.handleSubmit(onSubmit)(e);
                  }}
                  className="space-y-4"
                >
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Service Name</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g., Spotify" {...field} data-testid="input-sub-name" />
                        </FormControl>
                        {firstRunAdd && <p className="text-xs text-muted-foreground">Enter the provider or plan name you will recognize in your list.</p>}
                        <FormMessage />
                        <SubscriptionNameAssist
                          name={field.value || ""}
                          category={form.watch("category") || ""}
                          websiteDomain={form.watch("websiteDomain") || ""}
                          existing={subscriptions as any[]}
                          editingId={editingSubscription?.id ?? null}
                          onApply={(values) => {
                            if (values.category) form.setValue("category", values.category as any, { shouldDirty: true, shouldValidate: true });
                            if (values.websiteDomain) form.setValue("websiteDomain", values.websiteDomain, { shouldDirty: true });
                          }}
                        />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Category</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-category">
                              <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {categories.map((cat) => (
                              <SelectItem key={cat} value={cat}>
                                {cat.charAt(0).toUpperCase() + cat.slice(1).replace("-", " ")}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {firstRunAdd && <p className="text-xs text-muted-foreground">Choose the closest match. You can change it later.</p>}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="amount"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Amount ({currency})</FormLabel>
                          <FormControl>
                            <Input type="number" step="0.01" placeholder="9.99" {...field} data-testid="input-amount" />
                          </FormControl>
                          {firstRunAdd && <p className="text-xs text-muted-foreground">Enter the charge for one billing period.</p>}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="frequency"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Billing Frequency</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger data-testid="select-frequency">
                                <SelectValue placeholder="Select frequency" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="weekly">Weekly</SelectItem>
                              <SelectItem value="monthly">Monthly</SelectItem>
                              <SelectItem value="quarterly">Quarterly</SelectItem>
                              <SelectItem value="yearly">Yearly</SelectItem>
                            </SelectContent>
                          </Select>
                          {firstRunAdd && <p className="text-xs text-muted-foreground">Match how often the provider charges you.</p>}
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="nextBillingDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Next Billing Date</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} data-testid="input-billing-date" />
                        </FormControl>
                        {firstRunAdd && <p className="text-xs text-muted-foreground">Enter the next expected charge date, not the date you signed up.</p>}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="websiteDomain"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Website Domain</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g., spotify.com" {...field} data-testid="input-website-domain" />
                        </FormControl>
                        <div className="text-xs text-muted-foreground">
                          Add the site domain here to power browser extension usage optimization for this subscription.
                          Leave blank if you prefer to keep this subscription in manual optimization mode.
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="websiteUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provider Website URL</FormLabel>
                        <FormControl>
                          <Input placeholder="https://example.com" {...field} data-testid="input-website-url" />
                        </FormControl>
                        <div className="text-xs text-muted-foreground">
                          Subveris scans public pages on this site to find likely account and cancellation links. It never signs in or cancels for you.
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={addMutation.isPending || updateMutation.isPending || isSubmittingLocal || submissionInFlightRef.current}
                      data-testid="button-submit-subscription"
                    >
                      {addMutation.isPending || updateMutation.isPending || isSubmittingLocal ? "Saving..." : editingSubscription ? "Save Changes" : "Add Subscription"}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-border bg-background p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Mode</p>
            <p className="mt-2 font-semibold">{listModeLabel}</p>
          </div>
          <div className="rounded-2xl border border-border bg-background p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Total services</p>
            <p className="mt-2 font-semibold">{totalSubscriptionCount}</p>
          </div>
          <div className="rounded-2xl border border-border bg-background p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Action items</p>
            <p className="mt-2 font-semibold">{unusedSubscriptionCount + toCancelSubscriptionCount}</p>
          </div>
        </div>
      </div>

        <div className="flex flex-col sm:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search subscriptions..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
              data-testid="input-search"
            />
          </div>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="w-full sm:w-48" data-testid="filter-category">
              <Filter className="h-4 w-4 mr-2" />
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat.charAt(0).toUpperCase() + cat.slice(1).replace("-", " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Tabs value={currentTab} onValueChange={(tab) => {
          setCurrentTab(tab);
          setLocation(`/subscriptions?tab=${tab}`);
        }} className="w-full">
          <TabsList>
            <TabsTrigger value="all" data-testid="tab-all">
              All ({filteredSubscriptions?.length || 0})
            </TabsTrigger>
            <TabsTrigger value="active" data-testid="tab-active">
              Active ({activeSubscriptions.length})
            </TabsTrigger>
            <TabsTrigger value="unused" data-testid="tab-unused">
              Unused ({unusedSubscriptions.length})
            </TabsTrigger>
            <TabsTrigger value="to-cancel" data-testid="tab-to-cancel">
              To Cancel ({toCancelSubscriptions.length})
            </TabsTrigger>
            <TabsTrigger value="deleted" data-testid="tab-deleted">
              Deleted ({deletedSubscriptions.length})
            </TabsTrigger>
          </TabsList>
          <TabsContent value="all" className="mt-6 space-y-8">
            {isLoading ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-48 rounded-lg bg-muted animate-pulse" />
                ))}
              </div>
            ) : filteredSubscriptions && filteredSubscriptions.length > 0 ? (
              <>
                {activeSubscriptions.length > 0 && (
                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-foreground">Active</h3>
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {activeSubscriptions.map((sub: Subscription) => (
                        <SubscriptionCard
                          key={sub.id}
                          subscription={sub}
                          onStatusChange={handleStatusChange}
                          onEdit={openEditSubscription}
                          canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                          isPremium={tier === "premium" || tier === "family"}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {unusedSubscriptions.length > 0 && (
                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-foreground">Unused</h3>
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {unusedSubscriptions.map((sub: Subscription) => (
                        <SubscriptionCard
                          key={sub.id}
                          subscription={sub}
                          onStatusChange={handleStatusChange}
                          onEdit={openEditSubscription}
                          canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                          isPremium={tier === "premium" || tier === "family"}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {toCancelSubscriptions.length > 0 && (
                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-foreground">To Cancel</h3>
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {toCancelSubscriptions.map((sub: Subscription) => (
                        <SubscriptionCard
                          key={sub.id}
                          subscription={sub}
                          onStatusChange={handleStatusChange}
                          onEdit={openEditSubscription}
                          canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                          isPremium={tier === "premium" || tier === "family"}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {deletedSubscriptions.length > 0 && (
                  <div>
                    <h3 className="text-lg font-semibold mb-4 text-foreground">Deleted</h3>
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {deletedSubscriptions.map((sub: Subscription) => (
                        <SubscriptionCard
                          key={sub.id}
                          subscription={sub}
                          onStatusChange={handleStatusChange}
                          canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                          isPremium={tier === "premium" || tier === "family"}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* pagination: load more button when additional pages available */}
                {!showFamilyData && hasNextPage && (
                  <div className="text-center mt-8">
                    <Button onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
                      {isFetchingNextPage ? "Loading..." : "Load more"}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              (subscriptions?.length ?? 0) === 0 && !searchQuery && categoryFilter === "all" ? (
                <div className="col-span-full flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-12 text-center" data-testid="subscriptions-empty">
                  <p className="font-semibold text-foreground">Start with what you pay</p>
                  <p className="max-w-md text-sm text-muted-foreground">
                    Add each subscription with its price and next billing date. Usage, savings and renewal reminders all build on this list.
                  </p>
                  <Button
                    onClick={() => {
                      setFirstRunAdd(true);
                      setDialogOpen(true);
                    }}
                  >
                    <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Add your first subscription
                  </Button>
                </div>
              ) : (
                <div className="col-span-full text-center py-12 text-muted-foreground">
                  <p>No subscriptions match this view.</p>
                </div>
              )
            )}
          </TabsContent>
          <TabsContent value="active" className="mt-6">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-48 rounded-lg bg-muted animate-pulse" />
                ))
              ) : activeSubscriptions.length > 0 ? (
                activeSubscriptions.map((sub: Subscription) => (
                  <SubscriptionCard
                    key={sub.id}
                    subscription={sub}
                    onStatusChange={handleStatusChange}
                    onEdit={openEditSubscription}
                    canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                    isPremium={tier === "premium" || tier === "family"}
                  />
                ))
              ) : (
                <div className="col-span-full text-center py-12 text-muted-foreground">
                  <p>No active subscriptions found.</p>
                </div>
              )}
            </div>
          </TabsContent>
          <TabsContent value="unused" className="mt-6">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {unusedSubscriptions.length > 0 ? (
                unusedSubscriptions.map((sub: Subscription) => (
                  <SubscriptionCard
                    key={sub.id}
                    subscription={sub}
                    onStatusChange={handleStatusChange}
                    onEdit={openEditSubscription}
                    canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                    isPremium={tier === "premium" || tier === "family"}
                  />
                ))
              ) : (
                <div className="col-span-full text-center py-12 text-muted-foreground">
                  <p>No unused subscriptions.</p>
                  <p className="text-sm">Great job staying on top of your subscriptions!</p>
                </div>
              )}
            </div>
          </TabsContent>
          <TabsContent value="to-cancel" className="mt-6">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {toCancelSubscriptions.length > 0 ? (
                toCancelSubscriptions.map((sub: Subscription) => (
                  <SubscriptionCard
                    key={sub.id}
                    subscription={sub}
                    onStatusChange={handleStatusChange}
                    onEdit={openEditSubscription}
                    canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                    isPremium={tier === "premium" || tier === "family"}
                  />
                ))
              ) : (
                <div className="col-span-full text-center py-12 text-muted-foreground">
                  <p>No subscriptions marked for cancellation.</p>
                </div>
              )}
            </div>
          </TabsContent>
          <TabsContent value="deleted" className="mt-6">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {deletedSubscriptions.length > 0 ? (
                <>
                  <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground mb-4">
                    Subscriptions marked deleted are kept for the current month and are permanently removed on the first day of the next month.
                  </div>
                  {deletedSubscriptions.map((sub: Subscription) => (
                    <SubscriptionCard
                      key={sub.id}
                      subscription={sub}
                      onStatusChange={handleStatusChange}
                      onEdit={openEditSubscription}
                      canManageSubscription={Boolean(showFamilyData && familyData?.isOwner === true)}
                      isPremium={tier === "premium" || tier === "family"}
                    />
                  ))}
                </>
              ) : (
                <div className="col-span-full text-center py-12 text-muted-foreground">
                  <p>No deleted subscriptions yet.</p>
                  <p className="text-sm">When you mark subscriptions as deleted, they'll appear here.</p>
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
