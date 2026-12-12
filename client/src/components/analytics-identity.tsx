import { useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { identifyAnalyticsUser, resetAnalyticsUser } from "@/lib/analytics";

/** Keeps PostHog's identity in step with sign-in and sign-out. Renders nothing. */
export function AnalyticsIdentity() {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (userId) identifyAnalyticsUser(userId);
    else if (!loading) resetAnalyticsUser();
  }, [userId, loading]);

  return null;
}
