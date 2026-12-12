import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { apiRequest } from "@/lib/queryClient";
import { usePageMeta } from "@/lib/usePageMeta";
import { describeAffiliateTerms, getCurrencyExponent } from "@shared/affiliate-policy";

type AffiliateStatus = {
  status: "not_applied" | "pending" | "approved" | "rejected" | "suspended" | "inactive";
  affiliate?: { id: string; creatorName: string; platform: string; appliedAt: string };
  code?: { code: string; created_at: string } | null;
  rules?: AffiliateRules;
};

type AffiliateRules = {
  rateBps: number;
  attributionWindowDays: number;
  minimumPayoutMinor: number;
  commissionMonths?: number;
  customerDiscountPercent?: number;
  commissionBasis: string;
};

const FALLBACK_RULES: AffiliateRules = {
  rateBps: 3000, attributionWindowDays: 30, minimumPayoutMinor: 0, commissionMonths: 12, customerDiscountPercent: 20,
  commissionBasis: "amount_paid_after_discounts_including_tax",
};

function termsOf(rules: AffiliateRules | undefined) {
  const r = rules ?? FALLBACK_RULES;
  return describeAffiliateTerms({
    rateBps: r.rateBps,
    commissionMonths: r.commissionMonths ?? 12,
    customerDiscountPercent: r.customerDiscountPercent ?? 0,
  });
}

/** How the program works, in three steps, with the current terms. */
function ProgramSummary({ rules }: { rules: AffiliateRules | undefined }) {
  const terms = termsOf(rules);
  const r = rules ?? FALLBACK_RULES;
  const steps = [
    { title: "Apply", body: "Tell us where you post and how you'd talk about Subveris. We review every application." },
    { title: "Share your code and link", body: terms.followers ? `Your followers get ${terms.followers}. They can type your code at checkout, so it works even without cookies.` : "Followers type your code at checkout or use your link." },
    { title: "Earn on every payment", body: `You earn ${terms.earn}, on Premium and Family, after an approved review of each payment.` },
  ];
  return (
    <section aria-label="How the affiliate program works" className="space-y-4">
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="rounded-md border p-4">
            <p className="text-xs font-semibold text-muted-foreground">Step {index + 1}</p>
            <p className="mt-1 font-semibold">{step.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{step.body}</p>
          </li>
        ))}
      </ol>
      <p className="text-xs leading-5 text-muted-foreground">
        Example: a follower on Premium at €7.99 a month earns you about €{(7.99 * (r.rateBps / 10000) * ((r.commissionMonths ?? 12) - (r.customerDiscountPercent ?? 0) / 100)).toFixed(0)} over {r.commissionMonths ?? 12} months{r.customerDiscountPercent ? ", counting their first-payment discount" : ""}.
        A customer counts for you when they use your code at checkout, or open your link (with referral cookies allowed) and subscribe within {r.attributionWindowDays} days.
        Commission is calculated on the amount paid after discounts, including tax. Refunds reverse the commission; disputes hold it until resolved.
        Customers who paid for Subveris before, and your own account, don't count. Terms can change for future payments.
      </p>
    </section>
  );
}

function formatMoneyByCurrency(totals: Record<string, number> | undefined) {
  const entries = Object.entries(totals || {}).filter(([, amount]) => Number.isFinite(Number(amount)));
  if (!entries.length) return "0";
  return entries.map(([currency, amount]) => {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() })
        .format(Number(amount) / 10 ** getCurrencyExponent(currency));
    } catch {
      const exponent = getCurrencyExponent(currency);
      return `${(Number(amount) / 10 ** exponent).toFixed(exponent)} ${currency.toUpperCase()}`;
    }
  }).join(" · ");
}

function formatMoney(amount: number | null | undefined, currency: string | null | undefined) {
  if (amount === null || amount === undefined || !currency) return "Not yet paid";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() })
      .format(amount / 10 ** getCurrencyExponent(currency));
  } catch {
    const exponent = getCurrencyExponent(currency);
    return `${(amount / 10 ** exponent).toFixed(exponent)} ${currency.toUpperCase()}`;
  }
}

function formatDate(value: string | null | undefined) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function StatusPill({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending_review: "bg-amber-100 text-amber-900",
    approved: "bg-emerald-100 text-emerald-900",
    paid: "bg-blue-100 text-blue-900",
    held: "bg-orange-100 text-orange-900",
    reversed: "bg-red-100 text-red-900",
  };
  return <span className={`inline-flex rounded-sm px-2 py-1 text-xs font-medium ${colors[status] || "bg-muted text-foreground"}`}>{status.replaceAll("_", " ")}</span>;
}

function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to Subveris
      </Link>
      {children}
    </main>
  );
}

export default function AffiliatePage() {
  usePageMeta({
    title: "Subveris Affiliate Program",
    description: "Apply to promote Subveris or review your approved affiliate referrals and commissions.",
    canonical: "https://subveris.com/affiliate",
  });
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ creatorName: "", platform: "", audienceSize: "", promotionPlan: "" });
  const [formError, setFormError] = useState("");
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [referralsPage, setReferralsPage] = useState(1);
  const [commissionsPage, setCommissionsPage] = useState(1);
  const [payoutsPage, setPayoutsPage] = useState(1);

  const termsQuery = useQuery<{ rules: AffiliateRules }>({
    queryKey: ["/api/affiliate/terms"],
    enabled: !user,
    queryFn: async () => (await apiRequest("GET", "/api/affiliate/terms")).json(),
    retry: false,
  });

  const statusQuery = useQuery<AffiliateStatus>({
    queryKey: ["/api/affiliate/status", user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => (await apiRequest("GET", "/api/affiliate/status")).json(),
    retry: false,
  });

  const applicationMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/affiliate/apply", {
        ...form,
        audienceSize: form.audienceSize,
      });
      return response.json();
    },
    onSuccess: async () => {
      setFormError("");
      await queryClient.invalidateQueries({ queryKey: ["/api/affiliate/status", user?.id] });
    },
    onError: (error) => setFormError(error instanceof Error ? error.message : "Could not submit the application."),
  });

  const dashboardQuery = useQuery<any>({
    queryKey: ["/api/affiliate/dashboard", user?.id, referralsPage, commissionsPage, payoutsPage],
    enabled: statusQuery.data?.status === "approved",
    queryFn: async () => {
      const params = new URLSearchParams({
        referralsPage: String(referralsPage),
        commissionsPage: String(commissionsPage),
        payoutsPage: String(payoutsPage),
      });
      return (await apiRequest("GET", `/api/affiliate/dashboard?${params}`)).json();
    },
    retry: false,
  });

  const copyText = async (text: string | null | undefined, what: "link" | "code") => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(what);
    window.setTimeout(() => setCopied(null), 1600);
  };

  if (!user) {
    return (
      <PageShell>
        <section className="max-w-3xl space-y-3 border-b border-border pb-6">
          <p className="text-sm font-medium text-primary">For creators</p>
          <h1 className="text-3xl font-semibold tracking-tight">Subveris Affiliate Program</h1>
          <p className="text-muted-foreground">Help your audience stop paying for subscriptions they don't use, and earn {termsOf(termsQuery.data?.rules).earn}.</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild><Link href="/login?next=%2Faffiliate">Sign in to apply</Link></Button>
            <Button asChild variant="outline"><Link href="/login?tab=signup&next=%2Faffiliate">Create a free account</Link></Button>
          </div>
        </section>
        <ProgramSummary rules={termsQuery.data?.rules} />
      </PageShell>
    );
  }

  if (statusQuery.isLoading) {
    return <PageShell><p role="status" className="text-sm text-muted-foreground">Loading affiliate access...</p></PageShell>;
  }

  if (statusQuery.isError) {
    const status = (statusQuery.error as Error & { status?: number })?.status;
    const message = status === 404
      ? "The affiliate API route is not deployed yet. Apply the affiliate migration and deploy the updated Supabase api function."
      : "Could not load affiliate access. Refresh and try again.";
    return <PageShell><p role="alert" className="max-w-2xl text-sm text-destructive">{message}</p></PageShell>;
  }

  if (statusQuery.data?.status === "approved") {
    const data = dashboardQuery.data;
    const stats = data?.stats;
    const terms = termsOf(data?.rules);
    const referralPages = Math.max(1, Math.ceil((data?.referralsPage?.total || 0) / (data?.referralsPage?.perPage || 25)));
    const commissionPages = Math.max(1, Math.ceil((data?.commissionsPage?.total || 0) / (data?.commissionsPage?.perPage || 25)));
    const payoutPages = Math.max(1, Math.ceil((data?.payoutsPage?.total || 0) / (data?.payoutsPage?.perPage || 25)));

    return (
      <PageShell>
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
          <div>
            <p className="text-sm font-medium text-primary">Creator workspace</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">Affiliate dashboard</h1>
            <p className="mt-2 text-sm text-muted-foreground">Referral activity and commission records for {data?.affiliate?.creatorName || "your account"}.</p>
          </div>
        </header>

        {dashboardQuery.isError ? <p role="alert" className="text-sm text-destructive">Could not load affiliate totals.</p> : null}
        {dashboardQuery.isLoading ? <p role="status" className="text-sm text-muted-foreground">Loading referral and payment history...</p> : null}

        {data ? <>
          <Card className="rounded-md shadow-none" data-testid="affiliate-share">
            <CardHeader>
              <CardTitle className="text-lg">Your code and link</CardTitle>
              <CardDescription>
                You earn {terms.earn}{terms.followers ? `. Your followers get ${terms.followers}` : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1 space-y-2">
                  <Label htmlFor="affiliate-code">Code to say in your videos</Label>
                  <Input id="affiliate-code" readOnly value={data.code ? data.code.toUpperCase() : "No active code"} className="font-mono text-lg font-semibold tracking-wide" />
                  <p className="text-xs text-muted-foreground">Followers type it under “Have a creator code?” on the pricing page. It works without cookies, so every sale with your code counts.</p>
                </div>
                <Button type="button" variant="outline" onClick={() => copyText(data.code?.toUpperCase(), "code")} disabled={!data.code}>
                  {copied === "code" ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  {copied === "code" ? "Copied" : "Copy code"}
                </Button>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1 space-y-2">
                  <Label htmlFor="affiliate-link">Link for your bio or description</Label>
                  <Input id="affiliate-link" readOnly value={data.link || "No active link"} />
                  <p className="text-xs text-muted-foreground">The link fills in your code at checkout. Visitors who also allow referral cookies stay linked to you for {data.rules.attributionWindowDays} days, even if they subscribe later.</p>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => copyText(data.link, "link")} disabled={!data.link} aria-label="Copy referral link">
                    {copied === "link" ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                    {copied === "link" ? "Copied" : "Copy link"}
                  </Button>
                  {data.link ? <a href={data.link} target="_blank" rel="noreferrer" aria-label="Open referral link" className="inline-flex h-10 items-center justify-center rounded-md border px-3 text-sm"><ExternalLink className="h-4 w-4" /></a> : null}
                </div>
              </div>
            </CardContent>
          </Card>

          <section aria-label="Affiliate overview" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ["Referral clicks · 24 months", String(stats.totalClicks)],
              ["Sign-ups · 24 months", `${stats.registrations}${stats.codeRegistrations ? ` · ${stats.codeRegistrations} by code` : ""}`],
              ["Paying customers · 24 months", `${stats.payingCustomers}${stats.totalClicks ? ` · ${(stats.conversionRate * 100).toFixed(1)}% of clicks` : ""}`],
              ["Customers earning you money now", String(stats.earningCustomers ?? 0)],
              ["Commissions earned", formatMoneyByCurrency(stats.earnedByCurrency)],
              ["Pending review or held", formatMoneyByCurrency(stats.pendingByCurrency)],
              ["Approved, unpaid", formatMoneyByCurrency(stats.approvedByCurrency)],
              ["Paid historically", formatMoneyByCurrency(stats.paidByCurrency)],
            ].map(([label, value]) => (
              <Card key={label} className="rounded-md shadow-none">
                <CardHeader className="pb-2"><CardDescription>{label}</CardDescription></CardHeader>
                <CardContent><p className="text-xl font-semibold tabular-nums">{value}</p></CardContent>
              </Card>
            ))}
          </section>

          <section className="space-y-3" aria-labelledby="affiliate-referrals-heading">
            <div className="flex items-end justify-between gap-3 border-b border-border pb-3">
              <div><h2 id="affiliate-referrals-heading" className="text-xl font-semibold">Referral history</h2><p className="mt-1 text-sm text-muted-foreground">Customers are shown by a short referral reference, not by name or email.</p></div>
              <Pager page={referralsPage} totalPages={referralPages} onChange={setReferralsPage} />
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Referral</th><th className="px-4 py-3">Signed up</th><th className="px-4 py-3">First payment</th><th className="px-4 py-3">Earning until</th><th className="px-4 py-3">Your commission</th><th className="px-4 py-3">Status</th></tr></thead>
                <tbody className="divide-y">
                  {data.referrals.length ? data.referrals.map((referral: any) => (
                    <tr key={referral.referralId}>
                      <td className="px-4 py-3 font-mono text-xs">{referral.referralId}<div className="font-sans text-xs text-muted-foreground">{referral.source === "code" ? "Used your code" : "Used your link"}</div></td>
                      <td className="px-4 py-3">{formatDate(referral.registeredAt)}</td>
                      <td className="px-4 py-3">{referral.becamePayingCustomerAt ? <>{formatDate(referral.becamePayingCustomerAt)}{referral.paidPlan ? <div className="text-xs capitalize text-muted-foreground">{referral.paidPlan}</div> : null}</> : "Not yet"}{referral.paymentQualification && !String(referral.paymentQualification).startsWith("eligible") ? <div className="text-xs text-muted-foreground">Not counted: {String(referral.paymentQualification).replaceAll("_", " ")}</div> : null}</td>
                      <td className="px-4 py-3">{referral.earningUntil ? formatDate(referral.earningUntil) : "-"}</td>
                      <td className="px-4 py-3">{referral.commissionAmountCents !== null ? <>{formatMoney(referral.commissionAmountCents, referral.currency)}<div className="text-xs text-muted-foreground">{referral.payments} payment{referral.payments === 1 ? "" : "s"}</div></> : "-"}</td>
                      <td className="px-4 py-3">{referral.commissionStatus ? <StatusPill status={referral.commissionStatus} /> : "-"}</td>
                    </tr>
                  )) : <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">No sign-ups yet. Share your code in your next video.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="affiliate-commissions-heading">
            <div className="flex items-end justify-between gap-3 border-b border-border pb-3">
              <div><h2 id="affiliate-commissions-heading" className="text-xl font-semibold">Commission history</h2><p className="mt-1 text-sm text-muted-foreground">Pending and held amounts are not payable. A payout is recorded as paid only after completion.</p></div>
              <Pager page={commissionsPage} totalPages={commissionPages} onChange={setCommissionsPage} />
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Payment ref.</th><th className="px-4 py-3">Basis</th><th className="px-4 py-3">Rate</th><th className="px-4 py-3">Commission</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Payout date</th></tr></thead>
                <tbody className="divide-y">
                  {data.commissions.length ? data.commissions.map((commission: any) => (
                    <tr key={commission.id}>
                      <td className="px-4 py-3">{formatDate(commission.created_at)}</td>
                      <td className="px-4 py-3 font-mono text-xs">{commission.payment_reference || "-"}</td>
                      <td className="px-4 py-3">{formatMoney(commission.amount_paid_cents, commission.currency)}</td>
                      <td className="px-4 py-3">{(commission.commission_rate_bps / 100).toFixed(2)}%</td>
                      <td className="px-4 py-3">{formatMoney(commission.commission_amount_cents, commission.currency)}</td>
                      <td className="px-4 py-3"><StatusPill status={commission.status} />{commission.hold_reason || commission.reversal_reason ? <p className="mt-1 max-w-48 text-xs text-muted-foreground">{commission.hold_reason || commission.reversal_reason}</p> : null}</td>
                      <td className="px-4 py-3">{formatDate(commission.paid_at)}</td>
                    </tr>
                  )) : <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No eligible payments yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="affiliate-payouts-heading">
            <div className="flex items-end justify-between gap-3 border-b border-border pb-3">
              <div><h2 id="affiliate-payouts-heading" className="text-xl font-semibold">Completed payouts</h2><p className="mt-1 text-sm text-muted-foreground">This history includes only payouts recorded as completed by an administrator.</p></div>
              <Pager page={payoutsPage} totalPages={payoutPages} onChange={setPayoutsPage} />
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground"><tr><th className="px-4 py-3">Paid date</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Transaction reference</th></tr></thead>
                <tbody className="divide-y">
                  {data.payouts.length ? data.payouts.map((payout: any) => (
                    <tr key={payout.id}><td className="px-4 py-3">{formatDate(payout.paid_at)}</td><td className="px-4 py-3">{formatMoney(payout.amount_cents, payout.currency)}</td><td className="px-4 py-3 font-mono text-xs">{payout.transaction_reference}</td></tr>
                  )) : <tr><td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">No completed payouts yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </> : null}
      </PageShell>
    );
  }

  if (statusQuery.data?.status && statusQuery.data.status !== "not_applied") {
    const statusCopy: Record<string, { title: string; description: string }> = {
      pending: { title: "Application under review", description: "Your application is saved. We’ll show your referral link here after it is reviewed." },
      rejected: { title: "Application not approved", description: "This application was not approved. Contact support if you need clarification." },
      suspended: { title: "Affiliate access suspended", description: "Your referral code is inactive while the program team reviews your account." },
      inactive: { title: "Affiliate access inactive", description: "Your referral code is no longer active. Existing commission and payout records remain available to the program team." },
    };
    const copy = statusCopy[statusQuery.data.status] || statusCopy.pending;
    return <PageShell><section className="max-w-2xl space-y-3 border-l-2 border-primary pl-5"><p className="text-sm font-medium text-primary">Affiliate program</p><h1 className="text-3xl font-semibold">{copy.title}</h1><p className="text-muted-foreground">{copy.description}</p></section></PageShell>;
  }

  return (
    <PageShell>
      <section className="max-w-3xl border-b border-border pb-6">
        <p className="text-sm font-medium text-primary">Creator partnerships</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Apply to the Subveris affiliate program</h1>
        <p className="mt-3 text-muted-foreground">Earn {termsOf(statusQuery.data?.rules).earn}. Approved creators get their own code, a link and a private dashboard.</p>
      </section>
      <div className="max-w-3xl"><ProgramSummary rules={statusQuery.data?.rules} /></div>
      <Card className="max-w-3xl rounded-md shadow-none">
        <CardHeader><CardTitle className="text-lg">Creator application</CardTitle><CardDescription>We use these details to review your audience and promotion plan. Do not include private customer information.</CardDescription></CardHeader>
        <CardContent>
          <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); setFormError(""); applicationMutation.mutate(); }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="creator-name">Creator or organization name</Label><Input id="creator-name" maxLength={100} required value={form.creatorName} onChange={(event) => setForm((value) => ({ ...value, creatorName: event.target.value }))} /></div>
              <div className="space-y-2"><Label htmlFor="creator-platform">Primary platform</Label><Input id="creator-platform" maxLength={100} required placeholder="YouTube, Instagram, newsletter..." value={form.platform} onChange={(event) => setForm((value) => ({ ...value, platform: event.target.value }))} /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="creator-audience">Approximate audience size</Label><Input id="creator-audience" type="number" min="0" step="1" value={form.audienceSize} onChange={(event) => setForm((value) => ({ ...value, audienceSize: event.target.value }))} /></div>
              <div className="space-y-2"><Label htmlFor="creator-plan">How will you promote Subveris?</Label><Input id="creator-plan" maxLength={1500} required value={form.promotionPlan} onChange={(event) => setForm((value) => ({ ...value, promotionPlan: event.target.value }))} /></div>
            </div>
            {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
            <p className="text-xs leading-5 text-muted-foreground">Free sign-ups and failed payments don't earn commission. Commissions are reviewed before they are payable{statusQuery.data?.rules?.minimumPayoutMinor ? `, and paid out from ${formatMoney(statusQuery.data.rules.minimumPayoutMinor, "eur")}` : ""}.</p>
            <Button type="submit" disabled={applicationMutation.isPending}>{applicationMutation.isPending ? "Submitting..." : "Submit application"}</Button>
          </form>
        </CardContent>
      </Card>
    </PageShell>
  );
}

function Pager({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="tabular-nums text-muted-foreground">{page} / {totalPages}</span>
      <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
      <Button type="button" variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>Next</Button>
    </div>
  );
}