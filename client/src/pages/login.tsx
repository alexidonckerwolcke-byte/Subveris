import { Redirect, useLocation } from "wouter";
import { AuthModal } from "@/components/auth-modal";
import { useAuth } from "@/lib/auth-context";
import { getSafeReturnTo } from "@/lib/auth-redirect";

export default function Login() {
  const [, navigate] = useLocation();
  const { user, pendingMfaSession } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const returnTo = getSafeReturnTo(params.get("next"));
  const defaultTab = params.get("tab") === "signup" ? "signup" : "signin";

  // Once signed in (including right after signing in here), continue to the
  // page the person was trying to open instead of showing the form again.
  if (user && !pendingMfaSession) {
    return <Redirect to={returnTo} replace />;
  }

  return (
    <AuthModal
      open
      defaultTab={defaultTab}
      onOpenChange={(open) => {
        if (!open) navigate(returnTo);
      }}
    />
  );
}
