import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Check, Shield, ArrowRight, Globe } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useCurrency, type Currency } from '@/lib/currency-context';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { currencyOptions } from '@/components/currency-selector';
import { BillingCycleToggle, type BillingCycle } from '@/components/billing-cycle-toggle';

interface PostSignupFlowProps {
  open: boolean;
  onClose: () => void;
}

export function PostSignupFlow({ open, onClose }: PostSignupFlowProps) {
  const { setCurrency } = useCurrency();
  const [step, setStep] = useState<'currency' | 'plan' | 'mfa'>('currency');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');

  const plans = [
    {
      name: 'Free',
      tier: 'free' as const,
      price: "0,00 €",
      description: 'Know what you pay.',
      features: [
        'Track up to 3 subscriptions',
        'Spend overview and renewal calendar',
        'Log uses yourself; your top 3 savings',
      ],
    },
    {
      name: 'Premium',
      tier: 'premium' as const,
      monthlyPrice: "7,99 €",
      yearlyPrice: "79,99 €",
      description: 'Know what you use and what to change.',
      features: [
        "Unlimited subscriptions",
        "Usage measured by the browser extension",
        "Every saving, plus AI advice from Gemini",
        "Value Scores, Price Watch and Assistant",
      ],
      popular: true,
    },
    {
      name: 'Family',
      tier: 'family' as const,
      monthlyPrice: "14,99 €",
      yearlyPrice: "149,99 €",
      description: 'Everything in Premium for the whole household.',
      features: [
        'Everything in Premium',
        'Family Insights: spend per member',
        'Duplicate subscriptions across the family',
        'Share subscriptions and split costs',
      ],
    },
  ];

  const handlePlanSelect = (tier: 'free' | 'premium' | 'family') => {
    if (tier === 'premium' || tier === 'family') {
      // Store selection and redirect after closing
      localStorage.setItem('postSignupPlan', tier);
      localStorage.setItem('postSignupFlowCompleted', 'true');
      onClose();
      const checkoutParams = new URLSearchParams({
        plan: tier,
        billingCycle,
        checkout: '1',
      });
      setTimeout(() => {
        window.location.href = `/pricing?${checkoutParams.toString()}`;
      }, 100);
    } else {
      // Go to 2FA prompt
      setStep('mfa');
    }
  };

  const handleCurrencySelect = (currency: Currency) => {
    setCurrency(currency);
    setStep('plan');
  };

  const handle2FADecision = (setup: boolean) => {
    localStorage.setItem('postSignupFlowCompleted', 'true');
    if (setup) {
      // Store that user wants to set up 2FA and redirect after closing
      localStorage.setItem('postSignupSetup2FA', 'true');
      onClose();
      setTimeout(() => {
        window.location.href = '/settings';
      }, 100);
    } else {
      // Just close and show dashboard/tutorial
      onClose();
    }
  };

  if (step === 'currency') {
    return (
      <Dialog open={open} onOpenChange={(val) => {
        // Prevent closing via backdrop/escape if on currency step
        if (!val) return;
        onClose();
      }}>
        <DialogContent 
          className="flex w-full max-w-[min(calc(100vw-2rem),500px)] max-h-[calc(100dvh-1rem)] min-h-0 flex-col overflow-y-auto overscroll-contain"
          aria-describedby="post-signup-currency-desc"
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="h-10 w-10 rounded-lg bg-purple-100 flex items-center justify-center">
                <Globe className="h-5 w-5 text-purple-600" />
              </div>
              <DialogTitle>Select Your Currency</DialogTitle>
            </div>
            <DialogDescription id="post-signup-currency-desc" className="mt-2">
              Choose your preferred currency for displaying all subscription amounts. 
              <strong> This is required to continue.</strong>
            </DialogDescription>
          </DialogHeader>

          <div className="py-4">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="w-full justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Globe className="h-4 w-4" />
                    Choose a currency
                  </span>
                  <span className="text-muted-foreground">{currencyOptions.length} available</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(60vh,24rem)] overflow-y-auto"
              >
                {currencyOptions.map((curr) => (
                  <DropdownMenuItem
                    key={curr.code}
                    onClick={() => handleCurrencySelect(curr.code)}
                    className="gap-2"
                  >
                    <curr.icon className="h-4 w-4" />
                    <span>{curr.name}</span>
                    <span className="ml-auto text-muted-foreground">{curr.symbol}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="text-sm text-muted-foreground text-center">
            You can change this anytime in settings
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (step === 'plan') {
    return (
      <Dialog open={open}>
        <DialogContent className="w-full max-w-[min(calc(100vw-2rem),700px)] max-h-[calc(100vh-2rem)] overflow-y-auto" aria-describedby="plan-selection-desc">
          <DialogHeader>
            <DialogTitle>Welcome to Subveris</DialogTitle>
            <DialogDescription id="plan-selection-desc">
              Let's get you started. Choose a plan that works best for you.
            </DialogDescription>
          </DialogHeader>

            <div className="flex justify-center">
              <BillingCycleToggle value={billingCycle} onChange={setBillingCycle} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-6">
            {plans.map((plan) => (
              <Card
                key={plan.tier}
                className={`relative flex min-h-[280px] flex-col cursor-pointer transition-all ${
                  plan.popular ? 'ring-2 ring-primary' : ''
                } hover:shadow-md`}
                onClick={() => handlePlanSelect(plan.tier)}
              >
                {plan.popular && (
                  <div className="absolute -top-3 left-4">
                    <Badge className="gap-1">
                      <Check className="h-3 w-3" />
                      Most Popular
                    </Badge>
                  </div>
                )}

                <CardHeader>
                  <CardTitle>{plan.name}</CardTitle>
                  <CardDescription>{plan.description}</CardDescription>
                </CardHeader>

                <CardContent className="flex-1">
                  <div className="mb-6">
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-bold">
                        {plan.tier === 'free'
                          ? plan.price
                          : billingCycle === 'yearly'
                          ? plan.yearlyPrice
                          : plan.monthlyPrice}
                      </span>
                      {plan.tier === 'free'
                        ? <span className="text-muted-foreground">forever</span>
                        : <span className="text-muted-foreground">/{billingCycle === 'yearly' ? 'year' : 'month'}</span>}
                    </div>
                  </div>

                  <ul className="space-y-2 mb-6">
                    {plan.features.map((feature, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-sm">
                        <Check className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>

                  <Button
                    className="w-full"
                    variant={plan.popular ? 'default' : 'outline'}
                  >
                    {plan.tier === 'free'
                      ? 'Get Started Free'
                      : plan.tier === 'premium'
                      ? 'Choose Premium'
                      : 'Choose Family'}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (step === 'mfa') {
    return (
      <Dialog open={open}>
        <DialogContent className="w-full max-w-[min(calc(100vw-2rem),425px)]" aria-describedby="mfa-protect-desc">
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="h-10 w-10 rounded-lg bg-blue-100 flex items-center justify-center">
                <Shield className="h-5 w-5 text-blue-600" />
              </div>
              <DialogTitle>Protect Your Account</DialogTitle>
            </div>
            <DialogDescription id="mfa-protect-desc" className="mt-2">
              Enable two-factor authentication (2FA) to add an extra layer of security
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-3">
              <div className="flex gap-3">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100 shrink-0">
                  <span className="text-xs font-bold text-green-600">✓</span>
                </div>
                <div>
                  <p className="font-medium text-sm">Secure Your Login</p>
                  <p className="text-sm text-muted-foreground">
                    Require a code from your authenticator app when signing in
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100 shrink-0">
                  <span className="text-xs font-bold text-green-600">✓</span>
                </div>
                <div>
                  <p className="font-medium text-sm">Prevent Unauthorized Access</p>
                  <p className="text-sm text-muted-foreground">
                    Even if someone has your password, they can't access your account
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100 shrink-0">
                  <span className="text-xs font-bold text-green-600">✓</span>
                </div>
                <div>
                  <p className="font-medium text-sm">Works Offline</p>
                  <p className="text-sm text-muted-foreground">
                    Use Google Authenticator, Authy, or Microsoft Authenticator
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-2 sm:flex-row-reverse">
            <Button
              onClick={() => handle2FADecision(true)}
              className="gap-2"
            >
              Set Up 2FA <ArrowRight className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              onClick={() => handle2FADecision(false)}
            >
              Skip for Now
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return null;
}
